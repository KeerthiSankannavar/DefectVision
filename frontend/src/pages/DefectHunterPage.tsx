import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Cpu,
  Film,
  Gauge,
  PackageCheck,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { ensureDefectAudioReady, playDefectAlarm } from '../utils/conveyorAudio';

type InputSourceMode = 'video_upload' | 'live_camera';
type SensorSensitivity = 'standard' | 'high_precision';
type GateState = 'EMPTY' | 'BOTTLE_IN_BEAM';

interface NormalizedBBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface BottleDefectSample {
  upperJuiceRatio: number;
  labelRatio: number;
  crackEdgeDensity: number;
}

interface LockedBottleState {
  evaluated: boolean;
  evalFrames: number;
  countedAtMs: number;
  bottleNumber: number | null;
  verdict: 'GOOD' | 'DEFECT' | 'SCANNING';
  badgeLabel: string;
  reason: string;
  details: string;
  bbox: NormalizedBBox;
  samples: BottleDefectSample[];
}

interface ConveyorEventEntry {
  id: string;
  bottleNumber: number;
  verdict: 'GOOD' | 'DEFECT';
  sourceMode: InputSourceMode;
  timestampSec: number | null;
  displayTime: string;
  reason: string;
  details: string;
}

const ANALYSIS_W = 320;
const ANALYSIS_H = 180;
const TOTAL_PIXELS = ANALYSIS_W * ANALYSIS_H;

// Upper-Body Gate strictly above stationary metal conveyor rails (y = 30% to 62%)
const GATE_OCC_Y1 = 0.30;
const GATE_OCC_Y2 = 0.62;
const GATE_HALF_STRIP_W = 0.025; // gateX ± 2.5%

// Single-bottle visual bounding box proportions (width = 11%, y = 26%..77%)
const BOTTLE_BOX_W = 0.11;
const BOTTLE_BOX_Y = 0.26;
const BOTTLE_BOX_H = 0.51;

const CALIB_BG_FRAMES = 10;
const ENTRY_FRAMES_REQUIRED = 3;
const ALIGN_WAIT_FRAMES = 2;
const EXIT_FRAMES_REQUIRED = 4;
const MIN_REFRACTORY_MS = 450;

function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

function isBlueSpotlight(r: number, b: number): boolean {
  return b > r + 35;
}

/**
 * Centers the 11%-wide single-bottle bounding box symmetrically on the bottle's true axis
 * using the horizontal centroid of the lower orange juice base (y=62%..75%) and top gold cap (y=25%..32%).
 */
function locateBottleBoxAtGate(
  data: Uint8ClampedArray,
  fgMask: Uint8Array,
  gateX: number,
  isVideoUpload = false,
): NormalizedBBox {
  const xMin = Math.max(1, Math.floor((gateX - 0.08) * ANALYSIS_W));
  const xMax = Math.min(ANALYSIS_W - 2, Math.ceil((gateX + 0.08) * ANALYSIS_W));

  const baseY1 = Math.floor(0.62 * ANALYSIS_H);
  const baseY2 = Math.ceil((isVideoUpload ? 0.80 : 0.75) * ANALYSIS_H);
  const capY1 = Math.floor(0.25 * ANALYSIS_H);
  const capY2 = Math.ceil(0.32 * ANALYSIS_H);

  let axisWeightedX = 0;
  let axisTotalW = 0;
  let fgWeightedX = 0;
  let fgTotalW = 0;

  for (let x = xMin; x <= xMax; x++) {
    let axisColHits = 0;
    let fgColHits = 0;

    // Lower orange juice base centroid (y = 62%..75%)
    for (let y = baseY1; y <= baseY2; y++) {
      const idx = y * ANALYSIS_W + x;
      if (fgMask[idx] > 0) fgColHits++;
      const o = idx * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      if (!isBlueSpotlight(r, b) && r > 130 && g > 65 && r - b > 25) {
        axisColHits += 2;
      }
    }

    // Top gold cap centroid (y = 25%..32%)
    for (let y = capY1; y <= capY2; y++) {
      const idx = y * ANALYSIS_W + x;
      if (fgMask[idx] > 0) fgColHits++;
      const o = idx * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const isGoldCap = !isBlueSpotlight(r, b) && r > 120 && g > 85 && r - b > 20;
      if (isGoldCap) {
        axisColHits += 2;
      } else if (fgMask[idx] > 0) {
        axisColHits += 1;
      }
    }

    if (axisColHits > 1) {
      axisWeightedX += (x / ANALYSIS_W) * axisColHits;
      axisTotalW += axisColHits;
    }
    if (fgColHits > 2) {
      fgWeightedX += (x / ANALYSIS_W) * fgColHits;
      fgTotalW += fgColHits;
    }
  }

  const rawCenter =
    axisTotalW > 0
      ? axisWeightedX / axisTotalW
      : fgTotalW > 0
        ? fgWeightedX / fgTotalW
        : gateX;
  const bottleCenterX = Math.max(gateX - 0.06, Math.min(gateX + 0.06, rawCenter));
  const boxX = Math.max(
    0.02,
    Math.min(0.98 - BOTTLE_BOX_W, bottleCenterX - BOTTLE_BOX_W / 2),
  );

  return {
    x: Number(boxX.toFixed(4)),
    y: BOTTLE_BOX_Y,
    width: BOTTLE_BOX_W,
    height: BOTTLE_BOX_H,
  };
}

/**
 * Inspects strictly the 3 checks inside inner 65% width around bottleCenterX,
 * skipping the 1px vertical cyan laser center line, cyan/blue beam, and white glare (luma > 218):
 * 1. Upper & Mid-Body Juice Fill (y = 33%..58%)
 * 2. Front Label Vibrant Color (y = 48%..67%)
 * 3. Neck & Shoulder Glass Crack (y = 27%..47%)
 */
function inspectBottleDefects(
  data: Uint8ClampedArray,
  bbox: NormalizedBBox,
  isVideoUpload = false,
): BottleDefectSample {
  const bottleCenterX = bbox.x + bbox.width / 2;
  const innerHalfW = bbox.width * 0.65 * 0.5;
  const x1 = Math.max(2, Math.floor((bottleCenterX - innerHalfW) * ANALYSIS_W));
  const x2 = Math.min(ANALYSIS_W - 3, Math.ceil((bottleCenterX + innerHalfW) * ANALYSIS_W));
  const centerColPx = Math.round(bottleCenterX * ANALYSIS_W);

  const isSkipCenterLaserOrGlare = (xPx: number, r: number, b: number, luma: number): boolean => {
    if (xPx === centerColPx) return true;
    if (isBlueSpotlight(r, b)) return true;
    if (luma > 218) return true;
    return false;
  };

  // Check 1: Upper & Mid-Body Juice Fill (y = 33%..58%)
  const uy1 = Math.floor(0.33 * ANALYSIS_H);
  const uy2 = Math.ceil(0.58 * ANALYSIS_H);
  let upperCount = 0;
  let upperJuiceHits = 0;

  for (let y = uy1; y <= uy2; y++) {
    const row = y * ANALYSIS_W;
    for (let x = x1; x <= x2; x++) {
      const o = (row + x) * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (isSkipCenterLaserOrGlare(x, r, b, luma)) continue;

      upperCount++;
      if (r > 145 && g > 75 && r - b > 38) {
        upperJuiceHits++;
      }
    }
  }
  const upperJuiceRatio = upperCount > 0 ? upperJuiceHits / upperCount : 0;

  // Check 2: Front Label Vibrant Color (y = 48%..67%)
  const ly1 = Math.floor(0.48 * ANALYSIS_H);
  const ly2 = Math.ceil(0.67 * ANALYSIS_H);
  let labelCount = 0;
  let labelHits = 0;

  for (let y = ly1; y <= ly2; y++) {
    const row = y * ANALYSIS_W;
    for (let x = x1; x <= x2; x++) {
      const o = (row + x) * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (isSkipCenterLaserOrGlare(x, r, b, luma)) continue;

      labelCount++;
      const greenEmblem = g > r + 8 && g > b + 12;
      const warmFrontGraphics = r > 165 && r - b > 35;
      if (greenEmblem || warmFrontGraphics) {
        labelHits++;
      }
    }
  }
  const labelRatio = labelCount > 0 ? labelHits / labelCount : 0;

  // Check 3: Upper Orange Juice Shoulder Glass Crack (y = 36%..47%, inner 55% width, excludes neck/cap rim)
  const cy1 = Math.max(2, Math.floor((isVideoUpload ? 0.36 : 0.27) * ANALYSIS_H));
  const cy2 = Math.min(ANALYSIS_H - 3, Math.ceil(0.47 * ANALYSIS_H));
  const crackHalfW = bbox.width * (isVideoUpload ? 0.55 : 0.65) * 0.5;
  const cx1 = Math.max(2, Math.floor((bottleCenterX - crackHalfW) * ANALYSIS_W));
  const cx2 = Math.min(ANALYSIS_W - 3, Math.ceil((bottleCenterX + crackHalfW) * ANALYSIS_W));
  const crackContrastMin = isVideoUpload ? 14 : 22;
  const crackLumaMax = isVideoUpload ? 135 : 130;
  const crackGlareMax = isVideoUpload ? 210 : 218;
  let crackTotal = 0;
  let crackHits = 0;

  for (let y = cy1; y <= cy2; y++) {
    for (let x = cx1; x <= cx2; x++) {
      const o = (y * ANALYSIS_W + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (x === centerColPx || isBlueSpotlight(r, b) || lum > crackGlareMax) {
        continue;
      }

      let sumLum = 0;
      let sumR = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const rowOff = (y + dy) * ANALYSIS_W;
        for (let dx = -2; dx <= 2; dx++) {
          const po = (rowOff + (x + dx)) * 4;
          sumR += data[po];
          sumLum += 0.299 * data[po] + 0.587 * data[po + 1] + 0.114 * data[po + 2];
        }
      }
      const localMeanLuma = sumLum / 25;
      const localMeanR = sumR / 25;

      crackTotal++;
      if (
        (!isVideoUpload || localMeanR > 135) &&
        localMeanLuma - lum > crackContrastMin &&
        lum < crackLumaMax
      ) {
        crackHits++;
      }
    }
  }
  const crackEdgeDensity = crackTotal > 0 ? crackHits / crackTotal : 0;

  return { upperJuiceRatio, labelRatio, crackEdgeDensity };
}

function classifyDefectSamples(
  samples: BottleDefectSample[],
  sensitivity: SensorSensitivity,
  isVideoUpload = false,
): {
  verdict: 'GOOD' | 'DEFECT';
  reason: string;
  details: string;
} {
  const highPrecision = sensitivity === 'high_precision';
  const count = Math.max(1, samples.length);

  const avgJuice = samples.reduce((s, x) => s + x.upperJuiceRatio, 0) / count;
  const avgLabel = samples.reduce((s, x) => s + x.labelRatio, 0) / count;
  const maxCrackSample = samples.reduce((m, x) => Math.max(m, x.crackEdgeDensity), 0);

  const minJuice = highPrecision ? 0.34 : 0.32;
  const minLabel = highPrecision ? 0.20 : 0.18;
  const maxCrack = isVideoUpload
    ? highPrecision
      ? 0.028
      : 0.032
    : highPrecision
      ? 0.014
      : 0.016;

  if (avgJuice < minJuice) {
    return {
      verdict: 'DEFECT',
      reason: 'DEFECT · Underfilled Bottle',
      details: `Upper-mid juice ${(avgJuice * 100).toFixed(0)}% (< ${(minJuice * 100).toFixed(0)}%), front label ${(avgLabel * 100).toFixed(0)}%`,
    };
  }
  if (avgLabel < minLabel) {
    return {
      verdict: 'DEFECT',
      reason: 'DEFECT · Missing Front Label',
      details: `Front label vibrant color ${(avgLabel * 100).toFixed(0)}% (< ${(minLabel * 100).toFixed(0)}%), upper juice ${(avgJuice * 100).toFixed(0)}%`,
    };
  }
  if (maxCrackSample >= maxCrack) {
    return {
      verdict: 'DEFECT',
      reason: 'DEFECT · Cracked Glass',
      details: `Neck/shoulder dark fracture ratio ${(maxCrackSample * 100).toFixed(1)}% (≥ ${(maxCrack * 100).toFixed(1)}%)`,
    };
  }

  return {
    verdict: 'GOOD',
    reason: 'PASS · GOOD',
    details: `Upper fill ${(avgJuice * 100).toFixed(0)}%, label ${(avgLabel * 100).toFixed(0)}%, cracks ${(maxCrackSample * 100).toFixed(1)}%`,
  };
}

export function DefectHunterPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const [sourceMode, setSourceMode] = useState<InputSourceMode>('video_upload');

  // Video upload state
  const [videoFile, setVideoFile] = useState<{
    name: string;
    sizeBytes: number;
    url: string;
  } | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  // Live camera state
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Shared controls & telemetry
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [sensitivity, setSensitivity] = useState<SensorSensitivity>('standard');
  const [viewportFlash, setViewportFlash] = useState<'none' | 'defect'>('none');

  const [totalBottles, setTotalBottles] = useState(0);
  const [goodProducts, setGoodProducts] = useState(0);
  const [defectProducts, setDefectProducts] = useState(0);
  const [eventLog, setEventLog] = useState<ConveyorEventEntry[]>([]);

  // Mutable 60fps Upper-Body Gate Refs
  const sourceModeRef = useRef<InputSourceMode>(sourceMode);
  const isSoundEnabledRef = useRef(isSoundEnabled);
  const sensitivityRef = useRef<SensorSensitivity>(sensitivity);
  sourceModeRef.current = sourceMode;
  isSoundEnabledRef.current = isSoundEnabled;
  sensitivityRef.current = sensitivity;

  const calibCountRef = useRef(0);
  const gateXRef = useRef(0.50);
  const spotAccumRef = useRef<Float32Array>(new Float32Array(ANALYSIS_W));
  const prevLumaRef = useRef<Uint8Array | null>(null);

  const bgRRef = useRef<Float32Array>(new Float32Array(TOTAL_PIXELS));
  const bgGRef = useRef<Float32Array>(new Float32Array(TOTAL_PIXELS));
  const bgBRef = useRef<Float32Array>(new Float32Array(TOTAL_PIXELS));

  const gateStateRef = useRef<GateState>('EMPTY');
  const entryStreakRef = useRef(0);
  const exitStreakRef = useRef(0);
  const lockedBottleRef = useRef<LockedBottleState | null>(null);
  const lastCountedMsRef = useRef(0);

  const totalCountRef = useRef(0);
  const goodCountRef = useRef(0);
  const defectCountRef = useRef(0);
  const flashTimerRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const runIdRef = useRef<string>(`dh_${Date.now().toString(36)}`);

  const resetGateOnly = useCallback(() => {
    gateStateRef.current = 'EMPTY';
    entryStreakRef.current = 0;
    exitStreakRef.current = 0;
    lockedBottleRef.current = null;
    setViewportFlash('none');
  }, []);

  const resetAllCalibrationAndCounters = useCallback(() => {
    resetGateOnly();
    calibCountRef.current = 0;
    gateXRef.current = 0.50;
    spotAccumRef.current.fill(0);
    prevLumaRef.current = null;
    bgRRef.current.fill(0);
    bgGRef.current.fill(0);
    bgBRef.current.fill(0);
    lastCountedMsRef.current = 0;

    totalCountRef.current = 0;
    goodCountRef.current = 0;
    defectCountRef.current = 0;
    setTotalBottles(0);
    setGoodProducts(0);
    setDefectProducts(0);
    setEventLog([]);
    runIdRef.current = `dh_${Date.now().toString(36)}`;

    const ov = overlayCanvasRef.current;
    if (ov) {
      const ctx = ov.getContext('2d');
      ctx?.clearRect(0, 0, ov.width, ov.height);
    }
  }, [resetGateOnly]);

  const stopCameraFeed = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    const v = videoRef.current;
    if (v && v.srcObject) {
      v.srcObject = null;
    }
    setCameraActive(false);
    setIsPlaying(false);
  }, []);

  const refreshCameraList = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = list.filter((d) => d.kind === 'videoinput');
      setCameras(videoDevices);
      if (!selectedCameraId && videoDevices[0]?.deviceId) {
        setSelectedCameraId(videoDevices[0].deviceId);
      }
    } catch {
      // Ignore enumerate failure prior to permission grant
    }
  }, [selectedCameraId]);

  useEffect(() => {
    void refreshCameraList();
    return () => {
      stopCameraFeed();
      if (videoFile?.url) URL.revokeObjectURL(videoFile.url);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    };
  }, [refreshCameraList, stopCameraFeed, videoFile?.url]);

  const triggerDefectViewportFlash = useCallback(() => {
    setViewportFlash('defect');
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setViewportFlash('none');
    }, 650);
  }, []);

  const processUpperBodyGateFrame = useCallback(() => {
    const video = videoRef.current;
    const ovCanvas = overlayCanvasRef.current;
    const anCanvas = analysisCanvasRef.current;
    if (!video || !ovCanvas || !anCanvas || video.readyState < 2) return;

    const ovCtx = ovCanvas.getContext('2d');
    const anCtx = anCanvas.getContext('2d', { willReadFrequently: true });
    if (!ovCtx || !anCtx) return;

    // 1. Sample 320x180 offscreen canvas frame
    anCtx.drawImage(video, 0, 0, ANALYSIS_W, ANALYSIS_H);
    const frameData = anCtx.getImageData(0, 0, ANALYSIS_W, ANALYSIS_H).data;

    // 2. Sync HiDPI overlay canvas & compute contained video box
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const dispW = Math.max(1, ovCanvas.clientWidth);
    const dispH = Math.max(1, ovCanvas.clientHeight);
    if (
      ovCanvas.width !== Math.round(dispW * dpr) ||
      ovCanvas.height !== Math.round(dispH * dpr)
    ) {
      ovCanvas.width = Math.round(dispW * dpr);
      ovCanvas.height = Math.round(dispH * dpr);
    }
    ovCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ovCtx.clearRect(0, 0, dispW, dispH);

    const natW = Math.max(1, video.videoWidth || 1280);
    const natH = Math.max(1, video.videoHeight || 720);
    const fitScale = Math.min(dispW / natW, dispH / natH);
    const drawW = natW * fitScale;
    const drawH = natH * fitScale;
    const drawX = (dispW - drawW) / 2;
    const drawY = (dispH - drawH) / 2;

    // Current grayscale luminance buffer for temporal frame-to-frame motion
    const currLuma = new Uint8Array(TOTAL_PIXELS);
    for (let i = 0; i < TOTAL_PIXELS; i++) {
      const o = i * 4;
      currLuma[i] = Math.round(
        0.299 * frameData[o] + 0.587 * frameData[o + 1] + 0.114 * frameData[o + 2],
      );
    }
    const prevLuma = prevLumaRef.current;

    const bgR = bgRRef.current;
    const bgG = bgGRef.current;
    const bgB = bgBRef.current;

    // 3. Auto-detect spotlight/laser gate column (x = 38%..62%) during opening frames
    if (calibCountRef.current < CALIB_BG_FRAMES * 2) {
      const sx1 = Math.floor(0.38 * ANALYSIS_W);
      const sx2 = Math.ceil(0.62 * ANALYSIS_W);
      const sy1 = Math.floor(0.24 * ANALYSIS_H);
      const sy2 = Math.ceil(0.66 * ANALYSIS_H);

      let meanLum = 0;
      let lumN = 0;
      for (let y = sy1; y <= sy2; y += 2) {
        for (let x = sx1; x <= sx2; x += 2) {
          meanLum += currLuma[y * ANALYSIS_W + x];
          lumN++;
        }
      }
      meanLum /= Math.max(1, lumN);

      const spotAccum = spotAccumRef.current;
      for (let x = sx1; x <= sx2; x++) {
        let hits = 0;
        for (let y = sy1; y <= sy2; y++) {
          const idx = y * ANALYSIS_W + x;
          const o = idx * 4;
          const r = frameData[o];
          const b = frameData[o + 2];
          if ((b > r + 24 && currLuma[idx] > 95) || currLuma[idx] > meanLum + 38) {
            hits++;
          }
        }
        spotAccum[x] = spotAccum[x] * 0.9 + hits / Math.max(1, sy2 - sy1 + 1);
      }

      let bestX = Math.round(0.50 * ANALYSIS_W);
      let bestVal = 0;
      let avgSpot = 0;
      for (let x = sx1; x <= sx2; x++) {
        const val = (spotAccum[x - 1] + spotAccum[x] + spotAccum[x + 1]) / 3;
        avgSpot += val;
        if (val > bestVal) {
          bestVal = val;
          bestX = x;
        }
      }
      avgSpot /= Math.max(1, sx2 - sx1 + 1);
      gateXRef.current =
        bestVal > Math.max(0.22, avgSpot * 1.45)
          ? Number((bestX / ANALYSIS_W).toFixed(3))
          : 0.50;
    }

    // Seed background wall RGB model over first 10 frames
    if (calibCountRef.current < CALIB_BG_FRAMES) {
      const n = calibCountRef.current;
      for (let i = 0; i < TOTAL_PIXELS; i++) {
        const o = i * 4;
        bgR[i] = (bgR[i] * n + frameData[o]) / (n + 1);
        bgG[i] = (bgG[i] * n + frameData[o + 1]) / (n + 1);
        bgB[i] = (bgB[i] * n + frameData[o + 2]) / (n + 1);
      }
      calibCountRef.current = n + 1;
      prevLumaRef.current = currLuma;

      const gx = drawX + gateXRef.current * drawW;
      ovCtx.save();
      ovCtx.strokeStyle = 'rgba(16, 185, 129, 0.75)';
      ovCtx.lineWidth = 2;
      ovCtx.beginPath();
      ovCtx.moveTo(gx, drawY + BOTTLE_BOX_Y * drawH);
      ovCtx.lineTo(gx, drawY + (BOTTLE_BOX_Y + BOTTLE_BOX_H) * drawH);
      ovCtx.stroke();

      ovCtx.fillStyle = 'rgba(9, 12, 18, 0.84)';
      ovCtx.fillRect(drawX + 12, drawY + 12, 240, 24);
      ovCtx.strokeStyle = '#E5B84B';
      ovCtx.strokeRect(drawX + 12, drawY + 12, 240, 24);
      ovCtx.fillStyle = '#E5B84B';
      ovCtx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
      ovCtx.fillText(
        `CALIBRATING UPPER GATE · ${calibCountRef.current}/${CALIB_BG_FRAMES}`,
        drawX + 20,
        drawY + 28,
      );
      ovCtx.restore();
      return;
    }
    calibCountRef.current++;

    // 4. Motion-Masked Upper-Body Gate Occupancy (STRICTLY y = 30%..62%, excluding stationary bottom rails!)
    const gateX = gateXRef.current;
    const fgMask = new Uint8Array(TOTAL_PIXELS);
    const diffThresh = sensitivityRef.current === 'high_precision' ? 32 : 38;

    const roiX1 = Math.max(2, Math.floor((gateX - 0.08) * ANALYSIS_W));
    const roiX2 = Math.min(ANALYSIS_W - 2, Math.ceil((gateX + 0.08) * ANALYSIS_W));
    const occY1 = Math.floor(GATE_OCC_Y1 * ANALYSIS_H);
    const occY2 = Math.ceil(GATE_OCC_Y2 * ANALYSIS_H);

    const stripX1 = Math.max(roiX1, Math.floor((gateX - GATE_HALF_STRIP_W) * ANALYSIS_W));
    const stripX2 = Math.min(roiX2, Math.ceil((gateX + GATE_HALF_STRIP_W) * ANALYSIS_W));

    let stripTotal = 0;
    let stripActive = 0;

    for (let y = occY1; y <= occY2; y++) {
      const row = y * ANALYSIS_W;
      for (let x = roiX1; x <= roiX2; x++) {
        const idx = row + x;
        const o = idx * 4;
        const r = frameData[o];
        const g = frameData[o + 1];
        const b = frameData[o + 2];

        const bgDiff =
          Math.abs(r - bgR[idx]) +
          Math.abs(g - bgG[idx]) +
          Math.abs(b - bgB[idx]);

        const tempMotion = prevLuma ? Math.abs(currLuma[idx] - prevLuma[idx]) : 0;

        const oL = (row + (x - 2)) * 4;
        const edgeGrad = Math.abs(currLuma[idx] - currLuma[row + (x - 2)]);
        const warmOrange = r > 130 && g > 65 && r - b > 25;
        const labelBright =
          (g > r * 0.85 && g > b * 0.94 && g > 70) ||
          (currLuma[idx] > 180 && Math.max(r, g, b) - Math.min(r, g, b) < 65);
        const notBlueSpotlight = !isBlueSpotlight(r, b);
        const leftNotBlue = !isBlueSpotlight(frameData[oL], frameData[oL + 2]);

        const isBottleSignal =
          bgDiff > diffThresh ||
          (tempMotion > 18 && bgDiff > 18) ||
          (notBlueSpotlight &&
            (warmOrange ||
              (bgDiff > 18 && labelBright) ||
              (leftNotBlue && edgeGrad > 24 && bgDiff > 14)));

        if (isBottleSignal) {
          fgMask[idx] = 255;
        }

        if (x >= stripX1 && x <= stripX2) {
          stripTotal++;
          if (isBottleSignal) stripActive++;
        }
      }
    }

    prevLumaRef.current = currLuma;

    const bottleGateOccupancy = stripTotal > 0 ? stripActive / stripTotal : 0;

    // Continuously refresh rolling wall background model inside EMPTY gaps (<= 16%)
    if (gateStateRef.current === 'EMPTY' && bottleGateOccupancy <= 0.16) {
      const alpha = 0.05;
      const keep = 1 - alpha;
      for (let y = occY1 - 12; y <= occY2 + 12; y++) {
        if (y < 0 || y >= ANALYSIS_H) continue;
        const row = y * ANALYSIS_W;
        for (let x = roiX1; x <= roiX2; x++) {
          const idx = row + x;
          const o = idx * 4;
          bgR[idx] = bgR[idx] * keep + frameData[o] * alpha;
          bgG[idx] = bgG[idx] * keep + frameData[o + 1] * alpha;
          bgB[idx] = bgB[idx] * keep + frameData[o + 2] * alpha;
        }
      }
    }

    // 5. Strict 1-Count-Per-Bottle State Machine (EMPTY <-> BOTTLE_IN_BEAM)
    const nowPerf = performance.now();
    const isVideoUpload = sourceModeRef.current === 'video_upload';
    const enterReq = sensitivityRef.current === 'high_precision' ? 0.30 : 0.34;
    const tightBBox = locateBottleBoxAtGate(frameData, fgMask, gateX, isVideoUpload);

    if (gateStateRef.current === 'EMPTY') {
      if (bottleGateOccupancy >= enterReq) {
        entryStreakRef.current += 1;
        if (entryStreakRef.current >= ENTRY_FRAMES_REQUIRED) {
          gateStateRef.current = 'BOTTLE_IN_BEAM';
          exitStreakRef.current = 0;
          lockedBottleRef.current = {
            evaluated: false,
            evalFrames: 0,
            countedAtMs: 0,
            bottleNumber: null,
            verdict: 'SCANNING',
            badgeLabel: 'ALIGNING...',
            reason: '',
            details: '',
            bbox: tightBBox,
            samples: [],
          };
        }
      } else {
        entryStreakRef.current = 0;
      }
    } else if (lockedBottleRef.current) {
      const bottle = lockedBottleRef.current;
      bottle.bbox = tightBBox;

      if (!bottle.evaluated) {
        bottle.evalFrames += 1;
        bottle.samples.push(inspectBottleDefects(frameData, bottle.bbox, isVideoUpload));

        // Wait 2 frames for bottle center alignment, then classify ONCE
        if (bottle.evalFrames >= ALIGN_WAIT_FRAMES) {
          bottle.evaluated = true;
          bottle.countedAtMs = nowPerf;
          lastCountedMsRef.current = nowPerf;

          totalCountRef.current += 1;
          const bottleNo = totalCountRef.current;
          bottle.bottleNumber = bottleNo;
          setTotalBottles(bottleNo);

          const res = classifyDefectSamples(
            bottle.samples,
            sensitivityRef.current,
            isVideoUpload,
          );
          bottle.verdict = res.verdict;
          bottle.reason = res.reason;
          bottle.details = res.details;

          const ts =
            sourceModeRef.current === 'video_upload'
              ? Number((video.currentTime || 0).toFixed(2))
              : null;
          const dispTime =
            ts !== null ? formatTimeSec(ts) : new Date().toLocaleTimeString();

          if (res.verdict === 'DEFECT') {
            bottle.badgeLabel = res.reason;
            defectCountRef.current += 1;
            setDefectProducts(defectCountRef.current);
            triggerDefectViewportFlash();
            playDefectAlarm(isSoundEnabledRef.current);

            setEventLog((prev) => [
              {
                id: `evt_${bottleNo}_${Date.now().toString(36)}`,
                bottleNumber: bottleNo,
                verdict: 'DEFECT',
                sourceMode: sourceModeRef.current,
                timestampSec: ts,
                displayTime: dispTime,
                reason: res.reason,
                details: res.details,
              },
              ...prev,
            ]);
          } else {
            bottle.badgeLabel = 'PASS · GOOD';
            goodCountRef.current += 1;
            setGoodProducts(goodCountRef.current);

            setEventLog((prev) => [
              {
                id: `evt_${bottleNo}_${Date.now().toString(36)}`,
                bottleNumber: bottleNo,
                verdict: 'GOOD',
                sourceMode: sourceModeRef.current,
                timestampSec: ts,
                displayTime: dispTime,
                reason: res.reason,
                details: res.details,
              },
              ...prev,
            ]);
          }
        }
      } else if (
        bottle.verdict === 'GOOD' &&
        (isVideoUpload
          ? bottleGateOccupancy >= 0.18 &&
            Math.abs(bottle.bbox.x + bottle.bbox.width / 2 - gateX) <= 0.055
          : bottleGateOccupancy >= 0.30)
      ) {
        const liveSample = inspectBottleDefects(frameData, bottle.bbox, isVideoUpload);
        bottle.samples.push(liveSample);
        const liveRes = classifyDefectSamples(
          [liveSample],
          sensitivityRef.current,
          isVideoUpload,
        );
        if (liveRes.verdict === 'DEFECT') {
          bottle.verdict = 'DEFECT';
          bottle.reason = liveRes.reason;
          bottle.details = liveRes.details;
          bottle.badgeLabel = liveRes.reason;

          goodCountRef.current = Math.max(0, goodCountRef.current - 1);
          setGoodProducts(goodCountRef.current);
          defectCountRef.current += 1;
          setDefectProducts(defectCountRef.current);

          triggerDefectViewportFlash();
          playDefectAlarm(isSoundEnabledRef.current);

          const upgradedBottleNo = bottle.bottleNumber;
          setEventLog((prev) =>
            prev.map((row) =>
              row.bottleNumber === upgradedBottleNo
                ? {
                    ...row,
                    verdict: 'DEFECT',
                    reason: liveRes.reason,
                    details: liveRes.details,
                  }
                : row,
            ),
          );
        }
      }

      // Release once bottleGateOccupancy <= 16% for 4 consecutive frames & >= 450ms refractory guard
      if (bottleGateOccupancy <= 0.16) {
        exitStreakRef.current += 1;
      } else {
        exitStreakRef.current = 0;
      }

      const elapsedMs = bottle.evaluated ? nowPerf - lastCountedMsRef.current : 0;
      if (
        bottle.evaluated &&
        exitStreakRef.current >= EXIT_FRAMES_REQUIRED &&
        elapsedMs >= MIN_REFRACTORY_MS
      ) {
        gateStateRef.current = 'EMPTY';
        entryStreakRef.current = 0;
        exitStreakRef.current = 0;
        lockedBottleRef.current = null;
        setViewportFlash('none');
      }
    }

    // 6. Render Laser Gate Line & Single Bottle Bounding Box
    const activeBottle =
      gateStateRef.current === 'BOTTLE_IN_BEAM' ? lockedBottleRef.current : null;
    const isDefect = activeBottle?.verdict === 'DEFECT';

    const gatePxX = drawX + gateX * drawW;
    const stripPxX = drawX + (gateX - GATE_HALF_STRIP_W) * drawW;
    const stripPxW = GATE_HALF_STRIP_W * 2 * drawW;
    const occPxY = drawY + GATE_OCC_Y1 * drawH;
    const occPxH = (GATE_OCC_Y2 - GATE_OCC_Y1) * drawH;
    const fullY1 = drawY + BOTTLE_BOX_Y * drawH;
    const fullY2 = drawY + (BOTTLE_BOX_Y + BOTTLE_BOX_H) * drawH;

    ovCtx.save();

    // Subtle upper-body gate strip (y = 30%..62%, clearly above stationary conveyor rails)
    ovCtx.strokeStyle = isDefect
      ? 'rgba(239, 68, 68, 0.8)'
      : 'rgba(16, 185, 129, 0.45)';
    ovCtx.setLineDash([4, 4]);
    ovCtx.lineWidth = 1.25;
    ovCtx.strokeRect(stripPxX, occPxY, stripPxW, occPxH);
    ovCtx.setLineDash([]);

    // Vertical laser beam at gateX: Emerald Green by default, Crimson Red ONLY during active DEFECT
    const laserColor = isDefect ? '#EF4444' : '#10B981';
    ovCtx.strokeStyle = laserColor;
    ovCtx.lineWidth = isDefect ? 3.5 : 2;
    ovCtx.shadowColor = isDefect
      ? 'rgba(239, 68, 68, 0.92)'
      : 'rgba(16, 185, 129, 0.78)';
    ovCtx.shadowBlur = isDefect ? 18 : 8;
    ovCtx.beginPath();
    ovCtx.moveTo(gatePxX, fullY1 - 6);
    ovCtx.lineTo(gatePxX, fullY2 + 6);
    ovCtx.stroke();
    ovCtx.shadowBlur = 0;

    if (activeBottle) {
      const boxColor = isDefect ? '#EF4444' : '#10B981';
      const bx = drawX + activeBottle.bbox.x * drawW;
      const by = drawY + activeBottle.bbox.y * drawH;
      const bw = activeBottle.bbox.width * drawW;
      const bh = activeBottle.bbox.height * drawH;

      ovCtx.strokeStyle = boxColor;
      ovCtx.lineWidth = isDefect ? 3.5 : 3;
      if (isDefect) {
        ovCtx.shadowColor = 'rgba(239, 68, 68, 0.95)';
        ovCtx.shadowBlur = 28;
      }
      ovCtx.strokeRect(bx, by, bw, bh);
      ovCtx.shadowBlur = 0;

      ovCtx.fillStyle = isDefect
        ? 'rgba(239, 68, 68, 0.16)'
        : 'rgba(16, 185, 129, 0.14)';
      ovCtx.fillRect(bx, by, bw, bh);

      ovCtx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
      const labelText = activeBottle.badgeLabel;
      const textWidth = ovCtx.measureText(labelText).width;
      const pillW = Math.min(drawW - 16, textWidth + 16);
      const pillH = 22;
      const pillX = Math.max(
        drawX + 6,
        Math.min(drawX + drawW - pillW - 6, bx + (bw - pillW) / 2),
      );
      const pillY = by > drawY + 28 ? by - pillH - 5 : by + 4;

      ovCtx.fillStyle = boxColor;
      ovCtx.beginPath();
      ovCtx.roundRect(pillX, pillY, pillW, pillH, 999);
      ovCtx.fill();

      ovCtx.fillStyle = '#FFFFFF';
      ovCtx.fillText(labelText, pillX + 8, pillY + 14.5);
    }

    // Compact live telemetry badge
    const hudText = `GATE x=${Math.round(gateX * 100)}% · y=30–62% · ${
      gateStateRef.current
    } · OCC ${Math.round(bottleGateOccupancy * 100)}%`;
    ovCtx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
    const hudW = Math.min(drawW - 24, ovCtx.measureText(hudText).width + 18);
    ovCtx.fillStyle = 'rgba(9, 12, 18, 0.84)';
    ovCtx.fillRect(drawX + 12, drawY + 12, hudW, 24);
    ovCtx.strokeStyle = isDefect ? '#EF4444' : '#10B981';
    ovCtx.lineWidth = 1;
    ovCtx.strokeRect(drawX + 12, drawY + 12, hudW, 24);
    ovCtx.fillStyle = isDefect ? '#FCA5A5' : '#34D399';
    ovCtx.fillText(hudText, drawX + 21, drawY + 28);

    ovCtx.restore();
  }, [triggerDefectViewportFlash]);

  const feedActive =
    sourceMode === 'live_camera' ? cameraActive : Boolean(isPlaying && videoFile);

  useEffect(() => {
    let active = true;
    const tick = () => {
      if (!active) return;
      const v = videoRef.current;
      const livePlay =
        sourceModeRef.current === 'live_camera'
          ? Boolean(cameraStreamRef.current)
          : Boolean(v && !v.paused && !v.ended);
      if (livePlay) {
        processUpperBodyGateFrame();
        rafIdRef.current = requestAnimationFrame(tick);
      } else {
        rafIdRef.current = null;
      }
    };

    if (feedActive) {
      rafIdRef.current = requestAnimationFrame(tick);
    }

    return () => {
      active = false;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [feedActive, processUpperBodyGateFrame]);

  // Persist Defect Hunter telemetry runs to /api/inspections (with localStorage fallback)
  useEffect(() => {
    if (totalBottles <= 0) return;
    const timer = window.setTimeout(() => {
      const yieldPct =
        totalBottles > 0 ? Number(((goodProducts / totalBottles) * 100).toFixed(1)) : 100;
      void api.saveConveyorInspection({
        runId: runIdRef.current,
        sourceMode,
        videoName:
          videoFile?.name ||
          (sourceMode === 'live_camera' ? 'Live Industrial Camera' : 'Conveyor Run'),
        totalBottles,
        goodProducts,
        defectProducts,
        passYieldPct: yieldPct,
        eventLog,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [totalBottles, goodProducts, defectProducts, eventLog, sourceMode, videoFile?.name]);

  const handleSwitchMode = (nextMode: InputSourceMode) => {
    if (nextMode === sourceMode) return;
    if (sourceMode === 'live_camera') {
      stopCameraFeed();
    } else if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    setCameraError(null);
    setVideoError(null);
    resetAllCalibrationAndCounters();
    setSourceMode(nextMode);
  };

  const loadVideoFile = (file: File) => {
    const isVideo =
      file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg|avi|mkv)$/i.test(file.name);
    if (!isVideo) {
      setVideoError('Unsupported video format. Please upload an MP4, WebM, MOV, or OGG video.');
      return;
    }
    stopCameraFeed();
    if (videoFile?.url) URL.revokeObjectURL(videoFile.url);
    const url = URL.createObjectURL(file);
    setVideoError(null);
    setVideoFile({
      name: file.name,
      sizeBytes: file.size,
      url,
    });
    setDuration(0);
    setCurrentTime(0);
    setIsPlaying(false);
    resetAllCalibrationAndCounters();
  };

  const handleUploadClick = () => {
    void ensureDefectAudioReady();
    fileInputRef.current?.click();
  };

  const handleTogglePlayPause = async () => {
    await ensureDefectAudioReady();
    const v = videoRef.current;
    if (!v || !videoFile) return;
    if (v.paused || v.ended) {
      if (v.ended) {
        v.currentTime = 0;
        setCurrentTime(0);
        resetAllCalibrationAndCounters();
      }
      await v.play().catch((err) => {
        setVideoError(err?.message || 'Unable to start video playback.');
      });
    } else {
      v.pause();
    }
  };

  const handleRestartVideo = async () => {
    await ensureDefectAudioReady();
    const v = videoRef.current;
    if (!v || !videoFile) return;
    v.pause();
    v.currentTime = 0;
    setCurrentTime(0);
    setIsPlaying(false);
    resetAllCalibrationAndCounters();
  };

  const seekVideoTo = (targetSec: number, resetOnZero = false) => {
    if (sourceMode !== 'video_upload') return;
    const v = videoRef.current;
    if (!v || !videoFile) return;
    const clamped = Math.max(0, Math.min(duration || v.duration || 0, targetSec));
    v.currentTime = clamped;
    setCurrentTime(clamped);
    if (resetOnZero && clamped <= 0.05) {
      resetAllCalibrationAndCounters();
    } else {
      resetGateOnly();
    }
  };

  const startLiveCamera = async (overrideDeviceId?: string) => {
    await ensureDefectAudioReady();
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera access is unsupported in this browser context. Switch to Uploaded Video Sensor to inspect recorded conveyor footage.',
      );
      return;
    }

    stopCameraFeed();
    setCameraStarting(true);
    setCameraError(null);
    resetAllCalibrationAndCounters();

    const targetId = overrideDeviceId ?? selectedCameraId;
    try {
      const constraints: MediaStreamConstraints = {
        video: targetId
          ? { deviceId: { exact: targetId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      cameraStreamRef.current = stream;

      const v = videoRef.current;
      if (v) {
        v.srcObject = stream;
        await v.play().catch(() => {});
      }
      setCameraActive(true);
      setIsPlaying(true);
      await refreshCameraList();
    } catch (err: any) {
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Camera permission denied. Allow camera access in browser site settings or switch to Uploaded Video Sensor.',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError(
          'No webcam or USB industrial camera detected. Connect a camera or switch to Uploaded Video Sensor.',
        );
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setCameraError(
          'Camera is currently busy in another application. Close other camera apps and retry.',
        );
      } else {
        setCameraError(err?.message || 'Unable to start live industrial camera.');
      }
      stopCameraFeed();
    } finally {
      setCameraStarting(false);
    }
  };

  const handleCycleCamera = async () => {
    await refreshCameraList();
    if (cameras.length < 2) {
      if (cameraActive) await startLiveCamera();
      return;
    }
    const idx = cameras.findIndex((c) => c.deviceId === selectedCameraId);
    const nextCam = cameras[(idx + 1) % cameras.length];
    if (nextCam?.deviceId) {
      setSelectedCameraId(nextCam.deviceId);
      await startLiveCamera(nextCam.deviceId);
    }
  };

  const handleToggleSound = async () => {
    await ensureDefectAudioReady();
    setIsSoundEnabled((prev) => !prev);
  };

  const handleTestBeep = async () => {
    await ensureDefectAudioReady();
    playDefectAlarm(true);
  };

  const passYieldPct =
    totalBottles > 0 ? ((goodProducts / totalBottles) * 100).toFixed(1) : '100.0';
  const defectRatePct =
    totalBottles > 0 ? ((defectProducts / totalBottles) * 100).toFixed(1) : '0.0';

  const stageBorderStyle: React.CSSProperties =
    viewportFlash === 'defect'
      ? {
          borderColor: '#EF4444',
          boxShadow: '0 0 32px rgba(239, 68, 68, 0.72)',
        }
      : {};

  const hasActiveMedia =
    sourceMode === 'live_camera' ? cameraActive : Boolean(videoFile);

  return (
    <div className="min-h-[calc(100vh-8rem)] flex flex-col gap-5">
      {/* 1. Header & Dual-Mode Switcher */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent-gold)]">
            <Cpu className="w-3.5 h-3.5" />
            <span>Defect Hunter · Optical Conveyor Gate &amp; Bottle Defect Scanner</span>
          </div>
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            Upper-Body Motion Gate &amp; Crack / Fill / Label Inspector
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Monitors `y = 30%–62%` strictly above stationary metal conveyor rails so every passing bottle counts cleanly and triggers crimson + alarm on underfill, missing labels, or diagonal glass cracks.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Defect Hunter input source mode"
          className="flex items-center gap-1 p-1 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] shrink-0 self-start lg:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === 'video_upload'}
            onClick={() => handleSwitchMode('video_upload')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              sourceMode === 'video_upload'
                ? 'bg-[#E5B84B] text-[#090C12] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Uploaded Video Sensor</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === 'live_camera'}
            onClick={() => handleSwitchMode('live_camera')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              sourceMode === 'live_camera'
                ? 'bg-[#E5B84B] text-[#090C12] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Live Industrial Camera</span>
          </button>
        </div>
      </section>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) loadVideoFile(file);
          e.target.value = '';
        }}
      />

      {/* 2. Single Full-Width Optical Viewport */}
      <section
        style={stageBorderStyle}
        className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden transition-all duration-150"
      >
        <div className="px-4 py-3 border-b border-[var(--border-color)] bg-[var(--bg-surface-elevated)] flex flex-wrap items-center justify-between gap-3">
          {sourceMode === 'video_upload' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleUploadClick}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Video</span>
              </button>

              <button
                type="button"
                disabled={!videoFile}
                onClick={() => void handleTogglePlayPause()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-[#10B981]" />
                    <span>Play</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!videoFile}
                onClick={() => void handleRestartVideo()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restart Run</span>
              </button>

              <button
                type="button"
                onClick={resetAllCalibrationAndCounters}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reset Counters</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  disabled={cameraStarting}
                  onClick={() => void startLiveCamera()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-55 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{cameraStarting ? 'Starting Camera...' : 'Start Camera'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCameraFeed}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#EF4444] text-white hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  <span>Stop Camera</span>
                </button>
              )}

              <button
                type="button"
                disabled={cameraStarting}
                onClick={() => void handleCycleCamera()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                <span>Switch Camera</span>
              </button>

              {cameras.length > 0 && (
                <select
                  aria-label="Select camera device"
                  value={selectedCameraId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedCameraId(nextId);
                    if (cameraActive) void startLiveCamera(nextId);
                  }}
                  className="px-2.5 py-2 rounded-lg text-xs bg-[var(--bg-surface)] border border-[var(--border-color)] text-[var(--text-primary)] max-w-[180px]"
                >
                  {cameras.map((cam, idx) => (
                    <option key={cam.deviceId || idx} value={cam.deviceId}>
                      {cam.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={resetAllCalibrationAndCounters}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Shift Counters</span>
              </button>
            </div>
          )}

          {/* Sensitivity & Audio Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)]">
              <Gauge className="w-3.5 h-3.5 text-[var(--accent-gold)] ml-1.5" />
              <button
                type="button"
                onClick={() => setSensitivity('standard')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  sensitivity === 'standard'
                    ? 'bg-[#E5B84B] text-[#090C12]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Standard
              </button>
              <button
                type="button"
                onClick={() => setSensitivity('high_precision')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  sensitivity === 'high_precision'
                    ? 'bg-[#E5B84B] text-[#090C12]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                High Precision
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleToggleSound()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                isSoundEnabled
                  ? 'border-[#10B981]/50 bg-[#10B981]/15 text-[#059669] dark:text-[#34D399]'
                  : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              {isSoundEnabled ? (
                <Bell className="w-3.5 h-3.5" />
              ) : (
                <BellOff className="w-3.5 h-3.5" />
              )}
              <span>Alert Sound: {isSoundEnabled ? 'ON' : 'MUTE'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleTestBeep()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-[var(--accent-gold)]/50 bg-[#E5B84B]/10 text-[var(--accent-gold)] hover:bg-[#E5B84B]/20 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Test Beep</span>
            </button>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            if (sourceMode !== 'video_upload') return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            if (sourceMode !== 'video_upload') return;
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) {
              void ensureDefectAudioReady();
              loadVideoFile(file);
            }
          }}
          className="relative w-full aspect-video max-h-[540px] bg-[#090C12] flex items-center justify-center overflow-hidden"
        >
          <video
            ref={videoRef}
            src={sourceMode === 'video_upload' ? videoFile?.url : undefined}
            autoPlay={sourceMode === 'live_camera'}
            playsInline
            muted
            crossOrigin="anonymous"
            preload="auto"
            onLoadedMetadata={(e) => {
              if (sourceMode === 'video_upload') {
                setDuration(e.currentTarget.duration || 0);
              }
            }}
            onTimeUpdate={(e) => {
              if (sourceMode === 'video_upload') {
                setCurrentTime(e.currentTarget.currentTime || 0);
              }
            }}
            onPlay={() => {
              if (sourceMode === 'video_upload') void ensureDefectAudioReady();
              setIsPlaying(true);
            }}
            onPause={() => {
              if (sourceMode === 'video_upload') setIsPlaying(false);
            }}
            onEnded={() => {
              if (sourceMode === 'video_upload') setIsPlaying(false);
            }}
            className={`w-full h-full object-contain ${hasActiveMedia ? 'block' : 'hidden'}`}
          />

          <canvas
            ref={overlayCanvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          <canvas
            ref={analysisCanvasRef}
            width={ANALYSIS_W}
            height={ANALYSIS_H}
            className="hidden"
          />

          {!hasActiveMedia && sourceMode === 'video_upload' && (
            <button
              type="button"
              onClick={handleUploadClick}
              className={`m-6 w-full max-w-xl border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-colors ${
                dragOver
                  ? 'border-[#E5B84B] bg-[#E5B84B]/10'
                  : 'border-[#2D3748] bg-[#0F141E]/85 hover:border-[#E5B84B]'
              }`}
            >
              <Upload className="w-10 h-10 text-[#E5B84B] mx-auto mb-3" />
              <div className="text-base font-semibold text-[#F8FAFC]">
                Drop any conveyor video here, or click Upload Video
              </div>
              <p className="text-xs text-[#94A3B8] mt-1.5 max-w-md mx-auto">
                Measures upper-body gate occupancy (`y = 30%–62%`) cleanly above conveyor rails, detects underfill, missing labels, and diagonal shoulder glass cracks, and fires a loud 3-pulse siren on defects.
              </p>
            </button>
          )}

          {!hasActiveMedia && sourceMode === 'live_camera' && (
            <div className="m-6 w-full max-w-xl border border-[#2D3748] rounded-2xl p-10 text-center bg-[#0F141E]/85 space-y-3">
              <Camera className="w-10 h-10 text-[#E5B84B] mx-auto" />
              <div className="text-base font-semibold text-[#F8FAFC]">
                Live Industrial Camera Ready
              </div>
              <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
                Click <strong className="text-[#E5B84B]">Start Camera</strong> above to track every bottle in the upper-body optical gate and alarm strictly on defects.
              </p>
              <button
                type="button"
                disabled={cameraStarting}
                onClick={() => void startLiveCamera()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#E5B84B] text-[#090C12] hover:opacity-90 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{cameraStarting ? 'Requesting Camera...' : 'Start Camera'}</span>
              </button>
            </div>
          )}
        </div>

        {sourceMode === 'video_upload' ? (
          <div className="px-4 py-3 border-t border-[var(--border-color)] bg-[var(--bg-surface-elevated)] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span className="truncate font-medium text-[var(--text-primary)]">
                {videoFile ? `Timeline · ${videoFile.name}` : 'Video Timeline Scrubber'}
              </span>
              <span className="font-mono-tabular text-[var(--text-primary)] shrink-0">
                {formatTimeSec(currentTime)} / {formatTimeSec(duration)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.05}
              disabled={!videoFile}
              value={Math.min(currentTime, Math.max(0.1, duration))}
              onChange={(e) => seekVideoTo(Number(e.target.value), true)}
              className="w-full accent-[var(--accent-gold)] cursor-pointer disabled:opacity-40"
            />
          </div>
        ) : (
          <div className="px-4 py-2.5 border-t border-[var(--border-color)] bg-[var(--bg-surface-elevated)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  cameraActive ? 'bg-[#10B981] animate-pulse' : 'bg-[#64748B]'
                }`}
              />
              <span>
                {cameraActive
                  ? 'Live 1280×720 Upper-Body Optical Gate Active'
                  : 'Camera standby · Click Start Camera to stream live'}
              </span>
            </span>
            <span className="font-mono-tabular text-[var(--text-primary)]">
              Gate Strip: y=30%–62% · Crack Scan: y=31%–52%
            </span>
          </div>
        )}
      </section>

      {(videoError || cameraError) && (
        <div className="p-3.5 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#DC2626] dark:text-[#FCA5A5]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
            <span>{sourceMode === 'live_camera' ? cameraError : videoError}</span>
          </div>
          {sourceMode === 'live_camera' && cameraError && (
            <button
              type="button"
              onClick={() => handleSwitchMode('video_upload')}
              className="px-3 py-1.5 rounded-lg font-semibold bg-[#E5B84B] text-[#090C12] cursor-pointer whitespace-nowrap self-start sm:self-auto"
            >
              Switch to Uploaded Video
            </button>
          )}
        </div>
      )}

      {/* 3. Four Live Telemetry Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)]">Total Bottles</div>
            <div className="text-2xl font-display font-bold font-mono-tabular text-[var(--text-primary)] mt-1">
              {totalBottles}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              1-count debounced optical gate
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#E5B84B]/15 border border-[#E5B84B]/35 flex items-center justify-center text-[var(--accent-gold)]">
            <PackageCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)]">Good Products</div>
            <div className="text-2xl font-display font-bold font-mono-tabular text-[#059669] dark:text-[#10B981] mt-1">
              {goodProducts}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Fill, label &amp; glass OK
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#10B981]/15 border border-[#10B981]/35 flex items-center justify-center text-[#10B981]">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)]">Defect Products</div>
            <div className="text-2xl font-display font-bold font-mono-tabular text-[#DC2626] dark:text-[#EF4444] mt-1">
              {defectProducts}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              3-pulse alarm triggered
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/35 flex items-center justify-center text-[#EF4444]">
            <XCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)]">Pass Yield</div>
            <div className="text-2xl font-display font-bold font-mono-tabular text-[var(--accent-gold)] mt-1">
              {passYieldPct}%
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Defect Rate: {defectRatePct}%
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent-gold)]">
            <Gauge className="w-5 h-5" />
          </div>
        </div>
      </section>

      {/* 4. Timestamped Inspection Event Log */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[var(--accent-gold)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Timestamped Inspection Event Log ({eventLog.length})
            </h3>
          </div>
          {eventLog.length > 0 && (
            <button
              type="button"
              onClick={() => setEventLog([])}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[#EF4444] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Log</span>
            </button>
          )}
        </div>

        {eventLog.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-secondary)]">
            No bottles counted yet. Start video playback or live camera stream to inspect every passing bottle.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-color)]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Bottle</th>
                  <th className="px-4 py-2.5 font-semibold">Time</th>
                  <th className="px-4 py-2.5 font-semibold">Verdict / Reason</th>
                  <th className="px-4 py-2.5 font-semibold">Measured Telemetry</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {eventLog.map((entry) => {
                  const isDefect = entry.verdict === 'DEFECT';
                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-[var(--bg-surface-elevated)]/60 transition-colors"
                    >
                      <td className="px-4 py-2.5 font-mono-tabular font-semibold text-[var(--text-primary)]">
                        Bottle #{entry.bottleNumber}
                      </td>
                      <td className="px-4 py-2.5">
                        {entry.timestampSec !== null ? (
                          <button
                            type="button"
                            onClick={() => seekVideoTo(entry.timestampSec!, false)}
                            className="font-mono-tabular font-semibold text-[var(--accent-gold)] hover:underline cursor-pointer"
                            title="Seek video to this bottle"
                          >
                            {entry.displayTime}
                          </button>
                        ) : (
                          <span className="font-mono-tabular text-[var(--text-secondary)]">
                            {entry.displayTime}
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-semibold ${
                          isDefect
                            ? 'text-[#DC2626] dark:text-[#EF4444]'
                            : 'text-[#059669] dark:text-[#10B981]'
                        }`}
                      >
                        {entry.reason}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                        {entry.details}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                            isDefect
                              ? 'bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444] border-[#EF4444]/35'
                              : 'bg-[#10B981]/15 text-[#059669] dark:text-[#10B981] border-[#10B981]/35'
                          }`}
                        >
                          {isDefect ? 'DEFECT' : 'PASS'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
