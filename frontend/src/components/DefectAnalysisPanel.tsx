import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Trash2,
  Cpu,
  ScanLine,
  Crosshair,
  AlertTriangle,
  Sparkles,
  MapPin,
  ShieldAlert,
  Ruler,
  Wrench,
  CalendarClock,
} from 'lucide-react';
import {
  DEFECT_TAXONOMY,
  type DefectCategoryGroup,
  type DefectRegion,
  type DefectSeverity,
  type DetectionEngineType,
  type ExpiryDateInspection,
  type ExpiryStatus,
  type SeverityCriteria,
} from '../types';

interface DefectAnalysisPanelProps {
  detectionEngine: DetectionEngineType;
  modelName: string | null;
  runtimeBackend?: string;
  alignmentApplied: boolean;
  lightingNormalized?: boolean;
  differencePercentage: number;
  imageWidth: number;
  imageHeight: number;
  detectedProductName?: string | null;
  detectedProductModel?: string | null;
  detectedProductCategory?: string | null;
  aiEnrichmentApplied?: boolean;
  aiEnrichmentModel?: string | null;
  aiEnrichmentNote?: string | null;
  environmentalVarianceNote?: string | null;
  severityCriteria?: SeverityCriteria;
  expiryInspection?: ExpiryDateInspection | null;
  regions: DefectRegion[];
  selectedRegionId: string | null;
  onSelectRegion: (id: string) => void;
  onUpdateRegion: (id: string, patch: Partial<DefectRegion>) => void;
  onDeleteManualRegion: (id: string) => void;
  readOnly?: boolean;
}

const SEVERITY_OPTIONS: Array<{
  value: Exclude<DefectSeverity, null>;
  label: string;
  hint: string;
}> = [
  { value: 'low', label: 'Low', hint: 'Minor / cosmetic' },
  { value: 'moderate', label: 'Moderate', hint: 'Noticeable quality impact' },
  { value: 'high', label: 'High', hint: 'Major / functional impact' },
  { value: 'critical', label: 'Critical', hint: 'Immediate review required' },
];

const CATEGORY_TABS: Array<'All' | DefectCategoryGroup> = [
  'All',
  'Dimensional & Geometric',
  'Surface',
  'Assembly & Component',
  'Identification & Specification',
];

function severityBadgeClass(sev: DefectSeverity): string {
  if (sev === 'critical') {
    return 'bg-[#7F1D1D] text-white border-[#7F1D1D]';
  }
  if (sev === 'high') {
    return 'bg-[#E11D48]/15 text-[#E11D48] dark:text-[#FB7185] border-[#E11D48]/40';
  }
  if (sev === 'moderate') {
    return 'bg-[#F59E0B]/15 text-[var(--accent-gold)] border-[#F59E0B]/40 dark:border-[#EAB308]/40';
  }
  if (sev === 'low') {
    return 'bg-[#10B981]/15 text-[#10B981] dark:text-[#34D399] border-[#10B981]/40';
  }
  return 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-[var(--border-color)]';
}

function expiryBadgeMeta(status: ExpiryStatus): {
  label: string;
  badgeClass: string;
  cardClass: string;
} {
  if (status === 'expired' || status === 'date_mismatch') {
    return {
      label: status === 'date_mismatch' ? 'DATE MISMATCH' : 'EXPIRED',
      badgeClass: 'bg-[#7F1D1D] text-white border-[#7F1D1D]',
      cardClass: 'border-[#E11D48]/45 bg-[#E11D48]/10',
    };
  }
  if (status === 'expiring_soon') {
    return {
      label: 'NEAR EXPIRY',
      badgeClass: 'bg-[#F59E0B] text-white border-[#F59E0B]',
      cardClass: 'border-[#F59E0B]/45 bg-[#F59E0B]/10',
    };
  }
  if (status === 'unreadable' || status === 'manual_review' || status === 'date_missing') {
    return {
      label: status === 'date_missing' ? 'DATE MISSING' : 'UNREADABLE STAMP',
      badgeClass: 'bg-[#E11D48] text-white border-[#E11D48]',
      cardClass: 'border-[#E11D48]/40 bg-[#E11D48]/10',
    };
  }
  if (status === 'valid') {
    return {
      label: 'VALID SHELF-LIFE',
      badgeClass: 'bg-[#10B981] text-white border-[#10B981]',
      cardClass: 'border-[#10B981]/45 bg-[#10B981]/10',
    };
  }
  return {
    label: 'NOT VISIBLE IN VIEW',
    badgeClass: 'bg-[#64748B] text-white border-[#64748B]',
    cardClass: 'border-[var(--border-color)] bg-[var(--bg-surface)]',
  };
}

export function DefectAnalysisPanel({
  detectionEngine,
  modelName,
  runtimeBackend,
  alignmentApplied,
  lightingNormalized = true,
  differencePercentage,
  imageWidth,
  imageHeight,
  detectedProductName,
  detectedProductModel,
  detectedProductCategory,
  aiEnrichmentApplied,
  aiEnrichmentModel,
  aiEnrichmentNote,
  environmentalVarianceNote,
  severityCriteria,
  expiryInspection,
  regions = [],
  selectedRegionId,
  onSelectRegion,
  onUpdateRegion,
  onDeleteManualRegion,
  readOnly = false,
}: DefectAnalysisPanelProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | DefectCategoryGroup>('All');

  const safeRegions = Array.isArray(regions) ? regions : [];
  const safeDiffPct = Number.isFinite(Number(differencePercentage))
    ? Number(differencePercentage)
    : 0;
  const confirmedCount = safeRegions.filter(
    (r) => r.status === 'confirmed' || r.status === 'manual',
  ).length;
  const activeRegions = safeRegions.filter((r) => r.status !== 'rejected');
  const criticalCount = activeRegions.filter((r) => r.severity === 'critical').length;
  const highCount = activeRegions.filter((r) => r.severity === 'high').length;
  const moderateCount = activeRegions.filter((r) => r.severity === 'moderate').length;
  const lowCount = activeRegions.filter((r) => r.severity === 'low').length;

  const filteredRegions =
    categoryFilter === 'All'
      ? safeRegions
      : safeRegions.filter((r) => (r.defectCategory || 'Unclassified') === categoryFilter);

  return (
    <div className="space-y-4">
      {/* Transparent Engine & Recognition Banner */}
      <div
        className={`rounded-xl border p-4 ${
          detectionEngine === 'yolo'
            ? 'bg-[#10B981]/10 border-[#10B981]/40'
            : 'bg-[var(--bg-surface)] border-[var(--border-color)]'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--accent-gold)]">
            {detectionEngine === 'yolo' ? (
              <Cpu className="w-4 h-4" />
            ) : (
              <ScanLine className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <span>
                {detectionEngine === 'yolo'
                  ? `Trained YOLO Model (${modelName || 'Custom Weights'})`
                  : 'Aligned Illumination-Compensated CV Engine'}
              </span>
              {aiEnrichmentApplied && aiEnrichmentModel && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#F59E0B]/40 dark:border-[#EAB308]/40 bg-[#F59E0B]/10 dark:bg-[#EAB308]/10 text-[10px] font-mono-tabular text-[var(--accent-gold)]">
                  <Sparkles className="w-3 h-3" />
                  AI Vision: {aiEnrichmentModel}
                </span>
              )}
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {aiEnrichmentApplied
                ? 'Images were aligned and illumination-normalized before AI multimodal evaluation across Dimensional, Surface, Assembly, and Identification & Specification conformity checks.'
                : 'Regions represent aligned pixel-level deviations between the Master Reference and Test images. Area names reflect spatial locations and can be edited inline.'}
            </p>

            {environmentalVarianceNote && (
              <p className="text-[11px] text-[#10B981] dark:text-[#34D399] flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>Lighting / Angle / Background Tolerance: {environmentalVarianceNote}</span>
              </p>
            )}

            {aiEnrichmentNote && (
              <p className="text-[11px] text-[var(--accent-gold)] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{aiEnrichmentNote}</span>
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular text-[var(--text-secondary)] pt-0.5">
              <span>Alignment: {alignmentApplied ? 'Shift-Aligned' : 'Normalized Match'}</span>
              <span>·</span>
              <span>Lighting Norm: {lightingNormalized ? 'On' : 'Off'}</span>
              <span>·</span>
              <span>
                {imageWidth}×{imageHeight} px
              </span>
              {runtimeBackend && (
                <>
                  <span>·</span>
                  <span>{runtimeBackend}</span>
                </>
              )}
              {detectedProductCategory && (
                <>
                  <span>·</span>
                  <span className="text-[var(--text-primary)]">
                    Category: {detectedProductCategory}
                  </span>
                </>
              )}
              {detectedProductName && (
                <>
                  <span>·</span>
                  <span className="text-[var(--text-primary)]">
                    Product: {detectedProductName}
                  </span>
                </>
              )}
              {detectedProductModel && (
                <>
                  <span>·</span>
                  <span className="text-[var(--text-primary)]">
                    Model: {detectedProductModel}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Expiry Date & Shelf-Life Validation (OCR) */}
      {expiryInspection &&
        (expiryInspection.status !== 'not_applicable' ||
          expiryInspection.ocrApplied ||
          expiryInspection.detectedExpiryText ||
          expiryInspection.paoPeriodMonths !== null) &&
        (() => {
          const meta = expiryBadgeMeta(expiryInspection.status);
          return (
            <div className={`rounded-xl border p-4 ${meta.cardClass}`}>
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--accent-gold)]">
                  <CalendarClock className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Expiry Date &amp; Shelf-Life Validation
                      </span>
                      {expiryInspection.ocrApplied && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono-tabular border border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[var(--accent-gold)]">
                          {expiryInspection.ocrEngine || 'OCR'}
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono-tabular font-semibold uppercase border ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>

                  <p className="text-xs text-[var(--text-primary)]">
                    {expiryInspection.note}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                    <span>
                      EXP:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {expiryInspection.detectedExpiryText || '—'}
                      </strong>
                    </span>
                    {expiryInspection.parsedExpiryIsoDate && (
                      <span>
                        ISO:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {expiryInspection.parsedExpiryIsoDate}
                        </strong>
                      </span>
                    )}
                    {expiryInspection.daysRemaining !== null && (
                      <span>
                        Remaining:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {expiryInspection.daysRemaining}d
                        </strong>
                      </span>
                    )}
                    {expiryInspection.manufacturingDateText && (
                      <span>
                        MFG:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {expiryInspection.manufacturingDateText}
                        </strong>
                      </span>
                    )}
                    {expiryInspection.batchLotCode && (
                      <span>
                        Lot:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {expiryInspection.batchLotCode}
                        </strong>
                      </span>
                    )}
                    {expiryInspection.paoPeriodMonths !== null && (
                      <span>
                        PAO:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {expiryInspection.paoPeriodMonths}M
                        </strong>
                      </span>
                    )}
                  </div>

                  {expiryInspection.ocrExtractedLines &&
                    expiryInspection.ocrExtractedLines.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                          OCR Lines:
                        </span>
                        {expiryInspection.ocrExtractedLines.map((line, i) => (
                          <code
                            key={i}
                            className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[10px] font-mono-tabular text-[var(--text-primary)]"
                          >
                            {line}
                          </code>
                        ))}
                      </div>
                    )}
                </div>
              </div>
            </div>
          );
        })()}

      {/* Quantitative Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-3.5">
          <div className="text-xs text-[var(--text-secondary)]">Total Defects</div>
          <div className="font-mono-tabular text-2xl font-semibold mt-1 text-[var(--text-primary)]">
            {activeRegions.length}
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-3.5">
          <div className="text-xs text-[var(--text-secondary)]">Difference Area</div>
          <div
            className={`font-mono-tabular text-2xl font-semibold mt-1 ${
              safeDiffPct > 2
                ? 'text-[#E11D48]'
                : safeDiffPct > 0.4
                  ? 'text-[var(--accent-gold)]'
                  : 'text-[#10B981]'
            }`}
          >
            {safeDiffPct.toFixed(2)}%
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-3.5">
          <div className="text-xs text-[var(--text-secondary)]">Confirmed</div>
          <div className="font-mono-tabular text-2xl font-semibold mt-1 text-[#10B981]">
            {confirmedCount}
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-3.5">
          <div className="text-xs text-[var(--text-secondary)]">Severity (C/H/M/L)</div>
          <div className="font-mono-tabular text-lg font-semibold mt-1.5 flex items-center gap-1">
            <span className="text-[#E11D48]">{criticalCount}</span>
            <span className="text-xs text-[var(--text-secondary)]">/</span>
            <span className="text-[#E11D48]">{highCount}</span>
            <span className="text-xs text-[var(--text-secondary)]">/</span>
            <span className="text-[var(--accent-gold)]">{moderateCount}</span>
            <span className="text-xs text-[var(--text-secondary)]">/</span>
            <span className="text-[#10B981]">{lowCount}</span>
          </div>
        </div>
      </div>

      {/* Defect Regions Interactive List */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-color)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              Detected Defects &amp; Conformity Issues
            </h3>
            {severityCriteria && (
              <span className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                Tol ≤ {severityCriteria.maxAllowedDiffPct ?? 1.5}% · Low ≤{' '}
                {severityCriteria.lowMaxAreaPct}% · Mod ≤ {severityCriteria.moderateMaxAreaPct}% ·
                High ≤ {severityCriteria.highMaxAreaPct ?? 5}%
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {CATEGORY_TABS.map((cat) => {
              const count =
                cat === 'All'
                  ? safeRegions.length
                  : safeRegions.filter((r) => (r.defectCategory || 'Unclassified') === cat).length;
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--bg-surface-elevated)] text-[var(--accent-gold)] border border-[var(--border-color)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {filteredRegions.length === 0 ? (
          <div className="p-8 text-center">
            <CheckCircle2 className="w-8 h-8 text-[#10B981] mx-auto mb-2" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {safeRegions.length === 0
                ? 'No physical or specification defects detected'
                : `No defects in "${categoryFilter}" category`}
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              {safeRegions.length === 0
                ? 'Lighting, camera angle, and background variations were compensated. Adjust sensitivity or use Draw Defect mode to annotate manually.'
                : 'Select another category filter above to inspect remaining findings.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-color)] max-h-[660px] overflow-y-auto">
            {filteredRegions.map((region) => {
              const origIndex = safeRegions.findIndex((r) => r.id === region.id);
              const isSelected = region.id === selectedRegionId;
              const statusLabel =
                region.status === 'confirmed'
                  ? 'Confirmed'
                  : region.status === 'rejected'
                    ? 'Rejected'
                    : region.status === 'manual'
                      ? 'Manual'
                      : 'Pending';

              const statusColor =
                region.status === 'confirmed' || region.status === 'manual'
                  ? 'text-[#10B981]'
                  : region.status === 'rejected'
                    ? 'text-[var(--text-secondary)]'
                    : 'text-[#E11D48]';

              return (
                <div
                  key={region.id}
                  onClick={() => onSelectRegion(region.id)}
                  className={`p-4 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--bg-surface-elevated)]'
                      : 'hover:bg-[var(--bg-surface-elevated)]/70'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                        <span className="font-mono-tabular text-[var(--accent-gold)]">
                          #{origIndex + 1}
                        </span>
                        <span className={region.status === 'rejected' ? 'line-through opacity-65' : ''}>
                          {region.classification}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono-tabular uppercase border ${severityBadgeClass(region.severity)}`}
                        >
                          {region.severity || 'Unassigned'}
                        </span>
                        {region.isConformityIssue && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-gold)]">
                            <ShieldAlert className="w-3 h-3" />
                            Conformity Issue
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] mt-1">
                        <span>{region.defectCategory || 'Unclassified'}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                          <MapPin className="w-3 h-3 text-[var(--accent-gold)]" />
                          {region.areaName || 'Detected Region'}
                        </span>
                        <span>·</span>
                        <span className={`font-mono-tabular ${statusColor}`}>{statusLabel}</span>
                        <span>·</span>
                        <span className="font-mono-tabular">
                          Conf:{' '}
                          {region.confidence !== null
                            ? `${(region.confidence * 100).toFixed(1)}%`
                            : 'N/A'}
                        </span>
                      </div>
                    </div>

                    {!readOnly && (
                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onUpdateRegion(region.id, { status: 'confirmed' })}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                            region.status === 'confirmed'
                              ? 'bg-[#10B981] text-white border-[#10B981]'
                              : 'border-[var(--border-color)] text-[#10B981] hover:bg-[#10B981]/10'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirm</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onUpdateRegion(region.id, { status: 'rejected' })}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                            region.status === 'rejected'
                              ? 'bg-[#64748B] text-white border-[#64748B]'
                              : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-[#E11D48]/10 hover:text-[#E11D48]'
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>

                        {region.source === 'manual' && (
                          <button
                            type="button"
                            onClick={() => onDeleteManualRegion(region.id)}
                            className="p-1.5 rounded-md border border-[var(--border-color)] text-[#E11D48] hover:bg-[#E11D48]/10 cursor-pointer"
                            title="Delete manual annotation"
                            aria-label="Delete manual annotation"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Expanded Structured Industrial Details & Reviewer Controls */}
                  {isSelected && (
                    <div
                      className="mt-3 pt-3 border-t border-[var(--border-color)] grid grid-cols-1 sm:grid-cols-2 gap-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] p-2.5 text-xs">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#10B981] mb-1">
                            Expected Reference Condition
                          </div>
                          <div className="text-[var(--text-primary)]">
                            {region.expectedCondition ||
                              'Conforms to Master Reference geometry and specification.'}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] p-2.5 text-xs">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#E11D48] mb-1">
                            Actual Observed Condition
                          </div>
                          <div className="text-[var(--text-primary)]">
                            {region.actualCondition ||
                              region.evidenceNote ||
                              'Visual deviation detected on inspected unit.'}
                          </div>
                        </div>
                      </div>

                      <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] p-2.5 text-xs flex items-start gap-2">
                          <Wrench className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0 mt-0.5" />
                          <div>
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-0.5">
                              Recommended Corrective Action
                            </div>
                            <div className="text-[var(--text-primary)]">
                              {region.recommendedAction ||
                                'Verify component against master standard and route for rework or quarantine.'}
                            </div>
                          </div>
                        </div>
                        <div className="rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] p-2.5 text-xs flex items-start gap-2">
                          <Ruler className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0 mt-0.5" />
                          <div>
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-0.5">
                              Dimensional Measurement
                            </div>
                            <div className="font-mono-tabular text-[var(--text-primary)]">
                              {region.measurementStatus || 'Measurement unavailable'}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          Affected Section / Area Name
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={region.areaName || ''}
                          onChange={(e) =>
                            onUpdateRegion(region.id, { areaName: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          Defect Category
                        </label>
                        <select
                          disabled={readOnly}
                          value={region.defectCategory || 'Unclassified'}
                          onChange={(e) =>
                            onUpdateRegion(region.id, {
                              defectCategory: e.target.value as DefectCategoryGroup,
                              isConformityIssue:
                                e.target.value === 'Identification & Specification',
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)]"
                        >
                          {Object.keys(DEFECT_TAXONOMY).map((group) => (
                            <option key={group} value={group}>
                              {group}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          Defect Classification
                        </label>
                        <select
                          disabled={readOnly}
                          value={region.classification}
                          onChange={(e) => {
                            const val = e.target.value;
                            const matchedGroup = (
                              Object.entries(DEFECT_TAXONOMY) as Array<
                                [DefectCategoryGroup, readonly string[]]
                              >
                            ).find(([, list]) => list.includes(val))?.[0];
                            onUpdateRegion(region.id, {
                              classification: val,
                              ...(matchedGroup
                                ? {
                                    defectCategory: matchedGroup,
                                    isConformityIssue:
                                      matchedGroup === 'Identification & Specification',
                                  }
                                : {}),
                            });
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)]"
                        >
                          {!Object.values(DEFECT_TAXONOMY)
                            .flat()
                            .includes(region.classification) && (
                            <option value={region.classification}>{region.classification}</option>
                          )}
                          {Object.entries(DEFECT_TAXONOMY).map(([group, items]) => (
                            <optgroup key={group} label={group}>
                              {items.map((cls) => (
                                <option key={cls} value={cls}>
                                  {cls}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          Defect Severity
                        </label>
                        <div className="grid grid-cols-4 gap-1">
                          {SEVERITY_OPTIONS.map((opt) => {
                            const active = region.severity === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={readOnly}
                                title={opt.hint}
                                onClick={() =>
                                  onUpdateRegion(region.id, { severity: opt.value })
                                }
                                className={`py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                                  active
                                    ? severityBadgeClass(opt.value)
                                    : 'border-[var(--border-color)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          Reviewer Notes
                        </label>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={region.reviewerNotes}
                          onChange={(e) =>
                            onUpdateRegion(region.id, { reviewerNotes: e.target.value })
                          }
                          placeholder="Add root-cause observation or disposition note..."
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)] placeholder:text-[#64748B]/60 dark:placeholder:text-[#94A3B8]/60"
                        />
                      </div>

                      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                        <span className="flex items-center gap-1">
                          <Crosshair className="w-3 h-3" />
                          {region.locationDescription ||
                            `Box: ${(region.bbox.x * 100).toFixed(1)}%, ${(region.bbox.y * 100).toFixed(1)}% (${(region.bbox.width * 100).toFixed(1)}% × ${(region.bbox.height * 100).toFixed(1)}%)`}
                        </span>
                        <span>
                          {region.pixelArea} px
                          {typeof region.areaRatio === 'number'
                            ? ` (${region.areaRatio.toFixed(2)}%)`
                            : ''}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
