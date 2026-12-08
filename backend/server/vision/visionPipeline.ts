import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import sharp from 'sharp';
import {
  inferCategoryFromClassification,
  normalizeSeverity,
  type DefectRegion,
  type ProductViewAngle,
  type SeverityCriteria,
  type VisionAnalysisResponse,
} from '../types.ts';
import {
  calculateOverallVerdict,
  computeCriteriaSeverity,
  deriveSpatialAreaName,
  deriveSpatialLocationDescription,
  enrichWithDynamicVision,
  isGeminiVisionConfigured,
  sanitizeSeverityCriteria,
} from './dynamicClassifier.ts';
import {
  detectJuiceOrBeautyProduct,
  runExpiryOcrExtraction,
  syncExpiryDefectRegions,
} from './expiryOcr.ts';

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OVERLAY_DIR = path.join(ROOT_DIR, 'uploads', 'overlays');
const PYTHON_ANALYZER_PATH = path.join(ROOT_DIR, 'vision_service', 'analyzer.py');

let cachedPythonCv2Available: boolean | null = null;

export interface VisionAnalysisOptions {
  sensitivity?: number;
  severityCriteria?: Partial<SeverityCriteria>;
  viewAngle?: ProductViewAngle;
  hintProductName?: string;
  hintProductModel?: string;
  hintProductCategory?: string;
  skipAiEnrichment?: boolean;
}

export async function isPythonCv2Available(): Promise<boolean> {
  if (cachedPythonCv2Available !== null) return cachedPythonCv2Available;
  try {
    await execFileAsync('python3', ['-c', 'import cv2, numpy; print("ok")'], { timeout: 3000 });
    cachedPythonCv2Available = true;
  } catch {
    cachedPythonCv2Available = false;
  }
  return cachedPythonCv2Available;
}

export async function getVisionCapabilities() {
  const pythonCv2 = await isPythonCv2Available();
  const yoloModelPath = process.env.YOLO_MODEL_PATH || '';
  const yoloConfigured = Boolean(yoloModelPath && fs.existsSync(yoloModelPath));
  const visionServiceUrl = process.env.VISION_SERVICE_URL || '';

  return {
    yoloConfigured,
    yoloModelName: yoloConfigured ? path.basename(yoloModelPath) : null,
    pythonCv2Available: pythonCv2,
    visionServiceUrlConfigured: Boolean(visionServiceUrl),
    geminiVisionConfigured: isGeminiVisionConfigured(),
    activeFallbackEngine: pythonCv2 ? 'python_opencv' : 'node_sharp_cv',
  };
}

function ensureOverlayDir() {
  if (!fs.existsSync(OVERLAY_DIR)) {
    fs.mkdirSync(OVERLAY_DIR, { recursive: true });
  }
}

function boxBlurGrayscale(src: Uint8Array, width: number, height: number): Uint8Array {
  const dst = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const ny = y + ky;
        if (ny < 0 || ny >= height) continue;
        for (let kx = -1; kx <= 1; kx++) {
          const nx = x + kx;
          if (nx < 0 || nx >= width) continue;
          sum += src[ny * width + nx];
          count++;
        }
      }
      dst[y * width + x] = Math.round(sum / count);
    }
  }
  return dst;
}

function morphMask(mask: Uint8Array, width: number, height: number, dilatePasses: number): Uint8Array {
  const eroded = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (mask[idx] === 0) continue;
      let neighbors = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          if (mask[(y + ky) * width + (x + kx)] > 0) neighbors++;
        }
      }
      if (neighbors >= 4) {
        eroded[idx] = 255;
      }
    }
  }

  let current = eroded;
  for (let pass = 0; pass < dilatePasses; pass++) {
    const next = new Uint8Array(width * height);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        if (current[idx] > 0) {
          for (let ky = -1; ky <= 1; ky++) {
            for (let kx = -1; kx <= 1; kx++) {
              next[(y + ky) * width + (x + kx)] = 255;
            }
          }
        }
      }
    }
    current = next;
  }
  return current;
}

/**
 * Coarse-to-fine illumination-normalized spatial shift alignment.
 */
function findOptimalShift(
  refLum: Uint8Array,
  actLum: Uint8Array,
  width: number,
  height: number,
): { dx: number; dy: number; aligned: boolean; gain: number; bias: number } {
  const startX = Math.floor(width * 0.2);
  const endX = Math.floor(width * 0.8);
  const startY = Math.floor(height * 0.2);
  const endY = Math.floor(height * 0.8);

  // Compute central mean & std for lighting/exposure compensation
  let refSum = 0;
  let actSum = 0;
  let cnt = 0;
  for (let y = startY; y < endY; y += 3) {
    for (let x = startX; x < endX; x += 3) {
      const idx = y * width + x;
      refSum += refLum[idx];
      actSum += actLum[idx];
      cnt++;
    }
  }
  const refMean = cnt > 0 ? refSum / cnt : 128;
  const actMean = cnt > 0 ? actSum / cnt : 128;

  let refVar = 0;
  let actVar = 0;
  for (let y = startY; y < endY; y += 3) {
    for (let x = startX; x < endX; x += 3) {
      const idx = y * width + x;
      refVar += (refLum[idx] - refMean) ** 2;
      actVar += (actLum[idx] - actMean) ** 2;
    }
  }
  const refStd = Math.sqrt(refVar / Math.max(1, cnt));
  const actStd = Math.sqrt(actVar / Math.max(1, cnt));
  const gain = actStd > 6 ? Math.max(0.65, Math.min(1.55, refStd / actStd)) : 1;
  const bias = refMean - gain * actMean;

  const evalShift = (dx: number, dy: number): number => {
    let sumAbs = 0;
    let samples = 0;
    for (let y = startY; y < endY; y += 4) {
      const ay = y + dy;
      if (ay < 0 || ay >= height) continue;
      for (let x = startX; x < endX; x += 4) {
        const ax = x + dx;
        if (ax < 0 || ax >= width) continue;
        const normAct = Math.max(0, Math.min(255, gain * actLum[ay * width + ax] + bias));
        sumAbs += Math.abs(refLum[y * width + x] - normAct);
        samples++;
      }
    }
    return samples > 0 ? sumAbs / samples : Number.POSITIVE_INFINITY;
  };

  const zeroScore = evalShift(0, 0);
  let coarseDx = 0;
  let coarseDy = 0;
  let coarseBest = zeroScore;

  // Coarse search (-16..16 step 4)
  for (let dy = -16; dy <= 16; dy += 4) {
    for (let dx = -16; dx <= 16; dx += 4) {
      const s = evalShift(dx, dy);
      if (s < coarseBest) {
        coarseBest = s;
        coarseDx = dx;
        coarseDy = dy;
      }
    }
  }

  // Fine search around coarse optimum
  let bestDx = coarseDx;
  let bestDy = coarseDy;
  let bestScore = coarseBest;
  for (let dy = coarseDy - 3; dy <= coarseDy + 3; dy++) {
    for (let dx = coarseDx - 3; dx <= coarseDx + 3; dx++) {
      const s = evalShift(dx, dy);
      if (s < bestScore) {
        bestScore = s;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }

  if ((bestDx !== 0 || bestDy !== 0) && bestScore < zeroScore * 0.93) {
    return { dx: bestDx, dy: bestDy, aligned: true, gain, bias };
  }
  return { dx: 0, dy: 0, aligned: false, gain, bias };
}

interface RawBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  pixelArea: number;
}

function mergeOverlappingBoxes(
  boxes: RawBox[],
  padPx: number,
  totalPixels: number,
  maxUnionRatio = 0.16,
): RawBox[] {
  const merged = [...boxes];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const a = merged[i];
        const b = merged[j];
        const overlaps =
          a.minX - padPx <= b.maxX &&
          a.maxX + padPx >= b.minX &&
          a.minY - padPx <= b.maxY &&
          a.maxY + padPx >= b.minY;
        if (overlaps) {
          const minX = Math.min(a.minX, b.minX);
          const minY = Math.min(a.minY, b.minY);
          const maxX = Math.max(a.maxX, b.maxX);
          const maxY = Math.max(a.maxY, b.maxY);
          const unionRatio = ((maxX - minX + 1) * (maxY - minY + 1)) / Math.max(1, totalPixels);
          if (unionRatio > maxUnionRatio) {
            continue;
          }
          merged[i] = {
            minX,
            minY,
            maxX,
            maxY,
            pixelArea: a.pixelArea + b.pixelArea,
          };
          merged.splice(j, 1);
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }
  return merged;
}

/**
 * Splits overly broad bounding boxes (e.g. a full-bottle outline shift) into
 * compact high-contrast defect sub-clusters so giant whole-product boxes are never emitted.
 */
function refineOversizedBoxes(
  boxes: RawBox[],
  deltaMap: Uint8Array,
  width: number,
  height: number,
  baseThreshold: number,
  minAreaPx: number,
): RawBox[] {
  const totalPixels = Math.max(1, width * height);
  const refined: RawBox[] = [];

  for (const box of boxes) {
    const bw = box.maxX - box.minX + 1;
    const bh = box.maxY - box.minY + 1;
    const boxAreaRatio = (bw * bh) / totalPixels;
    const isOversized = boxAreaRatio > 0.22 || (bw / width > 0.5 && bh / height > 0.5);

    if (!isOversized) {
      refined.push(box);
      continue;
    }

    let maxDelta = 0;
    for (let y = box.minY; y <= box.maxY; y++) {
      const row = y * width;
      for (let x = box.minX; x <= box.maxX; x++) {
        const d = deltaMap[row + x];
        if (d > maxDelta) maxDelta = d;
      }
    }

    const coreThreshold = Math.min(210, Math.max(baseThreshold + 18, Math.round(maxDelta * 0.58)));
    const subMask = new Uint8Array(totalPixels);
    for (let y = box.minY; y <= box.maxY; y++) {
      const row = y * width;
      for (let x = box.minX; x <= box.maxX; x++) {
        if (deltaMap[row + x] >= coreThreshold) {
          subMask[row + x] = 255;
        }
      }
    }

    const subVisited = new Uint8Array(totalPixels);
    const subQueue = new Int32Array(totalPixels);
    const subMinArea = Math.max(20, Math.round(minAreaPx * 0.65));
    const subBoxes: RawBox[] = [];

    for (let y = box.minY; y <= box.maxY; y++) {
      for (let x = box.minX; x <= box.maxX; x++) {
        const idx = y * width + x;
        if (subMask[idx] === 0 || subVisited[idx] === 1) continue;

        let head = 0;
        let tail = 0;
        subQueue[tail++] = idx;
        subVisited[idx] = 1;

        let sMinX = x;
        let sMaxX = x;
        let sMinY = y;
        let sMaxY = y;
        let sArea = 0;

        while (head < tail) {
          const curr = subQueue[head++];
          const cy = Math.floor(curr / width);
          const cx = curr - cy * width;
          sArea++;
          if (cx < sMinX) sMinX = cx;
          if (cx > sMaxX) sMaxX = cx;
          if (cy < sMinY) sMinY = cy;
          if (cy > sMaxY) sMaxY = cy;

          const neighbors = [
            cy > box.minY ? curr - width : -1,
            cy < box.maxY ? curr + width : -1,
            cx > box.minX ? curr - 1 : -1,
            cx < box.maxX ? curr + 1 : -1,
          ];
          for (const n of neighbors) {
            if (n >= 0 && subMask[n] > 0 && subVisited[n] === 0) {
              subVisited[n] = 1;
              subQueue[tail++] = n;
            }
          }
        }

        const subW = sMaxX - sMinX + 1;
        const subH = sMaxY - sMinY + 1;
        const subRatio = (subW * subH) / totalPixels;
        if (sArea >= subMinArea && subRatio <= 0.28) {
          subBoxes.push({ minX: sMinX, minY: sMinY, maxX: sMaxX, maxY: sMaxY, pixelArea: sArea });
        }
      }
    }

    if (subBoxes.length > 0) {
      const mergedSubs = mergeOverlappingBoxes(
        subBoxes,
        Math.max(3, Math.round(width * 0.006)),
        totalPixels,
        0.12,
      );
      refined.push(...mergedSubs.slice(0, 8));
    } else if (boxAreaRatio <= 0.42) {
      refined.push(box);
    }
  }

  return refined;
}

function hydrateRegionsWithDynamicBaseline(
  rawRegions: any[],
  imageWidth: number,
  imageHeight: number,
  criteria: SeverityCriteria,
): DefectRegion[] {
  const totalImgPixels = Math.max(1, imageWidth * imageHeight);
  return (Array.isArray(rawRegions) ? rawRegions : []).map((r) => {
    const bbox = r.bbox || { x: 0, y: 0, width: 0.05, height: 0.05 };
    const areaRatio = Number(
      (
        typeof r.areaRatio === 'number'
          ? r.areaRatio
          : (bbox.width * bbox.height) * 100
      ).toFixed(2),
    );
    const pixelArea =
      typeof r.pixelArea === 'number' && r.pixelArea > 0
        ? Math.round(r.pixelArea)
        : Math.round(bbox.width * bbox.height * totalImgPixels);
    const classification =
      r.classification && String(r.classification).trim()
        ? String(r.classification).trim()
        : 'Unclassified Visual Difference';

    return {
      id: r.id || `reg_${crypto.randomBytes(4).toString('hex')}`,
      source: r.source === 'yolo' || r.source === 'manual' ? r.source : 'opencv_diff',
      bbox,
      pixelArea,
      areaRatio,
      areaName:
        r.areaName && String(r.areaName).trim()
          ? String(r.areaName).trim()
          : deriveSpatialAreaName(bbox),
      locationDescription: deriveSpatialLocationDescription(bbox),
      defectCategory: inferCategoryFromClassification(classification),
      classification,
      isConformityIssue: false,
      confidence: typeof r.confidence === 'number' ? r.confidence : null,
      severity: normalizeSeverity(r.severity) || computeCriteriaSeverity(areaRatio, criteria),
      status: r.status || 'pending',
      expectedCondition: 'Matches Master Reference geometry, surface finish, and assembly state.',
      actualCondition: r.evidenceNote ? String(r.evidenceNote) : 'Visual deviation detected relative to Master Reference.',
      recommendedAction: 'Review visual evidence in Comparison Stage and confirm disposition.',
      measurementStatus: 'Measurement unavailable',
      evidenceNote: r.evidenceNote ? String(r.evidenceNote) : '',
      reviewerNotes: r.reviewerNotes ? String(r.reviewerNotes) : '',
      createdBy: r.createdBy || 'Computer Vision Pipeline',
    };
  });
}

async function generateDifferenceImageFromPaths(
  refPath: string,
  actualPath: string,
  width: number,
  height: number,
  dx: number,
  dy: number,
  gain: number,
  bias: number,
  diffAbsPath: string,
): Promise<void> {
  const refRaw = await sharp(refPath)
    .rotate()
    .resize(width, height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const actRaw = await sharp(actualPath)
    .rotate()
    .resize(width, height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const totalPixels = width * height;
  const diffRgb = Buffer.alloc(totalPixels * 3);

  for (let y = 0; y < height; y++) {
    const ay = Math.max(0, Math.min(height - 1, y + dy));
    for (let x = 0; x < width; x++) {
      const ax = Math.max(0, Math.min(width - 1, x + dx));
      const rOff = (y * width + x) * 4;
      const aOff = (ay * width + ax) * 4;
      const outOff = (y * width + x) * 3;

      const rLum = 0.299 * refRaw[rOff] + 0.587 * refRaw[rOff + 1] + 0.114 * refRaw[rOff + 2];
      const aLumRaw = 0.299 * actRaw[aOff] + 0.587 * actRaw[aOff + 1] + 0.114 * actRaw[aOff + 2];
      const aLumNorm = Math.max(0, Math.min(255, gain * aLumRaw + bias));

      const dLum = Math.abs(rLum - aLumNorm);
      const dR = Math.abs(refRaw[rOff] - actRaw[aOff]);
      const dG = Math.abs(refRaw[rOff + 1] - actRaw[aOff + 1]);
      const dB = Math.abs(refRaw[rOff + 2] - actRaw[aOff + 2]);
      const colorMag = (dR + dG + dB) / 3;
      const mag = Math.min(255, Math.round(Math.max(dLum * 2.2, colorMag * 1.4)));

      if (mag < 34) {
        // Keep natural un-posterized product context cleanly visible underneath
        diffRgb[outOff] = Math.round(actRaw[aOff] * 0.85);
        diffRgb[outOff + 1] = Math.round(actRaw[aOff + 1] * 0.85);
        diffRgb[outOff + 2] = Math.round(actRaw[aOff + 2] * 0.85);
      } else if (mag < 95) {
        diffRgb[outOff] = Math.min(255, Math.round(actRaw[aOff] * 0.45 + 239 * 0.55));
        diffRgb[outOff + 1] = Math.min(255, Math.round(actRaw[aOff + 1] * 0.45 + 68 * 0.55));
        diffRgb[outOff + 2] = Math.min(255, Math.round(actRaw[aOff + 2] * 0.45 + 68 * 0.55));
      } else {
        diffRgb[outOff] = Math.min(255, Math.round(actRaw[aOff] * 0.3 + 245 * 0.7));
        diffRgb[outOff + 1] = Math.min(255, Math.round(actRaw[aOff + 1] * 0.3 + 158 * 0.7));
        diffRgb[outOff + 2] = Math.min(255, Math.round(actRaw[aOff + 2] * 0.3 + 11 * 0.7));
      }
    }
  }

  await sharp(diffRgb, { raw: { width, height, channels: 3 } })
    .png()
    .toFile(diffAbsPath);
}

async function analyzeWithNodeSharp(
  refPath: string,
  actualPath: string,
  sensitivity: number,
  criteria: SeverityCriteria,
) {
  ensureOverlayDir();

  const refMeta = await sharp(refPath).metadata();
  const origW = refMeta.width || 800;
  const origH = refMeta.height || 600;

  const scale = Math.min(1, 960 / Math.max(origW, origH));
  const width = Math.max(64, Math.round(origW * scale));
  const height = Math.max(64, Math.round(origH * scale));

  const refRaw = await sharp(refPath)
    .rotate()
    .resize(width, height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const actRaw = await sharp(actualPath)
    .rotate()
    .resize(width, height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const totalPixels = width * height;
  const refLum = new Uint8Array(totalPixels);
  const actLum = new Uint8Array(totalPixels);
  const refR = new Uint8Array(totalPixels);
  const refG = new Uint8Array(totalPixels);
  const refB = new Uint8Array(totalPixels);
  const actR = new Uint8Array(totalPixels);
  const actG = new Uint8Array(totalPixels);
  const actB = new Uint8Array(totalPixels);

  for (let i = 0; i < totalPixels; i++) {
    const o = i * 4;
    refR[i] = refRaw[o];
    refG[i] = refRaw[o + 1];
    refB[i] = refRaw[o + 2];
    actR[i] = actRaw[o];
    actG[i] = actRaw[o + 1];
    actB[i] = actRaw[o + 2];
    refLum[i] = Math.round(0.299 * refR[i] + 0.587 * refG[i] + 0.114 * refB[i]);
    actLum[i] = Math.round(0.299 * actR[i] + 0.587 * actG[i] + 0.114 * actB[i]);
  }

  const refSmooth = boxBlurGrayscale(refLum, width, height);
  const actSmooth = boxBlurGrayscale(actLum, width, height);

  const { dx, dy, aligned, gain, bias } = findOptimalShift(refSmooth, actSmooth, width, height);
  const useLightingNorm = criteria.ignoreLightingAndBackground !== false;

  const deltaMap = new Uint8Array(totalPixels);
  const threshMask = new Uint8Array(totalPixels);
  const clampedSens = Math.max(12, Math.min(120, sensitivity));

  for (let y = 0; y < height; y++) {
    const ay = Math.max(0, Math.min(height - 1, y + dy));
    for (let x = 0; x < width; x++) {
      const ax = Math.max(0, Math.min(width - 1, x + dx));
      const rIdx = y * width + x;
      const aIdx = ay * width + ax;

      const normActLum = useLightingNorm
        ? Math.max(0, Math.min(255, gain * actSmooth[aIdx] + bias))
        : actSmooth[aIdx];
      const dLum = Math.abs(refSmooth[rIdx] - normActLum);

      // Compare chroma difference (hue/saturation invariant to overall brightness shift)
      const refAvg = (refR[rIdx] + refG[rIdx] + refB[rIdx]) / 3;
      const actAvg = (actR[aIdx] + actG[aIdx] + actB[aIdx]) / 3;
      const dChromaR = Math.abs((refR[rIdx] - refAvg) - (actR[aIdx] - actAvg));
      const dChromaG = Math.abs((refG[rIdx] - refAvg) - (actG[aIdx] - actAvg));
      const dChromaB = Math.abs((refB[rIdx] - refAvg) - (actB[aIdx] - actAvg));
      const chromaDelta = (dChromaR + dChromaG + dChromaB) / 1.8;

      const effectiveDelta = Math.max(dLum, chromaDelta);

      deltaMap[rIdx] = Math.min(255, Math.round(effectiveDelta));
      if (effectiveDelta >= clampedSens) {
        threshMask[rIdx] = 255;
      }
    }
  }

  const cleanedMask = morphMask(threshMask, width, height, 3);

  let changedCount = 0;
  for (let i = 0; i < totalPixels; i++) {
    if (cleanedMask[i] > 0) changedCount++;
  }

  const differencePercentage = Number(((changedCount / totalPixels) * 100).toFixed(2));

  const visited = new Uint8Array(totalPixels);
  const rawBoxes: RawBox[] = [];
  const minAreaPx = Math.max(36, Math.round(totalPixels * 0.0002));
  const queue = new Int32Array(totalPixels);

  for (let i = 0; i < totalPixels; i++) {
    if (cleanedMask[i] === 0 || visited[i] === 1) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let area = 0;

    while (head < tail) {
      const curr = queue[head++];
      const cy = Math.floor(curr / width);
      const cx = curr - cy * width;
      area++;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      const neighbors = [
        cy > 0 ? curr - width : -1,
        cy < height - 1 ? curr + width : -1,
        cx > 0 ? curr - 1 : -1,
        cx < width - 1 ? curr + 1 : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && cleanedMask[n] > 0 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    if (area >= minAreaPx) {
      rawBoxes.push({ minX, minY, maxX, maxY, pixelArea: area });
    }
  }

  const initialMerged = mergeOverlappingBoxes(
    rawBoxes,
    Math.max(4, Math.round(width * 0.008)),
    totalPixels,
    0.16,
  );
  const mergedBoxes = refineOversizedBoxes(
    initialMerged,
    deltaMap,
    width,
    height,
    clampedSens,
    minAreaPx,
  );

  const regions: DefectRegion[] = mergedBoxes
    .sort((a, b) => b.pixelArea - a.pixelArea)
    .slice(0, 30)
    .map((box) => {
      const pad = 4;
      const x1 = Math.max(0, box.minX - pad);
      const y1 = Math.max(0, box.minY - pad);
      const x2 = Math.min(width - 1, box.maxX + pad);
      const y2 = Math.min(height - 1, box.maxY + pad);
      const bbox = {
        x: Number((x1 / width).toFixed(4)),
        y: Number((y1 / height).toFixed(4)),
        width: Number(((x2 - x1) / width).toFixed(4)),
        height: Number(((y2 - y1) / height).toFixed(4)),
      };
      const areaRatio = Number(((box.pixelArea / totalPixels) * 100).toFixed(2));
      return {
        id: `reg_${crypto.randomBytes(4).toString('hex')}`,
        source: 'opencv_diff',
        bbox,
        pixelArea: box.pixelArea,
        areaRatio,
        areaName: deriveSpatialAreaName(bbox),
        locationDescription: deriveSpatialLocationDescription(bbox),
        defectCategory: 'Unclassified',
        classification: 'Unclassified Visual Difference',
        isConformityIssue: false,
        confidence: null,
        severity: computeCriteriaSeverity(areaRatio, criteria),
        status: 'pending',
        expectedCondition: 'Matches Master Reference surface texture and geometry.',
        actualCondition: `Detected ${areaRatio.toFixed(2)}% illumination-compensated pixel deviation exceeding Δ ≥ ${clampedSens}.`,
        recommendedAction: 'Inspect highlighted region against Master Reference.',
        measurementStatus: 'Measurement unavailable',
        evidenceNote: `Detected ${areaRatio.toFixed(2)}% pixel area deviation exceeding Δ ≥ ${clampedSens}.`,
        reviewerNotes: '',
        createdBy: 'Aligned Pixel Difference Engine',
      };
    });

  // Restrict overlay strictly to localized defect cluster contours so unaffected bottle areas remain untouched
  const localizedMask = new Uint8Array(totalPixels);
  for (const r of regions) {
    const rx1 = Math.max(0, Math.floor(r.bbox.x * width));
    const ry1 = Math.max(0, Math.floor(r.bbox.y * height));
    const rx2 = Math.min(width - 1, Math.ceil((r.bbox.x + r.bbox.width) * width));
    const ry2 = Math.min(height - 1, Math.ceil((r.bbox.y + r.bbox.height) * height));
    for (let y = ry1; y <= ry2; y++) {
      const row = y * width;
      for (let x = rx1; x <= rx2; x++) {
        if (cleanedMask[row + x] > 0) {
          localizedMask[row + x] = 255;
        }
      }
    }
  }

  const overlayBuf = Buffer.alloc(totalPixels * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (localizedMask[i] === 0) continue;
      const o = i * 4;
      const isEdge =
        y === 0 ||
        y === height - 1 ||
        x === 0 ||
        x === width - 1 ||
        localizedMask[i - 1] === 0 ||
        localizedMask[i + 1] === 0 ||
        localizedMask[i - width] === 0 ||
        localizedMask[i + width] === 0;
      const isCore = deltaMap[i] > Math.min(255, clampedSens * 2);

      if (isEdge) {
        // Crisp glowing gold/crimson cluster contour
        overlayBuf[o] = isCore ? 245 : 239;
        overlayBuf[o + 1] = isCore ? 158 : 68;
        overlayBuf[o + 2] = isCore ? 11 : 68;
        overlayBuf[o + 3] = 225;
      } else if (isCore) {
        overlayBuf[o] = 245;
        overlayBuf[o + 1] = 158;
        overlayBuf[o + 2] = 11;
        overlayBuf[o + 3] = 130;
      } else {
        overlayBuf[o] = 239;
        overlayBuf[o + 1] = 68;
        overlayBuf[o + 2] = 68;
        overlayBuf[o + 3] = 88;
      }
    }
  }

  const uid = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const overlayFilename = `overlay_${uid}.png`;
  const diffFilename = `diff_${uid}.png`;
  const overlayAbsPath = path.join(OVERLAY_DIR, overlayFilename);
  const diffAbsPath = path.join(OVERLAY_DIR, diffFilename);

  await Promise.all([
    sharp(overlayBuf, { raw: { width, height, channels: 4 } })
      .png()
      .toFile(overlayAbsPath),
    generateDifferenceImageFromPaths(
      refPath,
      actualPath,
      width,
      height,
      dx,
      dy,
      useLightingNorm ? gain : 1,
      useLightingNorm ? bias : 0,
      diffAbsPath,
    ),
  ]);

  return {
    detectionEngine: 'opencv_diff' as const,
    modelName: null,
    runtimeBackend: 'node_sharp_cv' as const,
    alignmentApplied: aligned,
    lightingNormalized: useLightingNorm,
    imageWidth: origW,
    imageHeight: origH,
    differencePercentage,
    flaggedCount: regions.length,
    diffOverlayUrl: `/uploads/overlays/${overlayFilename}`,
    diffImageUrl: `/uploads/overlays/${diffFilename}`,
    severityCriteria: criteria,
    regions,
  };
}

export async function runVisionAnalysis(
  refPath: string,
  actualPath: string,
  optionsOrSensitivity: number | VisionAnalysisOptions = 32,
): Promise<VisionAnalysisResponse> {
  ensureOverlayDir();

  const opts: VisionAnalysisOptions =
    typeof optionsOrSensitivity === 'number'
      ? { sensitivity: optionsOrSensitivity }
      : optionsOrSensitivity;
  const sensitivity = Number(opts.sensitivity ?? 32);
  const criteria = sanitizeSeverityCriteria(opts.severityCriteria);
  const viewAngle: ProductViewAngle = opts.viewAngle || 'front';

  let baseResult:
    | {
        detectionEngine: 'yolo' | 'opencv_diff';
        modelName: string | null;
        runtimeBackend: 'python_opencv' | 'node_sharp_cv' | 'yolo_endpoint';
        alignmentApplied: boolean;
        lightingNormalized: boolean;
        imageWidth: number;
        imageHeight: number;
        differencePercentage: number;
        flaggedCount: number;
        diffOverlayUrl: string;
        diffImageUrl: string;
        severityCriteria: SeverityCriteria;
        regions: DefectRegion[];
      }
    | null = null;

  // 1. External Python FastAPI service URL if configured
  const serviceUrl = process.env.VISION_SERVICE_URL;
  if (serviceUrl) {
    try {
      const formData = new FormData();
      formData.append('originalImage', new Blob([fs.readFileSync(refPath)]), path.basename(refPath));
      formData.append('actualImage', new Blob([fs.readFileSync(actualPath)]), path.basename(actualPath));
      formData.append('sensitivity', String(sensitivity));

      const resp = await fetch(`${serviceUrl.replace(/\/$/, '')}/analyze`, {
        method: 'POST',
        body: formData,
      });
      if (resp.ok) {
        const data = (await resp.json()) as any;
        const uid = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const overlayFilename = `overlay_${uid}.png`;
        const diffFilename = `diff_${uid}.png`;
        if (data.diffOverlayBase64) {
          fs.writeFileSync(
            path.join(OVERLAY_DIR, overlayFilename),
            Buffer.from(data.diffOverlayBase64, 'base64'),
          );
        }
        const imgW = Number(data.imageWidth || 960);
        const imgH = Number(data.imageHeight || 720);
        await generateDifferenceImageFromPaths(
          refPath,
          actualPath,
          Math.min(960, imgW),
          Math.min(720, imgH),
          0,
          0,
          1,
          0,
          path.join(OVERLAY_DIR, diffFilename),
        );
        const regions = hydrateRegionsWithDynamicBaseline(data.regions, imgW, imgH, criteria);
        baseResult = {
          detectionEngine: data.detectionEngine === 'yolo' ? 'yolo' : 'opencv_diff',
          modelName: data.modelName || null,
          runtimeBackend: data.detectionEngine === 'yolo' ? 'yolo_endpoint' : 'python_opencv',
          alignmentApplied: Boolean(data.alignmentApplied),
          lightingNormalized: true,
          imageWidth: imgW,
          imageHeight: imgH,
          differencePercentage: Number(data.differencePercentage || 0),
          flaggedCount: regions.length,
          diffOverlayUrl: `/uploads/overlays/${overlayFilename}`,
          diffImageUrl: `/uploads/overlays/${diffFilename}`,
          severityCriteria: criteria,
          regions,
        };
      }
    } catch {
      // Fall through to local Python CLI or Node Sharp engine
    }
  }

  // 2. Local Python cv2 + YOLO analyzer if available
  if (!baseResult && (await isPythonCv2Available())) {
    try {
      const uid = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const overlayFilename = `overlay_${uid}.png`;
      const diffFilename = `diff_${uid}.png`;
      const overlayAbsPath = path.join(OVERLAY_DIR, overlayFilename);
      const args = [
        PYTHON_ANALYZER_PATH,
        '--ref',
        refPath,
        '--actual',
        actualPath,
        '--overlay',
        overlayAbsPath,
        '--sensitivity',
        String(sensitivity),
      ];
      if (process.env.YOLO_MODEL_PATH) {
        args.push('--model', process.env.YOLO_MODEL_PATH);
      }
      const { stdout } = await execFileAsync('python3', args, { timeout: 25000 });
      const parsed = JSON.parse(stdout.trim());
      const imgW = Number(parsed.imageWidth || 960);
      const imgH = Number(parsed.imageHeight || 720);
      await generateDifferenceImageFromPaths(
        refPath,
        actualPath,
        Math.min(960, imgW),
        Math.min(720, imgH),
        0,
        0,
        1,
        0,
        path.join(OVERLAY_DIR, diffFilename),
      );
      const regions = hydrateRegionsWithDynamicBaseline(parsed.regions, imgW, imgH, criteria);
      baseResult = {
        detectionEngine: parsed.detectionEngine === 'yolo' ? 'yolo' : 'opencv_diff',
        modelName: parsed.modelName || null,
        runtimeBackend: 'python_opencv',
        alignmentApplied: Boolean(parsed.alignmentApplied),
        lightingNormalized: true,
        imageWidth: imgW,
        imageHeight: imgH,
        differencePercentage: Number(parsed.differencePercentage || 0),
        flaggedCount: regions.length,
        diffOverlayUrl: `/uploads/overlays/${overlayFilename}`,
        diffImageUrl: `/uploads/overlays/${diffFilename}`,
        severityCriteria: criteria,
        regions,
      };
    } catch {
      // Fall through to deterministic Node Sharp engine
    }
  }

  // 3. Deterministic Node.js + Sharp Computer Vision Engine (Aligned + Illumination Compensated)
  if (!baseResult) {
    baseResult = await analyzeWithNodeSharp(refPath, actualPath, sensitivity, criteria);
  }

  // 4. Multimodal AI Industrial Defect Classification & Conformity Verification
  if (opts.skipAiEnrichment) {
    const verdictInfo = calculateOverallVerdict(
      baseResult.regions,
      baseResult.differencePercentage,
      criteria,
      null,
      { requiredChecksComplete: false, aiEnrichmentApplied: false },
    );
    return {
      ...baseResult,
      viewAngle,
      detectedProductName: null,
      detectedProductModel: null,
      detectedProductCategory: null,
      aiEnrichmentApplied: false,
      aiEnrichmentModel: null,
      aiEnrichmentNote: null,
      environmentalVarianceNote: null,
      expiryInspection: null,
      recommendedVerdict: verdictInfo.verdict,
      verdictRationale: verdictInfo.rationale,
    };
  }

  const enriched = await enrichWithDynamicVision({
    refPath,
    actualPath,
    regions: baseResult.regions,
    differencePercentage: baseResult.differencePercentage,
    imageWidth: baseResult.imageWidth,
    imageHeight: baseResult.imageHeight,
    criteria,
    viewAngle,
    hintProductName: opts.hintProductName,
    hintProductModel: opts.hintProductModel,
    hintProductCategory: opts.hintProductCategory,
  });

  // 5. Dedicated High-Resolution OCR Expiry Extraction & Validation for Juice / Beauty / Packaged Products
  let finalRegions = enriched.regions;
  let finalExpiryInspection = enriched.expiryInspection;

  const ocrProductMatch = detectJuiceOrBeautyProduct({
    detectedProductCategory: enriched.detectedProductCategory,
    detectedProductName: enriched.detectedProductName,
    hintProductCategory: opts.hintProductCategory,
    hintProductName: opts.hintProductName,
    initialExpiry: enriched.expiryInspection,
  });

  if (ocrProductMatch) {
    finalExpiryInspection = await runExpiryOcrExtraction({
      refPath,
      actualPath,
      productMatch: ocrProductMatch,
      initialExpiry: enriched.expiryInspection,
      hintProductCategory: enriched.detectedProductCategory || opts.hintProductCategory,
      expiringSoonDays: criteria.expiringSoonDays,
      mandatoryExpiryRequired: criteria.mandatoryExpiryRequired,
    });
    finalRegions = syncExpiryDefectRegions(
      finalRegions,
      finalExpiryInspection,
      baseResult.imageWidth,
      baseResult.imageHeight,
    );
  }

  // Recompute effective difference percentage if lighting/angle false positives were filtered out
  const effectiveDiffPct =
    finalRegions.length === 0 && baseResult.regions.length > 0 && enriched.applied
      ? Number(Math.min(baseResult.differencePercentage, 0.25).toFixed(2))
      : baseResult.differencePercentage;

  const verdictInfo = calculateOverallVerdict(
    finalRegions,
    effectiveDiffPct,
    criteria,
    finalExpiryInspection,
    { requiredChecksComplete: enriched.applied, aiEnrichmentApplied: enriched.applied },
  );

  return {
    ...baseResult,
    differencePercentage: effectiveDiffPct,
    regions: finalRegions,
    flaggedCount: finalRegions.length,
    viewAngle,
    detectedProductName: enriched.detectedProductName,
    detectedProductModel: enriched.detectedProductModel,
    detectedProductCategory: enriched.detectedProductCategory,
    aiEnrichmentApplied: enriched.applied,
    aiEnrichmentModel: enriched.model,
    aiEnrichmentNote: enriched.note,
    environmentalVarianceNote: enriched.environmentalVarianceNote,
    expiryInspection: finalExpiryInspection,
    recommendedVerdict: verdictInfo.verdict,
    verdictRationale: verdictInfo.rationale,
  };
}
