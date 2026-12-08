export const UNABLE_TO_READ = 'Unable to read';
export const MEASUREMENT_UNAVAILABLE = 'Measurement unavailable';

export type DetectionEngineType = 'yolo' | 'opencv_diff';

export type RegionStatus = 'pending' | 'confirmed' | 'rejected' | 'manual';

export type DefectSeverity = 'low' | 'moderate' | 'high' | 'critical' | null;

export type OverallVerdict = 'pending' | 'pass' | 'fail' | 'manual_review' | 'conditional';

export type ProductViewAngle = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';

export type DefectCategoryGroup =
  | 'Dimensional & Geometric'
  | 'Surface'
  | 'Assembly & Component'
  | 'Identification & Specification'
  | 'Unclassified';

export const PRODUCT_CATEGORIES = [
  'Food & Beverage',
  'Cosmetics & Beauty',
  'Consumer & Packaging',
  'Electronics',
  'Mechanical Components',
  'Automotive Parts',
  'Plastic Products',
  'Metal Products',
  'Other Industrial Product',
] as const;

export const PRODUCT_VIEW_ANGLES: Array<{ id: ProductViewAngle; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
];

export const DEFECT_TAXONOMY: Record<DefectCategoryGroup, readonly string[]> = {
  'Dimensional & Geometric': [
    'Incorrect length, width, height or diameter',
    'Incorrect bottle height',
    'Incorrect width or diameter',
    'Oversized or undersized component',
    'Incorrect shape',
    'Deformation, bending or warping',
    'Deformation',
    'Warping',
    'Misalignment',
    'Uneven bottle structure',
    'Incorrect neck shape',
    'Incorrect base shape',
    'Incorrect hole position or spacing',
    'Incorrect component placement',
  ],
  Surface: [
    'Cracks and fractures',
    'Cracks',
    'Scratches and abrasions',
    'Scratches',
    'Dents and impact damage',
    'Dents',
    'Rust and corrosion',
    'Chipped edges',
    'Chips',
    'Broken glass',
    'Surface roughness',
    'Surface damage',
    'Paint defects',
    'Discolouration',
    'Stains and contamination',
    'Stains',
    'Visible contamination',
    'Burn marks',
  ],
  'Assembly & Component': [
    'Missing cap',
    'Damaged cap',
    'Incorrect cap colour',
    'Incorrect cap size',
    'Misaligned cap',
    'Improperly fitted cap',
    'Visible seal damage',
    'Missing components',
    'Extra components',
    'Loose or incorrectly positioned parts',
    'Incorrect assembly',
    'Broken components',
    'Missing screws, bolts or connectors',
    'Incorrect orientation',
  ],
  'Identification & Specification': [
    'Missing label',
    'Damaged label',
    'Incorrect label',
    'Misaligned label',
    'Wrinkled label',
    'Incorrect brand logo',
    'Incorrect product name',
    'Incorrect packaging colour',
    'Incorrect packaging design',
    'Brand or logo mismatch',
    'Incorrect model number',
    'Incorrect product type',
    'Incorrect label or serial number',
    'Incorrect colour or finish',
    'Incorrect visible specifications',
    'Expired product or past use-by date',
    'Near expiry / short remaining shelf-life',
    'Expiry date mismatch or illegible print',
    'Missing mandatory expiry date',
  ],
  Unclassified: ['Unclassified Visual Difference'],
};

export const DYNAMIC_DEFECT_CLASSIFICATIONS = [
  ...DEFECT_TAXONOMY['Dimensional & Geometric'],
  ...DEFECT_TAXONOMY.Surface,
  ...DEFECT_TAXONOMY['Assembly & Component'],
  ...DEFECT_TAXONOMY['Identification & Specification'],
  'Unclassified Visual Difference',
  'Other',
] as const;

export interface SeverityCriteria {
  lowMaxAreaPct: number;
  moderateMaxAreaPct: number;
  highMaxAreaPct?: number;
  maxAllowedDiffPct?: number;
  maxLowDefectsBeforeReview?: number;
  ignoreLightingAndBackground?: boolean;
  strictConformityCheck?: boolean;
  expiringSoonDays?: number;
  mandatoryExpiryRequired?: boolean;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DefectRegion {
  id: string;
  source: 'yolo' | 'opencv_diff' | 'ai_vision' | 'manual';
  bbox: BoundingBox;
  pixelArea: number;
  areaRatio?: number;
  areaName: string;
  locationDescription?: string;
  defectCategory?: DefectCategoryGroup;
  classification: string;
  isConformityIssue?: boolean;
  confidence: number | null;
  severity: DefectSeverity;
  status: RegionStatus;
  expectedCondition?: string;
  actualCondition?: string;
  recommendedAction?: string;
  measurementStatus?: string;
  evidenceNote?: string;
  reviewerNotes: string;
  createdBy: string;
}

export type ExpiryStatus =
  | 'valid'
  | 'expiring_soon'
  | 'expired'
  | 'date_mismatch'
  | 'date_missing'
  | 'manual_review'
  | 'not_visible'
  | 'unreadable'
  | 'not_applicable';

export interface ExpiryDateInspection {
  status: ExpiryStatus;
  displayStatusLabel?:
    | 'VALID'
    | 'EXPIRING SOON'
    | 'EXPIRED'
    | 'DATE MISMATCH'
    | 'DATE MISSING'
    | 'MANUAL REVIEW'
    | 'NOT APPLICABLE';
  detectedExpiryText: string | null;
  parsedExpiryIsoDate: string | null;
  referenceExpiryText: string | null;
  manufacturingDateText: string | null;
  parsedMfgIsoDate?: string | null;
  bestBeforeText?: string | null;
  mrpText?: string | null;
  paoPeriodMonths: number | null;
  batchLotCode: string | null;
  daysRemaining: number | null;
  expiryMatchesReference: boolean | null;
  mfgAfterExpiryError?: boolean;
  inconsistentDatesError?: boolean;
  manualCorrected?: boolean;
  expiringSoonThresholdDays?: number;
  cropDataUrl?: string | null;
  confidence: number | null;
  bbox: BoundingBox | null;
  note: string;
  ocrApplied?: boolean;
  ocrProductMatch?: 'juice_beverage' | 'beauty_cosmetic' | 'packaged_good' | null;
  ocrEngine?: string | null;
  ocrExtractedLines?: string[];
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  tolerancePercent: number;
  referenceImageUrl: string;
  description: string;
  inspectionCount: number;
  passCount: number;
  createdAt: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'lead_inspector' | 'qa_engineer' | 'admin';
  department: string;
  avatarUrl: string;
  createdAt: string;
}

export interface InspectionReport {
  id: string;
  reportCode: string;
  productId: string;
  productSku: string;
  productName: string;
  productCategory: string;
  viewAngle?: ProductViewAngle;
  inspectorId: string;
  inspectorName: string;
  originalImageUrl: string;
  actualImageUrl: string;
  diffOverlayUrl: string;
  diffImageUrl?: string | null;
  imageWidth: number;
  imageHeight: number;
  detectionEngine: DetectionEngineType;
  modelName: string | null;
  aiEnrichmentModel?: string | null;
  alignmentApplied: boolean;
  lightingNormalized?: boolean;
  sensitivity: number;
  differencePercentage: number;
  flaggedCount: number;
  regions: DefectRegion[];
  overallVerdict: OverallVerdict;
  verdictRationale?: string;
  severityCriteria?: SeverityCriteria;
  expiryInspection?: ExpiryDateInspection | null;
  reviewerSummaryNotes: string;
  status: 'draft' | 'finalized';
  createdAt: string;
  updatedAt: string;
}

export interface VisionAnalysisResult {
  originalImageUrl: string;
  actualImageUrl: string;
  detectionEngine: DetectionEngineType;
  modelName: string | null;
  runtimeBackend: 'python_opencv' | 'node_sharp_cv' | 'yolo_endpoint';
  alignmentApplied: boolean;
  lightingNormalized: boolean;
  imageWidth: number;
  imageHeight: number;
  differencePercentage: number;
  flaggedCount: number;
  diffOverlayUrl: string;
  diffImageUrl: string;
  viewAngle: ProductViewAngle;
  detectedProductName: string | null;
  detectedProductModel: string | null;
  detectedProductCategory: string | null;
  aiEnrichmentApplied: boolean;
  aiEnrichmentModel: string | null;
  aiEnrichmentNote: string | null;
  environmentalVarianceNote: string | null;
  recommendedVerdict: OverallVerdict;
  verdictRationale: string;
  severityCriteria: SeverityCriteria;
  expiryInspection?: ExpiryDateInspection | null;
  regions: DefectRegion[];
  storedProduct?: DetectedProduct | null;
}

export interface VisionCapabilities {
  yoloConfigured: boolean;
  yoloModelName: string | null;
  pythonCv2Available: boolean;
  visionServiceUrlConfigured: boolean;
  geminiVisionConfigured: boolean;
  activeFallbackEngine: string;
  databaseEngine: 'mongodb' | 'json_store';
}

export interface BatchInspectionItem {
  id: string;
  filename: string;
  actualImageUrl: string;
  diffOverlayUrl: string | null;
  diffImageUrl: string | null;
  reportId: string;
  reportCode: string;
  overallVerdict: OverallVerdict;
  differencePercentage: number;
  flaggedCount: number;
  criticalCount: number;
  highCount: number;
  moderateCount: number;
  lowCount: number;
  conformityCount: number;
  topDefect: string;
  expiryStatus?: ExpiryStatus | null;
  detectedExpiryText?: string | null;
  parsedExpiryIsoDate?: string | null;
  aiEnrichmentApplied: boolean;
  verdictRationale: string;
  createdAt: string;
}

export interface InspectionBatch {
  id: string;
  batchCode: string;
  productId: string;
  productSku: string;
  productName: string;
  productCategory: string;
  viewAngle: ProductViewAngle;
  inspectorId: string;
  inspectorName: string;
  referenceImageUrl: string;
  sensitivity: number;
  severityCriteria?: SeverityCriteria;
  totalItems: number;
  completedCount: number;
  passCount: number;
  manualReviewCount: number;
  failCount: number;
  avgDifference: number;
  totalDefects: number;
  status: 'processing' | 'completed';
  items: BatchInspectionItem[];
  createdAt: string;
  updatedAt: string;
}

export interface DashboardSummary {
  totalProducts: number;
  totalInspections: number;
  passCount: number;
  failCount: number;
  conditionalCount: number;
  manualReviewCount: number;
  pendingCount: number;
  statusPercentages: {
    pass: number;
    manualReview: number;
    fail: number;
  };
  severityBreakdown: {
    low: number;
    moderate: number;
    high: number;
    critical: number;
  };
  categoryBreakdown: Array<{
    category: string;
    count: number;
  }>;
  avgDifference: number;
  totalConfirmedDefects: number;
  totalBatches: number;
  totalBatchUnits: number;
  recentBatches: InspectionBatch[];
  recentReports: InspectionReport[];
  detectedProducts: DetectedProduct[];
  vision: VisionCapabilities;
  databaseEngine: 'mongodb' | 'json_store';
}

export function formatVerdictLabel(verdict: OverallVerdict | string): string {
  const v = String(verdict || '').toLowerCase();
  if (v === 'pass') return 'PASS';
  if (v === 'fail') return 'FAIL';
  if (v === 'manual_review' || v === 'conditional') return 'MANUAL REVIEW';
  return 'PENDING';
}

export interface SoftwareSensorConfig {
  productLineCategory: string;
  conveyorSpeedMpm: number;
  autoTriggerEnabled: boolean;
  lightingLux: number;
  mandatoryExpiryCheck: boolean;
  expiringSoonDays: number;
}

export interface DefectHunterFrameResult {
  id: string;
  sourceMode: 'live_camera' | 'video_upload';
  timestampSec: number | null;
  frameUrl: string;
  imageWidth: number;
  imageHeight: number;
  productDetected: boolean;
  productsDetectedCount: number;
  detectedProductName: string | null;
  detectedProductCategory: string | null;
  verdict: 'PASS' | 'REJECT';
  verdictReason: string;
  defects: DefectRegion[];
  expiryInspection: ExpiryDateInspection | null;
  imageMetrics: {
    brightness: number;
    sharpness: number;
    blurWarning: boolean;
  };
  sensorSnapshot: {
    photoelectricTriggered: boolean;
    conveyorSpeedMpm: number;
    diverterGateAction: 'PASS_CHUTE' | 'REJECT_BIN';
  };
  engineLabel: string;
  processingMs: number;
  analyzedAt: string;
}

export type InspectionSourceType =
  | 'image_single'
  | 'image_batch'
  | 'video_upload'
  | 'live_camera';

export interface DetectedProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  lastSource: InspectionSourceType;
  sourcesUsed: InspectionSourceType[];
  lastVerdict: OverallVerdict;
  lastDefectCount: number;
  lastTopDefect: string;
  lastExpiryStatus: ExpiryStatus | null;
  lastExpiryText: string | null;
  lastImageUrl: string;
  inspectionCount: number;
  passCount: number;
  failCount: number;
  manualReviewCount: number;
  lastReportId: string | null;
  lastInspectedAt: string;
  createdAt: string;
}

