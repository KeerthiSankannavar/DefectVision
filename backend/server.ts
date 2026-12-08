import dotenv from 'dotenv';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  appendBatchItem,
  createBatch,
  createReport,
  deleteBatch,
  deleteDetectedProduct,
  deleteReport,
  finalizeBatch,
  findUserByEmail,
  getBatchById,
  getDatabaseEngine,
  getProductById,
  getReportById,
  initializeDatabase,
  listBatches,
  listConveyorInspections,
  listDetectedProducts,
  listReports,
  registerUser,
  saveConveyorInspectionRun,
  updateReport,
  upsertDetectedProduct,
} from './server/db/store.ts';
import {
  optionalAuth,
  requireAuth,
  signLocalAuthToken,
  type AuthenticatedRequest,
} from './server/middleware/auth.ts';
import { buildIndustryReportCsv, formatCsvFilename } from './server/utils/csvExport.ts';
import { generateHtmlReportDossier } from './server/utils/reportExport.ts';
import { generateServerInspectionPdf } from './server/utils/pdfServerGenerator.ts';
import {
  getVisionCapabilities,
  runVisionAnalysis,
} from './server/vision/visionPipeline.ts';
import { runSingleFrameInspection } from './server/vision/frameInspector.ts';
import { buildInspectionProfile } from './server/vision/inspectionProfile.ts';
import { evaluateDimensions, type DimensionInput } from './server/vision/dimensions.ts';

const BACKEND_DIR = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(BACKEND_DIR, '..', 'frontend');

dotenv.config({ path: path.join(BACKEND_DIR, '.env') });
dotenv.config({ path: path.resolve(BACKEND_DIR, '..', '.env') });

const PORT = Number(process.env.PORT || 5000);
const ROOT_DIR = BACKEND_DIR;
const UPLOADS_DIR = path.join(BACKEND_DIR, 'uploads');
const INSPECTIONS_UPLOAD_DIR = path.join(UPLOADS_DIR, 'inspections');
const FRAMES_UPLOAD_DIR = path.join(UPLOADS_DIR, 'frames');

for (const dir of [UPLOADS_DIR, INSPECTIONS_UPLOAD_DIR, FRAMES_UPLOAD_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

function createUploadMiddleware(targetDir: string) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, targetDir),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
        const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
        cb(null, `${Date.now()}_${crypto.randomBytes(5).toString('hex')}${safeExt}`);
      },
    }),
    limits: { fileSize: MAX_FILE_SIZE_BYTES },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
        cb(new Error('Unsupported file format. Allowed: JPG, JPEG, PNG, WEBP.'));
        return;
      }
      cb(null, true);
    },
  });
}

const inspectionUpload = createUploadMiddleware(INSPECTIONS_UPLOAD_DIR);
const frameUpload = createUploadMiddleware(FRAMES_UPLOAD_DIR);

function resolveSafeLocalImagePath(urlOrPath: string): string | null {
  if (!urlOrPath) return null;
  const clean = urlOrPath.split('?')[0].replace(/^\/+/, '');
  const allowedRoots = [
    { root: path.resolve(UPLOADS_DIR), candidate: path.resolve(BACKEND_DIR, clean) },
    { root: path.resolve(FRONTEND_DIR, 'src', 'assets'), candidate: path.resolve(FRONTEND_DIR, clean) },
  ];
  for (const entry of allowedRoots) {
    if (entry.candidate.startsWith(entry.root + path.sep) && fs.existsSync(entry.candidate)) {
      return entry.candidate;
    }
  }
  return null;
}

async function startServer() {
  const dbInfo = await initializeDatabase();
  const app = express();

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use('/uploads', express.static(UPLOADS_DIR));
  app.use('/src/assets', express.static(path.join(FRONTEND_DIR, 'src', 'assets')));

  // Health & Capabilities
  app.get('/api/health', async (_req, res) => {
    const capabilities = await getVisionCapabilities();
    res.json({
      status: 'ok',
      databaseEngine: dbInfo.engine,
      vision: capabilities,
    });
  });

  app.get('/api/vision/capabilities', async (_req, res) => {
    const capabilities = await getVisionCapabilities();
    res.json({
      ...capabilities,
      databaseEngine: getDatabaseEngine(),
    });
  });

  // Authentication Routes
  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const user = await findUserByEmail(String(email));
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const matches = await bcrypt.compare(String(password), user.passwordHash);
    if (!matches) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = signLocalAuthToken(user.id);
    const { passwordHash: _, ...safeUser } = user;
    res.json({ token, user: safeUser });
  });

  app.post('/api/auth/register', async (req, res) => {
    const { name, email, password, department } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const rawPassword = String(password);
    if (!normalizedEmail.includes('@') || rawPassword.length < 6) {
      res.status(400).json({ error: 'Enter a valid email and a password with at least 6 characters.' });
      return;
    }
    const existing = await findUserByEmail(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const displayName =
      typeof name === 'string' && name.trim()
        ? name.trim()
        : normalizedEmail.split('@')[0] || 'Inspector';
    const passwordHash = await bcrypt.hash(rawPassword, 10);
    const user = await registerUser({
      name: displayName,
      email: normalizedEmail,
      passwordHash,
      department: department ? String(department).trim() : undefined,
    });
    const token = signLocalAuthToken(user.id);
    res.status(201).json({ token, user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Portable Conveyor / Defect Hunter Inspection Runs (/data/inspections.json)
  app.get('/api/inspections', optionalAuth, async (_req, res) => {
    const inspections = await listConveyorInspections();
    const totalBottles = inspections.reduce((sum, r) => sum + r.totalBottles, 0);
    const goodProducts = inspections.reduce((sum, r) => sum + r.goodProducts, 0);
    const defectProducts = inspections.reduce((sum, r) => sum + r.defectProducts, 0);
    const passYieldPct =
      totalBottles > 0 ? Number(((goodProducts / totalBottles) * 100).toFixed(1)) : 100;
    res.json({
      inspections,
      summary: {
        totalRuns: inspections.length,
        totalBottles,
        goodProducts,
        defectProducts,
        passYieldPct,
      },
    });
  });

  app.post('/api/inspections', optionalAuth, async (req, res) => {
    try {
      const body = req.body || {};
      const runId = String(body.runId || '').trim();
      if (!runId) {
        res.status(400).json({ error: 'runId is required.' });
        return;
      }
      const saved = await saveConveyorInspectionRun({
        runId,
        sourceMode: body.sourceMode === 'live_camera' ? 'live_camera' : 'video_upload',
        videoName: typeof body.videoName === 'string' ? body.videoName : undefined,
        totalBottles: Number(body.totalBottles || 0),
        goodProducts: Number(body.goodProducts || 0),
        defectProducts: Number(body.defectProducts || 0),
        passYieldPct:
          typeof body.passYieldPct === 'number' ? body.passYieldPct : undefined,
        eventLog: Array.isArray(body.eventLog) ? body.eventLog : [],
      });
      res.status(201).json({ inspection: saved });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to persist inspection run.' });
    }
  });

  // Dashboard Summary
  app.get('/api/dashboard/summary', optionalAuth, async (_req, res) => {
    const [reports, batches, detectedProducts, vision] = await Promise.all([
      listReports(),
      listBatches(),
      listDetectedProducts(),
      getVisionCapabilities(),
    ]);

    const totalInspections = reports.length;
    const passCount = reports.filter((r) => r.overallVerdict === 'pass').length;
    const failCount = reports.filter((r) => r.overallVerdict === 'fail').length;
    const manualReviewCount = reports.filter(
      (r) => r.overallVerdict === 'manual_review' || r.overallVerdict === 'conditional',
    ).length;
    const pendingCount = reports.filter((r) => r.overallVerdict === 'pending').length;

    const evaluatedTotal = passCount + failCount + manualReviewCount;
    const statusPercentages = {
      pass: evaluatedTotal > 0 ? Number(((passCount / evaluatedTotal) * 100).toFixed(1)) : 0,
      manualReview:
        evaluatedTotal > 0 ? Number(((manualReviewCount / evaluatedTotal) * 100).toFixed(1)) : 0,
      fail: evaluatedTotal > 0 ? Number(((failCount / evaluatedTotal) * 100).toFixed(1)) : 0,
    };

    const severityBreakdown = { low: 0, moderate: 0, high: 0, critical: 0 };
    const categoryCounts = new Map<string, number>();

    for (const report of reports) {
      for (const reg of report.regions || []) {
        if (reg.status === 'rejected') continue;
        if (reg.severity === 'low') severityBreakdown.low += 1;
        else if (reg.severity === 'moderate') severityBreakdown.moderate += 1;
        else if (reg.severity === 'high') severityBreakdown.high += 1;
        else if (reg.severity === 'critical') severityBreakdown.critical += 1;

        const cat = reg.defectCategory || 'Unclassified';
        categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
      }
    }

    const categoryBreakdown = [
      'Dimensional & Geometric',
      'Surface',
      'Assembly & Component',
      'Identification & Specification',
      'Unclassified',
    ]
      .map((category) => ({
        category,
        count: categoryCounts.get(category) || 0,
      }))
      .filter((item) => item.count > 0 || item.category !== 'Unclassified');

    const avgDifference =
      totalInspections > 0
        ? Number(
            (
              reports.reduce((acc, r) => acc + r.differencePercentage, 0) / totalInspections
            ).toFixed(2),
          )
        : 0;
    const totalConfirmedDefects = reports.reduce(
      (acc, r) =>
        acc + r.regions.filter((reg) => reg.status === 'confirmed' || reg.status === 'manual').length,
      0,
    );

    const totalBatchUnits = batches.reduce((acc, b) => acc + Number(b.completedCount || 0), 0);

    res.json({
      totalProducts: detectedProducts.length,
      totalInspections,
      passCount,
      failCount,
      conditionalCount: manualReviewCount,
      manualReviewCount,
      pendingCount,
      statusPercentages,
      severityBreakdown,
      categoryBreakdown,
      avgDifference,
      totalConfirmedDefects,
      totalBatches: batches.length,
      totalBatchUnits,
      recentBatches: batches.slice(0, 6),
      recentReports: reports.slice(0, 8),
      detectedProducts: detectedProducts.slice(0, 24),
      vision,
      databaseEngine: getDatabaseEngine(),
    });
  });

  app.get('/api/products/detected', optionalAuth, async (_req, res) => {
    const products = await listDetectedProducts();
    res.json({ products });
  });

  app.delete('/api/products/detected/:id', requireAuth, async (req, res) => {
    const deleted = await deleteDetectedProduct(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Detected product entry not found.' });
      return;
    }
    res.json({ success: true });
  });

  // Module 1: Upload Pair
  app.post('/api/inspections/upload', requireAuth, (req, res) => {
    inspectionUpload.fields([
      { name: 'originalImage', maxCount: 1 },
      { name: 'actualImage', maxCount: 1 },
    ])(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message });
        return;
      }
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const origFile = files?.originalImage?.[0];
      const actFile = files?.actualImage?.[0];

      if (!origFile && !actFile) {
        res.status(400).json({ error: 'At least one image file must be provided.' });
        return;
      }

      res.json({
        originalImageUrl: origFile ? `/uploads/inspections/${origFile.filename}` : null,
        actualImageUrl: actFile ? `/uploads/inspections/${actFile.filename}` : null,
        originalMeta: origFile
          ? { name: origFile.originalname, size: origFile.size, mimetype: origFile.mimetype }
          : null,
        actualMeta: actFile
          ? { name: actFile.originalname, size: actFile.size, mimetype: actFile.mimetype }
          : null,
      });
    });
  });

  // Module 3: AI Defect Detection & OpenCV Difference Analysis
  app.post('/api/inspections/analyze', requireAuth, (req, res) => {
    inspectionUpload.fields([
      { name: 'originalImage', maxCount: 1 },
      { name: 'actualImage', maxCount: 1 },
    ])(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message });
        return;
      }

      try {
        const files = req.files as Record<string, Express.Multer.File[]> | undefined;
        const origFile = files?.originalImage?.[0];
        const actFile = files?.actualImage?.[0];

        const bodyOrigUrl = req.body?.originalImageUrl as string | undefined;
        const bodyActUrl = req.body?.actualImageUrl as string | undefined;
        const sensitivity = Number(req.body?.sensitivity || 32);
        const viewAngle = String(req.body?.viewAngle || 'front').toLowerCase() as
          | 'front'
          | 'back'
          | 'left'
          | 'right'
          | 'top'
          | 'bottom';
        const hintProductName = req.body?.hintProductName ? String(req.body.hintProductName) : undefined;
        const hintProductModel = req.body?.hintProductModel ? String(req.body.hintProductModel) : undefined;
        const hintProductCategory = req.body?.hintProductCategory
          ? String(req.body.hintProductCategory)
          : undefined;
        let severityCriteria: Record<string, any> | undefined;
        if (req.body?.severityCriteria) {
          try {
            severityCriteria =
              typeof req.body.severityCriteria === 'string'
                ? JSON.parse(req.body.severityCriteria)
                : req.body.severityCriteria;
          } catch {
            severityCriteria = undefined;
          }
        }

        const originalImageUrl = origFile
          ? `/uploads/inspections/${origFile.filename}`
          : bodyOrigUrl || '';
        const actualImageUrl = actFile
          ? `/uploads/inspections/${actFile.filename}`
          : bodyActUrl || '';

        const refDiskPath = origFile
          ? origFile.path
          : resolveSafeLocalImagePath(originalImageUrl);
        const actDiskPath = actFile
          ? actFile.path
          : resolveSafeLocalImagePath(actualImageUrl);

        if (!refDiskPath || !actDiskPath) {
          res.status(400).json({
            error: 'Both reference and actual product images are required for analysis.',
          });
          return;
        }

        const analysis = await runVisionAnalysis(refDiskPath, actDiskPath, {
          sensitivity,
          severityCriteria,
          viewAngle,
          hintProductName,
          hintProductModel,
          hintProductCategory,
        });

        const storedProduct = await upsertDetectedProduct({
          name:
            analysis.detectedProductName ||
            hintProductName ||
            'Inspected Product',
          sku: analysis.detectedProductModel || hintProductModel || 'CUSTOM-UNIT',
          category:
            analysis.detectedProductCategory ||
            hintProductCategory ||
            'Industrial Product',
          source: 'image_single',
          verdict: analysis.recommendedVerdict,
          defectCount: analysis.regions.length,
          topDefect:
            analysis.regions[0]?.classification ||
            (analysis.recommendedVerdict === 'pass'
              ? 'No defects detected'
              : 'Visual deviation detected'),
          expiryStatus: analysis.expiryInspection?.status || null,
          expiryText:
            analysis.expiryInspection?.parsedExpiryIsoDate ||
            analysis.expiryInspection?.detectedExpiryText ||
            null,
          imageUrl: actualImageUrl,
        });

        res.json({
          originalImageUrl,
          actualImageUrl,
          ...analysis,
          storedProduct,
        });
      } catch (analysisErr: any) {
        res.status(500).json({
          error: analysisErr?.message || 'Vision analysis pipeline failed.',
        });
      }
    });
  });

  // Defect Hunter Stage 1: Single Camera / Video Frame Inspection Endpoint
  app.post('/api/defect-hunter/analyze-frame', optionalAuth, (req, res) => {
    frameUpload.single('frameImage')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message });
        return;
      }
      try {
        if (!req.file) {
          res.status(400).json({ error: 'A captured camera or video frame image is required.' });
          return;
        }
        const body = req.body || {};
        const sourceMode =
          body.sourceMode === 'live_camera' ? 'live_camera' : 'video_upload';
        const tsRaw = Number(body.timestampSec);
        const timestampSec = Number.isFinite(tsRaw) && tsRaw >= 0 ? Number(tsRaw.toFixed(2)) : null;

        let sensorConfig: Record<string, any> = {};
        if (body.sensorConfig) {
          try {
            sensorConfig =
              typeof body.sensorConfig === 'string'
                ? JSON.parse(body.sensorConfig)
                : body.sensorConfig;
          } catch {
            sensorConfig = {};
          }
        }

        const frameUrl = `/uploads/frames/${req.file.filename}`;
        const result = await runSingleFrameInspection({
          framePath: req.file.path,
          frameUrl,
          sourceMode,
          timestampSec,
          sensorConfig,
        });

        const storedProduct = result.productDetected
          ? await upsertDetectedProduct({
              name:
                result.detectedProductName ||
                `${String(sensorConfig.productLineCategory || 'Inspected')} Unit`,
              sku: 'STAGE1-FRAME',
              category:
                result.detectedProductCategory ||
                String(sensorConfig.productLineCategory || 'Food & Beverage'),
              source: sourceMode === 'live_camera' ? 'live_camera' : 'video_upload',
              verdict: result.verdict === 'PASS' ? 'pass' : 'fail',
              defectCount: result.defects.length,
              topDefect:
                result.defects[0]?.classification ||
                (result.verdict === 'PASS' ? 'No defects detected' : result.verdictReason),
              expiryStatus: result.expiryInspection?.status || null,
              expiryText:
                result.expiryInspection?.parsedExpiryIsoDate ||
                result.expiryInspection?.detectedExpiryText ||
                null,
              imageUrl: result.frameUrl,
            })
          : null;

        res.json({ result, storedProduct });
      } catch (frameErr: any) {
        const msg = frameErr?.message || 'Frame inspection failed.';
        const status = /unavailable|GEMINI_API_KEY/i.test(msg) ? 503 : 500;
        res.status(status).json({ error: msg });
      }
    });
  });

  // Module 4: Batch Inspection Processing Endpoints
  app.get('/api/inspections/batches', async (_req, res) => {
    const batches = await listBatches();
    res.json({ batches });
  });

  app.get('/api/inspections/batches/:id', async (req, res) => {
    const batch = await getBatchById(String(req.params.id));
    if (!batch) {
      res.status(404).json({ error: 'Batch inspection run not found.' });
      return;
    }
    res.json({ batch });
  });

  app.delete('/api/inspections/batches/:id', requireAuth, async (req, res) => {
    const deleted = await deleteBatch(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Batch inspection run not found.' });
      return;
    }
    res.json({ success: true });
  });

  app.post('/api/inspections/batches', requireAuth, (req: AuthenticatedRequest, res) => {
    inspectionUpload.single('originalImage')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message });
        return;
      }
      try {
        const body = req.body || {};
        const product = body.productId ? await getProductById(String(body.productId)) : null;
        const bodyOrigUrl = body.originalImageUrl ? String(body.originalImageUrl) : '';
        const referenceImageUrl = req.file
          ? `/uploads/inspections/${req.file.filename}`
          : bodyOrigUrl;

        const refDiskPath = req.file
          ? req.file.path
          : resolveSafeLocalImagePath(referenceImageUrl);

        if (!refDiskPath) {
          res.status(400).json({
            error: 'A Master Reference product image is required to start a batch run.',
          });
          return;
        }

        let severityCriteria: Record<string, any> | undefined;
        if (body.severityCriteria) {
          try {
            severityCriteria =
              typeof body.severityCriteria === 'string'
                ? JSON.parse(body.severityCriteria)
                : body.severityCriteria;
          } catch {
            severityCriteria = undefined;
          }
        }

        const viewAngle = String(body.viewAngle || 'front').toLowerCase() as
          | 'front'
          | 'back'
          | 'left'
          | 'right'
          | 'top'
          | 'bottom';

        const batchCode = `DV-BATCH-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const batch = await createBatch({
          batchCode,
          productId: product?.id || String(body.productId || 'dynamic'),
          productSku: product?.sku || String(body.productSku || 'CUSTOM-UNIT').toUpperCase(),
          productName: product?.name || String(body.productName || 'Batch Inspected Product'),
          productCategory:
            product?.category || String(body.productCategory || 'Industrial Product'),
          viewAngle,
          inspectorId: req.user!.id,
          inspectorName: req.user!.name,
          referenceImageUrl,
          sensitivity: Number(body.sensitivity || 32),
          severityCriteria: severityCriteria as any,
          totalItems: Math.max(1, Number(body.totalItems || 1)),
        });

        res.status(201).json({ batch });
      } catch (batchErr: any) {
        res.status(500).json({ error: batchErr?.message || 'Unable to create inspection batch.' });
      }
    });
  });

  app.post('/api/inspections/batches/:id/items', requireAuth, (req: AuthenticatedRequest, res) => {
    inspectionUpload.single('actualImage')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message });
        return;
      }
      try {
        const batch = await getBatchById(String(req.params.id));
        if (!batch) {
          res.status(404).json({ error: 'Batch inspection run not found.' });
          return;
        }
        if (!req.file) {
          res.status(400).json({ error: 'Test product image file is required.' });
          return;
        }

        const refDiskPath = resolveSafeLocalImagePath(batch.referenceImageUrl);
        if (!refDiskPath) {
          res.status(400).json({ error: 'Master reference image for this batch is unavailable.' });
          return;
        }

        const actualImageUrl = `/uploads/inspections/${req.file.filename}`;
        const analysis = await runVisionAnalysis(refDiskPath, req.file.path, {
          sensitivity: batch.sensitivity,
          severityCriteria: batch.severityCriteria,
          viewAngle: batch.viewAngle,
          hintProductName: batch.productName,
          hintProductModel: batch.productSku,
          hintProductCategory: batch.productCategory,
        });

        const activeRegions = analysis.regions.filter((r) => r.status !== 'rejected');
        const criticalCount = activeRegions.filter((r) => r.severity === 'critical').length;
        const highCount = activeRegions.filter((r) => r.severity === 'high').length;
        const moderateCount = activeRegions.filter((r) => r.severity === 'moderate').length;
        const lowCount = activeRegions.filter((r) => r.severity === 'low').length;
        const conformityCount = activeRegions.filter((r) => r.isConformityIssue).length;
        const topDefect =
          activeRegions[0]?.classification ||
          (analysis.recommendedVerdict === 'pass' ? 'No defects detected' : 'Visual deviation');

        const displayFilename = String(req.body?.filename || req.file.originalname || 'unit.jpg');
        const reportCode = `DV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const report = await createReport({
          reportCode,
          productId: batch.productId,
          productSku: batch.productSku,
          productName: `${batch.productName} (${displayFilename})`,
          productCategory: batch.productCategory,
          viewAngle: batch.viewAngle,
          inspectorId: req.user!.id,
          inspectorName: req.user!.name,
          originalImageUrl: batch.referenceImageUrl,
          actualImageUrl,
          diffOverlayUrl: analysis.diffOverlayUrl,
          diffImageUrl: analysis.diffImageUrl,
          imageWidth: analysis.imageWidth,
          imageHeight: analysis.imageHeight,
          detectionEngine: analysis.detectionEngine,
          modelName: analysis.modelName,
          aiEnrichmentModel: analysis.aiEnrichmentModel,
          alignmentApplied: analysis.alignmentApplied,
          lightingNormalized: analysis.lightingNormalized,
          sensitivity: batch.sensitivity,
          differencePercentage: analysis.differencePercentage,
          flaggedCount: activeRegions.length,
          regions: analysis.regions,
          overallVerdict: analysis.recommendedVerdict,
          verdictRationale: analysis.verdictRationale,
          severityCriteria: analysis.severityCriteria,
          expiryInspection: analysis.expiryInspection || null,
          reviewerSummaryNotes: `Batch ${batch.batchCode} unit "${displayFilename}". ${analysis.verdictRationale}`,
          status: 'draft',
        });

        await upsertDetectedProduct({
          name: analysis.detectedProductName || batch.productName,
          sku: analysis.detectedProductModel || batch.productSku,
          category: analysis.detectedProductCategory || batch.productCategory,
          source: 'image_batch',
          verdict: report.overallVerdict,
          defectCount: activeRegions.length,
          topDefect,
          expiryStatus: analysis.expiryInspection?.status || null,
          expiryText:
            analysis.expiryInspection?.parsedExpiryIsoDate ||
            analysis.expiryInspection?.detectedExpiryText ||
            null,
          imageUrl: actualImageUrl,
          reportId: report.id,
        });

        const itemRecord = {
          id: `bi_${crypto.randomBytes(4).toString('hex')}`,
          filename: displayFilename,
          actualImageUrl,
          diffOverlayUrl: analysis.diffOverlayUrl,
          diffImageUrl: analysis.diffImageUrl,
          reportId: report.id,
          reportCode: report.reportCode,
          overallVerdict: report.overallVerdict,
          differencePercentage: report.differencePercentage,
          flaggedCount: activeRegions.length,
          criticalCount,
          highCount,
          moderateCount,
          lowCount,
          conformityCount,
          topDefect,
          expiryStatus: analysis.expiryInspection?.status || null,
          detectedExpiryText: analysis.expiryInspection?.detectedExpiryText || null,
          parsedExpiryIsoDate: analysis.expiryInspection?.parsedExpiryIsoDate || null,
          aiEnrichmentApplied: analysis.aiEnrichmentApplied,
          verdictRationale: analysis.verdictRationale,
          createdAt: report.createdAt,
        };

        const overrideTotal = req.body?.totalItems ? Number(req.body.totalItems) : undefined;
        const updatedBatch = await appendBatchItem(batch.id, itemRecord, overrideTotal);

        res.status(201).json({
          batch: updatedBatch,
          item: itemRecord,
          report,
          analysis: {
            originalImageUrl: batch.referenceImageUrl,
            actualImageUrl,
            ...analysis,
          },
        });
      } catch (itemErr: any) {
        res.status(500).json({
          error: itemErr?.message || 'Batch unit inspection failed.',
        });
      }
    });
  });

  app.post('/api/inspections/batches/:id/finalize', requireAuth, async (req, res) => {
    const updated = await finalizeBatch(String(req.params.id));
    if (!updated) {
      res.status(404).json({ error: 'Batch inspection run not found.' });
      return;
    }
    res.json({ batch: updated });
  });

  // Single-request multi-file batch endpoint (supports direct API uploads up to 25 test images)
  app.post('/api/inspections/batch', requireAuth, (req: AuthenticatedRequest, res) => {
    inspectionUpload.fields([
      { name: 'originalImage', maxCount: 1 },
      { name: 'actualImages', maxCount: 25 },
    ])(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message });
        return;
      }
      try {
        const files = req.files as Record<string, Express.Multer.File[]> | undefined;
        const origFile = files?.originalImage?.[0];
        const actualFiles = files?.actualImages || [];
        const body = req.body || {};
        const bodyOrigUrl = body.originalImageUrl ? String(body.originalImageUrl) : '';
        const referenceImageUrl = origFile
          ? `/uploads/inspections/${origFile.filename}`
          : bodyOrigUrl;
        const refDiskPath = origFile
          ? origFile.path
          : resolveSafeLocalImagePath(referenceImageUrl);

        if (!refDiskPath) {
          res.status(400).json({ error: 'Master reference image is required.' });
          return;
        }
        if (actualFiles.length === 0) {
          res.status(400).json({ error: 'At least one test image must be uploaded in actualImages.' });
          return;
        }

        const product = body.productId ? await getProductById(String(body.productId)) : null;
        const viewAngle = String(body.viewAngle || 'front').toLowerCase() as
          | 'front'
          | 'back'
          | 'left'
          | 'right'
          | 'top'
          | 'bottom';
        const sensitivity = Number(body.sensitivity || 32);
        let severityCriteria: Record<string, any> | undefined;
        if (body.severityCriteria) {
          try {
            severityCriteria =
              typeof body.severityCriteria === 'string'
                ? JSON.parse(body.severityCriteria)
                : body.severityCriteria;
          } catch {
            severityCriteria = undefined;
          }
        }

        const batchCode = `DV-BATCH-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        let batch = await createBatch({
          batchCode,
          productId: product?.id || String(body.productId || 'dynamic'),
          productSku: product?.sku || String(body.productSku || 'CUSTOM-UNIT').toUpperCase(),
          productName: product?.name || String(body.productName || 'Batch Inspected Product'),
          productCategory:
            product?.category || String(body.productCategory || 'Industrial Product'),
          viewAngle,
          inspectorId: req.user!.id,
          inspectorName: req.user!.name,
          referenceImageUrl,
          sensitivity,
          severityCriteria: severityCriteria as any,
          totalItems: actualFiles.length,
        });

        for (const actFile of actualFiles) {
          const actualImageUrl = `/uploads/inspections/${actFile.filename}`;
          const analysis = await runVisionAnalysis(refDiskPath, actFile.path, {
            sensitivity,
            severityCriteria,
            viewAngle,
            hintProductName: batch.productName,
            hintProductModel: batch.productSku,
            hintProductCategory: batch.productCategory,
          });
          const activeRegions = analysis.regions.filter((r) => r.status !== 'rejected');
          const reportCode = `DV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
          const report = await createReport({
            reportCode,
            productId: batch.productId,
            productSku: batch.productSku,
            productName: `${batch.productName} (${actFile.originalname})`,
            productCategory: batch.productCategory,
            viewAngle,
            inspectorId: req.user!.id,
            inspectorName: req.user!.name,
            originalImageUrl: referenceImageUrl,
            actualImageUrl,
            diffOverlayUrl: analysis.diffOverlayUrl,
            diffImageUrl: analysis.diffImageUrl,
            imageWidth: analysis.imageWidth,
            imageHeight: analysis.imageHeight,
            detectionEngine: analysis.detectionEngine,
            modelName: analysis.modelName,
            aiEnrichmentModel: analysis.aiEnrichmentModel,
            alignmentApplied: analysis.alignmentApplied,
            lightingNormalized: analysis.lightingNormalized,
            sensitivity,
            differencePercentage: analysis.differencePercentage,
            flaggedCount: activeRegions.length,
            regions: analysis.regions,
            overallVerdict: analysis.recommendedVerdict,
            verdictRationale: analysis.verdictRationale,
            severityCriteria: analysis.severityCriteria,
            expiryInspection: analysis.expiryInspection || null,
            reviewerSummaryNotes: `Batch ${batch.batchCode} unit "${actFile.originalname}". ${analysis.verdictRationale}`,
            status: 'draft',
          });

          await upsertDetectedProduct({
            name: analysis.detectedProductName || batch.productName,
            sku: analysis.detectedProductModel || batch.productSku,
            category: analysis.detectedProductCategory || batch.productCategory,
            source: 'image_batch',
            verdict: report.overallVerdict,
            defectCount: activeRegions.length,
            topDefect:
              activeRegions[0]?.classification ||
              (analysis.recommendedVerdict === 'pass'
                ? 'No defects detected'
                : 'Visual deviation'),
            expiryStatus: analysis.expiryInspection?.status || null,
            expiryText:
              analysis.expiryInspection?.parsedExpiryIsoDate ||
              analysis.expiryInspection?.detectedExpiryText ||
              null,
            imageUrl: actualImageUrl,
            reportId: report.id,
          });

          const itemRecord = {
            id: `bi_${crypto.randomBytes(4).toString('hex')}`,
            filename: actFile.originalname,
            actualImageUrl,
            diffOverlayUrl: analysis.diffOverlayUrl,
            diffImageUrl: analysis.diffImageUrl,
            reportId: report.id,
            reportCode: report.reportCode,
            overallVerdict: report.overallVerdict,
            differencePercentage: report.differencePercentage,
            flaggedCount: activeRegions.length,
            criticalCount: activeRegions.filter((r) => r.severity === 'critical').length,
            highCount: activeRegions.filter((r) => r.severity === 'high').length,
            moderateCount: activeRegions.filter((r) => r.severity === 'moderate').length,
            lowCount: activeRegions.filter((r) => r.severity === 'low').length,
            conformityCount: activeRegions.filter((r) => r.isConformityIssue).length,
            topDefect:
              activeRegions[0]?.classification ||
              (analysis.recommendedVerdict === 'pass' ? 'No defects detected' : 'Visual deviation'),
            expiryStatus: analysis.expiryInspection?.status || null,
            detectedExpiryText: analysis.expiryInspection?.detectedExpiryText || null,
            parsedExpiryIsoDate: analysis.expiryInspection?.parsedExpiryIsoDate || null,
            aiEnrichmentApplied: analysis.aiEnrichmentApplied,
            verdictRationale: analysis.verdictRationale,
            createdAt: report.createdAt,
          };
          batch = (await appendBatchItem(batch.id, itemRecord, actualFiles.length)) || batch;
        }

        const completedBatch = (await finalizeBatch(batch.id)) || batch;
        res.status(201).json({ batch: completedBatch });
      } catch (err2: any) {
        res.status(500).json({ error: err2?.message || 'Batch inspection failed.' });
      }
    });
  });

  // Module 5: Reports CRUD & Export
  const filterReportsList = (
    reports: Awaited<ReturnType<typeof listReports>>,
    query: Record<string, unknown>,
  ) => {
    const { search, verdict, productId } = query;
    let filtered = reports;
    if (productId && typeof productId === 'string') {
      filtered = filtered.filter((r) => r.productId === productId);
    }
    if (verdict && typeof verdict === 'string' && verdict !== 'all') {
      if (verdict === 'manual_review') {
        filtered = filtered.filter(
          (r) => r.overallVerdict === 'manual_review' || r.overallVerdict === 'conditional',
        );
      } else {
        filtered = filtered.filter((r) => r.overallVerdict === verdict);
      }
    }
    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.reportCode.toLowerCase().includes(q) ||
          r.productName.toLowerCase().includes(q) ||
          r.productSku.toLowerCase().includes(q) ||
          r.inspectorName.toLowerCase().includes(q),
      );
    }
    return filtered;
  };

  app.get('/api/inspections/reports', requireAuth, async (req, res) => {
    const reports = await listReports();
    res.json({ reports: filterReportsList(reports, req.query as Record<string, unknown>) });
  });

  app.get('/api/reports/export-csv', requireAuth, async (req, res) => {
    try {
      const reports = await listReports();
      const filtered = filterReportsList(reports, req.query as Record<string, unknown>);
      if (filtered.length === 0) {
        res.status(404).json({ error: 'No inspection reports available to export.' });
        return;
      }
      const csv = buildIndustryReportCsv(filtered);
      const filename = formatCsvFilename();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(csv, 'utf-8'));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to export CSV report.' });
    }
  });

  app.get('/api/inspections/reports/:id', requireAuth, async (req, res) => {
    const report = await getReportById(String(req.params.id));
    if (!report) {
      res.status(404).json({ error: 'Inspection report not found.' });
      return;
    }
    res.json({ report });
  });

  app.post('/api/inspections/reports', requireAuth, async (req: AuthenticatedRequest, res) => {
    const body = req.body || {};
    const product = body.productId ? await getProductById(String(body.productId)) : null;

    if (!body.originalImageUrl || !body.actualImageUrl || !body.diffOverlayUrl) {
      res.status(400).json({ error: 'Inspection images and analysis output are required.' });
      return;
    }

    const reportCode = `DV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const report = await createReport({
      reportCode,
      productId: product?.id || String(body.productId || 'unassigned'),
      productSku: product?.sku || String(body.productSku || 'CUSTOM-UNIT'),
      productName: product?.name || String(body.productName || 'Unassigned Component'),
      productCategory: product?.category || String(body.productCategory || 'Industrial Assembly'),
      viewAngle: body.viewAngle || 'front',
      inspectorId: req.user!.id,
      inspectorName: req.user!.name || 'Robert Chen',
      originalImageUrl: String(body.originalImageUrl),
      actualImageUrl: String(body.actualImageUrl),
      diffOverlayUrl: String(body.diffOverlayUrl),
      diffImageUrl: body.diffImageUrl ? String(body.diffImageUrl) : null,
      imageWidth: Number(body.imageWidth || 960),
      imageHeight: Number(body.imageHeight || 720),
      detectionEngine: body.detectionEngine === 'yolo' ? 'yolo' : 'opencv_diff',
      modelName: body.modelName ? String(body.modelName) : null,
      aiEnrichmentModel: body.aiEnrichmentModel ? String(body.aiEnrichmentModel) : null,
      alignmentApplied: Boolean(body.alignmentApplied),
      lightingNormalized: body.lightingNormalized !== false,
      sensitivity: Number(body.sensitivity || 32),
      differencePercentage: Number(body.differencePercentage || 0),
      flaggedCount: Array.isArray(body.regions) ? body.regions.length : Number(body.flaggedCount || 0),
      regions: Array.isArray(body.regions) ? body.regions : [],
      overallVerdict: body.overallVerdict || 'pending',
      verdictRationale: body.verdictRationale ? String(body.verdictRationale) : '',
      severityCriteria: body.severityCriteria || undefined,
      expiryInspection: body.expiryInspection || null,
      reviewerSummaryNotes: String(body.reviewerSummaryNotes || ''),
      status: body.status === 'finalized' ? 'finalized' : 'draft',
    });

    await upsertDetectedProduct({
      name: report.productName,
      sku: report.productSku,
      category: report.productCategory,
      source: 'image_single',
      verdict: report.overallVerdict,
      defectCount: report.flaggedCount,
      topDefect:
        report.regions[0]?.classification ||
        (report.overallVerdict === 'pass' ? 'No defects detected' : 'Visual deviation'),
      expiryStatus: report.expiryInspection?.status || null,
      expiryText:
        report.expiryInspection?.parsedExpiryIsoDate ||
        report.expiryInspection?.detectedExpiryText ||
        null,
      imageUrl: report.actualImageUrl,
      dedupeImageUrl: report.actualImageUrl,
      reportId: report.id,
    });

    res.status(201).json({ report });
  });

  app.patch('/api/inspections/reports/:id', requireAuth, async (req, res) => {
    const {
      productId,
      productSku,
      productName,
      productCategory,
      viewAngle,
      regions,
      overallVerdict,
      verdictRationale,
      expiryInspection,
      reviewerSummaryNotes,
      status,
    } = req.body || {};
    const patch: Record<string, any> = {};
    if (productId) {
      const product = await getProductById(String(productId));
      patch.productId = product?.id || String(productId);
      patch.productSku = product?.sku || String(productSku || 'CUSTOM-UNIT');
      patch.productName = product?.name || String(productName || 'Uploaded Product');
      patch.productCategory =
        product?.category || String(productCategory || 'Uncategorized Product');
    } else {
      if (productName) patch.productName = String(productName);
      if (productSku) patch.productSku = String(productSku);
      if (productCategory) patch.productCategory = String(productCategory);
    }
    if (viewAngle) patch.viewAngle = String(viewAngle);
    if (Array.isArray(regions)) {
      patch.regions = regions;
      patch.flaggedCount = regions.length;
    }
    if (overallVerdict) patch.overallVerdict = overallVerdict;
    if (typeof verdictRationale === 'string') patch.verdictRationale = verdictRationale;
    if (expiryInspection !== undefined) patch.expiryInspection = expiryInspection;
    if (typeof reviewerSummaryNotes === 'string') patch.reviewerSummaryNotes = reviewerSummaryNotes;
    if (status) patch.status = status;

    const updated = await updateReport(String(req.params.id), patch);
    if (!updated) {
      res.status(404).json({ error: 'Inspection report not found.' });
      return;
    }
    res.json({ report: updated });
  });

  app.delete('/api/inspections/reports/:id', requireAuth, async (req, res) => {
    const deleted = await deleteReport(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Inspection report not found.' });
      return;
    }
    res.json({ success: true });
  });

  app.get('/api/inspections/reports/:id/export', requireAuth, async (req, res) => {
    const report = await getReportById(String(req.params.id));
    if (!report) {
      res.status(404).json({ error: 'Inspection report not found.' });
      return;
    }
    const format = String(req.query.format || 'html').toLowerCase();
    if (format === 'json') {
      res.setHeader('Content-Disposition', `attachment; filename="${report.reportCode}.json"`);
      res.json(report);
      return;
    }
    if (format === 'pdf') {
      try {
        const { buffer, filename } = await generateServerInspectionPdf({ report });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', String(buffer.length));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.send(buffer);
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Failed to generate PDF report.' });
      }
      return;
    }
    const html = generateHtmlReportDossier(report);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${report.reportCode}_dossier.html"`);
    res.send(html);
  });

  app.post('/api/inspections/export-pdf', async (req, res) => {
    try {
      let parsedBody: any = req.body || {};
      if (typeof parsedBody.payload === 'string') {
        parsedBody = JSON.parse(parsedBody.payload);
      }
      const report = parsedBody?.report;
      if (!report || typeof report !== 'object') {
        res.status(400).json({ error: 'Inspection report payload is required for PDF export.' });
        return;
      }
      const { buffer, filename } = await generateServerInspectionPdf({
        report,
        regions: Array.isArray(parsedBody.regions) ? parsedBody.regions : report.regions,
        overallVerdict: parsedBody.overallVerdict || report.overallVerdict,
        summaryNotes:
          typeof parsedBody.summaryNotes === 'string'
            ? parsedBody.summaryNotes
            : report.reviewerSummaryNotes,
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to export PDF report.' });
    }
  });

  // Dynamic per-product Inspection Profile (review/edit before inspection). Universal; no fake; no irrelevant checks.
  app.post(
    '/api/inspections/profile',
    requireAuth,
    (req: AuthenticatedRequest, res, next) => {
      inspectionUpload.fields([
        { name: 'originalImage', maxCount: 1 },
        { name: 'actualImage', maxCount: 1 },
      ])(req, res, async (err) => {
        if (err) return next(err);
        try {
          const files = (req.files || {}) as Record<string, Express.Multer.File[]>;
          const original = files.originalImage?.[0];
          const actual = files.actualImage?.[0];
          if (!original && !actual) {
            res.status(400).json({ error: 'Provide at least originalImage (and optionally actualImage).' });
            return;
          }
          const refPath = original?.path || actual!.path;
          const profile = await buildInspectionProfile({
            refPath,
            actualPath: actual?.path ?? null,
            hintProductName: typeof req.body?.productName === 'string' ? req.body.productName : undefined,
            hintProductModel: typeof req.body?.productModel === 'string' ? req.body.productModel : undefined,
            hintProductCategory: typeof req.body?.productCategory === 'string' ? req.body.productCategory : undefined,
            hints: typeof req.body?.hints === 'string' ? req.body.hints : undefined,
          });
          res.json({ profile });
        } catch (e: any) {
          res.status(500).json({ error: e?.message || 'Failed to build inspection profile.' });
        }
      });
    },
  );

  // Dimensional inspection: compare measured vs expected + tolerance; honest accuracy (no fake physical claims).
  app.post('/api/inspections/dimensions', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const checks = Array.isArray(req.body?.checks) ? (req.body.checks as DimensionInput[]) : [];
      res.json({ checks: evaluateDimensions(checks), note: 'Physical accuracy only when calibrated; otherwise approximate/relative or Measurement unavailable.' });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || 'Failed dimensional inspection.' });
    }
  });
  // Global error handler -> always JSON, never HTML, for API requests.
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    const status = typeof err?.status === 'number' ? err.status : (typeof err?.statusCode === 'number' ? err.statusCode : 500);
    res.status(status).json({ error: err?.message || 'Internal server error.' });
  });

  // Ensure unknown /api routes always return JSON 404 instead of SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Frontend Vite Dev / Production Static Handling
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      root: FRONTEND_DIR,
      configFile: path.join(FRONTEND_DIR, 'vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(FRONTEND_DIR, 'dist');
    const publicDir = path.join(FRONTEND_DIR, 'public');
    if (fs.existsSync(publicDir)) {
      app.use(express.static(publicDir));
    }
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`DEFECTVISION server listening on http://localhost:${PORT} (DB: ${dbInfo.engine})`);
  });
  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Close the other process or set PORT=3001 in .env.`);
      process.exit(1);
    }
    throw err;
  });
}

startServer().catch((err) => {
  console.error('Failed to start DEFECTVISION server:', err);
  process.exit(1);
});
