import { FileCheck2 } from "lucide-react";
import type { PointInspectionResult } from "./inspectionTypes";

export function LabelInspection({ result }: { result: PointInspectionResult }) {
  return (
    <div className="dv-module-card" aria-label="Label inspection metrics">
      <div className="dv-module-header">
        <span className="dv-module-title">
          <FileCheck2 size={15} /> Nature&apos;s Best Label Registration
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
