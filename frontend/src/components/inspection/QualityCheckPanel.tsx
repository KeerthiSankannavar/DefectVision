import {
  AlertTriangle,
  ArrowRight,
  Check,
  Cpu,
  Gauge,
  Loader2,
  Package,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { VisionCapabilities } from "../../types";
import { BottleBodyInspection } from "./BottleBodyInspection";
import { CapSealInspection } from "./CapSealInspection";
import { FillLevelInspection } from "./FillLevelInspection";
import { LabelInspection } from "./LabelInspection";
import type {
  DemoScenario,
  FillLevelConfig,
  InspectionPointId,
  PointInspectionResult,
} from "./inspectionTypes";

interface QualityCheckPanelProps {
  selectedPoint: InspectionPointId;
  results: Record<InspectionPointId, PointInspectionResult>;
  fillConfig: FillLevelConfig;
  scenario: DemoScenario;
  capabilities: VisionCapabilities | null;
  aiAnalyzing: boolean;
  aiError: string | null;
  aiLastSummary: string | null;
  onSelectPoint: (id: InspectionPointId) => void;
  onChangeFillConfig: (next: FillLevelConfig) => void;
  onChangeScenario: (next: DemoScenario) => void;
  onAnalyzeWithBackend: () => void;
  onNavigate3D: () => void;
  onOpenReport?: () => void;
  allCompleted: boolean;
}

function ThumbIcon({ id }: { id: InspectionPointId }) {
  if (id === "cap") {
    return (
      <span className="quality-thumb thumb-cap">
        <ShieldCheck size={20} />
      </span>
    );
  }
  if (id === "label") {
    return (
      <span className="quality-thumb thumb-label" aria-hidden="true">
        <img
          src="/images/natures-best-label-front.png"
          alt=""
          className="dv-thumb-label-img"
        />
      </span>
    );
  }
  if (id === "body") {
    return (
      <span className="quality-thumb thumb-body">
        <Package size={20} />
      </span>
    );
  }
  return (
    <span className="quality-thumb thumb-fill">
      <Gauge size={20} />
    </span>
  );
}

function StatusChip({ result }: { result: PointInspectionResult }) {
  if (result.status === "SCANNING") {
    return (
      <span className="check-state dv-check-scanning">
        <Loader2 size={12} className="animate-spin" /> {result.progress}%
      </span>
    );
  }
  if (result.status === "OK") {
    return (
      <span className="check-state">
        <Check size={12} /> OK {result.scorePct !== null ? `${result.scorePct.toFixed(1)}%` : ""}
      </span>
    );
  }
  if (result.status === "CHECK") {
    return (
      <span className="check-state check-warning">
        <AlertTriangle size={12} /> CHECK {result.scorePct !== null ? `${result.scorePct.toFixed(1)}%` : ""}
      </span>
    );
  }
  if (result.status === "DEFECT") {
    return (
      <span className="check-state dv-check-defect">
        <ShieldAlert size={12} /> DEFECT {result.scorePct !== null ? `${result.scorePct.toFixed(1)}%` : ""}
      </span>
    );
  }
  return <span className="check-state dv-check-pending">READY</span>;
}

export function QualityCheckPanel({
  selectedPoint,
  results,
  fillConfig,
  scenario,
  capabilities,
  aiAnalyzing,
  aiError,
  aiLastSummary,
  onSelectPoint,
  onChangeFillConfig,
  onChangeScenario,
  onAnalyzeWithBackend,
  onNavigate3D,
  onOpenReport,
  allCompleted,
}: QualityCheckPanelProps) {
  const orderedIds: InspectionPointId[] = ["cap", "label", "body", "fill"];
  const completedScores = orderedIds
    .map((id) => results[id].scorePct)
    .filter((v): v is number => typeof v === "number");
  const avgScore = completedScores.length
    ? completedScores.reduce((a, b) => a + b, 0) / completedScores.length
    : null;
  const activeResult = results[selectedPoint];

  const isAiConfigured = Boolean(
    capabilities?.geminiVisionConfigured ||
      capabilities?.yoloConfigured ||
      capabilities?.pythonCv2Available ||
      capabilities?.visionServiceUrlConfigured,
  );

  return (
    <aside className="quality-sidebar">
      <div className="section-overline">
        QUALITY CHECK{" "}
        <span className="quality-live">
          <span /> LIVE
        </span>
      </div>

      {/* Explicit Demo Mode / Backend Integrity Bar */}
      <div className="dv-mode-strip">
        <span className="dv-demo-pill" title="Clear separation between demo simulations and verified AI backend runs">
          <Sparkles size={11} />
          {activeResult.dataSource === "AI_BACKEND" ? "AI BACKEND DATA" : "DEMO SIMULATION"}
        </span>
        <div className="dv-scenario-switch" role="group" aria-label="Demo scenario mode">
          <button
            type="button"
            className={scenario === "clean" ? "is-active" : ""}
            onClick={() => onChangeScenario("clean")}
          >
            Clean Batch
          </button>
          <button
            type="button"
            className={scenario === "defects" ? "is-active" : ""}
            onClick={() => onChangeScenario("defects")}
          >
            Sample Faults
          </button>
        </div>
      </div>

      <div className="quality-check-list">
        {orderedIds.map((id) => {
          const item = results[id];
          const isSelected = selectedPoint === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectPoint(id)}
              className={`quality-check-row dv-check-btn ${isSelected ? "is-selected" : ""}`}
            >
              <ThumbIcon id={id} />
              <span>
                <strong>{item.name}</strong>
                <small>{item.status === "SCANNING" ? "Running optical pass..." : item.shortDesc}</small>
              </span>
              <StatusChip result={item} />
            </button>
          );
        })}
      </div>

      {/* Modular Individual Inspection Details */}
      {selectedPoint === "cap" && <CapSealInspection result={activeResult} />}
      {selectedPoint === "label" && <LabelInspection result={activeResult} />}
      {selectedPoint === "body" && <BottleBodyInspection result={activeResult} />}
      {selectedPoint === "fill" && (
        <FillLevelInspection
          result={activeResult}
          config={fillConfig}
          onChangeConfig={onChangeFillConfig}
        />
      )}

      {/* Optional Live AI Backend Frame Check (preserves existing /api/defect-hunter/analyze-frame API) */}
      <div className="dv-backend-box">
        <button
          type="button"
          className="dv-backend-btn"
          disabled={aiAnalyzing}
          onClick={onAnalyzeWithBackend}
          title={
            isAiConfigured
              ? "Send current 3D frame to /api/defect-hunter/analyze-frame"
              : "Attempt live backend frame check (/api/defect-hunter/analyze-frame)"
          }
        >
          {aiAnalyzing ? <Loader2 size={13} className="animate-spin" /> : <Cpu size={13} />}
          <span>{aiAnalyzing ? "Running AI Frame Check..." : "Verify Frame with AI Backend"}</span>
        </button>
        {aiLastSummary && <p className="dv-ai-ok">{aiLastSummary}</p>}
        {aiError && <p className="dv-ai-err">{aiError}</p>}
      </div>

      <div className="product-confidence">
        <div>
          <span>
            {activeResult.dataSource === "AI_BACKEND"
              ? "Verified inspection score"
              : "Demo inspection score"}
          </span>
          <b>{avgScore !== null ? `${avgScore.toFixed(1)}%` : "--"}</b>
        </div>
        <div className="confidence-track">
          <span style={{ width: `${avgScore ?? 0}%` }} />
        </div>
      </div>

      <div className="dv-cta-stack">
        {allCompleted && onOpenReport && (
          <button
            type="button"
            className="button button-primary model-button"
            onClick={onOpenReport}
          >
            VIEW INSPECTION REPORT <ArrowRight size={15} />
          </button>
        )}
        <button
          type="button"
          className={`button ${allCompleted ? "button-secondary dv-secondary-btn" : "button-primary model-button"}`}
          onClick={onNavigate3D}
        >
          View 3D Model <ArrowRight size={15} />
        </button>
      </div>
    </aside>
  );
}
