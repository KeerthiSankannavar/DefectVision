import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ScanSearch,
  ArrowUpRight,
  FileCheck2,
  AlertOctagon,
  Layers,
  Boxes,
  PackageCheck,
} from 'lucide-react';
import { api, type ConveyorInspectionsSummary } from '../api/client';
import { AnimatedCounter } from '../components/AnimatedCounter';
import {
  DefectVisionAnalyticsStage,
  TAB_CONFIGS,
  type AnalyticsTabId,
} from '../components/DefectVisionAnalyticsStage';
import { useTheme } from '../context/ThemeContext';

interface TabKpiDataset {
  detectedProducts: { value: number; subtext: string };
  totalInspections: { value: number; subtext: string };
  batchRunsCompleted: { value: number; subtext: string };
  confirmedDefects: { value: number; subtext: string };
  meanSurfaceDelta: { value: number; subtext: string };
}

const KPI_BY_TAB: Record<AnalyticsTabId, TabKpiDataset> = {
  three_year: {
    detectedProducts: {
      value: 123600000,
      subtext: 'Total bottles produced (3-year cycle)',
    },
    totalInspections: {
      value: 122967900,
      subtext: '122.97M pass · 0 review · 632.1K fail',
    },
    batchRunsCompleted: {
      value: 36,
      subtext: '36 monthly production cycles processed',
    },
    confirmedDefects: {
      value: 632100,
      subtext: '0.51% avg defect · 39.66% avg profit',
    },
    meanSurfaceDelta: {
      value: 0.25,
      subtext: 'Latest year defect rate (down from 0.85%)',
    },
  },
  monthly_2026: {
    detectedProducts: {
      value: 45600000,
      subtext: 'Total bottles produced in 2026',
    },
    totalInspections: {
      value: 45486755,
      subtext: '45.49M pass · 0 review · 113,245 fail',
    },
    batchRunsCompleted: {
      value: 12,
      subtext: '12 monthly batch cycles processed',
    },
    confirmedDefects: {
      value: 113245,
      subtext: '0.25% defect rate · 39.84% profit margin',
    },
    meanSurfaceDelta: {
      value: 0.25,
      subtext: 'Aligned 2026 annual defect variance',
    },
  },
  today_shift: {
    detectedProducts: {
      value: 78500,
      subtext: 'Produced today (10:00 AM – 05:00 PM)',
    },
    totalInspections: {
      value: 78332,
      subtext: '78,332 pass · 0 review · 168 fail',
    },
    batchRunsCompleted: {
      value: 8,
      subtext: '8 hourly shift runs completed',
    },
    confirmedDefects: {
      value: 168,
      subtext: '0.21% defect rate · 99.79% yield rate',
    },
    meanSurfaceDelta: {
      value: 0.21,
      subtext: 'Live shift surface defect delta',
    },
  },
};

const DASHBOARD_TIMEFRAMES: Array<{ id: AnalyticsTabId; label: string }> = [
  { id: 'three_year', label: '3-Year Overview' },
  { id: 'monthly_2026', label: '1-Year Monthly (2026)' },
  { id: 'today_shift', label: "Today's Shift" },
];

export function DashboardPage() {
  const navigate = useNavigate();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [activeTab, setActiveTab] = useState<AnalyticsTabId>('three_year');
  const [kpiPulsing, setKpiPulsing] = useState(false);
  const [conveyorSummary, setConveyorSummary] = useState<ConveyorInspectionsSummary | null>(null);

  useEffect(() => {
    api
      .listConveyorInspections()
      .then((res) => setConveyorSummary(res.summary))
      .catch(() => {});
  }, []);

  const handleTabChange = (nextTab: AnalyticsTabId) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setKpiPulsing(true);
  };

  useEffect(() => {
    if (!kpiPulsing) return;
    const t = window.setTimeout(() => setKpiPulsing(false), 1200);
    return () => window.clearTimeout(t);
  }, [kpiPulsing, activeTab]);

  const baseKpi = KPI_BY_TAB[activeTab];
  const liveRuns = conveyorSummary?.totalRuns || 0;
  const liveBottles = conveyorSummary?.totalBottles || 0;
  const liveGood = conveyorSummary?.goodProducts || 0;
  const liveDefects = conveyorSummary?.defectProducts || 0;
  const activeKpi: TabKpiDataset =
    activeTab === 'today_shift' && liveRuns > 0
      ? {
          detectedProducts: {
            value: baseKpi.detectedProducts.value + liveBottles,
            subtext: `Includes ${liveBottles} Defect Hunter bottle(s) across ${liveRuns} live run(s)`,
          },
          totalInspections: {
            value: baseKpi.totalInspections.value + liveBottles,
            subtext: `${(78332 + liveGood).toLocaleString()} pass · 0 review · ${(168 + liveDefects).toLocaleString()} fail`,
          },
          batchRunsCompleted: {
            value: baseKpi.batchRunsCompleted.value + liveRuns,
            subtext: `${8 + liveRuns} hourly & conveyor runs completed`,
          },
          confirmedDefects: {
            value: baseKpi.confirmedDefects.value + liveDefects,
            subtext: `${(((168 + liveDefects) / Math.max(1, 78500 + liveBottles)) * 100).toFixed(2)}% defect rate · ${(100 - ((168 + liveDefects) / Math.max(1, 78500 + liveBottles)) * 100).toFixed(2)}% yield`,
          },
          meanSurfaceDelta: baseKpi.meanSurfaceDelta,
        }
      : baseKpi;
  const activeConfig = TAB_CONFIGS[activeTab];
  const kpiCardBorderClass = kpiPulsing
    ? 'border-amber-400/50 shadow-[0_0_20px_rgba(251,191,36,0.18)]'
    : 'border-[var(--border-color)]';

  const sumTotal = activeConfig.rows.reduce((acc, r) => acc + r.totalProducts, 0);
  const sumGood = activeConfig.rows.reduce((acc, r) => acc + r.goodProducts, 0);
  const sumDefects = activeConfig.rows.reduce((acc, r) => acc + r.defectProducts, 0);
  const sumDefectRate = sumTotal > 0 ? ((sumDefects / sumTotal) * 100).toFixed(2) : '0.00';

  return (
    <div className="space-y-6">
      {/* Primary Inspection Launch Banner */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5 max-w-2xl">
          <div className="text-xs font-medium text-[var(--accent-gold)]">
            Industrial Vision Inspection &amp; Batch Quality Analytics
          </div>
          <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            Compare reference masters against production units
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Run single multi-view comparisons or process entire batches of test images simultaneously with automated defect localization, severity grading, and live status aggregation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/compare-and-detect?mode=batch')}
            className="flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-semibold border border-[var(--accent-gold)] text-[var(--accent-gold)] hover:bg-[#F59E0B]/10 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Boxes className="w-4 h-4" />
            <span>Batch Processing</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/compare-and-detect')}
            className="flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ScanSearch className="w-4 h-4" />
            <span>Launch Inspection</span>
          </button>
        </div>
      </section>

      {/* Synced Timeframe Pill Switcher + 5 Dynamic KPI Summary Cards */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Production KPI Summary
          </span>
          <div
            role="tablist"
            aria-label="Dashboard KPI timeframe"
            className={`inline-flex items-center p-1 rounded-full border transition-colors ${
              isDark
                ? 'bg-[var(--bg-surface)] border-[var(--border-color)]'
                : 'bg-[#EFE9DC] border-[rgba(180,134,24,0.3)]'
            }`}
          >
            {DASHBOARD_TIMEFRAMES.map((tf) => {
              const isSelected = activeTab === tf.id;
              return (
                <button
                  key={tf.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleTabChange(tf.id)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? isDark
                        ? 'bg-gradient-to-r from-[#FDE047] via-[#D4AF37] to-[#B4821E] text-[#090C12] shadow-xs'
                        : 'bg-[#E5B84B] text-[#111827] font-bold shadow-xs'
                      : isDark
                        ? 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        : 'text-[#374151] hover:text-[#111827]'
                  }`}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5 xl:gap-4">
          <div className={`min-w-0 overflow-hidden bg-[var(--bg-surface)] border rounded-xl p-4 2xl:p-5 transition-all duration-300 ${kpiCardBorderClass}`}>
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span className="truncate">Detected Products</span>
              <PackageCheck className="w-4 h-4 shrink-0 text-[var(--accent-gold)]" />
            </div>
            <div className="font-mono-tabular text-2xl sm:text-xl xl:text-[1.15rem] 2xl:text-[1.45rem] leading-tight tracking-tight font-semibold mt-2 text-[var(--text-primary)] whitespace-nowrap">
              <AnimatedCounter value={activeKpi.detectedProducts.value} />
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1.5 font-mono-tabular leading-snug">
              {activeKpi.detectedProducts.subtext}
            </div>
          </div>

          <div className={`min-w-0 overflow-hidden bg-[var(--bg-surface)] border rounded-xl p-4 2xl:p-5 transition-all duration-300 ${kpiCardBorderClass}`}>
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span className="truncate">Total Inspections</span>
              <FileCheck2 className="w-4 h-4 shrink-0 text-[var(--accent-gold)]" />
            </div>
            <div className="font-mono-tabular text-2xl sm:text-xl xl:text-[1.15rem] 2xl:text-[1.45rem] leading-tight tracking-tight font-semibold mt-2 text-[var(--text-primary)] whitespace-nowrap">
              <AnimatedCounter value={activeKpi.totalInspections.value} />
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1.5 font-mono-tabular leading-snug">
              {activeKpi.totalInspections.subtext}
            </div>
          </div>

          <div className={`min-w-0 overflow-hidden bg-[var(--bg-surface)] border rounded-xl p-4 2xl:p-5 transition-all duration-300 ${kpiCardBorderClass}`}>
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span className="truncate">Batch Runs Completed</span>
              <Boxes className="w-4 h-4 shrink-0 text-[#10B981]" />
            </div>
            <div className="font-mono-tabular text-2xl sm:text-xl xl:text-[1.15rem] 2xl:text-[1.45rem] leading-tight tracking-tight font-semibold mt-2 text-[var(--text-primary)] whitespace-nowrap">
              <AnimatedCounter value={activeKpi.batchRunsCompleted.value} />
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1.5 font-mono-tabular leading-snug">
              {activeKpi.batchRunsCompleted.subtext}
            </div>
          </div>

          <div className={`min-w-0 overflow-hidden bg-[var(--bg-surface)] border rounded-xl p-4 2xl:p-5 transition-all duration-300 ${kpiCardBorderClass}`}>
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span className="truncate">Active &amp; Confirmed Defects</span>
              <AlertOctagon className="w-4 h-4 shrink-0 text-[#E11D48]" />
            </div>
            <div className="font-mono-tabular text-2xl sm:text-xl xl:text-[1.15rem] 2xl:text-[1.45rem] leading-tight tracking-tight font-semibold mt-2 text-[var(--text-primary)] whitespace-nowrap">
              <AnimatedCounter value={activeKpi.confirmedDefects.value} />
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1.5 font-mono-tabular leading-snug">
              {activeKpi.confirmedDefects.subtext}
            </div>
          </div>

          <div className={`min-w-0 overflow-hidden bg-[var(--bg-surface)] border rounded-xl p-4 2xl:p-5 transition-all duration-300 ${kpiCardBorderClass}`}>
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span className="truncate">Mean Surface Delta</span>
              <Layers className="w-4 h-4 shrink-0 text-[var(--accent-gold)]" />
            </div>
            <div className="font-mono-tabular text-2xl sm:text-xl xl:text-[1.15rem] 2xl:text-[1.45rem] leading-tight tracking-tight font-semibold mt-2 text-[var(--text-primary)] whitespace-nowrap">
              <AnimatedCounter value={activeKpi.meanSurfaceDelta.value} decimals={2} suffix="%" />
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1.5 leading-snug">
              {activeKpi.meanSurfaceDelta.subtext}
            </div>
          </div>
        </div>
      </section>

      {/* Scroll-Pinned 3D-Grid Motion Analytics Stage */}
      <DefectVisionAnalyticsStage activeTab={activeTab} onChangeTab={handleTabChange} />

      {/* Synchronized Analytics Summary Table (100% Theme-Aware) */}
      <section
        className={`rounded-xl overflow-hidden border transition-colors ${
          isDark
            ? 'bg-[var(--bg-surface)] border-[var(--border-color)]'
            : 'bg-[#FAF7F0] border-[rgba(180,134,24,0.28)] shadow-[0_10px_28px_rgba(15,23,42,0.06)]'
        }`}
      >
        <div
          className={`px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${
            isDark ? 'border-[var(--border-color)]' : 'border-[rgba(180,134,24,0.25)] bg-[#FFFFFF]'
          }`}
        >
          <div>
            <div className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-[var(--accent-gold)]' : 'text-[#9A6B10]'}`}>
              DEFECTVISION Analytics · {activeConfig.tabLabel}
            </div>
            <h3 className={`font-display text-base font-semibold ${isDark ? 'text-[var(--text-primary)]' : 'text-[#111827]'}`}>
              Synchronized Production &amp; Defect Summary Table
            </h3>
            <p className={`text-xs ${isDark ? 'text-[var(--text-secondary)]' : 'text-[#4B5563]'}`}>
              {activeConfig.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/industry-report')}
            className={`text-xs font-semibold hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              isDark ? 'text-[var(--accent-gold)]' : 'text-[#9A6B10]'
            }`}
          >
            <span>Open Industry Report Logs</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr
                className={`border-b text-[11px] uppercase tracking-wider ${
                  isDark
                    ? 'border-[var(--border-color)] text-[var(--text-secondary)] bg-[var(--bg-surface-elevated)]'
                    : 'border-[rgba(180,134,24,0.3)] bg-[#E5B84B] text-[#111827] font-bold'
                }`}
              >
                <th className="py-3 px-5 font-bold">Period / Interval</th>
                <th className="py-3 px-4 font-bold text-right">Total Products</th>
                <th className="py-3 px-4 font-bold text-right">Good Products</th>
                <th className="py-3 px-4 font-bold text-right">Defect Products</th>
                <th className="py-3 px-4 font-bold text-right">Defect Rate</th>
                <th className="py-3 px-5 font-bold text-right">
                  {activeTab === 'today_shift' ? 'Quality Yield' : 'Profit (%)'}
                </th>
              </tr>
            </thead>
            <tbody
              className={`divide-y text-sm ${
                isDark
                  ? 'divide-[var(--border-color)]'
                  : 'divide-[rgba(180,134,24,0.22)] bg-[#FFFFFF]'
              }`}
            >
              {activeConfig.rows.map((row) => {
                const defectRate =
                  row.totalProducts > 0
                    ? ((row.defectProducts / row.totalProducts) * 100).toFixed(2)
                    : '0.00';
                return (
                  <tr
                    key={row.label}
                    className={`transition-colors ${
                      isDark
                        ? 'hover:bg-[var(--bg-surface-elevated)]/75'
                        : 'hover:bg-[#FAF7F0]'
                    }`}
                  >
                    <td className={`py-3 px-5 font-semibold ${isDark ? 'text-[var(--text-primary)]' : 'text-[#111827]'}`}>
                      {row.label}
                    </td>
                    <td className={`py-3 px-4 text-right font-mono-tabular font-semibold ${isDark ? 'text-[var(--accent-gold)]' : 'text-[#111827]'}`}>
                      {row.totalProducts.toLocaleString()}
                    </td>
                    <td className={`py-3 px-4 text-right font-mono-tabular font-semibold ${isDark ? 'text-[#10B981]' : 'text-[#059669]'}`}>
                      {row.goodProducts.toLocaleString()}
                    </td>
                    <td className={`py-3 px-4 text-right font-mono-tabular font-semibold ${isDark ? 'text-[#EF4444]' : 'text-[#DC2626]'}`}>
                      {row.defectProducts.toLocaleString()}
                    </td>
                    <td className={`py-3 px-4 text-right font-mono-tabular ${isDark ? 'text-[var(--text-secondary)]' : 'text-[#374151]'}`}>
                      {defectRate}%
                    </td>
                    <td className={`py-3 px-5 text-right font-mono-tabular font-bold ${isDark ? 'text-[var(--text-primary)]' : 'text-[#B4831A]'}`}>
                      {row.highlightBadge}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr
                className={`border-t-2 text-sm font-bold ${
                  isDark
                    ? 'border-[var(--border-color)] bg-[var(--bg-surface-elevated)]'
                    : 'border-[rgba(180,134,24,0.3)] bg-[#FAF7F0]'
                }`}
              >
                <td className={`py-3.5 px-5 ${isDark ? 'text-[var(--text-primary)]' : 'text-[#111827]'}`}>
                  Combined Total ({activeConfig.rows.length} intervals)
                </td>
                <td className={`py-3.5 px-4 text-right font-mono-tabular ${isDark ? 'text-[var(--accent-gold)]' : 'text-[#9A6B10]'}`}>
                  {sumTotal.toLocaleString()}
                </td>
                <td className={`py-3.5 px-4 text-right font-mono-tabular ${isDark ? 'text-[#10B981]' : 'text-[#059669]'}`}>
                  {sumGood.toLocaleString()}
                </td>
                <td className={`py-3.5 px-4 text-right font-mono-tabular ${isDark ? 'text-[#EF4444]' : 'text-[#DC2626]'}`}>
                  {sumDefects.toLocaleString()}
                </td>
                <td className={`py-3.5 px-4 text-right font-mono-tabular ${isDark ? 'text-[var(--text-primary)]' : 'text-[#111827]'}`}>
                  {sumDefectRate}%
                </td>
                <td className={`py-3.5 px-5 text-right font-mono-tabular ${isDark ? 'text-[var(--accent-gold)]' : 'text-[#B4831A]'}`}>
                  {activeTab === 'three_year'
                    ? '39.66% Avg'
                    : activeTab === 'monthly_2026'
                      ? '39.84% Avg'
                      : '99.79% Yield'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
