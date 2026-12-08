import { useEffect, useMemo, useRef, useState } from 'react';
import {
  motion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export type AnalyticsTabId = 'three_year' | 'monthly_2026' | 'today_shift';

interface AnalyticsRow {
  label: string;
  shortLabel: string;
  totalProducts: number;
  goodProducts: number;
  defectProducts: number;
  highlightBadge: string;
  isPeak?: boolean;
}

interface TabConfig {
  id: AnalyticsTabId;
  tabLabel: string;
  subtitle: string;
  xAxisTitle: string;
  yTicks: Array<{ value: number; label: string }>;
  yMax: number;
  rows: AnalyticsRow[];
}

const THREE_YEAR_RAW = [
  {
    year: 'First Year (2024)',
    totalProducts: 36600000,
    goodProducts: 36288900,
    defectProducts: 311100,
    profitPercent: '39.45%',
  },
  {
    year: 'Second Year (2025)',
    totalProducts: 41400000,
    goodProducts: 41193000,
    defectProducts: 207000,
    profitPercent: '39.68%',
  },
  {
    year: 'Third Year (2026)',
    totalProducts: 45600000,
    goodProducts: 45486000,
    defectProducts: 114000,
    profitPercent: '39.84%',
  },
];

const MONTHLY_2026_ROWS: AnalyticsRow[] = [
  { label: 'January 2026', shortLabel: 'Jan', totalProducts: 3400000, goodProducts: 3388000, defectProducts: 12000, highlightBadge: '39.70%' },
  { label: 'February 2026', shortLabel: 'Feb', totalProducts: 3480000, goodProducts: 3468600, defectProducts: 11400, highlightBadge: '39.72%' },
  { label: 'March 2026', shortLabel: 'Mar', totalProducts: 3560000, goodProducts: 3549200, defectProducts: 10800, highlightBadge: '39.74%' },
  { label: 'April 2026', shortLabel: 'Apr', totalProducts: 3650000, goodProducts: 3639800, defectProducts: 10200, highlightBadge: '39.76%' },
  { label: 'May 2026', shortLabel: 'May', totalProducts: 3720000, goodProducts: 3710200, defectProducts: 9800, highlightBadge: '39.77%' },
  { label: 'June 2026', shortLabel: 'Jun', totalProducts: 3810000, goodProducts: 3800600, defectProducts: 9400, highlightBadge: '39.79%' },
  { label: 'July 2026', shortLabel: 'Jul', totalProducts: 3860000, goodProducts: 3851100, defectProducts: 8900, highlightBadge: '39.80%' },
  { label: 'August 2026', shortLabel: 'Aug', totalProducts: 3920000, goodProducts: 3911400, defectProducts: 8600, highlightBadge: '39.81%' },
  { label: 'September 2026', shortLabel: 'Sep', totalProducts: 3960000, goodProducts: 3951700, defectProducts: 8300, highlightBadge: '39.82%' },
  { label: 'October 2026', shortLabel: 'Oct', totalProducts: 4010000, goodProducts: 4001900, defectProducts: 8100, highlightBadge: '39.83%' },
  { label: 'November 2026', shortLabel: 'Nov', totalProducts: 4050000, goodProducts: 4042100, defectProducts: 7900, highlightBadge: '39.84%' },
  { label: 'December 2026', shortLabel: 'Dec', totalProducts: 4180000, goodProducts: 4172155, defectProducts: 7845, highlightBadge: '39.88%', isPeak: true },
];

const TODAY_SHIFT_ROWS: AnalyticsRow[] = [
  { label: '10:00 AM', shortLabel: '10 AM', totalProducts: 8800, goodProducts: 8776, defectProducts: 24, highlightBadge: '99.73%' },
  { label: '11:00 AM', shortLabel: '11 AM', totalProducts: 9300, goodProducts: 9277, defectProducts: 23, highlightBadge: '99.75%' },
  { label: '12:00 PM', shortLabel: '12 PM', totalProducts: 9900, goodProducts: 9878, defectProducts: 22, highlightBadge: '99.78%' },
  { label: '01:00 PM', shortLabel: '01 PM', totalProducts: 9200, goodProducts: 9179, defectProducts: 21, highlightBadge: '99.77%' },
  { label: '02:00 PM', shortLabel: '02 PM', totalProducts: 9900, goodProducts: 9879, defectProducts: 21, highlightBadge: '99.79%' },
  { label: '03:00 PM', shortLabel: '03 PM', totalProducts: 10200, goodProducts: 10180, defectProducts: 20, highlightBadge: '99.80%' },
  { label: '04:00 PM', shortLabel: '04 PM', totalProducts: 10500, goodProducts: 10481, defectProducts: 19, highlightBadge: '99.82%' },
  { label: '05:00 PM', shortLabel: '05 PM', totalProducts: 10700, goodProducts: 10682, defectProducts: 18, highlightBadge: '99.83%', isPeak: true },
];

export const TAB_CONFIGS: Record<AnalyticsTabId, TabConfig> = {
  three_year: {
    id: 'three_year',
    tabLabel: '3-Year Overview',
    subtitle: 'ANNUAL PRODUCTION VOLUME (BOTTLES) & PROFIT (%)',
    xAxisTitle: 'PRODUCTION YEARS',
    yMax: 50000000,
    yTicks: [
      { value: 0, label: '0' },
      { value: 10000000, label: '10M' },
      { value: 20000000, label: '20M' },
      { value: 30000000, label: '30M' },
      { value: 40000000, label: '40M' },
      { value: 50000000, label: '50M' },
    ],
    rows: THREE_YEAR_RAW.map((r, idx) => ({
      label: r.year,
      shortLabel: r.year,
      totalProducts: r.totalProducts,
      goodProducts: r.goodProducts,
      defectProducts: r.defectProducts,
      highlightBadge: r.profitPercent,
      isPeak: idx === THREE_YEAR_RAW.length - 1,
    })),
  },
  monthly_2026: {
    id: 'monthly_2026',
    tabLabel: '1-Year Monthly (2026)',
    subtitle: 'MONTHLY PRODUCTION VOLUME (BOTTLES) & PROFIT (%)',
    xAxisTitle: 'MONTHS (2026)',
    yMax: 4500000,
    yTicks: [
      { value: 0, label: '0' },
      { value: 1000000, label: '1.0M' },
      { value: 2000000, label: '2.0M' },
      { value: 3000000, label: '3.0M' },
      { value: 4000000, label: '4.0M' },
      { value: 4500000, label: '4.5M' },
    ],
    rows: MONTHLY_2026_ROWS,
  },
  today_shift: {
    id: 'today_shift',
    tabLabel: "Today's Shift",
    subtitle: 'HOURLY PRODUCTION VOLUME (BOTTLES) & YIELD (%)',
    xAxisTitle: 'SHIFT TIME (10:00 AM – 05:00 PM)',
    yMax: 12000,
    yTicks: [
      { value: 0, label: '0' },
      { value: 2500, label: '2,500' },
      { value: 5000, label: '5,000' },
      { value: 7500, label: '7,500' },
      { value: 10000, label: '10,000' },
      { value: 12000, label: '12,000' },
    ],
    rows: TODAY_SHIFT_ROWS,
  },
};

function formatCompactCount(val: number): string {
  if (val >= 1000000) return `${(val / 1000000).toFixed(2)}M`;
  if (val >= 10000) return `${(val / 1000).toFixed(1)}K`;
  return val.toLocaleString();
}

function buildSplineSvgPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cpx = (p0.x + p1.x) / 2;
    d += ` C ${cpx.toFixed(1)} ${p0.y.toFixed(1)}, ${cpx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

interface ColumnGroupProps {
  row: AnalyticsRow;
  index: number;
  totalCols: number;
  yMax: number;
  progress: MotionValue<number>;
  isDark: boolean;
  isCompact: boolean;
  isHovered: boolean;
  onHover: (idx: number | null) => void;
}

function ScrollColumnGroup({
  row,
  index,
  totalCols,
  yMax,
  progress,
  isDark,
  isCompact,
  isHovered,
  onHover,
}: ColumnGroupProps) {
  const span = (0.78 - 0.14) / Math.max(1, totalCols);
  const colStart = 0.14 + index * span;

  const goldScale = useTransform(progress, [colStart, colStart + span * 0.56], [0, 1]);
  const silverScale = useTransform(progress, [colStart + span * 0.18, colStart + span * 0.74], [0, 1]);
  const defectScale = useTransform(progress, [colStart + span * 0.36, colStart + span * 0.92], [0, 1]);
  const labelOpacity = useTransform(progress, [colStart + span * 0.52, colStart + span * 0.95], [0, 1]);

  const totalPct = Math.max(6, Math.min(96, (row.totalProducts / yMax) * 100));
  const goodPct = Math.max(5, Math.min(96, (row.goodProducts / yMax) * 100));
  const defectPct = Math.max(7, Math.min(28, (row.defectProducts / yMax) * 100 * 14));

  return (
    <div
      className="relative h-full flex-1 flex flex-col justify-end items-center group"
      onMouseEnter={() => onHover(index)}
      onMouseLeave={() => onHover(null)}
    >
      {/* Interactive Theme-Aware Glass Tooltip */}
      {isHovered && (
        <div
          className="pointer-events-none absolute -top-4 left-1/2 -translate-x-1/2 z-30 min-w-[205px] rounded-xl px-3.5 py-2.5 text-xs"
          style={
            isDark
              ? {
                  background: 'rgba(13, 17, 25, 0.92)',
                  backdropFilter: 'blur(12px)',
                  border: '1px solid rgba(229, 184, 75, 0.55)',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.65)',
                }
              : {
                  background: 'rgba(255, 253, 248, 0.95)',
                  backdropFilter: 'blur(12px)',
                  border: '1px solid rgba(180, 134, 24, 0.4)',
                  boxShadow: '0 10px 26px rgba(15, 23, 42, 0.12)',
                }
          }
        >
          <div className="font-semibold mb-1.5 flex items-center justify-between gap-2">
            <span className={isDark ? 'text-[#FDE047]' : 'text-[#111827]'}>{row.label}</span>
            <span className={`text-[11px] font-mono-tabular ${isDark ? 'text-[#E5B84B]' : 'text-[#B4831A]'}`}>
              {row.highlightBadge}
            </span>
          </div>
          <div className="space-y-1 font-mono-tabular">
            <div className={`flex justify-between gap-3 ${isDark ? 'text-[#F3F4F6]' : 'text-[#374151]'}`}>
              <span>Total Produced:</span>
              <strong className={isDark ? 'text-[#FDE047]' : 'text-[#9A6B10]'}>
                {row.totalProducts.toLocaleString()}
              </strong>
            </div>
            <div className={`flex justify-between gap-3 ${isDark ? 'text-[#10B981]' : 'text-[#059669]'}`}>
              <span>Good Products:</span>
              <strong>{row.goodProducts.toLocaleString()}</strong>
            </div>
            <div className={`flex justify-between gap-3 ${isDark ? 'text-[#EF4444]' : 'text-[#DC2626]'}`}>
              <span>Defects Flagged:</span>
              <strong>{row.defectProducts.toLocaleString()}</strong>
            </div>
          </div>
        </div>
      )}

      {/* Three 3D-Beveled Vertical Bars */}
      <div className={`relative w-full h-full flex items-end justify-center ${isCompact ? 'gap-0.5 sm:gap-1' : 'gap-2 sm:gap-3.5'} px-0.5`}>
        {/* 1. Gold Total Products Bar */}
        <div className="relative h-full flex items-end justify-center" style={{ width: isCompact ? '26%' : '22%', maxWidth: isCompact ? 22 : 44 }}>
          <motion.div
            style={{
              height: `${totalPct}%`,
              scaleY: goldScale,
              transformOrigin: 'bottom',
              background: isDark
                ? 'linear-gradient(135deg, #FDE047 0%, #D4AF37 45%, #8A641A 100%)'
                : 'linear-gradient(135deg, #F59E0B 0%, #D4AF37 50%, #9A6B10 100%)',
              boxShadow: isDark
                ? '0 0 18px rgba(212, 175, 55, 0.25), inset 0 2px 0 rgba(255, 255, 255, 0.48)'
                : '0 6px 14px rgba(154, 107, 16, 0.22), inset 0 2px 0 rgba(255, 255, 255, 0.55)',
            }}
            className="w-full rounded-t-sm relative"
          >
            <motion.span
              style={{ opacity: labelOpacity }}
              className={`absolute -top-5 left-1/2 -translate-x-1/2 font-mono-tabular font-semibold whitespace-nowrap ${
                isDark ? 'text-[#FDE047]' : 'text-[#9A6B10]'
              } ${isCompact ? 'text-[9px] hidden xl:block' : 'text-[11px] sm:text-xs'}`}
            >
              {formatCompactCount(row.totalProducts)}
            </motion.span>
          </motion.div>
        </div>

        {/* 2. Silver / Platinum Good Products Bar */}
        <div className="relative h-full flex items-end justify-center" style={{ width: isCompact ? '26%' : '22%', maxWidth: isCompact ? 22 : 44 }}>
          <motion.div
            style={{
              height: `${goodPct}%`,
              scaleY: silverScale,
              transformOrigin: 'bottom',
              background: isDark
                ? 'linear-gradient(135deg, #F3F4F6 0%, #9CA3AF 50%, #4B5563 100%)'
                : 'linear-gradient(135deg, #CBD5E1 0%, #94A3B8 55%, #475569 100%)',
              border: isDark ? 'none' : '1px solid rgba(71, 85, 105, 0.45)',
              boxShadow: isDark
                ? 'inset 0 2px 0 rgba(255, 255, 255, 0.65), 0 0 12px rgba(243, 244, 246, 0.14)'
                : 'inset 0 2px 0 rgba(255, 255, 255, 0.7), 0 4px 10px rgba(15, 23, 42, 0.08)',
            }}
            className="w-full rounded-t-sm relative"
          >
            <motion.span
              style={{ opacity: labelOpacity }}
              className={`absolute -top-5 left-1/2 -translate-x-1/2 font-mono-tabular font-semibold whitespace-nowrap ${
                isDark ? 'text-[#E5E7EB]' : 'text-[#334155]'
              } ${isCompact ? 'text-[9px] hidden xl:block' : 'text-[11px] sm:text-xs'}`}
            >
              {formatCompactCount(row.goodProducts)}
            </motion.span>
          </motion.div>
        </div>

        {/* 3. Obsidian / Satin Charcoal Defect Bar with Gold Rim */}
        <div className="relative h-full flex items-end justify-center" style={{ width: isCompact ? '22%' : '18%', maxWidth: isCompact ? 18 : 36 }}>
          <motion.div
            style={{
              height: `${defectPct}%`,
              scaleY: defectScale,
              transformOrigin: 'bottom',
              background: isDark
                ? 'linear-gradient(135deg, #27272A 0%, #09090B 65%, #000000 100%)'
                : 'linear-gradient(135deg, #334155 0%, #0F172A 100%)',
              border: isDark
                ? '1px solid rgba(212, 175, 55, 0.65)'
                : '1.5px solid #B4831A',
              boxShadow: isDark
                ? '0 0 12px rgba(212, 175, 55, 0.16), inset 0 1px 0 rgba(229, 184, 75, 0.4)'
                : '0 4px 10px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(229, 184, 75, 0.35)',
            }}
            className="w-full rounded-t-sm relative"
          >
            <motion.span
              style={{ opacity: labelOpacity }}
              className={`absolute -top-5 left-1/2 -translate-x-1/2 font-mono-tabular font-semibold whitespace-nowrap ${
                isDark ? 'text-[#EF4444]' : 'text-[#DC2626]'
              } ${isCompact ? 'text-[9px]' : 'text-[11px] sm:text-xs'}`}
            >
              {formatCompactCount(row.defectProducts)}
            </motion.span>
          </motion.div>
        </div>
      </div>

      {/* X-Axis 6px Gold Tick & Category Label */}
      <div className="absolute -bottom-[28px] left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none">
        <span
          className="w-[2px] h-[6px]"
          style={{
            background: isDark ? '#E5B84B' : '#B4831A',
            boxShadow: isDark
              ? '0 0 8px rgba(229, 184, 75, 0.7)'
              : '0 0 6px rgba(180, 131, 26, 0.35)',
          }}
        />
        <span
          className={`mt-1 font-semibold whitespace-nowrap ${isCompact ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-[15px]'} ${
            isHovered || row.isPeak
              ? isDark
                ? 'text-[#E5B84B]'
                : 'text-[#9A6B10]'
              : isDark
                ? 'text-[#F3F4F6]'
                : 'text-[#1E2430]'
          }`}
        >
          {row.shortLabel}
        </span>
      </div>
    </div>
  );
}

interface FloatingNodeBadgeProps {
  row: AnalyticsRow;
  index: number;
  totalCols: number;
  nodeX: number;
  nodeY: number;
  progress: MotionValue<number>;
  isDark: boolean;
  isCompact: boolean;
}

function FloatingNodeBadge({
  row,
  index,
  totalCols,
  nodeX,
  nodeY,
  progress,
  isDark,
  isCompact,
}: FloatingNodeBadgeProps) {
  const stepAt = 0.25 + (index / Math.max(1, totalCols - 1)) * 0.62;
  const nodeOpacity = useTransform(progress, [Math.max(0.2, stepAt - 0.05), stepAt + 0.04], [0, 1]);
  const nodeScale = useTransform(progress, [Math.max(0.2, stepAt - 0.05), stepAt + 0.04], [0.75, 1]);
  const sparkleOpacity = useTransform(
    progress,
    [Math.max(0.2, stepAt - 0.08), stepAt, Math.min(0.95, stepAt + 0.1)],
    [0, 1, 0.35],
  );

  return (
    <motion.div
      style={{
        left: `${nodeX}%`,
        top: `${nodeY}%`,
        opacity: nodeOpacity,
        scale: nodeScale,
      }}
      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20"
    >
      <div
        className={`w-3.5 h-3.5 rounded-full border-2 ${
          isDark ? 'bg-[#FDE047] border-[#090C12]' : 'bg-[#F59E0B] border-[#FAF7F0]'
        }`}
        style={{
          boxShadow: isDark
            ? '0 0 14px rgba(251, 191, 36, 0.95)'
            : '0 0 12px rgba(217, 119, 6, 0.7)',
        }}
      />
      <motion.span
        style={{ opacity: sparkleOpacity }}
        className={`absolute -right-2 -top-2 w-1.5 h-1.5 rounded-full ${
          isDark
            ? 'bg-[#FEF08A] shadow-[0_0_8px_#FBBF24]'
            : 'bg-[#F59E0B] shadow-[0_0_6px_#D97706]'
        }`}
      />

      <div className="absolute left-1/2 -translate-x-1/2 bottom-5 flex flex-col items-center">
        <div
          className={`px-2.5 py-1 rounded-full whitespace-nowrap font-mono-tabular font-bold ${isCompact ? 'text-[10px] sm:text-xs' : 'text-xs sm:text-[13px]'} ${
            isDark
              ? row.isPeak
                ? 'text-[#FDE047]'
                : 'text-[#F3F4F6]'
              : row.isPeak
                ? 'text-[#9A6B10]'
                : 'text-[#111827]'
          }`}
          style={
            isDark
              ? {
                  background: 'rgba(18, 22, 31, 0.78)',
                  backdropFilter: 'blur(12px)',
                  border: row.isPeak ? '1px solid #E5B84B' : '1px solid rgba(255, 255, 255, 0.16)',
                  boxShadow: row.isPeak
                    ? '0 0 20px rgba(229, 184, 75, 0.45), 0 8px 20px rgba(0, 0, 0, 0.5)'
                    : '0 6px 16px rgba(0, 0, 0, 0.45)',
                }
              : {
                  background: 'rgba(255, 253, 248, 0.88)',
                  backdropFilter: 'blur(12px)',
                  border: row.isPeak ? '1.5px solid #D97706' : '1px solid rgba(180, 134, 24, 0.35)',
                  boxShadow: row.isPeak
                    ? '0 0 16px rgba(217, 119, 6, 0.25), 0 8px 24px rgba(15, 23, 42, 0.08)'
                    : '0 8px 24px rgba(15, 23, 42, 0.08)',
                }
          }
        >
          {row.highlightBadge}
        </div>
        <span
          className="w-2 h-2 rotate-45 -mt-1"
          style={
            isDark
              ? {
                  background: 'rgba(18, 22, 31, 0.88)',
                  borderRight: row.isPeak ? '1px solid #E5B84B' : '1px solid rgba(255, 255, 255, 0.16)',
                  borderBottom: row.isPeak ? '1px solid #E5B84B' : '1px solid rgba(255, 255, 255, 0.16)',
                }
              : {
                  background: 'rgba(255, 253, 248, 0.94)',
                  borderRight: row.isPeak ? '1.5px solid #D97706' : '1px solid rgba(180, 134, 24, 0.35)',
                  borderBottom: row.isPeak ? '1.5px solid #D97706' : '1px solid rgba(180, 134, 24, 0.35)',
                }
          }
        />
      </div>
    </motion.div>
  );
}

interface DefectVisionAnalyticsStageProps {
  activeTab?: AnalyticsTabId;
  onChangeTab?: (tab: AnalyticsTabId) => void;
}

export function DefectVisionAnalyticsStage({
  activeTab: controlledTab,
  onChangeTab,
}: DefectVisionAnalyticsStageProps = {}) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const scrollTrackRef = useRef<HTMLDivElement>(null);
  const [internalTab, setInternalTab] = useState<AnalyticsTabId>('three_year');
  const activeTab = controlledTab ?? internalTab;
  const [legendOpen, setLegendOpen] = useState(true);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const prevTabRef = useRef<AnalyticsTabId>(activeTab);

  const { scrollYProgress } = useScroll({
    target: scrollTrackRef,
    offset: ['start start', 'end end'],
  });
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 80,
    damping: 24,
    restDelta: 0.001,
  });

  const gridOpacity = useTransform(smoothProgress, [0, 0.14], [0.7, 1]);
  const splinePathLength = useTransform(smoothProgress, [0.25, 0.9], [0, 1]);
  const releaseOpacity = useTransform(smoothProgress, [0.9, 0.98], [0, 1]);

  const config = TAB_CONFIGS[activeTab];
  const isCompact = config.rows.length > 6;

  const nodeCoords = useMemo(() => {
    const n = config.rows.length;
    return config.rows.map((row, idx) => {
      const xPct = ((idx + 0.5) / n) * 100;
      const barTopFromBottom = Math.max(8, Math.min(94, (row.totalProducts / config.yMax) * 100));
      const yFromTopPct = Math.max(12, Math.min(82, 100 - barTopFromBottom - 7));
      return {
        xPct,
        yPct: yFromTopPct,
        svgX: (xPct / 100) * 1000,
        svgY: (yFromTopPct / 100) * 400,
      };
    });
  }, [config]);

  const splinePath = useMemo(
    () => buildSplineSvgPath(nodeCoords.map((p) => ({ x: p.svgX, y: p.svgY }))),
    [nodeCoords],
  );

  const resetChartToStart = (forceScrollToTop: boolean) => {
    if (scrollTrackRef.current) {
      const trackTop =
        scrollTrackRef.current.getBoundingClientRect().top + window.scrollY;
      if (forceScrollToTop || window.scrollY > trackTop) {
        window.scrollTo({
          top: trackTop,
          behavior: 'instant' as ScrollBehavior,
        });
      }
    }
    smoothProgress.jump(0);
  };

  const handleSelectTab = (id: AnalyticsTabId) => {
    if (id === activeTab) return;
    setHoveredIdx(null);
    prevTabRef.current = id;
    setInternalTab(id);
    onChangeTab?.(id);
    resetChartToStart(true);
  };

  useEffect(() => {
    if (prevTabRef.current !== activeTab) {
      prevTabRef.current = activeTab;
      setHoveredIdx(null);
      resetChartToStart(false);
    }
  }, [activeTab]);

  const scrollPastStage = () => {
    const el = scrollTrackRef.current;
    if (!el) return;
    const bottom = el.offsetTop + el.offsetHeight;
    window.scrollTo({ top: bottom - 20, behavior: 'smooth' });
  };

  const axisColor = isDark ? '#E5B84B' : '#B4831A';
  const axisShadow = isDark
    ? '0 0 12px rgba(229, 184, 75, 0.65)'
    : '0 0 10px rgba(180, 131, 26, 0.32)';

  return (
    <section
      ref={scrollTrackRef}
      style={{ height: '360vh' }}
      className="relative w-full"
      aria-label="DEFECTVISION Analytics Scroll-Pinned Production Stage"
    >
      <div
        className={`sticky top-0 h-screen w-full flex flex-col justify-center overflow-hidden rounded-2xl border px-4 sm:px-8 lg:px-10 pt-20 pb-6 transition-colors duration-300 ${
          isDark
            ? 'bg-[#090C12] border-[#D4AF37]/25 shadow-2xl'
            : 'bg-[#FAF7F0] border-[rgba(180,134,24,0.28)] shadow-[0_14px_40px_rgba(15,23,42,0.08)]'
        }`}
        style={
          isDark
            ? undefined
            : {
                backgroundImage:
                  'radial-gradient(circle at 50% 35%, rgba(212, 175, 55, 0.12) 0%, transparent 70%)',
              }
        }
      >
        {/* Subtle 3D Perspective Floor Grid */}
        <motion.div
          style={{ opacity: gridOpacity }}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[48%] overflow-hidden"
          aria-hidden="true"
        >
          <div
            className="w-[140%] -ml-[20%] h-[200%] origin-top"
            style={{
              transform: 'perspective(900px) rotateX(58deg)',
              backgroundImage: isDark
                ? 'linear-gradient(to right, rgba(212, 175, 55, 0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(212, 175, 55, 0.14) 1px, transparent 1px)'
                : 'linear-gradient(to right, rgba(180, 134, 24, 0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(180, 134, 24, 0.18) 1px, transparent 1px)',
              backgroundSize: '56px 56px',
              maskImage: 'linear-gradient(to bottom, transparent 0%, black 22%, rgba(0,0,0,0.8) 75%, transparent 100%)',
            }}
          />
        </motion.div>

        {/* Top Bar: Brand Header + Interactive Tab Switcher + Collapsible Legend */}
        <div className="relative z-20 flex flex-col xl:flex-row xl:items-center justify-between gap-3 mb-4">
          <div>
            <div className={`flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase ${isDark ? 'text-[#E5B84B]' : 'text-[#9A6B10]'}`}>
              <Sparkles className="w-3.5 h-3.5" />
              <span>DEFECTVISION</span>
              <span className={isDark ? 'text-[#64748B]' : 'text-[#9A6B10]/50'}>·</span>
              <span className={`font-semibold ${isDark ? 'text-[#9CA3AF]' : 'text-[#9A6B10]'}`}>
                {config.subtitle}
              </span>
            </div>
            <h2 className={`font-display text-xl sm:text-2xl font-bold mt-0.5 ${isDark ? 'text-[#F3F4F6]' : 'text-[#111827]'}`}>
              Analytics — Industry Report &amp; Dashboard
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Theme-Aware View Switcher Pills */}
            <div
              role="tablist"
              aria-label="Production timeline views"
              className={`inline-flex items-center p-1 rounded-full border transition-colors ${
                isDark
                  ? 'bg-[#111622] border-[#D4AF37]/30'
                  : 'bg-[#EFE9DC] border-[rgba(180,134,24,0.3)]'
              }`}
            >
              {(Object.keys(TAB_CONFIGS) as AnalyticsTabId[]).map((tid) => {
                const isActive = activeTab === tid;
                return (
                  <button
                    key={tid}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectTab(tid)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? isDark
                          ? 'bg-gradient-to-r from-[#FDE047] via-[#D4AF37] to-[#B4821E] text-[#090C12] shadow-[0_0_16px_rgba(212,175,55,0.4)]'
                          : 'bg-[#E5B84B] text-[#111827] font-bold shadow-xs'
                        : isDark
                          ? 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                          : 'text-[#374151] hover:text-[#111827]'
                    }`}
                  >
                    {TAB_CONFIGS[tid].tabLabel}
                  </button>
                );
              })}
            </div>

            {/* Theme-Aware Frosted Glass Legend Card */}
            <div
              className="rounded-xl px-3 py-2 text-xs"
              style={
                isDark
                  ? {
                      background: 'rgba(18, 22, 31, 0.78)',
                      backdropFilter: 'blur(12px)',
                      border: '1px solid rgba(255, 255, 255, 0.16)',
                    }
                  : {
                      background: 'rgba(255, 253, 248, 0.88)',
                      backdropFilter: 'blur(12px)',
                      border: '1px solid rgba(180, 134, 24, 0.35)',
                      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
                    }
              }
            >
              <button
                type="button"
                onClick={() => setLegendOpen((o) => !o)}
                className={`flex items-center gap-2 font-semibold cursor-pointer ${
                  isDark ? 'text-[#F3F4F6]' : 'text-[#111827]'
                }`}
              >
                <span>Metric Legend</span>
                {legendOpen ? (
                  <ChevronUp className={`w-3.5 h-3.5 ${isDark ? 'text-[#E5B84B]' : 'text-[#B4831A]'}`} />
                ) : (
                  <ChevronDown className={`w-3.5 h-3.5 ${isDark ? 'text-[#E5B84B]' : 'text-[#B4831A]'}`} />
                )}
              </button>
              {legendOpen && (
                <div className={`mt-2 flex flex-wrap items-center gap-3 pt-1.5 border-t ${isDark ? 'border-white/10' : 'border-[rgba(180,134,24,0.2)]'}`}>
                  <span className={`inline-flex items-center gap-1.5 font-medium ${isDark ? 'text-[#F3F4F6]' : 'text-[#111827]'}`}>
                    <i
                      className="w-3 h-3 rounded-xs inline-block"
                      style={{
                        background: isDark
                          ? 'linear-gradient(135deg, #FDE047, #D4AF37, #8A641A)'
                          : 'linear-gradient(135deg, #F59E0B, #D4AF37, #9A6B10)',
                      }}
                    />
                    Total Products
                  </span>
                  <span className={`inline-flex items-center gap-1.5 font-medium ${isDark ? 'text-[#F3F4F6]' : 'text-[#111827]'}`}>
                    <i
                      className="w-3 h-3 rounded-xs inline-block"
                      style={{
                        background: isDark
                          ? 'linear-gradient(135deg, #F3F4F6, #9CA3AF, #4B5563)'
                          : 'linear-gradient(135deg, #CBD5E1, #94A3B8, #475569)',
                      }}
                    />
                    Good Products
                  </span>
                  <span className={`inline-flex items-center gap-1.5 font-medium ${isDark ? 'text-[#F3F4F6]' : 'text-[#111827]'}`}>
                    <i
                      className="w-3 h-3 rounded-xs inline-block"
                      style={{
                        background: isDark
                          ? 'linear-gradient(135deg, #27272A, #09090B)'
                          : 'linear-gradient(135deg, #334155, #0F172A)',
                        border: isDark ? '1px solid rgba(212, 175, 55, 0.75)' : '1.5px solid #B4831A',
                      }}
                    />
                    Defect Products
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Main 3D-Grid Chart Canvas — 100% Scroll-Scrubbed */}
        <div
          key={activeTab}
          className="relative z-10 flex-1 min-h-[340px] max-h-[540px] flex pl-14 sm:pl-20 pr-4 sm:pr-8 pt-8 pb-12"
        >
          <div className="relative flex-1 h-full">
            {/* Horizontal Dashed Gridlines + Y-Axis Scale Ticks Outside Left of Y Line */}
            {config.yTicks.map((tick) => {
              const bottomPct = (tick.value / config.yMax) * 100;
              return (
                <div
                  key={tick.label}
                  style={{ bottom: `${bottomPct}%` }}
                  className="pointer-events-none absolute inset-x-0 flex items-center"
                >
                  <div className="absolute right-full pr-2.5 flex items-center gap-1.5">
                    <span
                      className={`font-mono-tabular text-[12px] sm:text-[14px] font-bold whitespace-nowrap ${
                        isDark ? 'text-[#E5E7EB]' : 'text-[#1E2430]'
                      }`}
                    >
                      {tick.label}
                    </span>
                    <span
                      className="w-[6px] h-[2px]"
                      style={{
                        background: axisColor,
                        boxShadow: axisShadow,
                      }}
                    />
                  </div>
                  {tick.value > 0 && (
                    <div
                      className="w-full border-t border-dashed"
                      style={{
                        borderColor: isDark
                          ? 'rgba(212, 175, 55, 0.14)'
                          : 'rgba(180, 134, 24, 0.18)',
                      }}
                    />
                  )}
                </div>
              );
            })}

            {/* Y-AXIS: Solid 2px Metallic Gold Vertical Line with Upward Arrowhead */}
            <div
              style={{ background: axisColor, boxShadow: axisShadow }}
              className="pointer-events-none absolute left-0 top-0 bottom-0 w-[2px] z-20"
            >
              <span
                aria-hidden="true"
                className="absolute -top-3 left-1/2 -translate-x-1/2 text-[11px] leading-none"
                style={{ color: axisColor, textShadow: axisShadow }}
              >
                ▲
              </span>
            </div>

            {/* X-AXIS: Solid 2px Metallic Gold Horizontal Baseline with Right Arrowhead */}
            <div
              style={{ background: axisColor, boxShadow: axisShadow }}
              className="pointer-events-none absolute left-0 right-0 bottom-0 h-[2px] z-20"
            >
              <span
                aria-hidden="true"
                className="absolute -right-2.5 top-1/2 -translate-y-1/2 text-[11px] leading-none"
                style={{ color: axisColor, textShadow: axisShadow }}
              >
                ▶
              </span>
            </div>

            {/* Columns (Gold / Silver / Charcoal-Obsidian-with-Gold-Rim) */}
            <div className="relative w-full h-full flex items-end justify-between px-2 sm:px-5 z-10">
              {config.rows.map((row, idx) => (
                <ScrollColumnGroup
                  key={row.label}
                  row={row}
                  index={idx}
                  totalCols={config.rows.length}
                  yMax={config.yMax}
                  progress={smoothProgress}
                  isDark={isDark}
                  isCompact={isCompact}
                  isHovered={hoveredIdx === idx}
                  onHover={setHoveredIdx}
                />
              ))}

              {/* Luminous Gold Spline Trend Curve SVG */}
              <svg
                viewBox="0 0 1000 400"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 w-full h-full z-20 overflow-visible"
              >
                <motion.path
                  d={splinePath}
                  fill="none"
                  stroke={isDark ? '#FBBF24' : '#D97706'}
                  strokeWidth={3}
                  strokeLinecap="round"
                  style={{
                    pathLength: splinePathLength,
                    filter: isDark
                      ? 'drop-shadow(0 0 10px rgba(251, 191, 36, 0.85))'
                      : 'drop-shadow(0 0 7px rgba(217, 119, 6, 0.45))',
                  }}
                />
              </svg>

              {/* Glowing Circular Node Dots & Glassmorphic Value Badges */}
              {config.rows.map((row, idx) => (
                <FloatingNodeBadge
                  key={`${row.label}-node`}
                  row={row}
                  index={idx}
                  totalCols={config.rows.length}
                  nodeX={nodeCoords[idx]?.xPct ?? 50}
                  nodeY={nodeCoords[idx]?.yPct ?? 30}
                  progress={smoothProgress}
                  isDark={isDark}
                  isCompact={isCompact}
                />
              ))}
            </div>

            {/* Centered X-Axis Title */}
            <div className="pointer-events-none absolute -bottom-11 left-0 right-0 text-center">
              <span className={`text-xs sm:text-[13px] font-bold tracking-[0.12em] ${isDark ? 'text-[#E5B84B]' : 'text-[#9A6B10]'}`}>
                {config.xAxisTitle}
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Scroll Release Prompt */}
        <motion.div
          style={{ opacity: releaseOpacity }}
          className={`relative z-20 mt-2 flex items-center justify-between text-xs ${isDark ? 'text-[#9CA3AF]' : 'text-[#4B5563]'}`}
        >
          <span className={`hidden sm:inline font-mono-tabular ${isDark ? 'text-[#64748B]' : 'text-[#6B7280]'}`}>
            NATURE&apos;S BEST · OPTICAL INSPECTION TELEMETRY
          </span>
          <button
            type="button"
            onClick={scrollPastStage}
            className={`mx-auto sm:mx-0 inline-flex items-center gap-2 px-4 py-1.5 rounded-full font-semibold transition-colors cursor-pointer ${
              isDark
                ? 'border border-[#E5B84B]/45 bg-[#12161F]/80 text-[#FDE047] hover:bg-[#E5B84B]/15'
                : 'border border-[rgba(180,134,24,0.45)] bg-[#FFFDF8]/90 text-[#9A6B10] hover:bg-[#E5B84B]/15 shadow-xs'
            }`}
          >
            <span>Scroll down for Detailed Data Table ↓</span>
          </button>
        </motion.div>
      </div>
    </section>
  );
}
