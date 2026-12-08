import {
  AlertTriangle,
  Check,
  ChevronRight,
  FileCheck2,
  Gauge,
  Loader2,
  Package,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { cn } from "../../utils/cn";
import {
  INSPECTION_POINT_META,
  type InspectionPointId,
  type PointInspectionResult,
} from "./inspectionTypes";

interface InspectionPointsProps {
  selected: InspectionPointId;
  results: Record<InspectionPointId, PointInspectionResult>;
  disabled?: boolean;
  onSelect: (id: InspectionPointId) => void;
}

function PointIcon({ id }: { id: InspectionPointId }) {
  if (id === "cap") return <ShieldCheck size={19} />;
  if (id === "label") return <FileCheck2 size={19} />;
  if (id === "body") return <Package size={19} />;
  return <Gauge size={19} />;
}

export function InspectionPoints({
  selected,
  results,
  disabled = false,
  onSelect,
}: InspectionPointsProps) {
  const activeMeta =
    INSPECTION_POINT_META.find((p) => p.id === selected) ?? INSPECTION_POINT_META[0];
  const activeResult = results[selected];

  return (
    <aside className="component-sidebar">
      <div className="section-overline">
        INSPECTION POINTS <span>0{INSPECTION_POINT_META.length}</span>
      </div>
      <div className="component-list">
        {INSPECTION_POINT_META.map((part) => {
          const res = results[part.id];
          const isSelected = selected === part.id;
          return (
            <button
              key={part.id}
              type="button"
              disabled={disabled}
              className={cn(
                "component-row",
                isSelected && "is-selected",
                res.status === "DEFECT" && "has-defect",
              )}
              onClick={() => onSelect(part.id)}
            >
              <span className="component-icon">
                <PointIcon id={part.id} />
              </span>
              <span className="component-row-copy">
                <span className="component-title">
                  <i>{part.code}</i>
                  {part.name}
                </span>
                <span className="component-detail">{part.shortDesc}</span>
                {res.status === "SCANNING" && (
                  <span className="dv-point-progress-mini">
                    <span style={{ width: `${res.progress}%` }} />
                  </span>
                )}
              </span>
              <span className="dv-point-status-dot">
                {res.status === "SCANNING" ? (
                  <Loader2 size={14} className="animate-spin text-amber-400" />
                ) : res.status === "OK" ? (
                  <Check size={14} className="text-emerald-400" />
                ) : res.status === "CHECK" ? (
                  <AlertTriangle size={14} className="text-amber-400" />
                ) : res.status === "DEFECT" ? (
                  <ShieldAlert size={14} className="text-rose-400" />
                ) : (
                  <ChevronRight className="component-chevron" size={15} />
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="component-summary">
        <span className="summary-line" />
        <div className="dv-focus-head">
          <span className="summary-label">CURRENT FOCUS</span>
          {activeResult.status !== "PENDING" && (
            <span className="dv-focus-pct">
              {activeResult.status === "SCANNING"
                ? `${activeResult.progress}%`
                : activeResult.scorePct !== null
                  ? `${activeResult.scorePct.toFixed(1)}%`
                  : ""}
            </span>
          )}
        </div>
        <strong>{activeMeta.name}</strong>
        <span>{activeResult.status === "PENDING" ? activeMeta.inspectionScope : activeResult.summaryNote}</span>
        {activeResult.status === "SCANNING" && (
          <div className="dv-focus-scanbar">
            <span style={{ width: `${activeResult.progress}%` }} />
          </div>
        )}
      </div>
    </aside>
  );
}
