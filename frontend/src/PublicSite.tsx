import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleAlert,
  Eye,
  EyeOff,
  FileCheck2,
  Focus,
  Gauge,
  LockKeyhole,
  LogIn,
  Menu,
  Package,
  RotateCcw,
  RotateCw,
  Ruler,
  ShieldCheck,
  Target,
  UserRound,
  X,
} from "lucide-react";
import { cn } from "./utils/cn";
import { supabase } from "./lib/supabase";
import { useAuth } from "./context/AuthContext";
import { NaturalDashboardHome } from "./components/NaturalDashboardHome";
import type { VisionCapabilities } from "./types";
import {
  BottleViewer3D,
  type BottleCameraTarget,
  type ManufacturingStage,
} from "./components/inspection/BottleViewer3D";
import { ManufacturingAnimation } from "./components/inspection/ManufacturingAnimation";
import { InspectionPoints } from "./components/inspection/InspectionPoints";
import { QualityCheckPanel } from "./components/inspection/QualityCheckPanel";
import { InspectionSummary } from "./components/inspection/InspectionSummary";
import {
  INSPECTION_POINT_META,
  type DefectMarkerItem,
  type DemoScenario,
  type FillLevelConfig,
  type InspectionPointId,
  type PointInspectionResult,
} from "./components/inspection/inspectionTypes";
import {
  DEFAULT_FILL_CONFIG,
  buildPointInspectionResult,
  computeOverallSummary,
  createInitialInspectionMap,
  evaluateFillInspection,
  fetchBackendCapabilities,
  getSimulatedDefects,
  runLiveFrameBackendAnalysis,
} from "./components/inspection/inspectionService";

export type Page = "home" | "products" | "analysis";

export const NAV: { id: Page; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "products", label: "Product" },
  { id: "analysis", label: "3D Analyzer" },
];


export const BOTTLE_PARTS = [
  { id: "cap", name: "Cap & Seal", detail: "Check seal integrity", marker: "16%" },
  { id: "label", name: "Label", detail: "Verify Nature's Best print", marker: "54%" },
  { id: "body", name: "Bottle Body", detail: "Detect surface defects", marker: "36%" },
  { id: "fill", name: "Fill Level", detail: "Ensure optimal fill", marker: "25%" },
] as const;

export type PartId = (typeof BOTTLE_PARTS)[number]["id"];


export function Brand({ small = false }: { small?: boolean }) {
  return (
    <span className={cn("brand-lockup", small && "brand-lockup-compact")}>
      <span className="brand-eye" aria-hidden="true">
        <svg viewBox="0 0 36 24" fill="none">
          <path d="M2.5 12c3.8-5.8 9-8.7 15.5-8.7S29.7 6.2 33.5 12c-3.8 5.8-9 8.7-15.5 8.7S6.3 17.8 2.5 12Z" />
          <circle cx="18" cy="12" r="5.1" />
          <circle cx="18" cy="12" r="1.65" className="brand-eye-core" />
        </svg>
      </span>
      <span className="brand-word">DEFECT<span>VISION</span></span>
    </span>
  );
}

export function SiteHeader({
  page, onNavigate, onAuth, signedIn, onSignOut, navOpen, onToggleNav,
}: {
  page: Page;
  onNavigate: (page: Page) => void;
  onAuth: () => void;
  signedIn: boolean;
  onSignOut: () => void;
  navOpen: boolean;
  onToggleNav: () => void;
}) {
  // On the home page, hide top-nav "Products" + "3D Analysis" labels.
  const visibleNav = page === "home"
    ? NAV.filter((item) => item.id !== "products" && item.id !== "analysis")
    : NAV;
  return (
    <header className="site-header">
      <div className="header-inner">
        <button className="brand-button" onClick={() => onNavigate("home")} aria-label="DefectVision home">
          <Brand />
        </button>

        <nav className="desktop-nav" aria-label="Main navigation">
          {visibleNav.map((item) => (
            <button
              key={item.id}
              className={cn("nav-link", page === item.id && "is-active")}
              onClick={() => onNavigate(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <button
          className={cn("login-button", signedIn && "is-authenticated")}
          onClick={signedIn ? onSignOut : onAuth}
        >
          {signedIn ? <UserRound size={15} /> : <LogIn size={14} />}
          <span>{signedIn ? "Operator" : "Login"}</span>
        </button>

        <button
          className="mobile-menu-button"
          onClick={onToggleNav}
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={navOpen}
        >
          {navOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
      </div>

      {navOpen && (
        <nav className="mobile-nav" aria-label="Mobile navigation">
          {visibleNav.map((item) => (
            <button
              key={item.id}
              className={cn("mobile-nav-link", page === item.id && "is-active")}
              onClick={() => onNavigate(item.id)}
            >
              <span>{item.label}</span>
              <ArrowUpRight size={15} />
            </button>
          ))}
          <button className="mobile-login-link" onClick={onAuth}>
            <LogIn size={15} /> Sign in to your workspace
          </button>
        </nav>
      )}
    </header>
  );
}

export function Kicker({ children }: { children: ReactNode }) {
  return (
    <div className="eyebrow">
      <span className="eyebrow-light" />
      {children}
    </div>
  );
}

export function PageTitle({
  label, title, description, aside,
}: {
  label: string;
  title: string;
  description?: string;
  aside?: ReactNode;
}) {
  return (
    <div className="page-heading-row">
      <div className="page-heading-copy">
        <Kicker>{label}</Kicker>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {aside && <div className="page-heading-actions">{aside}</div>}
    </div>
  );
}

export function LiveBadge({ children }: { children: ReactNode }) {
  return <div className="live-status"><span className="status-dot" /> {children}</div>;
}

export function HomePage({ onNavigate, onStartInspection }: {
  onNavigate: (path: string) => void;
  onStartInspection?: () => void;
  isAuthenticated?: boolean;
  onLogin?: () => void;
}) {
  return (
    <NaturalDashboardHome
      onNavigate={onNavigate}
      onStartInspection={onStartInspection}
    />
  );
}

export function PartGlyph({ id, size = 19 }: { id: PartId; size?: number }) {
  if (id === "cap") return <ShieldCheck size={size} />;
  if (id === "label") return <FileCheck2 size={size} />;
  if (id === "body") return <Package size={size} />;
  return <Gauge size={size} />;
}

export function ProductsPage({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const routerNavigate = useNavigate();

  // Manufacturing sequence state (auto-plays on entry, replayable or skippable)
  const [isManufacturing, setIsManufacturing] = useState(true);
  const [mfgStage, setMfgStage] = useState<ManufacturingStage>("placement");
  const [mfgProgress, setMfgProgress] = useState(0);

  // Inspection dashboard state
  const [selectedPoint, setSelectedPoint] = useState<InspectionPointId>("cap");
  const [scenario, setScenario] = useState<DemoScenario>("clean");
  const [fillConfig, setFillConfig] = useState<FillLevelConfig>(DEFAULT_FILL_CONFIG);
  const [results, setResults] = useState<Record<InspectionPointId, PointInspectionResult>>(
    () => createInitialInspectionMap(),
  );
  const [cameraTarget, setCameraTarget] = useState<BottleCameraTarget>(
    INSPECTION_POINT_META[0].cameraPreset,
  );
  const [selectedDefectId, setSelectedDefectId] = useState<string | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  // Backend integration status & live frame check state
  const [capabilities, setCapabilities] = useState<VisionCapabilities | null>(null);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLastSummary, setAiLastSummary] = useState<string | null>(null);
  const viewerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scanTimersRef = useRef<number[]>([]);

  useEffect(() => {
    void fetchBackendCapabilities().then((caps) => {
      if (caps) setCapabilities(caps);
    });
    return () => {
      scanTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const clearScanTimers = useCallback(() => {
    scanTimersRef.current.forEach((t) => window.clearTimeout(t));
    scanTimersRef.current = [];
  }, []);

  // Run smooth 9-step progressive inspection sequence for a point
  const runPointScanSequence = useCallback(
    (
      pointId: InspectionPointId,
      targetScenario: DemoScenario,
      targetFillConfig: FillLevelConfig,
      customCamera?: BottleCameraTarget,
      onDone?: () => void,
    ) => {
      clearScanTimers();
      const meta =
        INSPECTION_POINT_META.find((p) => p.id === pointId) ?? INSPECTION_POINT_META[0];
      setSelectedPoint(pointId);
      setCameraTarget(customCamera ?? meta.cameraPreset);
      setSelectedDefectId(null);

      // Step A: Begin scanning (30%)
      setResults((prev) => ({
        ...prev,
        [pointId]: {
          ...prev[pointId],
          status: "SCANNING",
          progress: 28,
          summaryNote: `Positioning 3D optical sensor & scanning ${meta.name.toLowerCase()}...`,
        },
      }));

      // Step B: Mid-scan progressive reveal (68%)
      const t1 = window.setTimeout(() => {
        const finalRes = buildPointInspectionResult(pointId, targetScenario, targetFillConfig);
        setResults((prev) => ({
          ...prev,
          [pointId]: {
            ...finalRes,
            status: "SCANNING",
            progress: 72,
            scorePct: null,
            metrics: finalRes.metrics.map((m, idx) =>
              idx < 2 ? m : { ...m, value: "Measuring..." },
            ),
            summaryNote: `Evaluating ${meta.name.toLowerCase()} tolerances & surface reflections...`,
          },
        }));
      }, 650);

      // Step C: Complete reveal with final percentage & status (100%)
      const t2 = window.setTimeout(() => {
        const finalRes = buildPointInspectionResult(pointId, targetScenario, targetFillConfig);
        setResults((prev) => ({
          ...prev,
          [pointId]: finalRes,
        }));
        onDone?.();
      }, 1450);

      scanTimersRef.current = [t1, t2];
    },
    [clearScanTimers],
  );

  const handleStageUpdate = useCallback((stage: ManufacturingStage, progress: number) => {
    setMfgStage(stage);
    setMfgProgress(progress);
  }, []);

  const handleManufacturingDone = useCallback(() => {
    setIsManufacturing(false);
    setMfgStage("complete");
    setMfgProgress(1);
    runPointScanSequence("cap", scenario, fillConfig);
  }, [runPointScanSequence, scenario, fillConfig]);

  const handleSkipManufacturing = useCallback(() => {
    handleManufacturingDone();
  }, [handleManufacturingDone]);

  const handleReplayManufacturing = useCallback(() => {
    clearScanTimers();
    setResults(createInitialInspectionMap());
    setSelectedDefectId(null);
    setIsManufacturing(true);
    setMfgStage("placement");
    setMfgProgress(0);
  }, [clearScanTimers]);

  const handleSelectPoint = useCallback(
    (id: InspectionPointId) => {
      if (isManufacturing) {
        setIsManufacturing(false);
        setMfgStage("complete");
        setMfgProgress(1);
      }
      runPointScanSequence(id, scenario, fillConfig);
    },
    [isManufacturing, runPointScanSequence, scenario, fillConfig],
  );

  const handleChangeScenario = useCallback(
    (nextScenario: DemoScenario) => {
      setScenario(nextScenario);
      setSelectedDefectId(null);
      setAiLastSummary(null);
      setAiError(null);
      // Re-evaluate already completed points under new scenario & run scan on current point
      setResults((prev) => {
        const updated = { ...prev };
        (Object.keys(updated) as InspectionPointId[]).forEach((pid) => {
          if (updated[pid].status !== "PENDING" && pid !== selectedPoint) {
            updated[pid] = buildPointInspectionResult(pid, nextScenario, fillConfig);
          }
        });
        return updated;
      });
      if (!isManufacturing) {
        runPointScanSequence(selectedPoint, nextScenario, fillConfig);
      }
    },
    [fillConfig, isManufacturing, runPointScanSequence, selectedPoint],
  );

  const handleChangeFillConfig = useCallback(
    (nextConfig: FillLevelConfig) => {
      setFillConfig(nextConfig);
      setResults((prev) => ({
        ...prev,
        fill: buildPointInspectionResult("fill", scenario, nextConfig),
      }));
    },
    [scenario],
  );

  const handleRunFullSequence = useCallback(() => {
    if (isManufacturing) {
      setIsManufacturing(false);
      setMfgStage("complete");
    }
    const order: InspectionPointId[] = ["cap", "label", "body", "fill"];
    const stepNext = (idx: number) => {
      if (idx >= order.length) return;
      runPointScanSequence(order[idx], scenario, fillConfig, undefined, () => {
        const nextDelay = window.setTimeout(() => stepNext(idx + 1), 220);
        scanTimersRef.current.push(nextDelay);
      });
    };
    stepNext(0);
  }, [fillConfig, isManufacturing, runPointScanSequence, scenario]);

  const fillEval = useMemo(
    () => evaluateFillInspection(fillConfig, scenario),
    [fillConfig, scenario],
  );

  // Convert liquid fill % (100% capacity = ~0.91 of internal glass column up to neck)
  const fillFraction = useMemo(() => {
    const ratio = fillEval.fillPct / 100;
    return Math.max(0.08, Math.min(0.98, 0.12 + ratio * 0.78));
  }, [fillEval.fillPct]);

  const targetFillFraction = useMemo(() => {
    const ratio = fillConfig.targetVolumeMl / Math.max(50, fillConfig.capacityMl);
    return Math.max(0.08, Math.min(0.98, 0.12 + ratio * 0.78));
  }, [fillConfig.targetVolumeMl, fillConfig.capacityMl]);

  const defects = useMemo(
    () => getSimulatedDefects(scenario, fillConfig),
    [scenario, fillConfig],
  );

  const handleSelectDefect = useCallback(
    (defect: DefectMarkerItem) => {
      setSelectedDefectId(defect.id);
      setSelectedPoint(defect.pointId);
      setCameraTarget(defect.cameraPreset);
    },
    [],
  );

  const handleAnalyzeWithBackend = useCallback(async () => {
    const canvas = viewerCanvasRef.current;
    if (!canvas) {
      setAiError("3D viewport canvas is not initialized yet.");
      return;
    }
    setAiAnalyzing(true);
    setAiError(null);
    setAiLastSummary(null);
    try {
      const backendResult = await runLiveFrameBackendAnalysis(canvas);
      const count = backendResult.defects.length;
      const verdictText = `${backendResult.verdict} (${backendResult.processingMs} ms · ${backendResult.engineLabel})`;
      setAiLastSummary(
        backendResult.productDetected
          ? `${backendResult.detectedProductName || "Orange Juice Bottle"}: ${verdictText} — ${count} issue(s) flagged.`
          : `Backend checked frame: ${verdictText}.`,
      );
      const nextStatus =
        backendResult.verdict === "PASS" ? "OK" : count > 1 ? "DEFECT" : "CHECK";
      setResults((prev) => ({
        ...prev,
        [selectedPoint]: {
          ...prev[selectedPoint],
          status: nextStatus,
          progress: 100,
          scorePct: backendResult.verdict === "PASS" ? 99.0 : Math.max(68, 92 - count * 8),
          summaryNote: `Verified AI Backend (${backendResult.engineLabel}): ${backendResult.verdictReason}`,
          dataSource: "AI_BACKEND",
          completedAt: backendResult.analyzedAt,
        },
      }));
    } catch (err: any) {
      setAiError(
        err?.message ||
          "AI inspection backend unavailable. Continuing in Demo Simulation Mode.",
      );
    } finally {
      setAiAnalyzing(false);
    }
  }, [selectedPoint]);

  const summary = useMemo(() => computeOverallSummary(results), [results]);
  const allCompleted = summary.completedPoints === summary.totalPoints;
  const activeResult = results[selectedPoint];

  return (
    <section className="page-content view-reveal product-view">
      <PageTitle
        label="PRODUCT EXPLORER"
        title="Nature's Best · 250 ml Bottle"
        description="Automated manufacturing line sequence & 4-point optical inspection."
        aside={
          <div className="dv-header-pills">
            {!isManufacturing && (
              <button
                type="button"
                className="dv-replay-pill"
                onClick={handleReplayManufacturing}
                title="Replay 4-stage Nature's Best bottle manufacturing animation"
              >
                <RotateCcw size={13} />
                <span>Replay Manufacturing Line</span>
              </button>
            )}
            <LiveBadge>{isManufacturing ? "LINE ACTIVE" : "INSPECTION READY"}</LiveBadge>
          </div>
        }
      />

      {isManufacturing && (
        <ManufacturingAnimation
          active={isManufacturing}
          onStageUpdate={handleStageUpdate}
          onComplete={handleManufacturingDone}
          onSkip={handleSkipManufacturing}
          onReplay={handleReplayManufacturing}
        />
      )}

      <div className="product-stage">
        <InspectionPoints
          selected={selectedPoint}
          results={results}
          onSelect={handleSelectPoint}
        />

        <BottleViewer3D
          mode={isManufacturing ? "manufacturing" : "inspection"}
          manufacturingStage={mfgStage}
          stageProgress={mfgProgress}
          activePoint={selectedPoint}
          activeStatus={activeResult.status}
          isScanning={!isManufacturing && activeResult.status === "SCANNING"}
          fillFraction={fillFraction}
          targetFillFraction={targetFillFraction}
          cameraTarget={cameraTarget}
          showDefectMarkers={!isManufacturing}
          defects={defects}
          selectedDefectId={selectedDefectId}
          onSelectPoint={handleSelectPoint}
          onSelectDefect={handleSelectDefect}
          onCloseDefect={() => {
            setSelectedDefectId(null);
            const meta =
              INSPECTION_POINT_META.find((p) => p.id === selectedPoint) ??
              INSPECTION_POINT_META[0];
            setCameraTarget(meta.cameraPreset);
          }}
          onCanvasReady={(c) => {
            viewerCanvasRef.current = c;
          }}
          capacityLabel={`${fillConfig.capacityMl} ML GLASS BOTTLE`}
        />

        <QualityCheckPanel
          selectedPoint={selectedPoint}
          results={results}
          fillConfig={fillConfig}
          scenario={scenario}
          capabilities={capabilities}
          aiAnalyzing={aiAnalyzing}
          aiError={aiError}
          aiLastSummary={aiLastSummary}
          onSelectPoint={handleSelectPoint}
          onChangeFillConfig={handleChangeFillConfig}
          onChangeScenario={handleChangeScenario}
          onAnalyzeWithBackend={handleAnalyzeWithBackend}
          onNavigate3D={() => onNavigate("analysis")}
          onOpenReport={() => setReportModalOpen(true)}
          allCompleted={allCompleted}
        />
      </div>

      {!isManufacturing && (
        <InspectionSummary
          summary={summary}
          results={results}
          defects={defects}
          onInspectAll={handleRunFullSequence}
          onNavigateReports={() => routerNavigate("/industry-report")}
          externalReportOpen={reportModalOpen}
          onSetExternalReportOpen={setReportModalOpen}
        />
      )}
    </section>
  );
}


export function AnalysisPage() {
  const [angle, setAngle] = useState(0);
  const [viewName, setViewName] = useState("Front");
  const [showDefects, setShowDefects] = useState(true);
  const [showDimensions, setShowDimensions] = useState(false);
  const [activePoint, setActivePoint] = useState<InspectionPointId>("label");
  const [selectedDefectId, setSelectedDefectId] = useState<string | null>(null);
  const [liveStats, setLiveStats] = useState({ yawDeg: 0, zoomPct: 105 });

  const defects = useMemo(
    () => getSimulatedDefects("defects", DEFAULT_FILL_CONFIG),
    [],
  );

  const cameraTarget = useMemo<BottleCameraTarget>(() => {
    const yawRad = (angle * Math.PI) / 180;
    return {
      yaw: yawRad,
      pitch: 0.06,
      zoom: selectedDefectId ? 1.72 : 1.08,
      focusY: selectedDefectId ? 0.35 : 0,
    };
  }, [angle, selectedDefectId]);

  const setView = (value: number, label: string) => {
    setAngle(value);
    setViewName(label);
    setSelectedDefectId(null);
  };

  return (
    <section className="page-content view-reveal analysis-view">
      <PageTitle
        label="3D ANALYSIS"
        title="Explore in 3D · Nature's Best"
        description="Inspect every 360° angle of the 250 ml Nature's Best glass bottle with precision."
        aside={
          <div className="model-version">
            <span className="status-dot" /> MODEL V2.4 <span className="model-version-divider" /> 250 ML
          </div>
        }
      />

      <div className="analysis-layout">
        <aside className="analysis-tools">
          <div className="section-overline">MODEL CONTROLS</div>
          <div className="angle-label">CAMERA ANGLE <span>{viewName.toUpperCase()}</span></div>
          <div className="angle-buttons">
            <button className={viewName === "Left" ? "is-selected" : ""} onClick={() => setView(-60, "Left")} aria-label="Rotate to left"><RotateCcw size={16} /></button>
            <button className={viewName === "Front" ? "is-selected" : ""} onClick={() => setView(0, "Front")} aria-label="Front view"><Focus size={16} /></button>
            <button className={viewName === "Right" ? "is-selected" : ""} onClick={() => setView(60, "Right")} aria-label="Rotate to right"><RotateCw size={16} /></button>
          </div>
          <div className="angle-slider-wrap">
            <div className="slider-label"><span>360° Orbit</span><span>{angle > 0 ? "+" : ""}{angle} deg</span></div>
            <input
              aria-label="Rotate bottle view 360 degrees"
              type="range"
              min={-180}
              max={180}
              value={angle}
              onChange={(event) => { setAngle(Number(event.target.value)); setViewName("Custom"); }}
            />
          </div>
          <div className="tool-divider" />
          <div className="section-overline">OVERLAYS</div>
          <button
            className={cn("toggle-row", showDefects && "is-on")}
            onClick={() =>
              setShowDefects((on) => {
                if (on) setSelectedDefectId(null);
                return !on;
              })
            }
          >
            <span className="toggle-icon"><Target size={16} /></span>
            <span>Defect markers<small>Sample demo annotations</small></span><i className="switch"><b /></i>
          </button>
          <button className={cn("toggle-row", showDimensions && "is-on")} onClick={() => setShowDimensions((on) => !on)}>
            <span className="toggle-icon"><Ruler size={16} /></span>
            <span>Dimensions<small>Bottle specifications</small></span><i className="switch"><b /></i>
          </button>
          <div className="tool-divider" />
          <div className="analysis-measurements">
            <span className="section-overline">MODEL DIMENSIONS</span>
            <div><span>Height</span><b>198 mm</b></div>
            <div><span>Diameter</span><b>64 mm</b></div>
            <div><span>Net Volume</span><b>250 ml</b></div>
          </div>
          <div className="model-quality"><span>Mesh fidelity</span><strong><i /> 360° WEBGL 3D</strong></div>
        </aside>

        <div className="analysis-stage dv-analysis-stage-3d">
          <BottleViewer3D
            mode="inspection"
            activePoint={activePoint}
            activeStatus="OK"
            isScanning={false}
            fillFraction={0.9}
            targetFillFraction={0.9}
            cameraTarget={cameraTarget}
            showDefectMarkers={showDefects}
            showDimensions={showDimensions}
            defects={defects}
            selectedDefectId={selectedDefectId}
            onSelectPoint={(pid) => setActivePoint(pid)}
            onSelectDefect={(def) => {
              setSelectedDefectId(def.id);
              setActivePoint(def.pointId);
            }}
            onCloseDefect={() => setSelectedDefectId(null)}
            onRotationChange={(yawDeg, zoomPct) => setLiveStats({ yawDeg, zoomPct })}
            capacityLabel="250 ML GLASS BOTTLE"
          />
          <div className="analysis-stage-footer">
            <div className="stage-control-group">
              <button onClick={() => setView(angle - 30, "Custom")} aria-label="Rotate left"><RotateCcw size={15} /></button>
              <button onClick={() => setView(0, "Front")} aria-label="Reset view"><Focus size={15} /></button>
              <button onClick={() => setView(angle + 30, "Custom")} aria-label="Rotate right"><RotateCw size={15} /></button>
            </div>
            <div className="angle-presets">
              {[
                { label: "Front", value: 0 },
                { label: "Left", value: -75 },
                { label: "Right", value: 75 },
                { label: "Back", value: 180 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  className={viewName === preset.label ? "is-active" : ""}
                  onClick={() => setView(preset.value, preset.label)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <span className="stage-zoom"><span>ZOOM</span> {liveStats.zoomPct}% · {liveStats.yawDeg}°</span>
          </div>
        </div>
      </div>
    </section>
  );
}


export function AuthDialog({ onClose, onSuccess, initialMode = "login" }: { onClose: () => void; onSuccess: () => void; initialMode?: "login" | "signup" }) {
  const { signInWithPassword, signUpWithPassword, signInAsDemoOperator } = useAuth();
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [reveal, setReveal] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const quickDemoLogin = async () => {
    setBusy(true);
    setNotice("");
    try {
      const { error } = await signInAsDemoOperator();
      if (error) {
        setNotice(describeAuthError(error));
        return;
      }
      onSuccess();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Demo login failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const describeAuthError = (message: string) =>
    /invalid api key/i.test(message)
      ? "Supabase API key is invalid. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env, then restart the dev server."
      : message;

  const forgotPassword = async () => {
    const email = String((document.getElementById("auth-email") as HTMLInputElement | null)?.value ?? "");
    if (!email.includes("@")) {
      setNotice("Enter your email address first.");
      return;
    }
    if (!supabase) {
      setNotice("Password reset emails require Supabase configuration. For local workspace accounts, contact your administrator or create a new account.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    setBusy(false);
    setNotice(error ? describeAuthError(error.message) : "Password reset instructions sent to your email.");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!email.includes("@") || password.length < 6) {
      setNotice("Enter a valid email and a password with at least 6 characters.");
      return;
    }

    setBusy(true);
    setNotice("");
    try {
      if (mode === "login") {
        const { error } = await signInWithPassword(email, password);
        if (error) {
          setNotice(describeAuthError(error));
          return;
        }
        onSuccess();
      } else {
        const { error, needsEmailConfirmation } = await signUpWithPassword(email, password);
        if (error) {
          setNotice(describeAuthError(error));
          return;
        }
        if (needsEmailConfirmation) {
          setNotice("Account created. Check your email to confirm, then sign in.");
        } else {
          onSuccess();
        }
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Authentication failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop login-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <aside className="login-visual">
          <div className="login-visual-photo" />
          <div className="login-visual-shade" />
          <button className="login-brand" onClick={onClose}><Brand /></button>
          <div className="login-visual-copy">
            <div className="secure-emblem"><ShieldCheck size={28} /></div>
            <span className="panel-kicker">SECURE ACCESS</span>
            <h2>Quality starts<br />with confidence.</h2>
            <p>Sign in to continue your quality journey.</p>
          </div>
          <div className="login-visual-bottom">
            <span><span className="status-dot" /> ENCRYPTED WORKSPACE</span><span>DEFECTVISION / 01</span>
          </div>
        </aside>

        <div className="login-form-panel">
          <button className="modal-close login-close" onClick={onClose} aria-label="Close login"><X size={18} /></button>
          <div className="login-form-heading">
            <Kicker>OPERATOR WORKSPACE</Kicker>
            <h1 id="auth-title">{mode === "login" ? "Welcome back." : "Create your access."}</h1>
            <p>{mode === "login" ? "Sign in to your DefectVision account." : "Get your team started with DefectVision."}</p>
          </div>
          <form onSubmit={submit}>
            <label className="form-label" htmlFor="auth-email">Email address</label>
            <div className="input-shell">
              <UserRound size={16} />
              <input id="auth-email" type="email" name="email" placeholder="name@company.com" autoComplete="email" required />
            </div>
            <div className="password-label-row">
              <label className="form-label" htmlFor="auth-password">Password</label>
              {mode === "login" && (
                <button type="button" onClick={forgotPassword} disabled={busy}>
                  Forgot password?
                </button>
              )}
            </div>
            <div className="input-shell">
              <LockKeyhole size={16} />
              <input
                id="auth-password"
                type={reveal ? "text" : "password"}
                name="password"
                placeholder="Enter your password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={6}
                required
              />
              <button
                className="password-toggle"
                type="button"
                aria-label={reveal ? "Hide password" : "Show password"}
                onClick={() => setReveal((show) => !show)}
              >
                {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <label className="remember-row">
              <input type="checkbox" name="remember" />
              <span className="custom-checkbox"><Check size={11} /></span>
              <span>Remember me on this device</span>
            </label>
            {notice && <div className="login-message" role="alert" aria-live="assertive"><CircleAlert size={14} />{notice}</div>}
            <button className="button button-primary login-submit" type="submit" disabled={busy}>
              {busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}<ArrowRight size={16} />
            </button>
            <button
              className="button login-demo-btn"
              type="button"
              onClick={quickDemoLogin}
              disabled={busy}
            >
              Quick Operator Demo Login
            </button>
          </form>
          <div className="login-switch">
            {mode === "login" ? "Don't have an account?" : "Already have access?"}
            <button onClick={() => { setMode((current) => current === "login" ? "signup" : "login"); setNotice(""); }}>
              {mode === "login" ? "Request access" : "Sign in"}
            </button>
          </div>
          <div className="login-legal">
            By continuing, you agree to our <button>Terms</button> and <button>Privacy Policy</button>.
          </div>
        </div>
      </section>
    </div>
  );
}

export function SiteFooter({ onNavigate }: { onNavigate: (page: Page) => void }) {
  return (
    <footer className="site-footer">
      <button className="footer-brand" onClick={() => onNavigate("home")}><Brand small /></button>
      <span>Copyright (c) 2025 DefectVision - Intelligent quality, bottle by bottle.</span>
      <div>
        <button onClick={() => onNavigate("products")}>Products</button>
        <button onClick={() => onNavigate("analysis")}>3D Analysis</button>
        <span className="footer-status"><i /> SYSTEM ONLINE</span>
      </div>
    </footer>
  );
}