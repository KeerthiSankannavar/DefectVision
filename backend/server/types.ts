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
  x: number; // normalized [0..1]
  y: number; // normalized [0..1]
  width: number; // normalized [0..1]
  height: number; // normalized [0..1]
}

export interface DefectRegion {
  id: string;
  source: 'yolo' | 'opencv_diff' | 'ai_vision' | 'manual';
  bbox: BoundingBox;
  pixelArea: number;
  areaRatio?: number; // percentage of image area [0..100]
  areaName: string; // affected section or component name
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

export interface ProductRecord {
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

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: 'lead_inspector' | 'qa_engineer' | 'admin';
  department: string;
  avatarUrl: string;
  createdAt: string;
}

export interface InspectionReportRecord {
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

export interface BatchInspectionItemRecord {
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

export interface InspectionBatchRecord {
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
  items: BatchInspectionItemRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface VisionAnalysisResponse {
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
  alignedActualUrl?: string;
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
}

export function normalizeSeverity(val: unknown): DefectSeverity {
  if (!val) return null;
  const s = String(val).toLowerCase().trim();
  if (s === 'low') return 'low';
  if (s === 'moderate' || s === 'medium') return 'moderate';
  if (s === 'high' || s === 'major') return 'high';
  if (s === 'critical' || s === 'severe') return 'critical';
  return null;
}

export function normalizeDefectCategory(val: unknown): DefectCategoryGroup {
  const s = String(val || '').toLowerCase();
  if (s.includes('dimension') || s.includes('geometr')) return 'Dimensional & Geometric';
  if (s.includes('surface')) return 'Surface';
  if (s.includes('assembly') || s.includes('component')) return 'Assembly & Component';
  if (s.includes('identif') || s.includes('spec') || s.includes('conform')) {
    return 'Identification & Specification';
  }
  return 'Unclassified';
}

export function inferCategoryFromClassification(
  classification: string,
): DefectCategoryGroup {
  const clean = classification.trim().toLowerCase();
  for (const [group, items] of Object.entries(DEFECT_TAXONOMY) as Array<
    [DefectCategoryGroup, readonly string[]]
  >) {
    if (items.some((item) => item.toLowerCase() === clean)) {
      return group;
    }
  }
  if (/length|width|height|diameter|oversized|undersized|shape|deform|bend|warp|misalign|hole|placement/.test(clean)) {
    return 'Dimensional & Geometric';
  }
  if (/crack|fracture|scratch|abrasion|dent|impact|rust|corros|chip|rough|paint|discol|stain|contamin|burn/.test(clean)) {
    return 'Surface';
  }
  if (/missing|extra|loose|assembly|broken|screw|bolt|connector|orient/.test(clean)) {
    return 'Assembly & Component';
  }
  if (/brand|logo|model|type|label|serial|colour|color|finish|spec|expir|best before|use by|shelf/.test(clean)) {
    return 'Identification & Specification';
  }
  return 'Unclassified';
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

export interface DetectedProductRecord {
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

