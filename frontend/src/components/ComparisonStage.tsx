import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  SlidersHorizontal,
  PenTool,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Diff,
  Crosshair,
  Tag,
} from 'lucide-react';
import type { BoundingBox, DefectRegion } from '../types';

export type ComparisonMode = 'side-by-side' | 'slider' | 'difference' | 'annotate';

interface ComparisonStageProps {
  originalUrl: string;
  actualUrl: string;
  diffOverlayUrl: string | null;
  diffImageUrl?: string | null;
  imageWidth: number;
  imageHeight: number;
  regions: DefectRegion[];
  selectedRegionId: string | null;
  onSelectRegion: (id: string) => void;
  onCreateManualRegion: (bbox: BoundingBox, customLabel?: string) => void;
  readOnly?: boolean;
}

interface Size2D {
  w: number;
  h: number;
}

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const QUICK_DEFECT_TAGS = [
  'Cap Seal Skew',
  'Label Tear',
  'Below-Target Meniscus',
  'Surface Scratch',
  'Glass Chip',
  'Print Smudge',
];

const CRISP_IMG_STYLE: React.CSSProperties = {
  opacity: 1,
  filter: 'none',
  mixBlendMode: 'normal',
};

function computeContainedRect(container: Size2D, natural: Size2D): RectBox | null {
  if (container.w <= 0 || container.h <= 0 || natural.w <= 0 || natural.h <= 0) {
    return null;
  }
  const scale = Math.min(container.w / natural.w, container.h / natural.h);
  const width = natural.w * scale;
  const height = natural.h * scale;
  const left = (container.w - width) / 2;
  const top = (container.h - height) / 2;
  return { left, top, width, height };
}

function getBoxVisualTokens(region: DefectRegion, isSelected: boolean): {
  stroke: string;
  tint: string;
  pillText: string;
} {
  if (region.status === 'rejected') {
    return {
      stroke: '#94A3B8',
      tint: 'rgba(148, 163, 184, 0.08)',
      pillText: '#0F172A',
    };
  }
  if (isSelected) {
    return {
      stroke: '#E5B84B',
      tint: 'rgba(229, 184, 75, 0.16)',
      pillText: '#111827',
    };
  }
  if (region.severity === 'critical' || region.severity === 'high') {
    return {
      stroke: '#EF4444',
      tint: 'rgba(239, 68, 68, 0.12)',
      pillText: '#FFFFFF',
    };
  }
  if (region.severity === 'moderate' || region.status === 'manual') {
    return {
      stroke: '#F59E0B',
      tint: 'rgba(245, 158, 11, 0.12)',
      pillText: '#111827',
    };
  }
  return {
    stroke: '#EF4444',
    tint: 'rgba(239, 68, 68, 0.12)',
    pillText: '#FFFFFF',
  };
}

function formatCompactTagLabel(classification: string): string {
  const cleaned = String(classification || 'Localized Defect')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 26 ? `${cleaned.slice(0, 24)}…` : cleaned;
}

function useElementSize(): [React.RefCallback<HTMLDivElement>, Size2D] {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<Size2D>({ w: 0, h: 0 });

  useEffect(() => {
    if (!node) return;
    const update = () => {
      const rect = node.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.w - rect.width) < 0.5 && Math.abs(prev.h - rect.height) < 0.5
          ? prev
          : { w: rect.width, h: rect.height },
      );
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(node);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [node]);

  return [setNode, size];
}

/**
 * Renders only localized pixel-difference clusters with glowing crimson (#EF4444)
 * and gold (#F59E0B) heatmap contours — leaving the rest of the inspected bottle transparent.
 */
function LocalizedDiffHeatmapCanvas({
  originalUrl,
  actualUrl,
  diffOverlayUrl,
  regions,
}: {
  originalUrl: string;
  actualUrl: string;
  diffOverlayUrl: string | null;
  regions: DefectRegion[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas || !actualUrl) return;

    const localizedBoxes = regions.filter((r) => {
      if (!r?.bbox || r.status === 'rejected') return false;
      const area = r.bbox.width * r.bbox.height;
      return area <= 0.45 && !(r.bbox.width > 0.65 && r.bbox.height > 0.65);
    });

    const loadImg = (url: string): Promise<HTMLImageElement | null> =>
      new Promise((resolve) => {
        if (!url) {
          resolve(null);
          return;
        }
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

    void Promise.all([
      loadImg(actualUrl),
      loadImg(originalUrl),
      diffOverlayUrl ? loadImg(diffOverlayUrl) : Promise.resolve(null),
    ]).then(([actImg, refImg, ovImg]) => {
      if (cancelled || !actImg) return;

      const natW = actImg.naturalWidth || 720;
      const natH = actImg.naturalHeight || 720;
      const scale = Math.min(1, 640 / Math.max(natW, natH));
      const w = Math.max(64, Math.round(natW * scale));
      const h = Math.max(64, Math.round(natH * scale));

      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);

      // Compute pixel delta map strictly inside localized regions (or local high-delta clusters if pre-analysis)
      const mask = new Uint8Array(w * h);
      const strength = new Uint8Array(w * h);

      if (ovImg && localizedBoxes.length > 0) {
        const ovCanvas = document.createElement('canvas');
        ovCanvas.width = w;
        ovCanvas.height = h;
        const ovCtx = ovCanvas.getContext('2d');
        if (ovCtx) {
          ovCtx.drawImage(ovImg, 0, 0, w, h);
          const ovData = ovCtx.getImageData(0, 0, w, h).data;
          for (const reg of localizedBoxes) {
            const x1 = Math.max(0, Math.floor(reg.bbox.x * w));
            const y1 = Math.max(0, Math.floor(reg.bbox.y * h));
            const x2 = Math.min(w - 1, Math.ceil((reg.bbox.x + reg.bbox.width) * w));
            const y2 = Math.min(h - 1, Math.ceil((reg.bbox.y + reg.bbox.height) * h));
            let hits = 0;
            for (let y = y1; y <= y2; y++) {
              for (let x = x1; x <= x2; x++) {
                const idx = y * w + x;
                const a = ovData[idx * 4 + 3];
                if (a > 24) {
                  mask[idx] = 255;
                  strength[idx] = Math.min(255, ovData[idx * 4]);
                  hits++;
                }
              }
            }
            // If server overlay didn't highlight inside a semantic/AI box, draw clean localized cluster glow inside box
            if (hits < 10) {
              const cx = (x1 + x2) / 2;
              const cy = (y1 + y2) / 2;
              const rx = Math.max(6, (x2 - x1) * 0.44);
              const ry = Math.max(6, (y2 - y1) * 0.44);
              for (let y = y1; y <= y2; y++) {
                for (let x = x1; x <= x2; x++) {
                  const normDist = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
                  if (normDist <= 1) {
                    const idx = y * w + x;
                    mask[idx] = 255;
                    strength[idx] = normDist < 0.42 ? 250 : 140;
                  }
                }
              }
            }
          }
        }
      } else if (refImg) {
        const refCanvas = document.createElement('canvas');
        const actCanvas = document.createElement('canvas');
        refCanvas.width = w;
        refCanvas.height = h;
        actCanvas.width = w;
        actCanvas.height = h;
        const rCtx = refCanvas.getContext('2d');
        const aCtx = actCanvas.getContext('2d');
        if (rCtx && aCtx) {
          rCtx.drawImage(refImg, 0, 0, w, h);
          aCtx.drawImage(actImg, 0, 0, w, h);
          const rData = rCtx.getImageData(0, 0, w, h).data;
          const aData = aCtx.getImageData(0, 0, w, h).data;

          const markBox = (x1: number, y1: number, x2: number, y2: number, thresh: number) => {
            for (let y = y1; y <= y2; y++) {
              for (let x = x1; x <= x2; x++) {
                const i = (y * w + x) * 4;
                const dR = Math.abs(rData[i] - aData[i]);
                const dG = Math.abs(rData[i + 1] - aData[i + 1]);
                const dB = Math.abs(rData[i + 2] - aData[i + 2]);
                const dMax = Math.max(dR, dG, dB);
                if (dMax >= thresh) {
                  mask[y * w + x] = 255;
                  strength[y * w + x] = Math.min(255, dMax * 2);
                }
              }
            }
          };

          if (localizedBoxes.length > 0) {
            for (const reg of localizedBoxes) {
              const x1 = Math.max(0, Math.floor(reg.bbox.x * w));
              const y1 = Math.max(0, Math.floor(reg.bbox.y * h));
              const x2 = Math.min(w - 1, Math.ceil((reg.bbox.x + reg.bbox.width) * w));
              const y2 = Math.min(h - 1, Math.ceil((reg.bbox.y + reg.bbox.height) * h));
              markBox(x1, y1, x2, y2, 30);
            }
          } else {
            markBox(0, 0, w - 1, h - 1, 44);
          }
        }
      }

      const out = ctx.createImageData(w, h);
      const d = out.data;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (mask[i] === 0) continue;
          const o = i * 4;
          const isEdge =
            x === 0 ||
            x === w - 1 ||
            y === 0 ||
            y === h - 1 ||
            mask[i - 1] === 0 ||
            mask[i + 1] === 0 ||
            mask[i - w] === 0 ||
            mask[i + w] === 0;
          const isHot = strength[i] > 180;

          if (isEdge) {
            // Glowing crimson / gold contour border around localized clusters only
            d[o] = isHot ? 245 : 239;
            d[o + 1] = isHot ? 158 : 68;
            d[o + 2] = isHot ? 11 : 68;
            d[o + 3] = 235;
          } else if (isHot) {
            d[o] = 245;
            d[o + 1] = 158;
            d[o + 2] = 11;
            d[o + 3] = 128;
          } else {
            d[o] = 239;
            d[o + 1] = 68;
            d[o + 2] = 68;
            d[o + 3] = 86;
          }
        }
      }

      ctx.putImageData(out, 0, 0);

      // Subtle glowing halo around each localized defect cluster without tinting the image
      for (const reg of localizedBoxes) {
        const rx = reg.bbox.x * w;
        const ry = reg.bbox.y * h;
        const rw = reg.bbox.width * w;
        const rh = reg.bbox.height * h;
        const cx = rx + rw / 2;
        const cy = ry + rh / 2;
        const rad = Math.max(12, Math.max(rw, rh) * 0.58);
        const grad = ctx.createRadialGradient(cx, cy, rad * 0.15, cx, cy, rad);
        grad.addColorStop(0, 'rgba(245, 158, 11, 0.24)');
        grad.addColorStop(0.55, 'rgba(239, 68, 68, 0.16)');
        grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [originalUrl, actualUrl, diffOverlayUrl, regions]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        filter: 'drop-shadow(0 0 6px rgba(239, 68, 68, 0.55))',
      }}
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}

function RegionCropPreview({
  imageUrl,
  bbox,
  label,
  borderColor,
}: {
  imageUrl: string;
  bbox: BoundingBox;
  label: string;
  borderColor: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageUrl) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const iw = img.naturalWidth || 1;
      const ih = img.naturalHeight || 1;
      const pad = 0.06;
      const sx = Math.max(0, (bbox.x - pad) * iw);
      const sy = Math.max(0, (bbox.y - pad) * ih);
      const ex = Math.min(iw, (bbox.x + bbox.width + pad) * iw);
      const ey = Math.min(ih, (bbox.y + bbox.height + pad) * ih);
      const sw = Math.max(16, ex - sx);
      const sh = Math.max(16, ey - sy);

      const outW = 320;
      const outH = 200;
      canvas.width = outW;
      canvas.height = outH;
      ctx.fillStyle = '#090C12';
      ctx.fillRect(0, 0, outW, outH);

      const scale = Math.min(outW / sw, outH / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      const dx = (outW - dw) / 2;
      const dy = (outH - dh) / 2;
      ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);

      const relX = ((bbox.x * iw - sx) / sw) * dw + dx;
      const relY = ((bbox.y * ih - sy) / sh) * dh + dy;
      const relW = ((bbox.width * iw) / sw) * dw;
      const relH = ((bbox.height * ih) / sh) * dh;
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 2;
      ctx.strokeRect(relX, relY, relW, relH);
    };
    img.src = imageUrl;
  }, [imageUrl, bbox, borderColor]);

  return (
    <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] overflow-hidden">
      <canvas ref={canvasRef} className="w-full h-36 object-contain block" />
      <div className="px-2.5 py-1.5 bg-[var(--bg-surface)] border-t border-[var(--border-color)] text-[11px] font-medium text-[var(--text-primary)] truncate">
        {label}
      </div>
    </div>
  );
}

export function ComparisonStage({
  originalUrl,
  actualUrl,
  diffOverlayUrl,
  imageWidth,
  imageHeight,
  regions = [],
  selectedRegionId,
  onSelectRegion,
  onCreateManualRegion,
  readOnly = false,
}: ComparisonStageProps) {
  const safeRegions = Array.isArray(regions) ? regions : [];

  // Hide legacy giant whole-bottle boxes if localized boxes also exist
  const visibleRegions = useMemo(() => {
    const hasLocalized = safeRegions.some(
      (r) => r?.bbox && r.bbox.width * r.bbox.height <= 0.45,
    );
    if (!hasLocalized) return safeRegions;
    return safeRegions.filter((r) => {
      if (!r?.bbox) return false;
      const area = r.bbox.width * r.bbox.height;
      return area <= 0.55 && !(r.bbox.width > 0.68 && r.bbox.height > 0.68);
    });
  }, [safeRegions]);

  const [mode, setMode] = useState<ComparisonMode>('side-by-side');
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [sliderPos, setSliderPos] = useState<number>(50);
  const [showBoxes, setShowBoxes] = useState<boolean>(true);
  const [draftTag, setDraftTag] = useState<string>('Custom Defect');
  const [draftStrokeColor, setDraftStrokeColor] = useState<'#E5B84B' | '#EF4444'>('#E5B84B');

  const [origNatural, setOrigNatural] = useState<Size2D>({
    w: imageWidth || 960,
    h: imageHeight || 720,
  });
  const [actNatural, setActNatural] = useState<Size2D>({
    w: imageWidth || 960,
    h: imageHeight || 720,
  });

  const [leftStageRef, leftSize] = useElementSize();
  const [rightStageRef, rightSize] = useElementSize();
  const sliderContainerElRef = useRef<HTMLDivElement | null>(null);
  const [attachSliderSize, sliderSize] = useElementSize();
  const [singleStageRef, singleSize] = useElementSize();
  const annotateOverlayRef = useRef<HTMLDivElement>(null);

  const setSliderStageRef = (el: HTMLDivElement | null) => {
    sliderContainerElRef.current = el;
    attachSliderSize(el);
  };

  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number }>({
    clientX: 0,
    clientY: 0,
    panX: 0,
    panY: 0,
  });

  const [isSliding, setIsSliding] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawCurrent, setDrawCurrent] = useState<{ x: number; y: number } | null>(null);

  const aspectRatio = imageWidth > 0 && imageHeight > 0 ? `${imageWidth} / ${imageHeight}` : '4 / 3';
  const selectedRegion = visibleRegions.find((r) => r.id === selectedRegionId) || null;
  const selectedRegionIdx = selectedRegion
    ? visibleRegions.findIndex((r) => r.id === selectedRegion.id)
    : -1;

  const leftRect = computeContainedRect(leftSize, origNatural);
  const rightRect = computeContainedRect(rightSize, actNatural);
  const sliderActRect = computeContainedRect(sliderSize, actNatural);
  const singleActRect = computeContainedRect(singleSize, actNatural);

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSliderPos(50);
  };

  const handleWheelZoom = (e: React.WheelEvent) => {
    if (mode === 'annotate') return;
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setZoom((prev) => Math.max(0.5, Math.min(5, Number((prev + delta).toFixed(2)))));
  };

  const startPan = (e: React.MouseEvent) => {
    if (mode === 'annotate' || isSliding) return;
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const movePan = (e: React.MouseEvent) => {
    if (!isPanning) return;
    setPan({
      x: panStartRef.current.panX + (e.clientX - panStartRef.current.clientX),
      y: panStartRef.current.panY + (e.clientY - panStartRef.current.clientY),
    });
  };

  const endPan = () => setIsPanning(false);

  const updateSliderFromClientX = (clientX: number) => {
    const el = sliderContainerElRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSliderPos(Math.max(0, Math.min(100, pct)));
  };

  const getNormalizedAnnotatePoint = (e: React.MouseEvent): { x: number; y: number } | null => {
    const el = annotateOverlayRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleAnnotateDown = (e: React.MouseEvent) => {
    if (mode !== 'annotate' || readOnly) return;
    e.preventDefault();
    const pt = getNormalizedAnnotatePoint(e);
    if (pt) {
      setDrawStart(pt);
      setDrawCurrent(pt);
    }
  };

  const handleAnnotateMove = (e: React.MouseEvent) => {
    if (mode !== 'annotate' || !drawStart) return;
    const pt = getNormalizedAnnotatePoint(e);
    if (pt) setDrawCurrent(pt);
  };

  const handleAnnotateUp = () => {
    if (mode !== 'annotate' || !drawStart || !drawCurrent) {
      setDrawStart(null);
      setDrawCurrent(null);
      return;
    }
    const x = Math.min(drawStart.x, drawCurrent.x);
    const y = Math.min(drawStart.y, drawCurrent.y);
    const width = Math.abs(drawCurrent.x - drawStart.x);
    const height = Math.abs(drawCurrent.y - drawStart.y);

    setDrawStart(null);
    setDrawCurrent(null);

    if (width >= 0.015 && height >= 0.015) {
      onCreateManualRegion(
        {
          x: Number(x.toFixed(4)),
          y: Number(y.toFixed(4)),
          width: Number(width.toFixed(4)),
          height: Number(height.toFixed(4)),
        },
        draftTag.trim() || undefined,
      );
    }
  };

  const transformStyle: React.CSSProperties = {
    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
    transformOrigin: 'center center',
    transition: isPanning ? 'none' : 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
  };

  const renderBoundingBoxes = (isReferenceGuide = false) => {
    if (!showBoxes) return null;
    if (isReferenceGuide && !selectedRegion) return null;

    const list = isReferenceGuide && selectedRegion ? [selectedRegion] : visibleRegions;
    const draftW = drawStart && drawCurrent ? Math.abs(drawCurrent.x - drawStart.x) : 0;
    const draftH = drawStart && drawCurrent ? Math.abs(drawCurrent.y - drawStart.y) : 0;
    const draftPxW = Math.max(1, Math.round(draftW * (actNatural.w || imageWidth || 960)));
    const draftPxH = Math.max(1, Math.round(draftH * (actNatural.h || imageHeight || 720)));
    const draftTopY = drawStart && drawCurrent ? Math.min(drawStart.y, drawCurrent.y) : 0;

    return (
      <div className="absolute inset-0 pointer-events-none">
        {list.map((region, idx) => {
          if (!region || !region.bbox) return null;
          const displayIdx = isReferenceGuide ? selectedRegionIdx : idx;
          const isSelected = region.id === selectedRegionId;
          const tokens = getBoxVisualTokens(region, isSelected);
          const isRejected = region.status === 'rejected';
          const nearTopEdge = region.bbox.y < 0.08;
          const compactClass = formatCompactTagLabel(region.classification);
          const tagPrefix = `D${displayIdx + 1}`;

          return (
            <button
              key={`${isReferenceGuide ? 'ref' : 'test'}-${region.id}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectRegion(region.id);
              }}
              style={{
                left: `${region.bbox.x * 100}%`,
                top: `${region.bbox.y * 100}%`,
                width: `${region.bbox.width * 100}%`,
                height: `${region.bbox.height * 100}%`,
                borderColor: isReferenceGuide ? '#10B981' : tokens.stroke,
                borderWidth: '2px',
                borderStyle: isRejected || isReferenceGuide ? 'dashed' : 'solid',
                backgroundColor: isReferenceGuide ? 'rgba(16, 185, 129, 0.10)' : tokens.tint,
                boxShadow: isSelected
                  ? `0 0 0 1px rgba(255,255,255,0.35), 0 0 14px ${tokens.stroke}66`
                  : undefined,
              }}
              className="absolute rounded-[4px] pointer-events-auto cursor-pointer transition-all"
              title={`${tagPrefix} · ${region.classification} (${region.areaName})`}
            >
              <span
                style={{
                  backgroundColor: isReferenceGuide ? '#10B981' : tokens.stroke,
                  color: isReferenceGuide ? '#FFFFFF' : tokens.pillText,
                }}
                className={`absolute ${
                  nearTopEdge ? 'top-1 left-1' : '-top-6 left-0'
                } px-2 py-0.5 text-[10px] font-semibold tracking-tight whitespace-nowrap rounded-full shadow-sm max-w-[195px] truncate pointer-events-none`}
              >
                {tagPrefix} · {compactClass}
                {region.confidence !== null ? ` ${(region.confidence * 100).toFixed(0)}%` : ''}
              </span>
            </button>
          );
        })}

        {!isReferenceGuide && drawStart && drawCurrent && (
          <div
            style={{
              left: `${Math.min(drawStart.x, drawCurrent.x) * 100}%`,
              top: `${Math.min(drawStart.y, drawCurrent.y) * 100}%`,
              width: `${draftW * 100}%`,
              height: `${draftH * 100}%`,
              borderColor: draftStrokeColor,
              borderWidth: '2px',
              backgroundColor:
                draftStrokeColor === '#EF4444'
                  ? 'rgba(239, 68, 68, 0.14)'
                  : 'rgba(229, 184, 75, 0.16)',
            }}
            className="absolute border-solid rounded-[4px] pointer-events-none"
          >
            <span
              style={{
                backgroundColor: draftStrokeColor,
                color: draftStrokeColor === '#EF4444' ? '#FFFFFF' : '#111827',
              }}
              className={`absolute ${
                draftTopY < 0.08 ? 'top-1 left-1' : '-top-6 left-0'
              } px-2 py-0.5 text-[10px] font-mono-tabular font-semibold whitespace-nowrap rounded-full shadow-sm`}
            >
              {draftTag.trim() || 'Custom Defect'} · {draftPxW}×{draftPxH} px
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderRectBoxOverlay = (rect: RectBox | null, isReferenceGuide = false, captureAnnotateRef = false) => (
    <div
      ref={captureAnnotateRef ? annotateOverlayRef : undefined}
      style={
        rect
          ? {
              left: `${rect.left}px`,
              top: `${rect.top}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
            }
          : { inset: 0 }
      }
      className="absolute pointer-events-none"
    >
      {mode === 'difference' && !isReferenceGuide && (
        <LocalizedDiffHeatmapCanvas
          originalUrl={originalUrl}
          actualUrl={actualUrl}
          diffOverlayUrl={diffOverlayUrl}
          regions={visibleRegions}
        />
      )}
      {renderBoundingBoxes(isReferenceGuide)}
    </div>
  );

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
      {/* Comparison Toolbar — Exact 4 View Modes */}
      <div className="px-4 py-3 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
          <button
            type="button"
            onClick={() => setMode('side-by-side')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              mode === 'side-by-side'
                ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>Side-by-Side</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('slider')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              mode === 'slider'
                ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>After &amp; Before</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('difference')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              mode === 'difference'
                ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Diff className="w-3.5 h-3.5" />
            <span>Difference Map</span>
          </button>

          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                setMode('annotate');
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                mode === 'annotate'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Draw Defect</span>
            </button>
          )}
        </div>

        {/* Localized Boxes Toggle & Zoom Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              showBoxes
                ? 'border-[#F59E0B]/60 dark:border-[#EAB308]/60 text-[var(--accent-gold)] bg-[#F59E0B]/10 dark:bg-[#EAB308]/10'
                : 'border-[var(--border-color)] text-[var(--text-secondary)]'
            }`}
          >
            <span>Boxes ({visibleRegions.length})</span>
          </button>

          <div className="flex items-center border border-[var(--border-color)] rounded-lg bg-[var(--bg-surface-elevated)]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-xs font-mono-tabular text-[var(--text-primary)]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))))}
              className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="p-1.5 border-l border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[#F59E0B] dark:hover:text-[#EAB308] cursor-pointer"
              aria-label="Reset zoom and pan"
              title="Reset view"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Mode Hint Bar */}
      {mode === 'annotate' ? (
        <div className="px-4 py-2.5 bg-[#F59E0B]/10 dark:bg-[#EAB308]/10 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--accent-gold)] font-medium">
            Click and drag directly on the clear inspected image to box a custom defect region.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-md px-2 py-1">
              <Tag className="w-3 h-3 text-[var(--accent-gold)]" />
              <input
                type="text"
                value={draftTag}
                onChange={(e) => setDraftTag(e.target.value)}
                placeholder="Defect tag label"
                className="w-32 bg-transparent text-xs text-[var(--text-primary)] focus:outline-none"
              />
            </div>
            <div className="hidden lg:flex items-center gap-1">
              {QUICK_DEFECT_TAGS.slice(0, 4).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setDraftTag(tag)}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium border cursor-pointer transition-colors ${
                    draftTag === tag
                      ? 'border-[var(--accent-gold)] bg-[#E5B84B]/20 text-[var(--accent-gold)]'
                      : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 border-l border-[var(--border-color)] pl-2">
              <button
                type="button"
                onClick={() => setDraftStrokeColor('#E5B84B')}
                className={`w-4 h-4 rounded-full bg-[#E5B84B] cursor-pointer ${
                  draftStrokeColor === '#E5B84B' ? 'ring-2 ring-offset-1 ring-[#E5B84B]' : 'opacity-65'
                }`}
                title="Gold box (#E5B84B)"
                aria-label="Use gold annotation box"
              />
              <button
                type="button"
                onClick={() => setDraftStrokeColor('#EF4444')}
                className={`w-4 h-4 rounded-full bg-[#EF4444] cursor-pointer ${
                  draftStrokeColor === '#EF4444' ? 'ring-2 ring-offset-1 ring-[#EF4444]' : 'opacity-65'
                }`}
                title="Crimson box (#EF4444)"
                aria-label="Use crimson annotation box"
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="px-4 py-1.5 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-color)] text-[11px] text-[var(--text-secondary)] flex items-center justify-between gap-2">
          <span>
            {mode === 'slider'
              ? 'Drag the glowing gold divider left/right to compare Before (Master) vs After (Inspected)'
              : mode === 'difference'
                ? 'Crisp inspected bottle at natural tones with localized crimson/gold pixel-difference contours'
                : 'Drag image to pan · Ctrl/Cmd + scroll or zoom buttons to inspect detail'}
          </span>
          {selectedRegion && (
            <span className="font-mono-tabular text-[var(--accent-gold)] truncate">
              Focused: D{selectedRegionIdx + 1} · {selectedRegion.classification} ({selectedRegion.areaName})
            </span>
          )}
        </div>
      )}

      {/* Stage Viewport */}
      <div className="p-4 bg-[var(--bg-surface-elevated)]" onWheel={handleWheelZoom}>
        {mode === 'side-by-side' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">
                  01. Master Reference Image
                </span>
                <span className="font-mono-tabular">Clean Master</span>
              </div>
              <div
                ref={leftStageRef}
                onMouseDown={startPan}
                onMouseMove={movePan}
                onMouseUp={endPan}
                onMouseLeave={endPan}
                style={{ aspectRatio }}
                className="relative w-full overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] cursor-grab active:cursor-grabbing select-none"
              >
                <div style={transformStyle} className="relative w-full h-full">
                  <img
                    src={originalUrl}
                    alt="Master reference product"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    style={CRISP_IMG_STYLE}
                    onLoad={(e) =>
                      setOrigNatural({
                        w: e.currentTarget.naturalWidth || imageWidth || 960,
                        h: e.currentTarget.naturalHeight || imageHeight || 720,
                      })
                    }
                    className="w-full h-full object-contain"
                  />
                  {renderRectBoxOverlay(leftRect, true)}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">
                  02. Test / Inspected Image
                </span>
                <span className="font-mono-tabular">{visibleRegions.length} localized</span>
              </div>
              <div
                ref={rightStageRef}
                onMouseDown={startPan}
                onMouseMove={movePan}
                onMouseUp={endPan}
                onMouseLeave={endPan}
                style={{ aspectRatio }}
                className="relative w-full overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] cursor-grab active:cursor-grabbing select-none"
              >
                <div style={transformStyle} className="relative w-full h-full">
                  <img
                    src={actualUrl}
                    alt="Actual inspected product"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    style={CRISP_IMG_STYLE}
                    onLoad={(e) =>
                      setActNatural({
                        w: e.currentTarget.naturalWidth || imageWidth || 960,
                        h: e.currentTarget.naturalHeight || imageHeight || 720,
                      })
                    }
                    className="w-full h-full object-contain"
                  />
                  {renderRectBoxOverlay(rightRect, false)}
                </div>
              </div>
            </div>
          </div>
        )}

        {mode === 'slider' && (
          <div className="max-w-4xl mx-auto">
            <div
              ref={setSliderStageRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setIsSliding(true);
                updateSliderFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (isSliding) updateSliderFromClientX(e.clientX);
              }}
              onPointerUp={() => setIsSliding(false)}
              onPointerCancel={() => setIsSliding(false)}
              style={{ aspectRatio }}
              className="relative w-full overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] select-none cursor-ew-resize touch-none"
            >
              <div style={transformStyle} className="relative w-full h-full">
                {/* Base Layer (Right Side): Crisp Inspected Bottle + Localized Bounding Boxes */}
                <img
                  src={actualUrl}
                  alt="After inspected bottle"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  style={CRISP_IMG_STYLE}
                  onLoad={(e) =>
                    setActNatural({
                      w: e.currentTarget.naturalWidth || imageWidth || 960,
                      h: e.currentTarget.naturalHeight || imageHeight || 720,
                    })
                  }
                  className="w-full h-full object-contain"
                />
                {renderRectBoxOverlay(sliderActRect, false)}

                {/* Clipped Curtain (Left Side): Crisp Master Reference with opaque backing so zero ghosting */}
                <div
                  style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                  className="absolute inset-0 bg-[var(--bg-surface)] pointer-events-none"
                >
                  <img
                    src={originalUrl}
                    alt="Before reference master"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    style={CRISP_IMG_STYLE}
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>

              {/* Glowing Gold Vertical Divider Handle */}
              <div
                style={{
                  left: `${sliderPos}%`,
                  boxShadow: '0 0 14px rgba(229, 184, 75, 0.9)',
                }}
                className="absolute inset-y-0 w-0.5 bg-[#E5B84B] pointer-events-none"
              >
                <div
                  style={{ boxShadow: '0 0 18px rgba(229, 184, 75, 0.65)' }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[var(--bg-surface)] border-2 border-[#E5B84B] text-[#E5B84B] flex items-center justify-center"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
              </div>

              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#090C12]/80 border border-white/10 text-[#F8FAFC] text-[11px] font-medium pointer-events-none">
                Before · Reference Master
              </div>
              <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#090C12]/80 border border-[#E5B84B]/40 text-[#E5B84B] text-[11px] font-medium pointer-events-none">
                After · Inspected ({visibleRegions.length})
              </div>
            </div>
          </div>
        )}

        {(mode === 'difference' || mode === 'annotate') && (
          <div className="max-w-4xl mx-auto">
            <div
              ref={singleStageRef}
              onMouseDown={mode === 'annotate' ? handleAnnotateDown : startPan}
              onMouseMove={mode === 'annotate' ? handleAnnotateMove : movePan}
              onMouseUp={mode === 'annotate' ? handleAnnotateUp : endPan}
              onMouseLeave={mode === 'annotate' ? handleAnnotateUp : endPan}
              style={{ aspectRatio }}
              className={`relative w-full overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] select-none ${
                mode === 'annotate' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
              }`}
            >
              <div style={transformStyle} className="relative w-full h-full">
                <img
                  src={actualUrl}
                  alt={
                    mode === 'difference'
                      ? 'Inspected bottle with localized pixel-difference contours'
                      : 'Inspected bottle annotation canvas'
                  }
                  referrerPolicy="no-referrer"
                  draggable={false}
                  style={{
                    opacity: mode === 'difference' ? 0.85 : 1,
                    filter: 'none',
                    mixBlendMode: 'normal',
                  }}
                  onLoad={(e) =>
                    setActNatural({
                      w: e.currentTarget.naturalWidth || imageWidth || 960,
                      h: e.currentTarget.naturalHeight || imageHeight || 720,
                    })
                  }
                  className="w-full h-full object-contain"
                />
                {renderRectBoxOverlay(singleActRect, false, true)}
              </div>

              {mode === 'difference' && (
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#090C12]/80 border border-[#EF4444]/40 text-[#F8FAFC] text-[11px] font-medium pointer-events-none">
                  Localized Pixel Difference · {visibleRegions.length} cluster
                  {visibleRegions.length === 1 ? '' : 's'}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Selected Defect Corresponding Area Comparator (Master vs Test Zoom Crop) */}
      {selectedRegion && (
        <div className="p-4 border-t border-[var(--border-color)] bg-[var(--bg-surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Crosshair className="w-4 h-4 text-[var(--accent-gold)]" />
              <span>
                D{selectedRegionIdx + 1} Close-Up Comparison: {selectedRegion.classification}
              </span>
            </div>
            <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
              Affected Section: {selectedRegion.areaName}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-stretch">
            <RegionCropPreview
              imageUrl={originalUrl}
              bbox={selectedRegion.bbox}
              label="Master Reference (Corresponding Area)"
              borderColor="#10B981"
            />
            <RegionCropPreview
              imageUrl={actualUrl}
              bbox={selectedRegion.bbox}
              label="Test Product (Flagged Area)"
              borderColor={getBoxVisualTokens(selectedRegion, true).stroke}
            />
            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] p-3 flex flex-col justify-between gap-2 text-xs">
              <div className="space-y-1.5">
                <div>
                  <span className="font-semibold text-[var(--text-secondary)]">Location: </span>
                  <span className="text-[var(--text-primary)]">
                    {selectedRegion.locationDescription || selectedRegion.areaName}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[#10B981]">Expected: </span>
                  <span className="text-[var(--text-primary)]">
                    {selectedRegion.expectedCondition || 'Matches Master Reference'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[#EF4444]">Observed: </span>
                  <span className="text-[var(--text-primary)]">
                    {selectedRegion.actualCondition || selectedRegion.evidenceNote || 'Visual deviation'}
                  </span>
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--border-color)] font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                Measurement: {selectedRegion.measurementStatus || 'Measurement unavailable'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
