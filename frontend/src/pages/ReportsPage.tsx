import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Search,
  Trash2,
} from 'lucide-react';
import { api, type ConveyorInspectionRunRecord } from '../api/client';
import {
  BASELINE_BATCH_PRODUCTION_LOGS,
  buildBatchProductionCsv,
  downloadCsvContent,
  getIndustryCsvFilename,
  mapBatchToProductionRow,
  type BatchShiftProductionRow,
} from '../utils/csvReportExport';
import { getPdfDownloadFilename } from '../utils/pdfReportGenerator';
import { formatVerdictLabel, type InspectionBatch, type InspectionReport } from '../types';

export function ReportsPage() {
  const navigate = useNavigate();
  const [reports, setReports] = useState<InspectionReport[]>([]);
  const [liveBatches, setLiveBatches] = useState<InspectionBatch[]>([]);
  const [conveyorRuns, setConveyorRuns] = useState<ConveyorInspectionRunRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [verdictFilter, setVerdictFilter] = useState<string>('all');
  const [exportNotice, setExportNotice] = useState<{
    type: 'info' | 'warning';
    message: string;
  } | null>(null);

  const fetchReports = () => {
    setLoading(true);
    api
      .listReports({ search, verdict: verdictFilter })
      .then((res) => setReports(Array.isArray(res?.reports) ? res.reports : []))
      .catch(() => setReports([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    api
      .listBatches()
      .then((res) => setLiveBatches(Array.isArray(res?.batches) ? res.batches : []))
      .catch(() => setLiveBatches([]));
    api
      .listConveyorInspections()
      .then((res) => setConveyorRuns(Array.isArray(res?.inspections) ? res.inspections : []))
      .catch(() => setConveyorRuns([]));
  }, []);

  useEffect(() => {
    const timer = setTimeout(fetchReports, 150);
    return () => clearTimeout(timer);
  }, [search, verdictFilter]);

  const batchProductionRows = useMemo<BatchShiftProductionRow[]>(() => {
    const mappedConveyor: BatchShiftProductionRow[] = conveyorRuns.map((run) => {
      const defectPct =
        run.totalBottles > 0
          ? `${((run.defectProducts / run.totalBottles) * 100).toFixed(2)}%`
          : '0.00%';
      const dateStr = (run.updatedAt || run.createdAt || new Date().toISOString()).slice(0, 10);
      return {
        batchId: `DH-${run.runId.slice(-6).toUpperCase()}`,
        date: dateStr,
        shiftLine: `Defect Hunter · ${run.videoName || (run.sourceMode === 'live_camera' ? 'Live Camera' : 'Video Run')}`,
        productsProduced: run.totalBottles,
        goodProducts: run.goodProducts,
        defectProducts: run.defectProducts,
        defectRatePct: defectPct,
      };
    });
    const mappedLive = liveBatches.map(mapBatchToProductionRow);
    return [...mappedConveyor, ...mappedLive, ...BASELINE_BATCH_PRODUCTION_LOGS];
  }, [conveyorRuns, liveBatches]);

  const totals = useMemo(() => {
    const produced = batchProductionRows.reduce((sum, r) => sum + r.productsProduced, 0);
    const good = batchProductionRows.reduce((sum, r) => sum + r.goodProducts, 0);
    const defects = batchProductionRows.reduce((sum, r) => sum + r.defectProducts, 0);
    const yieldPct = produced > 0 ? ((good / produced) * 100).toFixed(2) : '0.00';
    const defectPct = produced > 0 ? ((defects / produced) * 100).toFixed(2) : '0.00';
    return { produced, good, defects, yieldPct, defectPct };
  }, [batchProductionRows]);

  const handleDelete = async (id: string) => {
    await api.deleteReport(id);
    setReports((prev) => prev.filter((r) => r.id !== id));
  };

  const handleExportBatchCsv = () => {
    if (batchProductionRows.length === 0) {
      setExportNotice({
        type: 'warning',
        message: 'No batch & shift production records available to export.',
      });
      return;
    }
    const filename = getIndustryCsvFilename('defectvision-batch-production-report');
    const csv = buildBatchProductionCsv(batchProductionRows);
    downloadCsvContent(csv, filename);
    setExportNotice({
      type: 'info',
      message: `Exported ${batchProductionRows.length} batch & shift production record(s) to ${filename} (UTF-8 BOM Excel CSV).`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            Batch &amp; Shift Production Report
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Active batch throughput, good vs. defective bottle counts, and Excel-ready CSV export.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportBatchCsv}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#111622] text-[#F8FAFC] border border-[#1E2638] hover:border-[#F59E0B] hover:text-[#F59E0B] transition-colors cursor-pointer whitespace-nowrap self-start lg:self-auto"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#F59E0B]" />
          <span>Export to Excel (.CSV)</span>
          <ArrowDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {exportNotice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
            exportNotice.type === 'warning'
              ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[var(--text-primary)]'
              : 'border-[#10B981]/40 bg-[#10B981]/10 text-[var(--text-primary)]'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle
              className={`w-4 h-4 shrink-0 ${
                exportNotice.type === 'warning' ? 'text-[#F59E0B]' : 'text-[#10B981]'
              }`}
            />
            <span>{exportNotice.message}</span>
          </span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. Summary KPI Cards (Active Batch & Shift Production Metrics) */}
      <section
        aria-label="Batch and shift production KPIs"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)]">
              Total Products Produced
            </div>
            <div className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)] mt-1.5">
              {totals.produced.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-1">
              Across {batchProductionRows.length} active batch &amp; shift log(s)
            </div>
          </div>
          <span className="w-9 h-9 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent-gold)] shrink-0">
            <Layers className="w-4 h-4" />
          </span>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)]">
              No. of Good Products
            </div>
            <div className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)] mt-1.5">
              {totals.good.toLocaleString()}
            </div>
            <div className="text-[11px] font-mono-tabular font-semibold text-[#10B981] mt-1">
              {totals.yieldPct}% Yield
            </div>
          </div>
          <span className="w-9 h-9 rounded-lg bg-[#10B981]/10 border border-[#10B981]/30 flex items-center justify-center text-[#10B981] shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </span>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)]">
              No. of Defect Products
            </div>
            <div className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)] mt-1.5">
              {totals.defects.toLocaleString()}
            </div>
            <div className="text-[11px] font-mono-tabular font-semibold text-[#E11D48] mt-1">
              {totals.defectPct}% Avg Defect Rate
            </div>
          </div>
          <span className="w-9 h-9 rounded-lg bg-[#E11D48]/10 border border-[#E11D48]/30 flex items-center justify-center text-[#E11D48] shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </span>
        </div>
      </section>

      {/* 2. Main Batch & Shift Production Report Table */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
              Batch &amp; Shift Production Report
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Production output, pass yield, and defect rate per batch and line shift
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
            {batchProductionRows.length} batch record(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-color)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)] bg-[var(--bg-surface-elevated)]">
                <th className="py-3 px-5 font-semibold">Batch ID</th>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold">Shift / Line</th>
                <th className="py-3 px-4 font-semibold text-right">No. of Products Produced</th>
                <th className="py-3 px-4 font-semibold text-right">No. of Good Products</th>
                <th className="py-3 px-4 font-semibold text-right">No. of Defect Products</th>
                <th className="py-3 px-5 font-semibold text-right">Defect Rate (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)] text-sm">
              {batchProductionRows.map((row) => {
                const rateVal = Number.parseFloat(row.defectRatePct.replace('%', '')) || 0;
                const rateColor =
                  rateVal >= 0.5
                    ? 'text-[#E11D48]'
                    : rateVal >= 0.26
                      ? 'text-[var(--accent-gold)]'
                      : 'text-[#10B981]';
                return (
                  <tr
                    key={`${row.batchId}-${row.date}`}
                    className="hover:bg-[var(--bg-surface-elevated)]/75 transition-colors"
                  >
                    <td className="py-3.5 px-5 font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap">
                      {row.batchId}
                    </td>
                    <td className="py-3.5 px-4 font-mono-tabular text-xs text-[var(--text-secondary)] whitespace-nowrap">
                      {row.date}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap">
                      {row.shiftLine}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[var(--text-primary)]">
                      {row.productsProduced.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#10B981]">
                      {row.goodProducts.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#E11D48]">
                      {row.defectProducts.toLocaleString()}
                    </td>
                    <td className={`py-3.5 px-5 text-right font-mono-tabular font-bold ${rateColor}`}>
                      {row.defectRatePct}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Saved Inspection Reports (PDF Dossiers) */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-[var(--text-primary)]">
              Saved Inspection Reports
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Access and download unit-level quality inspection PDF dossiers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search report code or SKU..."
                className="pl-9 pr-3.5 py-2 rounded-lg text-xs bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)] w-52"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
              {['all', 'pass', 'manual_review', 'fail'].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVerdictFilter(v)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    verdictFilter === v
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {v === 'all' ? 'All' : formatVerdictLabel(v)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-8 space-y-3 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 rounded-lg bg-[var(--bg-surface-elevated)]" />
              ))}
            </div>
          ) : reports.length === 0 ? (
            <div className="p-10 text-center">
              <FileSpreadsheet className="w-9 h-9 text-[var(--accent-gold)] mx-auto mb-2.5" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                No PDF inspection dossiers found
              </p>
              <button
                type="button"
                onClick={() => navigate('/compare-and-detect')}
                className="mt-4 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] cursor-pointer"
              >
                Run New Inspection
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-color)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)] bg-[var(--bg-surface-elevated)]">
                    <th className="py-3 px-5 font-semibold">PDF Document</th>
                    <th className="py-3 px-4 font-semibold">Product</th>
                    <th className="py-3 px-4 font-semibold">Verdict</th>
                    <th className="py-3 px-5 font-semibold text-right">PDF Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)] text-sm">
                  {reports.map((rep) => {
                    const verdictColor =
                      rep.overallVerdict === 'pass'
                        ? 'text-[#10B981]'
                        : rep.overallVerdict === 'fail'
                          ? 'text-[#E11D48]'
                          : 'text-[var(--accent-gold)]';
                    const pdfFilename = getPdfDownloadFilename(rep);

                    return (
                      <tr
                        key={rep.id}
                        className="hover:bg-[var(--bg-surface-elevated)]/75 transition-colors"
                      >
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 flex items-center justify-center text-[var(--accent-gold)] shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                                {pdfFilename}
                              </div>
                              <div className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                                {rep.reportCode} · {new Date(rep.createdAt).toLocaleString()}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[var(--text-primary)]">
                            {rep.productName}
                          </div>
                          <div className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                            {rep.productSku} · {(rep.viewAngle || 'front').toUpperCase()} VIEW
                          </div>
                        </td>
                        <td className={`py-3.5 px-4 font-semibold ${verdictColor}`}>
                          {formatVerdictLabel(rep.overallVerdict)}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void api.downloadReport(rep.id, 'pdf', pdfFilename)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(rep.id)}
                              title="Delete Report"
                              className="p-1.5 rounded-md border border-[var(--border-color)] text-[#E11D48] hover:bg-[#E11D48]/10 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
