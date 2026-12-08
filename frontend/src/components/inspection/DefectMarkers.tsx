import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert, Sparkles, X } from "lucide-react";
import type { DefectMarkerItem, InspectionPointId } from "./inspectionTypes";

export interface ProjectedAnchor {
  id: string;
  xPct: number;
  yPct: number;
  visible: boolean;
}

interface DefectMarkersProps {
  defects: DefectMarkerItem[];
  projectedDefects: Record<string, ProjectedAnchor>;
  selectedDefectId: string | null;
  activePoint: InspectionPointId;
  onSelectDefect: (defect: DefectMarkerItem) => void;
  onCloseDetail: () => void;
}

export function DefectMarkers({
  defects,
  projectedDefects,
  selectedDefectId,
  activePoint,
  onSelectDefect,
  onCloseDetail,
}: DefectMarkersProps) {
  const activeDefect = defects.find((d) => d.id === selectedDefectId) ?? null;

  useEffect(() => {
    if (!activeDefect) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseDetail();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeDefect, onCloseDetail]);

  return (
    <>
      {defects.map((defect) => {
        const proj = projectedDefects[defect.id];
        if (!proj || !proj.visible) return null;
        const isSelected = defect.id === selectedDefectId;
        const isPointActive = defect.pointId === activePoint;
        const isHigh = defect.severity === "high" || defect.severity === "critical";

        return (
          <button
            key={defect.id}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (isSelected) {
                onCloseDetail();
              } else {
                onSelectDefect(defect);
              }
            }}
            aria-label={`Inspect defect ${defect.name}`}
            style={{
              left: `${proj.xPct}%`,
              top: `${proj.yPct}%`,
            }}
            className={`dv-defect-pin ${isHigh ? "is-critical" : "is-warn"} ${isSelected ? "is-selected" : ""} ${isPointActive ? "is-point-focus" : ""}`}
          >
            <span className="dv-defect-pulse" />
            <span className="dv-defect-dot" />
            <span className="dv-defect-tag">
              {isHigh ? <ShieldAlert size={11} /> : <AlertTriangle size={11} />}
              <span>{defect.name}</span>
              <b>{defect.confidence.toFixed(0)}%</b>
            </span>
          </button>
        );
      })}

      {activeDefect && (
        <div
          className="dv-defect-popover"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label={activeDefect.name}
        >
          <div className="dv-defect-popover-head">
            <span className={`dv-severity-pill sev-${activeDefect.severity}`}>
              {activeDefect.severity.toUpperCase()} SEVERITY
            </span>
            <span className="dv-source-chip">
              {activeDefect.dataSource === "AI_BACKEND" ? (
                <>
                  <CheckCircle2 size={11} /> AI VERIFIED
                </>
              ) : (
                <>
                  <Sparkles size={11} /> SAMPLE DEMO
                </>
              )}
            </span>
            <button
              type="button"
              className="dv-defect-close"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onCloseDetail();
              }}
              aria-label="Close defect annotation"
              title="Close (Esc)"
            >
              <X size={16} />
            </button>
          </div>
          <h4>{activeDefect.name}</h4>
          <p className="dv-defect-region">
            Region: <strong>{activeDefect.regionLabel}</strong> · Confidence:{" "}
            <strong>{activeDefect.confidence.toFixed(1)}%</strong>
          </p>
          <p className="dv-defect-desc">{activeDefect.description}</p>
          <div className="dv-defect-action">
            <span>Recommended action</span>
            <strong>{activeDefect.recommendedAction}</strong>
          </div>
        </div>
      )}
    </>
  );
}
