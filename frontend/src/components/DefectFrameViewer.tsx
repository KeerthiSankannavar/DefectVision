import { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ScanEye,
  XCircle,
} from 'lucide-react';
import type { DefectHunterFrameResult, DefectRegion } from '../types';

interface DefectFrameViewerProps {
  result: DefectHunterFrameResult;
}

function getBoxStroke(region: DefectRegion): string {
  if (region.severity === 'critical' || region.severity === 'high') return '#E11D48';
  if (region.severity === 'moderate') return '#EAB308';
  return '#10B981';
}

export function DefectFrameViewer({ result }: DefectFrameViewerProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    result.defects[0]?.id || null,
  );

  const isPass = result.verdict === 'PASS';
  const exp = result.expiryInspection;
  const showExpiryBox = Boolean(
    exp &&
      exp.bbox &&
      exp.bbox.width > 0.01 &&
      exp.bbox.height > 0.01 &&
      exp.status !== 'not_applicable',
  );

  return (
    <div className="space-y-4">
      {/* PASS / REJECT Verdict Banner */}
      <div
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isPass
            ? 'border-[#10B981]/50 bg-[#10B981]/10'
            : 'border-[#E11D48]/50 bg-[#E11D48]/10'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          {isPass ? (
            <CheckCircle2 className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
          ) : (
            <XCircle className="w-5 h-5 text-[#E11D48] shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-sm font-bold tracking-wide ${
                  isPass ? 'text-[#10B981]' : 'text-[#E11D48]'
                }`}
              >
                {result.verdict}
              </span>
              <span aria-hidden="true" className="text-[var(--text-secondary)]">
                ·
              </span>
              <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {result.detectedProductName || (result.productDetected ? 'Detected Product' : 'No Product in Gate')}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {result.verdictReason}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular text-[var(--text-secondary)] shrink-0">
          {result.timestampSec !== null && (
            <span>@ {result.timestampSec.toFixed(1)}s</span>
          )}
          <span>Products: {result.productsDetectedCount}</span>
          <span>Defects: {result.defects.length}</span>
          <span>{result.processingMs} ms</span>
        </div>
      </div>

      {/* Captured Frame with SVG Defect Bounding Boxes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#222C40] flex items-center justify-between text-xs text-[#94A3B8]">
            <div className="flex items-center gap-2">
              <ScanEye className="w-3.5 h-3.5 text-[#EAB308]" />
              <span className="font-medium text-[var(--text-primary)]">
                Inspected Frame &amp; Bounding Boxes
              </span>
            </div>
            <span className="font-mono-tabular">
              {result.imageWidth}×{result.imageHeight} · Sharpness {result.imageMetrics.sharpness}
            </span>
          </div>

          <div className="relative w-full aspect-video bg-[var(--bg-surface-elevated)] flex items-center justify-center overflow-hidden">
            <img
              src={result.frameUrl}
              alt="Inspected camera or video frame"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
            <svg
              viewBox={`0 0 ${result.imageWidth} ${result.imageHeight}`}
              preserveAspectRatio="xMidYMid meet"
              className="absolute inset-0 w-full h-full pointer-events-none"
            >
              {result.defects.map((region, idx) => {
                const x = region.bbox.x * result.imageWidth;
                const y = region.bbox.y * result.imageHeight;
                const w = region.bbox.width * result.imageWidth;
                const h = region.bbox.height * result.imageHeight;
                const color = getBoxStroke(region);
                const isSelected = selectedId === region.id;
                const label = `#${idx + 1} ${region.classification}`;
                const tagY = Math.max(22, y - 4);
                return (
                  <g
                    key={region.id}
                    className="pointer-events-auto cursor-pointer"
                    onClick={() => setSelectedId(region.id)}
                  >
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      fill={isSelected ? `${color}28` : 'none'}
                      stroke={color}
                      strokeWidth={isSelected ? 4 : 2.5}
                    />
                    <rect
                      x={x}
                      y={tagY - 18}
                      width={Math.min(result.imageWidth - x, Math.max(90, label.length * 7.2 + 12))}
                      height={18}
                      fill={color}
                      rx={2}
                    />
                    <text
                      x={x + 5}
                      y={tagY - 5}
                      fill="#FFFFFF"
                      fontSize="11"
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                      fontWeight="700"
                    >
                      {label.slice(0, 34)}
                    </text>
                  </g>
                );
              })}

              {showExpiryBox && exp?.bbox && (
                <g>
                  <rect
                    x={exp.bbox.x * result.imageWidth}
                    y={exp.bbox.y * result.imageHeight}
                    width={exp.bbox.width * result.imageWidth}
                    height={exp.bbox.height * result.imageHeight}
                    fill="none"
                    stroke="#EAB308"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                  />
                  <rect
                    x={exp.bbox.x * result.imageWidth}
                    y={Math.max(20, exp.bbox.y * result.imageHeight - 18)}
                    width={96}
                    height={16}
                    fill="#F59E0B"
                    rx={2}
                  />
                  <text
                    x={exp.bbox.x * result.imageWidth + 5}
                    y={Math.max(20, exp.bbox.y * result.imageHeight - 18) + 12}
                    fill="#FFFFFF"
                    fontSize="10"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fontWeight="700"
                  >
                    EXPIRY OCR
                  </text>
                </g>
              )}
            </svg>
          </div>

          {result.imageMetrics.blurWarning && (
            <div className="px-4 py-2 bg-[#F59E0B]/15 border-t border-[#F59E0B]/30 flex items-center gap-2 text-xs text-[#EAB308]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Low sharpness or dark exposure detected in this frame (brightness {result.imageMetrics.brightness}/255). Re-capture steady frame if fine text is blurry.
              </span>
            </div>
          )}
        </div>

        {/* Right: Expiry-Date Inspection & Defect List */}
        <div className="lg:col-span-5 space-y-4">
          {/* Expiry-Date Inspection Box */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <CalendarClock className="w-4 h-4 text-[var(--accent-gold)]" />
                <span>Expiry-Date Inspection</span>
              </div>
              <span
                className={`text-[11px] font-mono-tabular font-bold uppercase ${
                  exp?.status === 'valid'
                    ? 'text-[#10B981]'
                    : exp?.status === 'expired' || exp?.status === 'date_mismatch'
                      ? 'text-[#E11D48]'
                      : exp?.status === 'not_applicable'
                        ? 'text-[var(--text-secondary)]'
                        : 'text-[var(--accent-gold)]'
                }`}
              >
                {exp?.displayStatusLabel || 'NOT APPLICABLE'}
              </span>
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              {exp?.note || 'No shelf-life marking detected in this frame.'}
            </p>

            {exp && exp.status !== 'not_applicable' && (
              <div className="grid grid-cols-2 gap-2 pt-1 text-xs font-mono-tabular">
                <div className="px-2.5 py-1.5 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
                  <span className="text-[10px] text-[var(--text-secondary)] block">EXP Stamp</span>
                  <span className="text-[var(--text-primary)]">
                    {exp.detectedExpiryText || '—'}
                  </span>
                </div>
                <div className="px-2.5 py-1.5 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
                  <span className="text-[10px] text-[var(--text-secondary)] block">Parsed Date / Rem</span>
                  <span className="text-[var(--text-primary)]">
                    {exp.parsedExpiryIsoDate || '—'}
                    {exp.daysRemaining !== null ? ` (${exp.daysRemaining}d)` : ''}
                  </span>
                </div>
                {(exp.manufacturingDateText || exp.batchLotCode) && (
                  <>
                    <div className="px-2.5 py-1.5 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
                      <span className="text-[10px] text-[var(--text-secondary)] block">MFG Date</span>
                      <span className="text-[var(--text-primary)]">
                        {exp.manufacturingDateText || '—'}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
                      <span className="text-[10px] text-[var(--text-secondary)] block">Batch / Lot</span>
                      <span className="text-[var(--text-primary)]">
                        {exp.batchLotCode || '—'}
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Detected Defects Breakdown */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
              <span>Detected Defects ({result.defects.length})</span>
              <span className="font-mono-tabular font-normal text-[var(--text-secondary)]">
                {result.detectedProductCategory || 'Industrial Inspection'}
              </span>
            </div>

            {result.defects.length === 0 ? (
              <div className="py-5 text-center text-xs text-[#10B981] bg-[#10B981]/10 rounded-lg border border-[#10B981]/30">
                No surface, assembly, dimensional, or label defects detected in this frame.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {result.defects.map((defect, idx) => {
                  const isSelected = selectedId === defect.id;
                  const sevText = (defect.severity || 'moderate').toUpperCase();
                  const sevColor =
                    defect.severity === 'critical' || defect.severity === 'high'
                      ? 'text-[#E11D48]'
                      : defect.severity === 'moderate'
                        ? 'text-[var(--accent-gold)]'
                        : 'text-[#10B981]';

                  return (
                    <button
                      key={defect.id}
                      type="button"
                      onClick={() => setSelectedId(defect.id)}
                      className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer space-y-1.5 ${
                        isSelected
                          ? 'border-[var(--accent-gold)] bg-[var(--bg-surface-elevated)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-surface-elevated)] hover:border-[#F59E0B]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          #{idx + 1} {defect.classification}
                        </span>
                        <span className={`text-[11px] font-mono-tabular font-bold ${sevColor}`}>
                          {sevText}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center gap-1.5">
                        <span>{defect.defectCategory || 'Surface'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{defect.areaName}</span>
                        {typeof defect.confidence === 'number' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              Conf {(defect.confidence * 100).toFixed(0)}%
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-primary)]">
                        {defect.actualCondition}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Action: {defect.recommendedAction}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
