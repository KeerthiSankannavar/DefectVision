import { Package } from "lucide-react";
import type { PointInspectionResult } from "./inspectionTypes";

export function BottleBodyInspection({ result }: { result: PointInspectionResult }) {
  return (
    <div className="dv-module-card" aria-label="Bottle Body inspection metrics">
      <div className="dv-module-header">
        <span className="dv-module-title">
          <Package size={15} /> 360° Glass Body Inspection
        </span>
        <span className={`dv-status-pill st-${result.status.toLowerCase()}`}>
          {result.status === "SCANNING" ? `SCANNING ${result.progress}%` : result.status}
        </span>
      </div>
      <div className="dv-module-metrics">
        {result.metrics.map((m) => (
          <div key={m.label} className="dv-module-row">
            <span>{m.label}</span>
            <strong className={m.status ? `val-${m.status}` : ""}>{m.value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
