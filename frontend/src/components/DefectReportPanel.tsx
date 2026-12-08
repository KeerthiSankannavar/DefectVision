import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Download,
  FileText,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { api } from '../api/client';
import { getPdfDownloadFilename } from '../utils/pdfReportGenerator';
import {
  formatVerdictLabel,
  type DefectRegion,
  type DefectSeverity,
  type InspectionReport,
  type OverallVerdict,
} from '../types';

interface DefectReportPanelProps {
  report: InspectionReport | null;
  regions: DefectRegion[];
  overallVerdict: OverallVerdict;
  verdictRationale: string;
  productName: string;
  productSku: string;
  batchCode: string;
  operatorName: string;
  viewAngle?: string;
  canDownload: boolean;
  downloadingPdf: boolean;
  onDownloadPdf: () => void | Promise<void>;
  onOpenReport: (id: string) => void;
}

function severityClasses(severity: DefectSeverity) {
  switch (severity) {
    case 'critical':
    case 'high':
      return 'border-[#E11D48]/40 bg-[#E11D48]/10 text-[#E11D48] dark:text-[#FB7185]';
    case 'moderate':
      return 'border-[#F59E0B]/45 bg-[#F59E0B]/10 text-[var(--accent-gold)]';
    case 'low':
      return 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981] dark:text-[#34D399]';
    default:
      return 'border-[var(--border-color)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]';
  }
}

function verdictClasses(verdict: OverallVerdict) {
  if (verdict === 'pass') return 'border-[#10B981]/45 bg-[#10B981]/10 text-[#10B981] dark:text-[#34D399]';
  if (verdict === 'fail') return 'border-[#E11D48]/45 bg-[#E11D48]/10 text-[#E11D48] dark:text-[#FB7185]';
  return 'border-[#F59E0B]/45 bg-[#F59E0B]/10 text-[var(--accent-gold)]';
}

function formatDate(iso?: string) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function DefectReportPanel({
  report,
  regions,
  overallVerdict,
  verdictRationale,
  productName,
  productSku,
  batchCode,
  operatorName,
  viewAngle,
  canDownload,
  downloadingPdf,
  onDownloadPdf,
  onOpenReport,
}: DefectReportPanelProps) {
  const [history, setHistory] = useState<InspectionReport[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadHistory = useCallback(() => {
    setHistoryLoading(true);
    setHistoryError(null);
    api
      .listReports({})
      .then((res) => setHistory(Array.isArray(res?.reports) ? res.reports : []))
      .catch((err) => {
        setHistory([]);
        setHistoryError(err?.message || 'Unable to load saved reports.');
      })
      .finally(() => setHistoryLoading(false));
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, report?.id]);

  const activeRegions = regions.filter((region) => region.status !== 'rejected');

  const downloadSaved = async (saved: InspectionReport) => {
    setDownloadingId(saved.id);
    setHistoryError(null);
    try {
      await api.downloadReport(saved.id, 'pdf', getPdfDownloadFilename(saved));
    } catch (err: any) {
      setHistoryError(err?.message || 'Unable to download this PDF report.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Current report header + PDF export */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-[#F59E0B]/10 text-[var(--accent-gold)] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                  Integrated Defect Report
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase tracking-wide ${verdictClasses(
                    overallVerdict,
                  )}`}
                >
                  {formatVerdictLabel(overallVerdict)}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                {verdictRationale ||
                  'Structured defect log, inspection metadata, and PDF export for this comparison run.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!canDownload || downloadingPdf}
            onClick={() => void onDownloadPdf()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            {downloadingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{downloadingPdf ? 'Building PDF…' : 'Download PDF Report'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] p-3">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-[var(--text-secondary)]">
              <Package className="w-3.5 h-3.5" /> Product
            </div>
            <div className="mt-1 text-sm font-semibold text-[var(--text-primary)] truncate">
              {productName || 'Uploaded Product'}
            </div>
            <div className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
              {productSku || 'CUSTOM-UNIT'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] p-3">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-[var(--text-secondary)]">
              <ShieldCheck className="w-3.5 h-3.5" /> Batch / Report
            </div>
            <div className="mt-1 text-sm font-semibold font-mono-tabular text-[var(--text-primary)] truncate">
              {batchCode || 'LIVE-INSPECTION'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              {report?.status === 'finalized' ? 'Finalized' : report ? 'Draft saved' : 'Unsaved run'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] p-3">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-[var(--text-secondary)]">
              <UserRound className="w-3.5 h-3.5" /> Operator
            </div>
            <div className="mt-1 text-sm font-semibold text-[var(--text-primary)] truncate">
              {operatorName || 'Inspector'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] uppercase">
              {viewAngle ? `${viewAngle} view` : 'Current view'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-elevated)] p-3">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-[var(--text-secondary)]">
              <CalendarDays className="w-3.5 h-3.5" /> Captured
            </div>
            <div className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {formatDate(report?.createdAt)}
            </div>
            <div className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
              {activeRegions.length} active defect{activeRegions.length === 1 ? '' : 's'}
            </div>
          </div>
        </div>
      </section>

      {/* Structured defect log */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-color)] flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
              Defect Log
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Reference vs. actual condition and corrective action for every active finding.
            </p>
          </div>
          <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
            {activeRegions.length} recorded
          </span>
        </div>

        {activeRegions.length === 0 ? (
          <div className="p-10 text-center">
            <ShieldCheck className="w-9 h-9 text-[#10B981] dark:text-[#34D399] mx-auto mb-3" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No active defects in this inspection.
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Run Compare &amp; Detect, or add a manual region, to populate the defect log.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-color)] text-[10px] uppercase tracking-wider text-[var(--text-secondary)] bg-[var(--bg-surface-elevated)]">
                  <th className="py-3 px-4 font-semibold">Defect ID</th>
                  <th className="py-3 px-4 font-semibold">Category</th>
                  <th className="py-3 px-4 font-semibold">Location</th>
                  <th className="py-3 px-4 font-semibold">Severity</th>
                  <th className="py-3 px-4 font-semibold">Confidence</th>
                  <th className="py-3 px-4 font-semibold">Reference Condition</th>
                  <th className="py-3 px-4 font-semibold">Actual Condition</th>
                  <th className="py-3 px-4 font-semibold">Corrective Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)] text-xs">
                {activeRegions.map((region) => (
                  <tr
                    key={region.id}
                    className="align-top hover:bg-[var(--bg-surface-elevated)]/75 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap">
                      {region.id}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-primary)]">
                      {region.defectCategory || 'Unclassified'}
                      <div className="text-[10px] text-[var(--text-secondary)] mt-0.5">
                        {region.classification}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)]">
                      {region.locationDescription || region.areaName || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase tracking-wide ${severityClasses(
                          region.severity,
                        )}`}
                      >
                        {region.severity || 'n/a'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                      {region.confidence == null ? '—' : `${Math.round(region.confidence * 100)}%`}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)] max-w-[200px]">
                      {region.expectedCondition || 'Matches Master Reference.'}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)] max-w-[200px]">
                      {region.actualCondition || region.classification}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)] max-w-[200px]">
                      {region.recommendedAction || region.reviewerNotes || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Saved report history */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-color)] flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
              Saved Inspection Reports
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Every finalized or draft report saved from Compare &amp; Detect or Defect Hunter.
            </p>
          </div>
          <button
            type="button"
            onClick={loadHistory}
            disabled={historyLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-color)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {historyError && (
          <div className="mx-5 mt-4 flex items-center gap-2 text-xs text-[#E11D48] bg-[#E11D48]/10 border border-[#E11D48]/30 rounded-lg px-3 py-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{historyError}</span>
          </div>
        )}

        {historyLoading ? (
          <div className="p-5 space-y-2 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-[var(--bg-surface-elevated)]" />
            ))}
          </div>
        ) : history.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-secondary)]">
            No saved reports yet. Finalize this inspection to create the first one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-color)] text-[10px] uppercase tracking-wider text-[var(--text-secondary)] bg-[var(--bg-surface-elevated)]">
                  <th className="py-3 px-5 font-semibold">Report</th>
                  <th className="py-3 px-4 font-semibold">Product</th>
                  <th className="py-3 px-4 font-semibold">Verdict</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Saved</th>
                  <th className="py-3 px-5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)] text-xs">
                {history.map((saved) => (
                  <tr
                    key={saved.id}
                    className="hover:bg-[var(--bg-surface-elevated)]/75 transition-colors"
                  >
                    <td className="py-3 px-5 font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap">
                      {saved.reportCode}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-primary)]">
                      <div className="truncate max-w-[220px]">{saved.productName}</div>
                      <div className="text-[10px] font-mono-tabular text-[var(--text-secondary)]">
                        {saved.productSku}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase tracking-wide ${verdictClasses(
                          saved.overallVerdict,
                        )}`}
                      >
                        {formatVerdictLabel(saved.overallVerdict)}
                      </span>
                    </td>
                    <td className="py-3 px-4 capitalize text-[var(--text-secondary)]">
                      {saved.status}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)] whitespace-nowrap">
                      {formatDate(saved.updatedAt || saved.createdAt)}
                    </td>
                    <td className="py-3 px-5">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenReport(saved.id)}
                          className="px-2.5 py-1.5 rounded-md text-[11px] font-medium border border-[var(--border-color)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          disabled={downloadingId === saved.id}
                          onClick={() => void downloadSaved(saved)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold bg-[#10B981] text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 whitespace-nowrap"
                        >
                          {downloadingId === saved.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          <span>PDF</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
