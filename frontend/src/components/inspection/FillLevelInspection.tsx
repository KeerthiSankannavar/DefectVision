import { Gauge } from "lucide-react";
import type { FillLevelConfig, PointInspectionResult } from "./inspectionTypes";

interface FillLevelInspectionProps {
  result: PointInspectionResult;
  config: FillLevelConfig;
  onChangeConfig: (next: FillLevelConfig) => void;
}

export function FillLevelInspection({
  result,
  config,
  onChangeConfig,
}: FillLevelInspectionProps) {
  return (
    <div className="dv-module-card" aria-label="Fill Level inspection metrics">
      <div className="dv-module-header">
        <span className="dv-module-title">
          <Gauge size={15} /> Fill Volume &amp; Tolerance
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

      {/* Configurable Capacity, Target & Tolerance controls */}
      <div className="dv-fill-config">
        <div className="dv-fill-config-grid">
          <label>
            <span>Capacity (ml)</span>
            <input
              type="number"
              min={50}
              max={2000}
              step={10}
              value={config.capacityMl}
              onChange={(e) => {
                const capacityMl = Math.max(50, Number(e.target.value) || 250);
                onChangeConfig({
                  ...config,
                  capacityMl,
                  targetVolumeMl: Math.min(capacityMl, config.targetVolumeMl),
                  actualVolumeMl: Math.min(capacityMl * 1.05, config.actualVolumeMl),
                });
              }}
            />
          </label>
          <label>
            <span>Target (ml)</span>
            <input
              type="number"
              min={10}
              max={config.capacityMl}
              step={1}
              value={config.targetVolumeMl}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  targetVolumeMl: Math.min(config.capacityMl, Math.max(10, Number(e.target.value) || 250)),
                })
              }
            />
          </label>
          <label>
            <span>Tolerance (±%)</span>
            <input
              type="number"
              min={0.5}
              max={20}
              step={0.5}
              value={config.tolerancePct}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  tolerancePct: Math.min(20, Math.max(0.5, Number(e.target.value) || 2.5)),
                })
              }
            />
          </label>
        </div>

        <label className="dv-fill-slider">
          <div>
            <span>Sample Liquid Boundary</span>
            <b>{config.actualVolumeMl.toFixed(1)} ml</b>
          </div>
          <input
            type="range"
            min={Math.round(config.capacityMl * 0.45)}
            max={Math.round(config.capacityMl * 1.04)}
            step={0.5}
            value={config.actualVolumeMl}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                actualVolumeMl: Number(e.target.value),
              })
            }
          />
        </label>
      </div>
    </div>
  );
}
