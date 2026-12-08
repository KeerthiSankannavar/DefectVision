import { api } from "../../api/client";
import type { DefectHunterFrameResult, VisionCapabilities } from "../../types";
import type {
  DefectMarkerItem,
  DemoScenario,
  FillLevelConfig,
  InspectionPointId,
  InspectionPointStatus,
  OverallDecision,
  OverallInspectionSummary,
  PointInspectionResult,
} from "./inspectionTypes";

export const DEFAULT_FILL_CONFIG: FillLevelConfig = {
  capacityMl: 250,
  targetVolumeMl: 250,
  tolerancePct: 2.5,
  actualVolumeMl: 248.5,
};

export function createInitialInspectionMap(): Record<InspectionPointId, PointInspectionResult> {
  return {
    cap: {
      id: "cap",
      code: "01",
      name: "Cap & Seal",
      shortDesc: "Seal integrity & torque",
      status: "PENDING",
      progress: 0,
      scorePct: null,
      primaryMetricLabel: "Seal integrity",
      metrics: [
        { label: "Cap presence", value: "Awaiting scan" },
        { label: "Seal integrity", value: "--" },
        { label: "Cap alignment", value: "--" },
        { label: "Neck seating", value: "--" },
        { label: "Inspection confidence", value: "--" },
      ],
      summaryNote: "Select Cap & Seal or click the golden bottle cap to begin closure inspection.",
      detectedDefectIds: [],
      completedAt: null,
      dataSource: "DEMO_SIMULATED",
    },
    label: {
      id: "label",
      code: "02",
      name: "Label",
      shortDesc: "Print & wrap alignment",
      status: "PENDING",
      progress: 0,
      scorePct: null,
      primaryMetricLabel: "Label alignment",
      metrics: [
        { label: "Alignment", value: "--" },
        { label: "Label coverage", value: "--" },
        { label: "Position accuracy", value: "--" },
        { label: "Wrinkles / folds", value: "Awaiting scan" },
        { label: "Missing / damaged areas", value: "--" },
      ],
      summaryNote: "Select Label or click the Nature's Best wrap label to run dual-axis optical registration.",
      detectedDefectIds: [],
      completedAt: null,
      dataSource: "DEMO_SIMULATED",
    },
    body: {
      id: "body",
      code: "03",
      name: "Bottle Body",
      shortDesc: "360° glass finish",
      status: "PENDING",
      progress: 0,
      scorePct: null,
      primaryMetricLabel: "Surface quality",
      metrics: [
        { label: "Surface quality", value: "--" },
        { label: "Crack detection", value: "Awaiting scan" },
        { label: "Scratch detection", value: "--" },
        { label: "Deformation", value: "--" },
        { label: "Leakage indicators", value: "--" },
      ],
      summaryNote: "Select Bottle Body or click the glass body to run a full 360° surface inspection.",
      detectedDefectIds: [],
      completedAt: null,
      dataSource: "DEMO_SIMULATED",
    },
    fill: {
      id: "fill",
      code: "04",
      name: "Fill Level",
      shortDesc: "Configured target check",
      status: "PENDING",
      progress: 0,
      scorePct: null,
      primaryMetricLabel: "Fill accuracy",
      metrics: [
        { label: "Actual fill volume", value: "--" },
        { label: "Target fill volume", value: "250.0 ml" },
        { label: "Fill percentage", value: "--" },
        { label: "Fill status", value: "Awaiting scan" },
      ],
      summaryNote: "Select Fill Level or adjust target capacity & tolerance to inspect liquid boundary.",
      detectedDefectIds: [],
      completedAt: null,
      dataSource: "DEMO_SIMULATED",
    },
  };
}

export function evaluateFillInspection(
  config: FillLevelConfig,
  scenario: DemoScenario,
): {
  actualMl: number;
  fillPct: number;
  deviationPct: number;
  condition: "OPTIMAL" | "UNDERFILL" | "OVERFILL";
  status: InspectionPointStatus;
  scorePct: number;
} {
  const safeCap = Math.max(50, config.capacityMl);
  const safeTarget = Math.min(safeCap, Math.max(10, config.targetVolumeMl));
  const safeTol = Math.max(0.5, Math.min(20, config.tolerancePct));

  // If user is in fault-simulation scenario and has not overridden actualVolumeMl away from default near target,
  // simulate a realistic slight underfill (-4.8%) so Fill Level fault marker aligns clearly with the demo fault mode.
  const actualMl = Number(
    Math.max(
      0,
      Math.min(
        safeCap * 1.05,
        scenario === "defects" && Math.abs(config.actualVolumeMl - safeTarget) < 3
          ? safeTarget * 0.942
          : config.actualVolumeMl,
      ),
    ).toFixed(1),
  );

  const fillPct = Number(((actualMl / safeCap) * 100).toFixed(1));
  const deviationPct = Number((((actualMl - safeTarget) / safeTarget) * 100).toFixed(2));
  const absDev = Math.abs(deviationPct);

  let condition: "OPTIMAL" | "UNDERFILL" | "OVERFILL" = "OPTIMAL";
  let status: InspectionPointStatus = "OK";
  if (deviationPct < -safeTol) {
    condition = "UNDERFILL";
    status = absDev > safeTol * 1.8 ? "DEFECT" : "CHECK";
  } else if (deviationPct > safeTol) {
    condition = "OVERFILL";
    status = absDev > safeTol * 1.8 ? "DEFECT" : "CHECK";
  }

  const scorePct = Number(Math.max(58, Math.min(99.6, 99.6 - absDev * 3.8)).toFixed(1));
  return { actualMl, fillPct, deviationPct, condition, status, scorePct };
}

export function getSimulatedDefects(
  scenario: DemoScenario,
  fillConfig: FillLevelConfig,
): DefectMarkerItem[] {
  if (scenario === "clean") return [];

  const fillEval = evaluateFillInspection(fillConfig, scenario);
  const defects: DefectMarkerItem[] = [
    {
      id: "demo-cap-seal-tilt",
      pointId: "cap",
      name: "Tamper Band Micro-Gap",
      severity: "moderate",
      confidence: 88.4,
      dataSource: "DEMO_SIMULATED",
      position3D: [0.22, 1.33, 0.27],
      regionLabel: "Right Closure Skirt",
      description: "Sample demo annotation: 0.42 mm seating lift on right lug thread under gold cap.",
      recommendedAction: "Verify 38mm capping head torque setting and inspect liner compression ring.",
      cameraPreset: { yaw: 0.55, pitch: 0.34, zoom: 2.05, focusY: 1.28 },
    },
    {
      id: "demo-label-edge-wrinkle",
      pointId: "label",
      name: "Lower-Right Label Wrinkle",
      severity: "low",
      confidence: 91.2,
      dataSource: "DEMO_SIMULATED",
      position3D: [0.34, -0.96, 0.38],
      regionLabel: "Expiry Box Edge",
      description: "Sample demo annotation: Minor adhesive fold near Batch/Expiry print corner.",
      recommendedAction: "Check rotary wipe-down brush tension on wrap applicator station 2.",
      cameraPreset: { yaw: 0.62, pitch: -0.06, zoom: 1.78, focusY: -0.82 },
    },
    {
      id: "demo-body-glass-scuff",
      pointId: "body",
      name: "Side-Wall Surface Scratch",
      severity: "high",
      confidence: 93.8,
      dataSource: "DEMO_SIMULATED",
      position3D: [-0.42, 0.52, 0.25],
      regionLabel: "Left Shoulder Transition",
      description: "Sample demo annotation: 7.4 mm linear conveyor guide-rail abrasion on clear glass.",
      recommendedAction: "Inspect star-wheel guide rail wear pads and divert bottle for manual glass check.",
      cameraPreset: { yaw: -1.05, pitch: 0.1, zoom: 1.62, focusY: 0.48 },
    },
  ];

  if (fillEval.condition !== "OPTIMAL") {
    defects.push({
      id: "demo-fill-meniscus-dev",
      pointId: "fill",
      name: fillEval.condition === "UNDERFILL" ? "Below-Target Meniscus" : "Above-Target Meniscus",
      severity: fillEval.status === "DEFECT" ? "high" : "moderate",
      confidence: 94.1,
      dataSource: "DEMO_SIMULATED",
      position3D: [0.06, 1.08, 0.31],
      regionLabel: "Neck Liquid Boundary",
      description: `Sample demo annotation: Measured ${fillEval.actualMl} ml vs configured target ${fillConfig.targetVolumeMl} ml (±${fillConfig.tolerancePct}%).`,
      recommendedAction: "Calibrate rotary volumetric valve timing on Filling Head #03.",
      cameraPreset: { yaw: -0.22, pitch: 0.14, zoom: 1.92, focusY: 1.06 },
    });
  }

  return defects;
}

export function buildPointInspectionResult(
  pointId: InspectionPointId,
  scenario: DemoScenario,
  fillConfig: FillLevelConfig,
): PointInspectionResult {
  const now = new Date().toISOString();
  const defects = getSimulatedDefects(scenario, fillConfig).filter((d) => d.pointId === pointId);
  const defectIds = defects.map((d) => d.id);

  if (pointId === "cap") {
    const clean = scenario === "clean";
    return {
      id: "cap",
      code: "01",
      name: "Cap & Seal",
      shortDesc: clean ? "Golden lug cap sealed" : "Skirt seating warning",
      status: clean ? "OK" : "CHECK",
      progress: 100,
      scorePct: clean ? 99.1 : 86.4,
      primaryMetricLabel: "Seal integrity",
      metrics: [
        { label: "Cap presence", value: "Detected (Gold 38mm)", status: "ok" },
        { label: "Seal integrity", value: clean ? "99.1%" : "86.4%", status: clean ? "ok" : "warn" },
        { label: "Cap alignment", value: clean ? "99.4% (±0.2°)" : "94.2% (1.4° tilt)", status: clean ? "ok" : "warn" },
        { label: "Visible damage", value: clean ? "None detected" : "Minor rim lift", status: clean ? "ok" : "warn" },
        { label: "Neck alignment", value: clean ? "Centered (0.1 mm)" : "0.4 mm offset", status: clean ? "ok" : "warn" },
        { label: "Demo inspection confidence", value: clean ? "98.6% (Demo)" : "88.4% (Demo)", status: "ok" },
      ],
      summaryNote: clean
        ? "Golden tamper-evident cap present, centered on glass threads with uniform seal ring compression (simulated demo)."
        : "Simulated demo flagged a 0.42 mm tamper-band gap on the right skirt requiring operator check.",
      detectedDefectIds: defectIds,
      completedAt: now,
      dataSource: "DEMO_SIMULATED",
    };
  }

  if (pointId === "label") {
    const clean = scenario === "clean";
    return {
      id: "label",
      code: "02",
      name: "Label",
      shortDesc: clean ? "Nature's Best wrap OK" : "Lower edge fold check",
      status: clean ? "OK" : "CHECK",
      progress: 100,
      scorePct: clean ? 98.7 : 90.5,
      primaryMetricLabel: "Alignment",
      metrics: [
        { label: "Alignment", value: clean ? "98.7% (±0.3 mm)" : "91.8% (skew)", status: clean ? "ok" : "warn" },
        { label: "Label coverage", value: clean ? "99.5%" : "96.2%", status: clean ? "ok" : "warn" },
        { label: "Position accuracy", value: clean ? "±0.25 mm" : "±1.40 mm", status: clean ? "ok" : "warn" },
        { label: "Wrinkles / folds", value: clean ? "0 detected" : "1 minor corner fold", status: clean ? "ok" : "warn" },
        { label: "Missing / damaged areas", value: clean ? "None (Batch ON2506 legible)" : "Intact print", status: "ok" },
      ],
      summaryNote: clean
        ? "Nature's Best Orange Juice wrap label is centered with crisp green print, intact expiry box, and zero wrinkling (simulated demo)."
        : "Simulated demo flagged a small corner wrinkle near the lower-right Batch/Expiry panel.",
      detectedDefectIds: defectIds,
      completedAt: now,
      dataSource: "DEMO_SIMULATED",
    };
  }

  if (pointId === "body") {
    const clean = scenario === "clean";
    return {
      id: "body",
      code: "03",
      name: "Bottle Body",
      shortDesc: clean ? "Flint glass clear" : "Surface scratch defect",
      status: clean ? "OK" : "DEFECT",
      progress: 100,
      scorePct: clean ? 99.2 : 74.6,
      primaryMetricLabel: "Surface quality",
      metrics: [
        { label: "Surface quality", value: clean ? "99.2%" : "74.6%", status: clean ? "ok" : "bad" },
        { label: "Crack detection", value: "No fractures", status: "ok" },
        { label: "Scratch detection", value: clean ? "0 scratches" : "1 shoulder scuff (7.4 mm)", status: clean ? "ok" : "bad" },
        { label: "Deformation", value: "Symmetric (Within 0.2 mm)", status: "ok" },
        { label: "Leakage indicators", value: "Dry exterior", status: "ok" },
      ],
      summaryNote: clean
        ? "Full 360° glass body sweep confirms uniform wall thickness, clean shoulder curve, and zero cracks or abrasions (simulated demo)."
        : "Simulated demo detected a 7.4 mm guide-rail scratch on the left upper glass shoulder.",
      detectedDefectIds: defectIds,
      completedAt: now,
      dataSource: "DEMO_SIMULATED",
    };
  }

  const fillEval = evaluateFillInspection(fillConfig, scenario);
  return {
    id: "fill",
    code: "04",
    name: "Fill Level",
    shortDesc: `${fillEval.actualMl} / ${fillConfig.capacityMl} ml`,
    status: fillEval.status,
    progress: 100,
    scorePct: fillEval.scorePct,
    primaryMetricLabel: "Fill percentage",
    metrics: [
      { label: "Actual fill volume", value: `${fillEval.actualMl} ml`, status: fillEval.status === "OK" ? "ok" : fillEval.status === "CHECK" ? "warn" : "bad" },
      { label: "Target fill volume", value: `${fillConfig.targetVolumeMl} ml (±${fillConfig.tolerancePct}%)`, status: "ok" },
      { label: "Fill percentage", value: `${fillEval.fillPct}%`, status: fillEval.status === "OK" ? "ok" : "warn" },
      { label: "Boundary classification", value: fillEval.condition, status: fillEval.status === "OK" ? "ok" : fillEval.status === "CHECK" ? "warn" : "bad" },
    ],
    summaryNote:
      fillEval.condition === "OPTIMAL"
        ? `Measured ${fillEval.actualMl} ml inside configured ±${fillConfig.tolerancePct}% tolerance around ${fillConfig.targetVolumeMl} ml target (simulated demo).`
        : `Measured ${fillEval.actualMl} ml (${fillEval.deviationPct > 0 ? "+" : ""}${fillEval.deviationPct}%) — outside configured ±${fillConfig.tolerancePct}% tolerance (${fillEval.condition}, simulated demo).`,
    detectedDefectIds: defectIds,
    completedAt: now,
    dataSource: "DEMO_SIMULATED",
  };
}

export function computeOverallSummary(
  results: Record<InspectionPointId, PointInspectionResult>,
): OverallInspectionSummary {
  const list = Object.values(results);
  const completed = list.filter(
    (item) => item.status === "OK" || item.status === "CHECK" || item.status === "DEFECT",
  );
  const passedCount = completed.filter((item) => item.status === "OK").length;
  const reviewCount = completed.filter((item) => item.status === "CHECK").length;
  const failedCount = completed.filter((item) => item.status === "DEFECT").length;

  const scores = completed
    .map((item) => item.scorePct)
    .filter((v): v is number => typeof v === "number");
  const averageScorePct = scores.length
    ? Number((scores.reduce((acc, n) => acc + n, 0) / scores.length).toFixed(1))
    : 0;

  let decision: OverallDecision = "MANUAL REVIEW";
  if (failedCount > 0) {
    decision = "REJECT";
  } else if (reviewCount > 0) {
    decision = "MANUAL REVIEW";
  } else if (completed.length === 4 && passedCount === 4) {
    decision = "PASS";
  }

  const qualityGrade =
    averageScorePct >= 97
      ? "Grade A (Nominal)"
      : averageScorePct >= 88
        ? "Grade B (Inspect)"
        : "Grade C (Hold)";

  const hasBackendData = completed.some((c) => c.dataSource === "AI_BACKEND");

  return {
    totalPoints: list.length,
    completedPoints: completed.length,
    passedCount,
    reviewCount,
    failedCount,
    averageScorePct,
    qualityGrade,
    decision,
    generatedAt: new Date().toISOString(),
    dataSource: hasBackendData ? "AI_BACKEND" : "DEMO_SIMULATED",
  };
}

export async function fetchBackendCapabilities(): Promise<VisionCapabilities | null> {
  try {
    return await api.getVisionCapabilities();
  } catch {
    return null;
  }
}

export async function runLiveFrameBackendAnalysis(
  canvas: HTMLCanvasElement,
): Promise<DefectHunterFrameResult> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Unable to capture 3D bottle canvas frame."));
    }, "image/png");
  });

  const formData = new FormData();
  formData.append("frameImage", blob, "natures-best-3d-frame.png");
  formData.append("sourceMode", "live_camera");
  formData.append(
    "sensorConfig",
    JSON.stringify({
      productLineCategory: "Food & Beverage",
      conveyorSpeedMpm: 12,
      autoTriggerEnabled: true,
      lightingLux: 850,
      mandatoryExpiryCheck: true,
      expiringSoonDays: 30,
    }),
  );

  const response = await api.analyzeDefectHunterFrame(formData);
  return response.result;
}
