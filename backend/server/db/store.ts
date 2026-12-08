import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import {
  UserModel,
  ProductModel,
  InspectionReportModel,
  InspectionBatchModel,
  DetectedProductModel,
} from './models.ts';
import {
  inferCategoryFromClassification,
  normalizeDefectCategory,
  normalizeSeverity,
  type BatchInspectionItemRecord,
  type DefectRegion,
  type DetectedProductRecord,
  type ExpiryStatus,
  type InspectionBatchRecord,
  type InspectionReportRecord,
  type InspectionSourceType,
  type OverallVerdict,
  type ProductRecord,
  type UserRecord,
} from '../types.ts';
import { deriveSpatialAreaName } from '../vision/dynamicClassifier.ts';

interface StoredUser extends UserRecord {
  passwordHash: string;
}

interface JsonDatabaseShape {
  users: StoredUser[];
  products: ProductRecord[];
  reports: InspectionReportRecord[];
  batches: InspectionBatchRecord[];
  detectedProducts: DetectedProductRecord[];
}

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'defectvision-db.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const INSPECTIONS_FILE = path.join(DATA_DIR, 'inspections.json');

export interface ConveyorInspectionEvent {
  id: string;
  bottleNumber: number;
  verdict: 'GOOD' | 'DEFECT';
  sourceMode: 'video_upload' | 'live_camera';
  timestampSec: number | null;
  displayTime: string;
  reason: string;
  details: string;
}

export interface ConveyorInspectionRun {
  id: string;
  runId: string;
  sourceMode: 'video_upload' | 'live_camera';
  videoName: string;
  totalBottles: number;
  goodProducts: number;
  defectProducts: number;
  passYieldPct: number;
  eventLog: ConveyorInspectionEvent[];
  createdAt: string;
  updatedAt: string;
}

let usingMongo = false;
let dbState: JsonDatabaseShape = {
  users: [],
  products: [],
  reports: [],
  batches: [],
  detectedProducts: [],
};

function loadUsersJsonFile(): StoredUser[] {
  if (!fs.existsSync(USERS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadJsonDb(): JsonDatabaseShape {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const standaloneUsers = loadUsersJsonFile();
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')) as JsonDatabaseShape;
      const mergedUsers = Array.isArray(parsed.users) ? [...parsed.users] : [];
      for (const u of standaloneUsers) {
        if (u?.email && !mergedUsers.some((m) => m.email.toLowerCase() === u.email.toLowerCase())) {
          mergedUsers.push(u);
        }
      }
      return {
        users: mergedUsers,
        products: Array.isArray(parsed.products) ? parsed.products : [],
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        batches: Array.isArray(parsed.batches) ? parsed.batches : [],
        detectedProducts: Array.isArray(parsed.detectedProducts) ? parsed.detectedProducts : [],
      };
    } catch {
      return { users: standaloneUsers, products: [], reports: [], batches: [], detectedProducts: [] };
    }
  }
  return { users: standaloneUsers, products: [], reports: [], batches: [], detectedProducts: [] };
}

function saveJsonDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(dbState, null, 2));
  fs.writeFileSync(USERS_FILE, JSON.stringify(dbState.users, null, 2));
}

function ensureInspectionsFile(): ConveyorInspectionRun[] {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(INSPECTIONS_FILE)) {
    fs.writeFileSync(INSPECTIONS_FILE, JSON.stringify([], null, 2));
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(INSPECTIONS_FILE, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function listConveyorInspections(): Promise<ConveyorInspectionRun[]> {
  return ensureInspectionsFile().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveConveyorInspectionRun(input: {
  runId: string;
  sourceMode: 'video_upload' | 'live_camera';
  videoName?: string;
  totalBottles: number;
  goodProducts: number;
  defectProducts: number;
  passYieldPct?: number;
  eventLog?: ConveyorInspectionEvent[];
}): Promise<ConveyorInspectionRun> {
  const runs = ensureInspectionsFile();
  const nowIso = new Date().toISOString();
  const cleanTotal = Math.max(0, Math.round(Number(input.totalBottles) || 0));
  const cleanGood = Math.max(0, Math.round(Number(input.goodProducts) || 0));
  const cleanDefect = Math.max(0, Math.round(Number(input.defectProducts) || 0));
  const computedYield =
    typeof input.passYieldPct === 'number' && Number.isFinite(input.passYieldPct)
      ? Number(input.passYieldPct.toFixed(1))
      : cleanTotal > 0
        ? Number(((cleanGood / cleanTotal) * 100).toFixed(1))
        : 100;

  const existingIdx = runs.findIndex((r) => r.runId === input.runId);
  const cleanLog = Array.isArray(input.eventLog) ? input.eventLog.slice(0, 100) : [];

  if (existingIdx >= 0) {
    const updated: ConveyorInspectionRun = {
      ...runs[existingIdx],
      sourceMode: input.sourceMode === 'live_camera' ? 'live_camera' : 'video_upload',
      videoName: String(input.videoName || runs[existingIdx].videoName || 'Conveyor Run').slice(0, 140),
      totalBottles: cleanTotal,
      goodProducts: cleanGood,
      defectProducts: cleanDefect,
      passYieldPct: computedYield,
      eventLog: cleanLog,
      updatedAt: nowIso,
    };
    runs[existingIdx] = updated;
    fs.writeFileSync(INSPECTIONS_FILE, JSON.stringify(runs.slice(0, 200), null, 2));
    return updated;
  }

  const created: ConveyorInspectionRun = {
    id: `run_${crypto.randomBytes(6).toString('hex')}`,
    runId: String(input.runId || `run_${Date.now()}`),
    sourceMode: input.sourceMode === 'live_camera' ? 'live_camera' : 'video_upload',
    videoName: String(input.videoName || 'Conveyor Run').slice(0, 140),
    totalBottles: cleanTotal,
    goodProducts: cleanGood,
    defectProducts: cleanDefect,
    passYieldPct: computedYield,
    eventLog: cleanLog,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  runs.unshift(created);
  fs.writeFileSync(INSPECTIONS_FILE, JSON.stringify(runs.slice(0, 200), null, 2));
  return created;
}

function normalizeRegions(rawRegions: any[]): DefectRegion[] {
  return (Array.isArray(rawRegions) ? rawRegions : []).map((r) => {
    const bbox = r.bbox || { x: 0, y: 0, width: 0.05, height: 0.05 };
    const classification = r.classification || 'Unclassified Visual Difference';
    const source: DefectRegion['source'] =
      r.source === 'yolo' || r.source === 'manual' || r.source === 'ai_vision'
        ? r.source
        : 'opencv_diff';
    return {
      id: r.id || `reg_${crypto.randomBytes(4).toString('hex')}`,
      source,
      bbox,
      pixelArea: Number(r.pixelArea || 0),
      areaRatio:
        typeof r.areaRatio === 'number'
          ? r.areaRatio
          : Number(((bbox.width * bbox.height) * 100).toFixed(2)),
      areaName:
        r.areaName && String(r.areaName).trim()
          ? String(r.areaName).trim()
          : deriveSpatialAreaName(bbox),
      locationDescription: r.locationDescription ? String(r.locationDescription) : '',
      defectCategory: r.defectCategory
        ? normalizeDefectCategory(r.defectCategory)
        : inferCategoryFromClassification(classification),
      classification,
      isConformityIssue: Boolean(r.isConformityIssue),
      confidence: typeof r.confidence === 'number' ? r.confidence : null,
      severity: normalizeSeverity(r.severity),
      status: r.status || 'pending',
      expectedCondition: r.expectedCondition ? String(r.expectedCondition) : '',
      actualCondition: r.actualCondition ? String(r.actualCondition) : '',
      recommendedAction: r.recommendedAction ? String(r.recommendedAction) : '',
      measurementStatus: r.measurementStatus
        ? String(r.measurementStatus)
        : 'Measurement unavailable',
      evidenceNote: r.evidenceNote || '',
      reviewerNotes: r.reviewerNotes || '',
      createdBy: r.createdBy || '',
    };
  });
}

async function seedDefaultInspector() {
  const existingUsers = await listUsersInternal();
  const leadUser = existingUsers.find((u) => u.email.toLowerCase() === 'robert.chen@defectvision.io');
  if (!leadUser) {
    const hash = await bcrypt.hash('Inspector2026!', 10);
    await createUserInternal({
      name: 'Robert Chen',
      email: 'robert.chen@defectvision.io',
      passwordHash: hash,
      role: 'lead_inspector',
      department: 'Optical & Surface QA',
      avatarUrl: '/src/assets/images/avatar_qa_engineer_1794726490951.jpg',
    });
  }
  const demoOperator = existingUsers.find((u) => u.email.toLowerCase() === 'operator@defectvision.ai');
  if (!demoOperator) {
    const demoHash = await bcrypt.hash('Defect@2026', 10);
    await createUserInternal({
      name: 'Line Operator',
      email: 'operator@defectvision.ai',
      passwordHash: demoHash,
      role: 'qa_engineer',
      department: 'Optical Conveyor QA',
      avatarUrl: '/src/assets/images/avatar_qa_engineer_1794726490951.jpg',
    });
  }
  if (!usingMongo) {
    saveJsonDb();
  }
  ensureInspectionsFile();
}

export async function initializeDatabase(): Promise<{ engine: 'mongodb' | 'json_store' }> {
  const mongoUri = process.env.MONGODB_URI;
  if (mongoUri) {
    try {
      await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 4000 });
      usingMongo = true;
    } catch {
      usingMongo = false;
      dbState = loadJsonDb();
    }
  } else {
    usingMongo = false;
    dbState = loadJsonDb();
  }

  await seedDefaultInspector();
  return { engine: usingMongo ? 'mongodb' : 'json_store' };
}

export function getDatabaseEngine(): 'mongodb' | 'json_store' {
  return usingMongo ? 'mongodb' : 'json_store';
}

function toUserRecord(doc: any): StoredUser {
  return {
    id: String(doc._id || doc.id),
    name: doc.name,
    email: doc.email,
    passwordHash: doc.passwordHash,
    role: doc.role,
    department: doc.department,
    avatarUrl: doc.avatarUrl || '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

function toProductRecord(doc: any): ProductRecord {
  return {
    id: String(doc._id || doc.id),
    sku: doc.sku,
    name: doc.name,
    category: doc.category,
    tolerancePercent: Number(doc.tolerancePercent),
    referenceImageUrl: doc.referenceImageUrl || '',
    description: doc.description || '',
    inspectionCount: Number(doc.inspectionCount || 0),
    passCount: Number(doc.passCount || 0),
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

function toReportRecord(doc: any): InspectionReportRecord {
  return {
    id: String(doc._id || doc.id),
    reportCode: doc.reportCode,
    productId: String(doc.productId || 'dynamic'),
    productSku: doc.productSku || 'DYNAMIC-UNIT',
    productName: doc.productName || 'Uploaded Product',
    productCategory: doc.productCategory || 'Uncategorized Product',
    viewAngle: doc.viewAngle || 'front',
    inspectorId: String(doc.inspectorId),
    inspectorName: doc.inspectorName,
    originalImageUrl: doc.originalImageUrl,
    actualImageUrl: doc.actualImageUrl,
    diffOverlayUrl: doc.diffOverlayUrl,
    diffImageUrl: doc.diffImageUrl || null,
    imageWidth: Number(doc.imageWidth),
    imageHeight: Number(doc.imageHeight),
    detectionEngine: doc.detectionEngine,
    modelName: doc.modelName || null,
    aiEnrichmentModel: doc.aiEnrichmentModel || null,
    alignmentApplied: Boolean(doc.alignmentApplied),
    lightingNormalized: doc.lightingNormalized !== false,
    sensitivity: Number(doc.sensitivity || 32),
    differencePercentage: Number(doc.differencePercentage),
    flaggedCount: Number(doc.flaggedCount),
    regions: normalizeRegions(doc.regions || []),
    overallVerdict: doc.overallVerdict || 'pending',
    verdictRationale: doc.verdictRationale || '',
    severityCriteria: doc.severityCriteria || undefined,
    expiryInspection: doc.expiryInspection || null,
    reviewerSummaryNotes: doc.reviewerSummaryNotes || '',
    status: doc.status || 'draft',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
  };
}

function toBatchRecord(doc: any): InspectionBatchRecord {
  const items: BatchInspectionItemRecord[] = Array.isArray(doc.items) ? doc.items : [];
  return {
    id: String(doc._id || doc.id),
    batchCode: doc.batchCode,
    productId: String(doc.productId || 'dynamic'),
    productSku: doc.productSku || 'CUSTOM-UNIT',
    productName: doc.productName || 'Batch Product',
    productCategory: doc.productCategory || 'Industrial Product',
    viewAngle: doc.viewAngle || 'front',
    inspectorId: String(doc.inspectorId || 'workspace_inspector'),
    inspectorName: doc.inspectorName || 'Robert Chen',
    referenceImageUrl: doc.referenceImageUrl || '',
    sensitivity: Number(doc.sensitivity || 32),
    severityCriteria: doc.severityCriteria || undefined,
    totalItems: Number(doc.totalItems || items.length),
    completedCount: Number(doc.completedCount ?? items.length),
    passCount: Number(doc.passCount || 0),
    manualReviewCount: Number(doc.manualReviewCount || 0),
    failCount: Number(doc.failCount || 0),
    avgDifference: Number(doc.avgDifference || 0),
    totalDefects: Number(doc.totalDefects || 0),
    status: doc.status === 'completed' ? 'completed' : 'processing',
    items,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
  };
}

async function listUsersInternal(): Promise<StoredUser[]> {
  if (usingMongo) {
    const docs = await UserModel.find().lean();
    return docs.map(toUserRecord);
  }
  return dbState.users;
}

export async function findUserByEmail(email: string): Promise<StoredUser | null> {
  const normalized = email.trim().toLowerCase();
  if (usingMongo) {
    const doc = await UserModel.findOne({ email: normalized }).lean();
    return doc ? toUserRecord(doc) : null;
  }
  return dbState.users.find((u) => u.email.toLowerCase() === normalized) || null;
}

export async function findUserById(id: string): Promise<UserRecord | null> {
  if (usingMongo) {
    const doc = await UserModel.findById(id).lean();
    if (!doc) return null;
    const { passwordHash: _, ...safe } = toUserRecord(doc);
    return safe;
  }
  const found = dbState.users.find((u) => u.id === id);
  if (!found) return null;
  const { passwordHash: _, ...safe } = found;
  return safe;
}

export async function getDefaultWorkspaceUser(): Promise<UserRecord | null> {
  const users = await listUsersInternal();
  const preferred = users.find((u) => u.email === 'robert.chen@defectvision.io') || users[0];
  if (!preferred) return null;
  const { passwordHash: _, ...safe } = preferred;
  return safe;
}

async function createUserInternal(input: {
  name: string;
  email: string;
  passwordHash: string;
  role: 'lead_inspector' | 'qa_engineer' | 'admin';
  department: string;
  avatarUrl: string;
}): Promise<StoredUser> {
  if (usingMongo) {
    const doc = await UserModel.create(input);
    return toUserRecord(doc);
  }
  const created: StoredUser = {
    id: `usr_${crypto.randomBytes(6).toString('hex')}`,
    ...input,
    email: input.email.toLowerCase(),
    createdAt: new Date().toISOString(),
  };
  dbState.users.push(created);
  saveJsonDb();
  return created;
}

export async function registerUser(input: {
  name: string;
  email: string;
  passwordHash: string;
  department?: string;
}): Promise<UserRecord> {
  const created = await createUserInternal({
    name: input.name,
    email: input.email,
    passwordHash: input.passwordHash,
    role: 'qa_engineer',
    department: input.department || 'Quality Assurance',
    avatarUrl: '/src/assets/images/avatar_qa_engineer_1794726490951.jpg',
  });
  const { passwordHash: _, ...safe } = created;
  return safe;
}

export async function listProducts(): Promise<ProductRecord[]> {
  if (usingMongo) {
    const docs = await ProductModel.find().sort({ createdAt: -1 }).lean();
    return docs.map(toProductRecord);
  }
  return [...dbState.products].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getProductById(id: string): Promise<ProductRecord | null> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await ProductModel.findById(id).lean();
    return doc ? toProductRecord(doc) : null;
  }
  return dbState.products.find((p) => p.id === id) || null;
}

export async function createProduct(input: {
  sku: string;
  name: string;
  category: string;
  tolerancePercent: number;
  referenceImageUrl: string;
  description?: string;
}): Promise<ProductRecord> {
  if (usingMongo) {
    const doc = await ProductModel.create(input);
    return toProductRecord(doc);
  }
  const created: ProductRecord = {
    id: `prd_${crypto.randomBytes(6).toString('hex')}`,
    sku: input.sku,
    name: input.name,
    category: input.category,
    tolerancePercent: input.tolerancePercent,
    referenceImageUrl: input.referenceImageUrl,
    description: input.description || '',
    inspectionCount: 0,
    passCount: 0,
    createdAt: new Date().toISOString(),
  };
  dbState.products.unshift(created);
  saveJsonDb();
  return created;
}

export async function deleteProduct(id: string): Promise<boolean> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    const res = await ProductModel.findByIdAndDelete(id);
    return Boolean(res);
  }
  const before = dbState.products.length;
  dbState.products = dbState.products.filter((p) => p.id !== id);
  if (dbState.products.length !== before) {
    saveJsonDb();
    return true;
  }
  return false;
}

export async function listReports(): Promise<InspectionReportRecord[]> {
  if (usingMongo) {
    const docs = await InspectionReportModel.find().sort({ createdAt: -1 }).lean();
    return docs.map(toReportRecord);
  }
  return [...dbState.reports]
    .map(toReportRecord)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getReportById(id: string): Promise<InspectionReportRecord | null> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await InspectionReportModel.findById(id).lean();
    return doc ? toReportRecord(doc) : null;
  }
  const found = dbState.reports.find((r) => r.id === id);
  return found ? toReportRecord(found) : null;
}

export async function createReport(
  input: Omit<InspectionReportRecord, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<InspectionReportRecord> {
  const normalizedInput = {
    ...input,
    regions: normalizeRegions(input.regions),
  };

  if (usingMongo) {
    const doc = await InspectionReportModel.create(normalizedInput);
    if (mongoose.Types.ObjectId.isValid(input.productId)) {
      await ProductModel.findByIdAndUpdate(input.productId, {
        $inc: {
          inspectionCount: 1,
          passCount: input.overallVerdict === 'pass' ? 1 : 0,
        },
      });
    }
    return toReportRecord(doc);
  }

  const now = new Date().toISOString();
  const created: InspectionReportRecord = {
    id: `rep_${crypto.randomBytes(6).toString('hex')}`,
    ...normalizedInput,
    createdAt: now,
    updatedAt: now,
  };
  dbState.reports.unshift(created);

  const product = dbState.products.find((p) => p.id === input.productId);
  if (product) {
    product.inspectionCount += 1;
    if (input.overallVerdict === 'pass') product.passCount += 1;
  }

  saveJsonDb();
  return created;
}

export async function updateReport(
  id: string,
  patch: Partial<
    Pick<
      InspectionReportRecord,
      | 'productName'
      | 'productSku'
      | 'productCategory'
      | 'viewAngle'
      | 'regions'
      | 'overallVerdict'
      | 'verdictRationale'
      | 'expiryInspection'
      | 'reviewerSummaryNotes'
      | 'status'
      | 'flaggedCount'
    >
  >,
): Promise<InspectionReportRecord | null> {
  const normalizedPatch = {
    ...patch,
    ...(Array.isArray(patch.regions) ? { regions: normalizeRegions(patch.regions) } : {}),
  };

  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await InspectionReportModel.findByIdAndUpdate(
      id,
      { $set: normalizedPatch },
      { new: true },
    ).lean();
    return doc ? toReportRecord(doc) : null;
  }

  const idx = dbState.reports.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  dbState.reports[idx] = {
    ...dbState.reports[idx],
    ...normalizedPatch,
    updatedAt: new Date().toISOString(),
  };
  saveJsonDb();
  return toReportRecord(dbState.reports[idx]);
}

export async function deleteReport(id: string): Promise<boolean> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    const res = await InspectionReportModel.findByIdAndDelete(id);
    return Boolean(res);
  }
  const before = dbState.reports.length;
  dbState.reports = dbState.reports.filter((r) => r.id !== id);
  if (dbState.reports.length !== before) {
    saveJsonDb();
    return true;
  }
  return false;
}

function summarizeBatchStats(
  items: BatchInspectionItemRecord[],
  totalItems: number,
): Pick<
  InspectionBatchRecord,
  | 'completedCount'
  | 'passCount'
  | 'manualReviewCount'
  | 'failCount'
  | 'avgDifference'
  | 'totalDefects'
  | 'status'
> {
  const completedCount = items.length;
  const passCount = items.filter((i) => i.overallVerdict === 'pass').length;
  const failCount = items.filter((i) => i.overallVerdict === 'fail').length;
  const manualReviewCount = items.filter(
    (i) => i.overallVerdict === 'manual_review' || i.overallVerdict === 'conditional',
  ).length;
  const avgDifference =
    completedCount > 0
      ? Number(
          (
            items.reduce((acc, i) => acc + Number(i.differencePercentage || 0), 0) /
            completedCount
          ).toFixed(2),
        )
      : 0;
  const totalDefects = items.reduce((acc, i) => acc + Number(i.flaggedCount || 0), 0);
  const status: 'processing' | 'completed' =
    totalItems > 0 && completedCount >= totalItems ? 'completed' : 'processing';

  return {
    completedCount,
    passCount,
    manualReviewCount,
    failCount,
    avgDifference,
    totalDefects,
    status,
  };
}

export async function listBatches(): Promise<InspectionBatchRecord[]> {
  if (usingMongo) {
    const docs = await InspectionBatchModel.find().sort({ createdAt: -1 }).lean();
    return docs.map(toBatchRecord);
  }
  return [...(dbState.batches || [])]
    .map(toBatchRecord)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getBatchById(id: string): Promise<InspectionBatchRecord | null> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await InspectionBatchModel.findById(id).lean();
    return doc ? toBatchRecord(doc) : null;
  }
  const found = (dbState.batches || []).find((b) => b.id === id);
  return found ? toBatchRecord(found) : null;
}

export async function createBatch(
  input: Omit<
    InspectionBatchRecord,
    | 'id'
    | 'completedCount'
    | 'passCount'
    | 'manualReviewCount'
    | 'failCount'
    | 'avgDifference'
    | 'totalDefects'
    | 'status'
    | 'items'
    | 'createdAt'
    | 'updatedAt'
  >,
): Promise<InspectionBatchRecord> {
  const initial = {
    ...input,
    completedCount: 0,
    passCount: 0,
    manualReviewCount: 0,
    failCount: 0,
    avgDifference: 0,
    totalDefects: 0,
    status: 'processing' as const,
    items: [] as BatchInspectionItemRecord[],
  };

  if (usingMongo) {
    const doc = await InspectionBatchModel.create(initial);
    return toBatchRecord(doc);
  }

  const now = new Date().toISOString();
  const created: InspectionBatchRecord = {
    id: `bat_${crypto.randomBytes(6).toString('hex')}`,
    ...initial,
    createdAt: now,
    updatedAt: now,
  };
  if (!Array.isArray(dbState.batches)) dbState.batches = [];
  dbState.batches.unshift(created);
  saveJsonDb();
  return created;
}

export async function appendBatchItem(
  batchId: string,
  item: BatchInspectionItemRecord,
  overrideTotalItems?: number,
): Promise<InspectionBatchRecord | null> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(batchId)) return null;
    const existing = await InspectionBatchModel.findById(batchId).lean();
    if (!existing) return null;
    const nextItems = [...(Array.isArray((existing as any).items) ? (existing as any).items : []), item];
    const totalItems = overrideTotalItems ?? Math.max(Number((existing as any).totalItems || 0), nextItems.length);
    const stats = summarizeBatchStats(nextItems, totalItems);
    const updated = await InspectionBatchModel.findByIdAndUpdate(
      batchId,
      {
        $set: {
          items: nextItems,
          totalItems,
          ...stats,
        },
      },
      { new: true },
    ).lean();
    return updated ? toBatchRecord(updated) : null;
  }

  if (!Array.isArray(dbState.batches)) dbState.batches = [];
  const idx = dbState.batches.findIndex((b) => b.id === batchId);
  if (idx === -1) return null;

  const current = dbState.batches[idx];
  const nextItems = [...current.items, item];
  const totalItems = overrideTotalItems ?? Math.max(current.totalItems, nextItems.length);
  const stats = summarizeBatchStats(nextItems, totalItems);
  dbState.batches[idx] = {
    ...current,
    items: nextItems,
    totalItems,
    ...stats,
    updatedAt: new Date().toISOString(),
  };
  saveJsonDb();
  return toBatchRecord(dbState.batches[idx]);
}

export async function finalizeBatch(batchId: string): Promise<InspectionBatchRecord | null> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(batchId)) return null;
    const existing = await InspectionBatchModel.findById(batchId).lean();
    if (!existing) return null;
    const items: BatchInspectionItemRecord[] = Array.isArray((existing as any).items)
      ? (existing as any).items
      : [];
    const stats = summarizeBatchStats(items, items.length);
    const updated = await InspectionBatchModel.findByIdAndUpdate(
      batchId,
      { $set: { totalItems: items.length, ...stats, status: 'completed' } },
      { new: true },
    ).lean();
    return updated ? toBatchRecord(updated) : null;
  }
  const idx = (dbState.batches || []).findIndex((b) => b.id === batchId);
  if (idx === -1) return null;
  const current = dbState.batches[idx];
  const stats = summarizeBatchStats(current.items, current.items.length);
  dbState.batches[idx] = {
    ...current,
    totalItems: current.items.length,
    ...stats,
    status: 'completed',
    updatedAt: new Date().toISOString(),
  };
  saveJsonDb();
  return toBatchRecord(dbState.batches[idx]);
}

export async function deleteBatch(id: string): Promise<boolean> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    const res = await InspectionBatchModel.findByIdAndDelete(id);
    return Boolean(res);
  }
  const before = (dbState.batches || []).length;
  dbState.batches = (dbState.batches || []).filter((b) => b.id !== id);
  if (dbState.batches.length !== before) {
    saveJsonDb();
    return true;
  }
  return false;
}

function toDetectedProductRecord(doc: any): DetectedProductRecord {
  return {
    id: String(doc._id || doc.id),
    sku: String(doc.sku || 'CUSTOM-UNIT'),
    name: String(doc.name || 'Inspected Product'),
    category: String(doc.category || 'Industrial Product'),
    lastSource: (doc.lastSource || 'image_single') as InspectionSourceType,
    sourcesUsed: Array.isArray(doc.sourcesUsed)
      ? (doc.sourcesUsed as InspectionSourceType[])
      : [(doc.lastSource || 'image_single') as InspectionSourceType],
    lastVerdict: (doc.lastVerdict || 'pending') as OverallVerdict,
    lastDefectCount: Number(doc.lastDefectCount || 0),
    lastTopDefect: String(doc.lastTopDefect || 'No defects detected'),
    lastExpiryStatus: (doc.lastExpiryStatus || null) as ExpiryStatus | null,
    lastExpiryText: doc.lastExpiryText ? String(doc.lastExpiryText) : null,
    lastImageUrl: String(doc.lastImageUrl || ''),
    inspectionCount: Number(doc.inspectionCount || 1),
    passCount: Number(doc.passCount || 0),
    failCount: Number(doc.failCount || 0),
    manualReviewCount: Number(doc.manualReviewCount || 0),
    lastReportId: doc.lastReportId ? String(doc.lastReportId) : null,
    lastInspectedAt: String(doc.lastInspectedAt || doc.updatedAt || new Date().toISOString()),
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

function normalizeDetectedProductKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
}

export async function listDetectedProducts(): Promise<DetectedProductRecord[]> {
  if (usingMongo) {
    const docs = await DetectedProductModel.find().sort({ lastInspectedAt: -1 }).lean();
    return docs.map(toDetectedProductRecord);
  }
  return [...(dbState.detectedProducts || [])]
    .map(toDetectedProductRecord)
    .sort((a, b) => b.lastInspectedAt.localeCompare(a.lastInspectedAt));
}

export async function upsertDetectedProduct(input: {
  name: string;
  sku?: string;
  category?: string;
  source: InspectionSourceType;
  verdict: OverallVerdict;
  defectCount: number;
  topDefect?: string;
  expiryStatus?: ExpiryStatus | null;
  expiryText?: string | null;
  imageUrl: string;
  dedupeImageUrl?: string;
  reportId?: string | null;
}): Promise<DetectedProductRecord | null> {
  const cleanName = String(input.name || '').trim();
  if (!cleanName || /^(none|n\/a|unknown|null)$/i.test(cleanName)) {
    return null;
  }

  const normalizedKey = normalizeDetectedProductKey(cleanName);
  const cleanSku = String(input.sku || 'CUSTOM-UNIT').trim().toUpperCase().slice(0, 60) || 'CUSTOM-UNIT';
  const cleanCategory = String(input.category || 'Industrial Product').trim().slice(0, 80) || 'Industrial Product';
  const nowIso = new Date().toISOString();
  const isPass = input.verdict === 'pass';
  const isFail = input.verdict === 'fail';
  const isReview = input.verdict === 'manual_review' || input.verdict === 'conditional';
  const topDefect =
    String(input.topDefect || '').trim().slice(0, 180) ||
    (isPass ? 'No defects detected' : 'Visual deviation detected');

  if (usingMongo) {
    const existing = await DetectedProductModel.findOne({ normalizedKey }).lean();
    if (!existing) {
      const created = await DetectedProductModel.create({
        normalizedKey,
        sku: cleanSku,
        name: cleanName.slice(0, 120),
        category: cleanCategory,
        lastSource: input.source,
        sourcesUsed: [input.source],
        lastVerdict: input.verdict,
        lastDefectCount: Math.max(0, Math.round(input.defectCount)),
        lastTopDefect: topDefect,
        lastExpiryStatus: input.expiryStatus ?? null,
        lastExpiryText: input.expiryText ? String(input.expiryText).slice(0, 80) : null,
        lastImageUrl: String(input.imageUrl || ''),
        inspectionCount: 1,
        passCount: isPass ? 1 : 0,
        failCount: isFail ? 1 : 0,
        manualReviewCount: isReview ? 1 : 0,
        lastReportId: input.reportId ?? null,
        lastInspectedAt: nowIso,
      });
      return toDetectedProductRecord(created);
    }

    const sameImage =
      Boolean(input.dedupeImageUrl && existing.lastImageUrl === input.dedupeImageUrl) ||
      Boolean(input.imageUrl && existing.lastImageUrl === input.imageUrl && existing.lastSource === input.source);
    const sourcesSet = new Set<string>(Array.isArray(existing.sourcesUsed) ? existing.sourcesUsed : []);
    sourcesSet.add(input.source);

    const updated = await DetectedProductModel.findByIdAndUpdate(
      existing._id,
      {
        $set: {
          sku: cleanSku !== 'CUSTOM-UNIT' ? cleanSku : existing.sku,
          name: cleanName.slice(0, 120),
          category: cleanCategory,
          lastSource: input.source,
          sourcesUsed: Array.from(sourcesSet),
          lastVerdict: input.verdict,
          lastDefectCount: Math.max(0, Math.round(input.defectCount)),
          lastTopDefect: topDefect,
          lastExpiryStatus: input.expiryStatus ?? existing.lastExpiryStatus ?? null,
          lastExpiryText: input.expiryText
            ? String(input.expiryText).slice(0, 80)
            : existing.lastExpiryText ?? null,
          lastImageUrl: String(input.imageUrl || existing.lastImageUrl || ''),
          lastReportId: input.reportId ?? existing.lastReportId ?? null,
          lastInspectedAt: nowIso,
        },
        ...(sameImage
          ? {}
          : {
              $inc: {
                inspectionCount: 1,
                passCount: isPass ? 1 : 0,
                failCount: isFail ? 1 : 0,
                manualReviewCount: isReview ? 1 : 0,
              },
            }),
      },
      { new: true },
    ).lean();
    return updated ? toDetectedProductRecord(updated) : null;
  }

  if (!Array.isArray(dbState.detectedProducts)) dbState.detectedProducts = [];
  const idx = dbState.detectedProducts.findIndex(
    (p) => normalizeDetectedProductKey(p.name) === normalizedKey,
  );

  if (idx === -1) {
    const created: DetectedProductRecord = {
      id: `dp_${crypto.randomBytes(6).toString('hex')}`,
      sku: cleanSku,
      name: cleanName.slice(0, 120),
      category: cleanCategory,
      lastSource: input.source,
      sourcesUsed: [input.source],
      lastVerdict: input.verdict,
      lastDefectCount: Math.max(0, Math.round(input.defectCount)),
      lastTopDefect: topDefect,
      lastExpiryStatus: input.expiryStatus ?? null,
      lastExpiryText: input.expiryText ? String(input.expiryText).slice(0, 80) : null,
      lastImageUrl: String(input.imageUrl || ''),
      inspectionCount: 1,
      passCount: isPass ? 1 : 0,
      failCount: isFail ? 1 : 0,
      manualReviewCount: isReview ? 1 : 0,
      lastReportId: input.reportId ?? null,
      lastInspectedAt: nowIso,
      createdAt: nowIso,
    };
    dbState.detectedProducts.unshift(created);
    saveJsonDb();
    return created;
  }

  const current = dbState.detectedProducts[idx];
  const sameImage =
    Boolean(input.dedupeImageUrl && current.lastImageUrl === input.dedupeImageUrl) ||
    Boolean(input.imageUrl && current.lastImageUrl === input.imageUrl && current.lastSource === input.source);
  const sourcesSet = new Set<InspectionSourceType>(current.sourcesUsed || []);
  sourcesSet.add(input.source);

  const next: DetectedProductRecord = {
    ...current,
    sku: cleanSku !== 'CUSTOM-UNIT' ? cleanSku : current.sku,
    name: cleanName.slice(0, 120),
    category: cleanCategory,
    lastSource: input.source,
    sourcesUsed: Array.from(sourcesSet),
    lastVerdict: input.verdict,
    lastDefectCount: Math.max(0, Math.round(input.defectCount)),
    lastTopDefect: topDefect,
    lastExpiryStatus: input.expiryStatus ?? current.lastExpiryStatus ?? null,
    lastExpiryText: input.expiryText
      ? String(input.expiryText).slice(0, 80)
      : current.lastExpiryText ?? null,
    lastImageUrl: String(input.imageUrl || current.lastImageUrl || ''),
    inspectionCount: sameImage ? current.inspectionCount : current.inspectionCount + 1,
    passCount: sameImage ? current.passCount : current.passCount + (isPass ? 1 : 0),
    failCount: sameImage ? current.failCount : current.failCount + (isFail ? 1 : 0),
    manualReviewCount: sameImage
      ? current.manualReviewCount
      : current.manualReviewCount + (isReview ? 1 : 0),
    lastReportId: input.reportId ?? current.lastReportId ?? null,
    lastInspectedAt: nowIso,
  };
  dbState.detectedProducts[idx] = next;
  saveJsonDb();
  return next;
}

export async function deleteDetectedProduct(id: string): Promise<boolean> {
  if (usingMongo) {
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    const res = await DetectedProductModel.findByIdAndDelete(id);
    return Boolean(res);
  }
  const before = (dbState.detectedProducts || []).length;
  dbState.detectedProducts = (dbState.detectedProducts || []).filter((p) => p.id !== id);
  if (dbState.detectedProducts.length !== before) {
    saveJsonDb();
    return true;
  }
  return false;
}

