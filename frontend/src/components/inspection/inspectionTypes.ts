export type InspectionPointId = "cap" | "label" | "body" | "fill";

export type InspectionPointStatus = "PENDING" | "SCANNING" | "OK" | "CHECK" | "DEFECT";

export type OverallDecision = "PASS" | "REJECT" | "MANUAL REVIEW";

export type DemoScenario = "clean" | "defects";

export type InspectionDataSource = "DEMO_SIMULATED" | "AI_BACKEND";

export interface InspectionMetricItem {
  label: string;
  value: string;
  status?: "ok" | "warn" | "bad";
}

export interface DefectMarkerItem {
  id: string;
  pointId: InspectionPointId;
  name: string;
  severity: "low" | "moderate" | "high" | "critical";
  confidence: number;
  dataSource: InspectionDataSource;
  /** 3D position on the normalized bottle mesh (center = 0, height approx -1.5..+1.5) */
  position3D: [number, number, number];
  regionLabel: string;
  description: string;
  recommendedAction: string;
  cameraPreset: {
    yaw: number;
    pitch: number;
    zoom: number;
    focusY: number;
  };
}

export interface FillLevelConfig {
  capacityMl: number;
  targetVolumeMl: number;
  tolerancePct: number;
  actualVolumeMl: number;
}

export interface PointInspectionResult {
  id: InspectionPointId;
  code: string;
  name: string;
  shortDesc: string;
  status: InspectionPointStatus;
  progress: number;
  scorePct: number | null;
  primaryMetricLabel: string;
  metrics: InspectionMetricItem[];
  summaryNote: string;
  detectedDefectIds: string[];
  completedAt: string | null;
  dataSource: InspectionDataSource;
}

export interface OverallInspectionSummary {
  totalPoints: number;
  completedPoints: number;
  passedCount: number;
  reviewCount: number;
  failedCount: number;
  averageScorePct: number;
  qualityGrade: string;
  decision: OverallDecision;
  generatedAt: string;
  dataSource: InspectionDataSource;
}

export interface InspectionPointMeta {
  id: InspectionPointId;
  code: string;
  name: string;
  shortDesc: string;
  inspectionScope: string;
  cameraPreset: {
    yaw: number;
    pitch: number;
    zoom: number;
    focusY: number;
  };
}

export const INSPECTION_POINT_META: InspectionPointMeta[] = [
  {
    id: "cap",
    code: "01",
    name: "Cap & Seal",
    shortDesc: "Verify closure torque, seal integrity & neck seating",
    inspectionScope: "Checks cap presence, alignment, tamper seal ring, visible dents, and neck thread seating.",
    cameraPreset: { yaw: 0.18, pitch: 0.32, zoom: 1.78, focusY: 1.24 },
  },
  {
    id: "label",
    code: "02",
    name: "Label",
    shortDesc: "Inspect Nature's Best wrap alignment & print clarity",
    inspectionScope: "Verifies label placement, horizontal & vertical registration, coverage, wrinkles, and expiry print.",
    cameraPreset: { yaw: 0.0, pitch: 0.04, zoom: 1.48, focusY: -0.46 },
  },
  {
    id: "body",
    code: "03",
    name: "Bottle Body",
    shortDesc: "360° glass surface scan for cracks, scratches & dents",
    inspectionScope: "Sweeps front, sides, shoulder, and rear glass walls for micro-fractures, abrasion, or leakage.",
    cameraPreset: { yaw: 0.55, pitch: 0.06, zoom: 1.08, focusY: 0.02 },
  },
  {
    id: "fill",
    code: "04",
    name: "Fill Level",
    shortDesc: "Measure liquid meniscus vs configurable target tolerance",
    inspectionScope: "Detects upper orange juice meniscus inside the neck and validates volume against configured limits.",
    cameraPreset: { yaw: -0.24, pitch: 0.12, zoom: 1.74, focusY: 1.08 },
  },
];
