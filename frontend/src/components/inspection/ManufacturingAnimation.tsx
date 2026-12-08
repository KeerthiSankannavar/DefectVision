import { useEffect, useState } from "react";
import { Check, FastForward, Play, RotateCcw } from "lucide-react";
import type { ManufacturingStage } from "./BottleViewer3D";

interface ManufacturingStageSpec {
  id: ManufacturingStage;
  step: string;
  label: string;
  subtitle: string;
  durationMs: number;
}

export const MANUFACTURING_STAGES: ManufacturingStageSpec[] = [
  {
    id: "placement",
    step: "01",
    label: "BOTTLE PLACEMENT",
    subtitle: "Transferring clean 250 ml flint glass bottle onto optical platen",
    durationMs: 1700,
  },
  {
    id: "filling",
    step: "02",
    label: "AUTOMATED FILLING",
    subtitle: "Cold-pressed Valencia orange juice dosing to calibrated neck boundary",
    durationMs: 2200,
  },
  {
    id: "capping",
    step: "03",
    label: "CAP SEALING",
    subtitle: "Applying 38mm brushed gold lug cap & tamper-evident torque seal",
    durationMs: 1850,
  },
  {
    id: "labeling",
    step: "04",
    label: "LABEL APPLICATION",
    subtitle: "Wrapping Nature's Best Orange Juice 100% Natural label sleeve",
    durationMs: 2100,
  },
  {
    id: "showcase360",
    step: "05",
    label: "360° HANDOFF",
    subtitle: "Full rotation verification before 4-point optical inspection",
    durationMs: 1700,
  },
];

interface ManufacturingAnimationProps {
  active: boolean;
  onStageUpdate: (stage: ManufacturingStage, progress: number) => void;
  onComplete: () => void;
  onSkip: () => void;
  onReplay: () => void;
}

export function ManufacturingAnimation({
  active,
  onStageUpdate,
  onComplete,
  onSkip,
  onReplay,
}: ManufacturingAnimationProps) {
  const [stageIndex, setStageIndex] = useState(0);
  const [stageProgress, setStageProgress] = useState(0);

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let rafId = 0;
    let currentIdx = 0;
    let stageStart = performance.now();
    setStageIndex(0);
    setStageProgress(0);

    const tick = (now: number) => {
      if (cancelled) return;
      const spec = MANUFACTURING_STAGES[currentIdx];
      const elapsed = now - stageStart;
      const p = Math.min(1, elapsed / spec.durationMs);

      setStageProgress(p);
      onStageUpdate(spec.id, p);

      if (p >= 1) {
        if (currentIdx < MANUFACTURING_STAGES.length - 1) {
          currentIdx += 1;
          stageStart = now;
          setStageIndex(currentIdx);
          setStageProgress(0);
        } else {
          onStageUpdate("complete", 1);
          onComplete();
          return;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [active, onStageUpdate, onComplete]);

  if (!active) {
    return (
      <button
        type="button"
        className="dv-replay-pill"
        onClick={onReplay}
        title="Replay 4-stage Nature's Best bottle manufacturing animation"
      >
        <Play size={13} />
        <span>Replay Manufacturing Line</span>
      </button>
    );
  }

  const currentSpec = MANUFACTURING_STAGES[stageIndex] ?? MANUFACTURING_STAGES[0];
  const overallPct = Math.round(
    ((stageIndex + stageProgress) / MANUFACTURING_STAGES.length) * 100,
  );

  return (
    <div className="dv-mfg-hud" role="region" aria-label="Manufacturing animation progress">
      <div className="dv-mfg-top">
        <div className="dv-mfg-stage-badge">
          <span className="dv-mfg-dot" />
          <span className="dv-mfg-step">STAGE {currentSpec.step}/05</span>
          <strong>{currentSpec.label}</strong>
        </div>
        <div className="dv-mfg-actions">
          <span className="dv-mfg-pct">{overallPct}%</span>
          <button type="button" onClick={onReplay} aria-label="Restart animation" title="Restart">
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            className="dv-mfg-skip"
            onClick={onSkip}
            aria-label="Skip to inspection dashboard"
          >
            <span>Skip to Inspection</span>
            <FastForward size={13} />
          </button>
        </div>
      </div>

      <p className="dv-mfg-sub">{currentSpec.subtitle}</p>

      <div className="dv-mfg-progress-track">
        <span style={{ width: `${overallPct}%` }} />
      </div>

      <div className="dv-mfg-steps-row">
        {MANUFACTURING_STAGES.slice(0, 4).map((st, idx) => {
          const isDone = idx < stageIndex;
          const isCurrent = idx === stageIndex;
          return (
            <div
              key={st.id}
              className={`dv-mfg-step-chip ${isDone ? "is-done" : ""} ${isCurrent ? "is-current" : ""}`}
            >
              <span>{isDone ? <Check size={11} /> : st.step}</span>
              <b>{st.label}</b>
            </div>
          );
        })}
      </div>
    </div>
  );
}
