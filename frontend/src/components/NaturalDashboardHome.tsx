import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  Cpu,
  Eye,
  FileText,
  Gauge,
  Leaf,
  PackageCheck,
  ScanText,
} from "lucide-react";
import { useTheme } from "../context/ThemeContext";

interface NaturalDashboardHomeProps {
  onNavigate: (path: string) => void;
  onStartInspection?: () => void;
}

interface ProductionStage {
  step: string;
  title: string;
  image: string;
  alt: string;
  copy: string;
}

const PRODUCTION_STAGES: ProductionStage[] = [
  {
    step: "01",
    title: "HARVEST",
    image: "/images/stage-harvest.jpg",
    alt: "Hand-picked fresh citrus fruit at first light",
    copy: "Picked by hand at first light, while the fruit is still cold from the night.",
  },
  {
    step: "02",
    title: "WASH & SORT",
    image: "/images/stage-wash-sort.jpg",
    alt: "Cold-water flume washing and optical ripeness sorting",
    copy: "A cold-water flume, then a camera that sorts by ripeness, not by size.",
  },
  {
    step: "03",
    title: "COLD PRESS",
    image: "/images/stage-cold-press.jpg",
    alt: "Slow cold-press extraction of fresh orange juice",
    copy: "One slow pass, never above twelve degrees. Nothing added, nothing removed.",
  },
  {
    step: "04",
    title: "BOTTLE",
    image: "/images/stage-bottle.jpg",
    alt: "250ml glass juice bottles inspected twice on the bottling line",
    copy: "Filled, capped, and coded in glass, and inspected twice before it leaves.",
  },
];

const OPERATOR_FEATURES = [
  {
    title: "AI Vision Pipeline",
    description: "ORB feature alignment and SSIM image mapping.",
    icon: Cpu,
  },
  {
    title: "OCR Scanning",
    description: "Automated extraction of EXP, MFG, and Batch codes.",
    icon: ScanText,
  },
  {
    title: "PDF Report Export",
    description: "Download structured logs and compliance history instantly.",
    icon: FileText,
  },
] as const;

export function NaturalDashboardHome({
  onNavigate,
  onStartInspection,
}: NaturalDashboardHomeProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [activeStage, setActiveStage] = useState(0);
  const carouselRef = useRef<HTMLDivElement>(null);

  const triggerInspection = () => {
    if (onStartInspection) {
      onStartInspection();
    } else {
      onNavigate("/compare-and-detect");
    }
  };

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  const cycleStage = (direction: -1 | 1) => {
    setActiveStage((prev) => {
      const next =
        (prev + direction + PRODUCTION_STAGES.length) %
        PRODUCTION_STAGES.length;
      const container = carouselRef.current;
      const targetCard = container?.children[next] as HTMLElement | undefined;
      targetCard?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
      return next;
    });
  };

  return (
    <div className="w-full space-y-5 text-[var(--text-primary)]">
      {/* =====================================================================
          SECTION 01: NATURAL QUALITY CONTROL (TOP HERO)
      ===================================================================== */}
      <section
        id="natural-quality-control"
        className="relative isolate overflow-hidden rounded-[22px] border border-[var(--border-color)] bg-[var(--bg-surface)] dark:bg-[#090C12] min-h-[560px] lg:min-h-[630px] shadow-[0_22px_60px_-24px_rgba(20,25,35,0.14)] dark:shadow-[0_28px_80px_-24px_rgba(0,0,0,0.85)] transition-colors duration-200"
      >
        {/* Subtle cyber-industrial micro-grid accent */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 opacity-[0.05] dark:opacity-[0.06]"
          style={{
            backgroundImage: isDark
              ? "linear-gradient(to right, #94A3B8 1px, transparent 1px), linear-gradient(to bottom, #94A3B8 1px, transparent 1px)"
              : "linear-gradient(to right, #44403C 1px, transparent 1px), linear-gradient(to bottom, #44403C 1px, transparent 1px)",
            backgroundSize: "48px 48px",
          }}
        />

        {/* Right 66% hero still life: 250ml Nature's Best bottle on stone pedestal */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-full lg:w-[66%] z-0"
        >
          <img
            src="/images/hero-natural-dark-bg.jpg"
            alt=""
            className="hero-photo h-full w-full object-cover object-[70%_center] lg:object-right opacity-65 sm:opacity-85 lg:opacity-100"
          />
        </div>

        {/* Left-column fade mask restricted strictly to the text column */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1]"
          style={{
            background: isDark
              ? "linear-gradient(to right, #090C12 0%, #090C12 34%, rgba(9, 12, 18, 0.45) 44%, rgba(9, 12, 18, 0) 54%)"
              : "linear-gradient(to right, #F2EFE9 0%, #F2EFE9 36%, rgba(242, 239, 233, 0) 48%)",
          }}
        />

        <div className="relative z-10 flex h-full min-h-[560px] lg:min-h-[630px] flex-col justify-between p-6 sm:p-10 lg:px-14 lg:py-10">
          {/* Top row: DEFECTVISION wordmark */}
          <div className="flex items-center justify-between gap-4">
            <div className="font-display text-sm sm:text-base font-extrabold tracking-[0.08em] text-[var(--text-primary)] dark:text-[#F8FAFC]">
              DEFECT<span className="text-[var(--accent-gold)]">VISION</span>
            </div>
          </div>

          {/* Main hero content row */}
          <div className="my-auto flex flex-col lg:flex-row lg:items-center justify-between gap-8 py-8 lg:py-6">
            <div className="max-w-xl">
              {/* 01 ——— NATURAL QUALITY CONTROL 🍃 */}
              <div className="inline-flex flex-wrap items-center gap-2.5 text-[11px] font-semibold uppercase tracking-[0.2em]">
                <span className="font-mono-tabular text-[var(--text-secondary)] dark:text-[#D1D5DB]">01</span>
                <span className="text-[var(--text-secondary)]/60" aria-hidden="true">
                  ———
                </span>
                <span className="text-[#4D7C5F] dark:text-[#E2E8F0]">NATURAL QUALITY CONTROL</span>
                <Leaf
                  size={14}
                  className="text-[#4D7C5F] dark:text-[#CBD5E1]"
                  aria-hidden="true"
                />
              </div>

              {/* Large serif display */}
              <h1 className="font-serif-display mt-5 text-[2.75rem] sm:text-[3.75rem] lg:text-[4.5rem] font-semibold tracking-[-0.02em] leading-[0.95] text-[var(--text-primary)] dark:text-[#FFFFFF]">
                More than
                <br />
                <span className="text-[var(--accent-gold)]">just inspection.</span>
              </h1>

              {/* Subheading */}
              <p className="mt-4 text-base sm:text-lg font-normal tracking-[-0.01em] text-[var(--text-secondary)] dark:text-[#D1D5DB]">
                Smart intelligence behind every bottle.
              </p>

              {/* Triggers */}
              <div className="mt-8 flex flex-wrap items-center gap-6">
                <button
                  type="button"
                  onClick={triggerInspection}
                  className="group inline-flex items-center gap-3.5 rounded-full border border-[var(--border-color)] dark:border-white/85 bg-[var(--btn-primary-bg)] dark:bg-[#F4F6EA] pl-6 pr-2 py-2 text-xs font-extrabold uppercase tracking-[0.1em] text-[var(--btn-primary-text)] dark:text-[#111622] shadow-[0_10px_28px_rgba(20,25,35,0.18)] dark:shadow-[0_0_32px_rgba(244,246,234,0.48)] transition-all duration-200 hover:opacity-95 dark:hover:bg-white hover:-translate-y-0.5 cursor-pointer"
                >
                  <span>START INSPECTION</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-gold)] dark:bg-[#1E2430] text-[var(--text-primary)] dark:text-[#F8FAFC] transition-transform duration-200 group-hover:translate-x-0.5">
                    <ArrowRight size={15} />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => scrollToSection("operator-experience")}
                  className="border-b border-[var(--text-primary)]/45 dark:border-[#E5E7EB]/65 pb-0.5 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-primary)] dark:text-[#F1F5F9] transition-colors hover:border-[var(--accent-gold)] hover:text-[var(--accent-gold)] cursor-pointer"
                >
                  EXPLORE TECHNOLOGY
                </button>
              </div>
            </div>

            {/* Far right circular semi-transparent highlight card */}
            <div className="self-end lg:self-auto lg:absolute lg:right-5 lg:top-[52%] lg:-translate-y-1/2">
              <div className="flex h-[204px] w-[204px] sm:h-[222px] sm:w-[222px] flex-col items-center justify-center rounded-full border border-[var(--border-color)] dark:border-white/30 bg-[var(--bg-surface)]/85 dark:bg-[#182234]/45 p-6 text-center backdrop-blur-md shadow-[0_20px_50px_rgba(20,25,35,0.16)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
                <p className="text-[12.5px] leading-relaxed font-medium text-[var(--text-primary)] dark:text-[#F8FAFC]">
                  A real-time AI visual inspection system for production lots.
                </p>
                <button
                  type="button"
                  onClick={() => scrollToSection("production-workflow")}
                  aria-label="Scroll to Production and Assembly Workflow"
                  className="mt-4 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--text-primary)]/30 dark:border-white/45 text-[var(--text-primary)] dark:text-[#F8FAFC] transition-all hover:border-[var(--accent-gold)] hover:bg-[var(--accent-gold)]/15 hover:text-[var(--accent-gold)] cursor-pointer"
                >
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>

          {/* Bottom-left section index numbers: 01 02 03 */}
          <nav
            aria-label="Dashboard sections"
            className="flex items-center gap-5 text-xs font-mono-tabular tracking-[0.12em]"
          >
            <button
              type="button"
              onClick={() => scrollToSection("natural-quality-control")}
              className="border-b-2 border-[var(--text-primary)] dark:border-[#F8FAFC] pb-1 font-semibold text-[var(--text-primary)] dark:text-[#F8FAFC] cursor-pointer"
            >
              01
            </button>
            <button
              type="button"
              onClick={() => scrollToSection("production-workflow")}
              className="pb-1 text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] dark:hover:text-[#CBD5E1] cursor-pointer"
            >
              02
            </button>
            <button
              type="button"
              onClick={() => scrollToSection("operator-experience")}
              className="pb-1 text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] dark:hover:text-[#CBD5E1] cursor-pointer"
            >
              03
            </button>
          </nav>
        </div>
      </section>

      {/* =====================================================================
          SECTION 02: PRODUCTION & ASSEMBLY WORKFLOW (MIDDLE CAROUSEL)
      ===================================================================== */}
      <section
        id="production-workflow"
        aria-labelledby="workflow-heading"
        className="relative overflow-hidden rounded-[22px] border border-[var(--border-color)] p-6 sm:p-9 lg:p-11 shadow-[0_20px_50px_-24px_rgba(20,25,35,0.14)] dark:shadow-[0_24px_64px_-24px_rgba(0,0,0,0.65)] transition-colors duration-200"
        style={{
          background: isDark
            ? "radial-gradient(circle at 20% 20%, #E7ECF2 0%, #D5DCE4 48%, #BFC8D3 100%)"
            : "var(--bg-surface)",
        }}
      >
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[#141923] dark:text-[#1E2638]">
            <span className="font-mono-tabular text-[var(--accent-gold)] dark:text-[#334155]">02</span>
            <span className="text-[#94A3B8] dark:text-[#475569]/70" aria-hidden="true">
              ———
            </span>
            <span>PRODUCTION &amp; ASSEMBLY WORKFLOW</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => cycleStage(-1)}
              aria-label="Previous workflow stage"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-color)] dark:border-[#1E2638]/20 bg-[var(--bg-surface-elevated)] dark:bg-white/55 text-[#141923] backdrop-blur-sm transition-colors hover:bg-[#141923] hover:text-[#F2EFE9] cursor-pointer"
            >
              <ArrowLeft size={15} />
            </button>
            <button
              type="button"
              onClick={() => cycleStage(1)}
              aria-label="Next workflow stage"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-color)] dark:border-[#1E2638]/20 bg-[var(--bg-surface-elevated)] dark:bg-white/55 text-[#141923] backdrop-blur-sm transition-colors hover:bg-[#141923] hover:text-[#F2EFE9] cursor-pointer"
            >
              <ArrowRight size={15} />
            </button>
          </div>
        </div>

        {/* Content split: left copy + right 4 vertical cards */}
        <div className="mt-7 grid grid-cols-1 xl:grid-cols-12 gap-8 items-center">
          {/* Left editorial column */}
          <div className="xl:col-span-4 flex flex-col items-start">
            <h2
              id="workflow-heading"
              className="font-serif-display text-[2.2rem] sm:text-[2.7rem] font-semibold tracking-[-0.02em] leading-[1.03] text-[#141923]"
            >
              Crafting quality
              <br />
              at every step.
            </h2>

            <p className="mt-4 text-sm leading-relaxed text-[#44403C] dark:text-[#334155] max-w-sm">
              From the initial harvest to final glass bottling, our automated
              visual system monitors each stage of production to ensure flawless
              quality before leaving the line.
            </p>

            <button
              type="button"
              onClick={() => onNavigate("/products")}
              className="mt-7 inline-flex items-center gap-2.5 rounded-full bg-[#141923] dark:bg-[#090C12] px-6 py-3 text-xs font-bold uppercase tracking-[0.14em] text-[#F2EFE9] shadow-lg transition-all duration-200 hover:bg-[#1E293B] dark:hover:bg-[#111622] hover:-translate-y-0.5 cursor-pointer"
            >
              <span>EXPLORE STAGES</span>
              <ArrowRight size={15} />
            </button>
          </div>

          {/* Right 4 vertical cards */}
          <div className="xl:col-span-8">
            <div
              ref={carouselRef}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 rounded-2xl border border-[var(--border-color)] dark:border-[#1E2638] bg-[var(--bg-surface-elevated)] dark:bg-[#111622]/10 p-2.5"
            >
              {PRODUCTION_STAGES.map((stage, idx) => {
                const isActive = activeStage === idx;
                return (
                  <div
                    key={stage.step}
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveStage(idx)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setActiveStage(idx);
                      }
                    }}
                    className={`group relative flex min-h-[320px] sm:min-h-[345px] flex-col overflow-hidden rounded-xl border bg-[var(--bg-surface)] dark:bg-[#090C12] text-left transition-all duration-300 cursor-pointer ${
                      isActive
                        ? "border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/55 shadow-[0_18px_40px_-14px_rgba(20,25,35,0.2)] dark:shadow-[0_18px_40px_-14px_rgba(9,12,18,0.75)] -translate-y-0.5"
                        : "border-[var(--border-color)] dark:border-[#1E2638] hover:-translate-y-0.5"
                    }`}
                  >
                    {/* Crisp full-contrast stage photo with tight 24px bottom blend */}
                    <div className="relative flex-1 min-h-[195px] w-full overflow-hidden">
                      <img
                        src={stage.image}
                        alt={stage.alt}
                        className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-6"
                        style={{
                          background: isDark
                            ? "linear-gradient(to bottom, rgba(9, 12, 18, 0) 0%, #090C12 100%)"
                            : "linear-gradient(to bottom, rgba(242, 239, 233, 0) 0%, #F2EFE9 100%)",
                        }}
                      />
                    </div>

                    <div className="relative z-10 flex flex-col bg-[var(--bg-surface)] dark:bg-[#090C12] px-4 pb-4 pt-2">
                      <div className="text-xs font-bold uppercase tracking-[0.12em] text-[#141923] dark:text-[#F8FAFC]">
                        <span className="font-mono-tabular text-[var(--accent-gold)]">
                          {stage.step}
                        </span>
                        <span className="mx-1.5 text-[#78716C] dark:text-[#94A3B8]">/</span>
                        <span>{stage.title}</span>
                      </div>

                      <p className="mt-2 text-[11.5px] leading-relaxed text-[#44403C] dark:text-[#CBD5E1]">
                        {stage.copy}
                      </p>

                      <div className="mt-3.5 flex items-center justify-between">
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full border transition-colors ${
                            isActive
                              ? "border-[var(--accent-gold)]/70 bg-[var(--accent-gold)]/15 text-[var(--accent-gold)]"
                              : "border-[var(--border-color)] dark:border-white/20 bg-[var(--bg-surface-elevated)]/90 dark:bg-white/5 text-[#44403C] dark:text-[#CBD5E1]"
                          }`}
                        >
                          <Eye size={12} />
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 03: OPERATOR EXPERIENCE (BOTTOM PANEL)
      ===================================================================== */}
      <section
        id="operator-experience"
        aria-labelledby="operator-heading"
        className="relative isolate overflow-hidden rounded-[22px] border border-[var(--border-color)] bg-[var(--bg-surface)] dark:bg-[#090C12] shadow-[0_22px_60px_-24px_rgba(20,25,35,0.14)] dark:shadow-[0_28px_80px_-24px_rgba(0,0,0,0.85)] transition-colors duration-200"
      >
        {/* Upper split canvas */}
        <div className="relative min-h-[540px] lg:min-h-[580px] p-6 sm:p-10 lg:px-14 lg:py-11">
          {/* Right-side factory line photo with orange scanning lasers */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-full lg:w-[68%] z-0"
          >
            <img
              src="/images/factory-scanners.jpg"
              alt=""
              className="section-photo h-full w-full object-cover object-center opacity-60 sm:opacity-85 lg:opacity-100"
            />
          </div>

          {/* Left-column fade mask restricted strictly to the left 40% text column */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1]"
            style={{
              background: isDark
                ? "linear-gradient(to right, #090C12 0%, #090C12 32%, rgba(9, 12, 18, 0.45) 42%, rgba(9, 12, 18, 0) 54%)"
                : "linear-gradient(to right, #F2EFE9 0%, #F2EFE9 34%, rgba(242, 239, 233, 0) 46%)",
            }}
          />

          <div className="relative z-10 flex h-full flex-col justify-between gap-10">
            {/* Top header row */}
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
              <div>
                <div className="inline-flex items-center gap-2.5 text-[11px] font-semibold uppercase tracking-[0.2em]">
                  <span className="font-mono-tabular text-[var(--accent-gold)]">03</span>
                  <span className="text-[var(--text-secondary)]/60" aria-hidden="true">
                    ———
                  </span>
                  <span className="text-[var(--text-secondary)] dark:text-[#CBD5E1]">OPERATOR EXPERIENCE</span>
                </div>

                <h2
                  id="operator-heading"
                  className="font-serif-display mt-4 text-[2.25rem] sm:text-[3rem] lg:text-[3.35rem] font-semibold tracking-[-0.02em] leading-[1.02] text-[var(--text-primary)] dark:text-[#F8FAFC]"
                >
                  Complete visibility
                  <br />
                  over the line.
                </h2>
              </div>

              <div className="md:text-right self-start rounded-xl border border-white/15 bg-[#090C12]/80 px-4 py-2.5 backdrop-blur-md shadow-lg">
                <div className="font-display text-lg sm:text-xl font-extrabold tracking-[0.06em] text-[#F8FAFC]">
                  DEFECT<span className="text-[#F59E0B]">VISION</span>
                </div>
                <p className="mt-0.5 text-xs sm:text-sm text-[#E2E8F0]">
                  Optimum industrial vision.
                </p>
              </div>
            </div>

            {/* Bottom row: left feature list + CTA; right inset circular console view */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-10 pt-4">
              {/* Left bullet list & CTA */}
              <div className="max-w-md space-y-6">
                <ul className="space-y-4">
                  {OPERATOR_FEATURES.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.title} className="flex items-start gap-4">
                        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--accent-gold)]/45 bg-[var(--bg-surface-elevated)] dark:bg-[#111622]/90 text-[var(--accent-gold)] shadow-[0_0_18px_rgba(217,119,6,0.16)] dark:shadow-[0_0_18px_rgba(229,184,75,0.22)]">
                          <Icon size={16} />
                        </span>
                        <div>
                          <h3 className="text-sm font-semibold text-[var(--text-primary)] dark:text-[#F8FAFC]">
                            {item.title}
                          </h3>
                          <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)] dark:text-[#94A3B8]">
                            {item.description}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={triggerInspection}
                    className="group inline-flex items-center gap-3.5 rounded-full border border-[var(--border-color)] dark:border-[#C6D9C5]/60 bg-[var(--btn-primary-bg)] dark:bg-[#CFE0CF]/90 pl-6 pr-2 py-2 text-xs font-bold uppercase tracking-[0.14em] text-[var(--btn-primary-text)] dark:text-[#090C12] shadow-lg dark:shadow-[0_0_28px_rgba(207,224,207,0.22)] transition-all duration-200 hover:opacity-95 dark:hover:bg-[#E1EDE1] hover:-translate-y-0.5 cursor-pointer"
                  >
                    <span>LAUNCH INSPECTOR</span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-gold)] dark:bg-[#090C12] text-[var(--text-primary)] dark:text-[#F8FAFC] transition-transform duration-200 group-hover:translate-x-0.5">
                      <ArrowRight size={15} />
                    </span>
                  </button>
                </div>
              </div>

              {/* Right bottom circular inset Console view + Operator & statistics interface badge */}
              <div className="relative self-end flex items-end justify-end pr-2 pb-1">
                <div className="relative h-44 w-44 sm:h-52 sm:w-52 rounded-full border-2 border-[var(--border-color)] dark:border-white/25 bg-[var(--bg-surface)] dark:bg-[#111622] p-1 shadow-[0_24px_60px_rgba(20,25,35,0.22)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden">
                  <img
                    src="/images/operator-hud-thumbnail.jpg"
                    alt="Operator HUD inspection console view"
                    className="h-full w-full rounded-full object-cover"
                  />
                </div>

                <div className="-ml-10 mb-1 flex h-24 w-24 sm:h-28 sm:w-28 flex-col items-center justify-center rounded-full border border-[var(--border-color)] dark:border-white/20 bg-[var(--bg-surface)]/90 dark:bg-[#111622]/75 p-3 text-center backdrop-blur-md shadow-xl">
                  <span className="text-[10.5px] leading-snug font-medium text-[var(--text-primary)] dark:text-[#E2E8F0]">
                    Operator &amp; statistics interface
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Footer Bar */}
        <footer className="relative z-10 border-t border-[var(--border-color)] bg-[var(--bg-surface-elevated)] dark:bg-[#090C12]/95 px-6 sm:px-10 lg:px-14 py-5 transition-colors duration-200">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            {/* 3 metadata metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-0 items-center flex-1">
              <div className="flex items-center gap-3 sm:pr-6 sm:border-r sm:border-[var(--border-color)]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--accent-gold)]">
                  <Gauge size={16} />
                </span>
                <div>
                  <div className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    99.8%
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                    AI ACCURACY
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 sm:px-6 sm:border-r sm:border-[var(--border-color)]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--accent-gold)]">
                  <PackageCheck size={16} />
                </span>
                <div>
                  <div className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    10K+
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                    BOTTLES / HOUR
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 sm:pl-6">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--accent-gold)]">
                  <CircleCheck size={16} />
                </span>
                <div>
                  <div className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    ZERO
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                    MISSED DEFECTS
                  </div>
                </div>
              </div>
            </div>

            {/* Right trigger card */}
            <button
              type="button"
              onClick={triggerInspection}
              className="group flex items-center justify-between gap-5 rounded-xl border border-[var(--border-color)] dark:border-transparent bg-[var(--btn-primary-bg)] dark:bg-[#F4F6F8] px-5 py-3.5 text-left text-[var(--btn-primary-text)] dark:text-[#090C12] shadow-lg transition-all duration-200 hover:opacity-95 dark:hover:bg-white hover:-translate-y-0.5 cursor-pointer lg:min-w-[330px]"
            >
              <div>
                <div className="text-sm font-bold tracking-tight text-[var(--btn-primary-text)] dark:text-[#090C12]">
                  Launch a new inspection
                </div>
                <div className="mt-0.5 text-[11px] opacity-80 dark:text-[#475569]">
                  Begin next batch quality check cycle.
                </div>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-gold)] dark:bg-[#090C12] text-[var(--text-primary)] dark:text-[#F8FAFC] transition-transform duration-200 group-hover:translate-x-0.5">
                <ArrowRight size={16} />
              </span>
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
