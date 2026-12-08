import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['lead_inspector', 'qa_engineer', 'admin'], default: 'qa_engineer' },
    department: { type: String, default: 'Optical & Surface QA' },
    avatarUrl: { type: String, default: '' },
  },
  { timestamps: true },
);

const ProductSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    category: { type: String, required: true },
    tolerancePercent: { type: Number, default: 1.5 },
    referenceImageUrl: { type: String, default: '' },
    description: { type: String, default: '' },
    inspectionCount: { type: Number, default: 0 },
    passCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

const DefectRegionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    source: {
      type: String,
      enum: ['yolo', 'opencv_diff', 'ai_vision', 'manual'],
      required: true,
    },
    bbox: {
      x: { type: Number, required: true },
      y: { type: Number, required: true },
      width: { type: Number, required: true },
      height: { type: Number, required: true },
    },
    pixelArea: { type: Number, default: 0 },
    areaRatio: { type: Number, default: 0 },
    areaName: { type: String, default: 'Detected Region' },
    locationDescription: { type: String, default: '' },
    defectCategory: { type: String, default: 'Unclassified' },
    classification: { type: String, required: true },
    isConformityIssue: { type: Boolean, default: false },
    confidence: { type: Number, default: null },
    severity: {
      type: String,
      enum: ['low', 'moderate', 'high', 'medium', 'critical', null],
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'rejected', 'manual'],
      default: 'pending',
    },
    expectedCondition: { type: String, default: '' },
    actualCondition: { type: String, default: '' },
    recommendedAction: { type: String, default: '' },
    measurementStatus: { type: String, default: 'Measurement unavailable' },
    evidenceNote: { type: String, default: '' },
    reviewerNotes: { type: String, default: '' },
    createdBy: { type: String, default: '' },
  },
  { _id: false },
);

const InspectionReportSchema = new mongoose.Schema(
  {
    reportCode: { type: String, required: true, unique: true },
    productId: { type: String, required: true },
    productSku: { type: String, required: true },
    productName: { type: String, required: true },
    productCategory: { type: String, default: 'Uncategorized Product' },
    viewAngle: {
      type: String,
      enum: ['front', 'back', 'left', 'right', 'top', 'bottom'],
      default: 'front',
    },
    inspectorId: { type: String, required: true },
    inspectorName: { type: String, required: true },
    originalImageUrl: { type: String, required: true },
    actualImageUrl: { type: String, required: true },
    diffOverlayUrl: { type: String, required: true },
    diffImageUrl: { type: String, default: null },
    imageWidth: { type: Number, required: true },
    imageHeight: { type: Number, required: true },
    detectionEngine: { type: String, enum: ['yolo', 'opencv_diff'], required: true },
    modelName: { type: String, default: null },
    aiEnrichmentModel: { type: String, default: null },
    alignmentApplied: { type: Boolean, default: false },
    lightingNormalized: { type: Boolean, default: true },
    sensitivity: { type: Number, default: 32 },
    differencePercentage: { type: Number, required: true },
    flaggedCount: { type: Number, required: true },
    regions: [DefectRegionSchema],
    overallVerdict: {
      type: String,
      enum: ['pending', 'pass', 'fail', 'manual_review', 'conditional'],
      default: 'pending',
    },
    verdictRationale: { type: String, default: '' },
    severityCriteria: { type: mongoose.Schema.Types.Mixed, default: undefined },
    expiryInspection: { type: mongoose.Schema.Types.Mixed, default: null },
    reviewerSummaryNotes: { type: String, default: '' },
    status: { type: String, enum: ['draft', 'finalized'], default: 'draft' },
  },
  { timestamps: true },
);

const BatchInspectionItemSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    filename: { type: String, required: true },
    actualImageUrl: { type: String, required: true },
    diffOverlayUrl: { type: String, default: null },
    diffImageUrl: { type: String, default: null },
    reportId: { type: String, required: true },
    reportCode: { type: String, required: true },
    overallVerdict: {
      type: String,
      enum: ['pending', 'pass', 'fail', 'manual_review', 'conditional'],
      default: 'pending',
    },
    differencePercentage: { type: Number, default: 0 },
    flaggedCount: { type: Number, default: 0 },
    criticalCount: { type: Number, default: 0 },
    highCount: { type: Number, default: 0 },
    moderateCount: { type: Number, default: 0 },
    lowCount: { type: Number, default: 0 },
    conformityCount: { type: Number, default: 0 },
    topDefect: { type: String, default: 'None detected' },
    expiryStatus: { type: String, default: null },
    detectedExpiryText: { type: String, default: null },
    parsedExpiryIsoDate: { type: String, default: null },
    aiEnrichmentApplied: { type: Boolean, default: false },
    verdictRationale: { type: String, default: '' },
    createdAt: { type: String, required: true },
  },
  { _id: false },
);

const InspectionBatchSchema = new mongoose.Schema(
  {
    batchCode: { type: String, required: true, unique: true },
    productId: { type: String, required: true },
    productSku: { type: String, required: true },
    productName: { type: String, required: true },
    productCategory: { type: String, default: 'Industrial Product' },
    viewAngle: {
      type: String,
      enum: ['front', 'back', 'left', 'right', 'top', 'bottom'],
      default: 'front',
    },
    inspectorId: { type: String, required: true },
    inspectorName: { type: String, required: true },
    referenceImageUrl: { type: String, required: true },
    sensitivity: { type: Number, default: 32 },
    severityCriteria: { type: mongoose.Schema.Types.Mixed, default: undefined },
    totalItems: { type: Number, required: true },
    completedCount: { type: Number, default: 0 },
    passCount: { type: Number, default: 0 },
    manualReviewCount: { type: Number, default: 0 },
    failCount: { type: Number, default: 0 },
    avgDifference: { type: Number, default: 0 },
    totalDefects: { type: Number, default: 0 },
    status: { type: String, enum: ['processing', 'completed'], default: 'processing' },
    items: [BatchInspectionItemSchema],
  },
  { timestamps: true },
);

const DetectedProductSchema = new mongoose.Schema(
  {
    normalizedKey: { type: String, required: true, unique: true },
    sku: { type: String, default: 'CUSTOM-UNIT' },
    name: { type: String, required: true },
    category: { type: String, default: 'Industrial Product' },
    lastSource: {
      type: String,
      enum: ['image_single', 'image_batch', 'video_upload', 'live_camera'],
      required: true,
    },
    sourcesUsed: { type: [String], default: [] },
    lastVerdict: {
      type: String,
      enum: ['pending', 'pass', 'fail', 'manual_review', 'conditional'],
      default: 'pending',
    },
    lastDefectCount: { type: Number, default: 0 },
    lastTopDefect: { type: String, default: 'No defects detected' },
    lastExpiryStatus: { type: String, default: null },
    lastExpiryText: { type: String, default: null },
    lastImageUrl: { type: String, default: '' },
    inspectionCount: { type: Number, default: 1 },
    passCount: { type: Number, default: 0 },
    failCount: { type: Number, default: 0 },
    manualReviewCount: { type: Number, default: 0 },
    lastReportId: { type: String, default: null },
    lastInspectedAt: { type: String, required: true },
  },
  { timestamps: true },
);

export const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
export const ProductModel = mongoose.models.Product || mongoose.model('Product', ProductSchema);
export const InspectionReportModel =
  mongoose.models.InspectionReport || mongoose.model('InspectionReport', InspectionReportSchema);
export const InspectionBatchModel =
  mongoose.models.InspectionBatch || mongoose.model('InspectionBatch', InspectionBatchSchema);
export const DetectedProductModel =
  mongoose.models.DetectedProduct || mongoose.model('DetectedProduct', DetectedProductSchema);

