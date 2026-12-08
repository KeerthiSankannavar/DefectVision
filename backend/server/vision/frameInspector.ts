import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import sharp from 'sharp';
import {
  DEFECT_TAXONOMY,
  DYNAMIC_DEFECT_CLASSIFICATIONS,
  inferCategoryFromClassification,
  normalizeDefectCategory,
  normalizeSeverity,
  type BoundingBox,
  type DefectCategoryGroup,
  type DefectHunterFrameResult,
  type DefectRegion,
  type ExpiryDateInspection,
  type SoftwareSensorConfig,
} from '../types.ts';
import {
  deriveSpatialAreaName,
  deriveSpatialLocationDescription,
  evaluateExpiryInspection,
  isGeminiVisionConfigured,
} from './dynamicClassifier.ts';
import {
  detectJuiceOrBeautyProduct,
  runExpiryOcrExtraction,
  syncExpiryDefectRegions,
} from './expiryOcr.ts';

const FRAME_VISION_MODEL = 'gemini-4-hydrogen';
const FRAME_VISION_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const ALLOWED_CLASSES = new Set<string>(DYNAMIC_DEFECT_CLASSIFICATIONS);

function clampFrameBox(raw: any): BoundingBox | null {
  const x = Number(raw?.x);
  const y = Number(raw?.y);
  const width = Number(raw?.width);
  const height = Number(raw?.height);
  if (![x, y, width, height].every((n) => Number.isFinite(n))) return null;
  if (width <= 0.005 || height <= 0.005) return null;
  const cx = Math.max(0, Math.min(0.95, x));
  const cy = Math.max(0, Math.min(0.95, y));
  const cw = Math.max(0.02, Math.min(1 - cx, width));
  const ch = Math.max(0.02, Math.min(1 - cy, height));
  return {
    x: Number(cx.toFixed(4)),
    y: Number(cy.toFixed(4)),
    width: Number(cw.toFixed(4)),
    height: Number(ch.toFixed(4)),
  };
}

async function computeImageTelemetry(framePath: string): Promise<{
  width: number;
  height: number;
  brightness: number;
  sharpness: number;
  blurWarning: boolean;
}> {
  const meta = await sharp(framePath).rotate().metadata();
  const width = meta.width || 640;
  const height = meta.height || 480;

  const sampleW = 240;
  const sampleH = 180;
  const gray = await sharp(framePath)
    .rotate()
    .resize(sampleW, sampleH, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer();

  let lumaSum = 0;
  for (let i = 0; i < gray.length; i++) {
    lumaSum += gray[i];
  }
  const brightness = Math.round(lumaSum / Math.max(1, gray.length));

  let gradSum = 0;
  let gradCount = 0;
  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = y * sampleW + x;
      const gx = gray[idx + 1] - gray[idx - 1];
      const gy = gray[idx + sampleW] - gray[idx - sampleW];
      gradSum += Math.sqrt(gx * gx + gy * gy);
      gradCount++;
    }
  }
  const sharpness = Number((gradSum / Math.max(1, gradCount)).toFixed(1));
  const blurWarning = sharpness < 8 || brightness < 18;

  return { width, height, brightness, sharpness, blurWarning };
}

export async function runSingleFrameInspection(params: {
  framePath: string;
  frameUrl: string;
  sourceMode: 'live_camera' | 'video_upload';
  timestampSec: number | null;
  sensorConfig?: Partial<SoftwareSensorConfig>;
}): Promise<DefectHunterFrameResult> {
  const startedAt = Date.now();
  const { framePath, frameUrl, sourceMode, timestampSec } = params;

  const sensor: SoftwareSensorConfig = {
    productLineCategory: String(params.sensorConfig?.productLineCategory || 'Food & Beverage'),
    conveyorSpeedMpm: Number(params.sensorConfig?.conveyorSpeedMpm || 12),
    autoTriggerEnabled: params.sensorConfig?.autoTriggerEnabled !== false,
    lightingLux: Number(params.sensorConfig?.lightingLux || 850),
    mandatoryExpiryCheck: params.sensorConfig?.mandatoryExpiryCheck !== false,
    expiringSoonDays: Math.max(1, Math.min(365, Number(params.sensorConfig?.expiringSoonDays || 30))),
  };

  if (!isGeminiVisionConfigured()) {
    throw new Error(
      'AI inspection backend unavailable (GEMINI_API_KEY is not configured). Cannot perform frame defect analysis.',
    );
  }

  const telemetry = await computeImageTelemetry(framePath);

  const encodedFrame = await sharp(framePath)
    .rotate()
    .resize(960, 960, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY?.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const taxonomyText = Object.entries(DEFECT_TAXONOMY)
    .filter(([group]) => group !== 'Unclassified')
    .map(([group, items]) => `- ${group}: ${items.join(', ')}`)
    .join('\n');

  const todayIso = new Date().toISOString().slice(0, 10);

  const promptText = `You are an industrial visual quality inspection AI analyzing a single captured frame from a ${
    sourceMode === 'live_camera' ? 'live inspection camera' : 'conveyor inspection video'
  }.
TODAY'S REFERENCE DATE: ${todayIso}
SENSOR CONTEXT:
- Product Line Hint: "${sensor.productLineCategory}"
- Conveyor Line Speed: ${sensor.conveyorSpeedMpm} m/min
- Measured Frame Exposure: ${telemetry.brightness}/255, Sharpness Score: ${telemetry.sharpness}

INSPECTION RULES:
1. Determine whether at least one physical product, bottle, package, or component is present in the frame ("productDetected": true/false) and count how many distinct inspectable products are visible ("productsDetectedCount": integer >= 0).
2. Identify "detectedProductName" and "detectedProductCategory" (e.g. "Food & Beverage", "Cosmetics & Beauty", "Consumer & Packaging", "Electronics", "Mechanical Components", "Plastic Products", "Metal Products").
3. Detect ONLY genuine, clearly visible defects on the product(s):
   - Bottle/packaging defects: cracks, dents, scratches, stains, contamination, deformed shape/neck/base, missing/damaged/misaligned/improperly fitted cap, seal damage, missing/wrinkled/damaged/misaligned label, low or abnormal fill level if visibly empty/leaking.
   - General industrial defects: cracks, fractures, corrosion, missing/broken parts, misalignment, deformation, burn marks, surface damage.
   - NEVER invent or fabricate defects on a clean, intact product! If the product appears intact and defect-free, return an empty "defects": [] array.
   - Provide accurate normalized bounding boxes { x, y, width, height } (0..1) on the frame.
   - Do NOT invent physical measurements in mm/cm/inches; set "measurementStatus" to "Measurement unavailable" unless a calibrated scale with legible units is visible.
4. EXPIRY DATE & SHELF-LIFE INSPECTION (especially for juice bottles, food/beverages, cosmetics, beauty & packaged goods):
   - Scan bottle necks, caps, labels, and packaging for EXP, EXPIRY, BB, BBE, Best Before, Use By, MFG, PD, Lot/Batch, or cosmetic PAO (e.g. 12M).
   - Populate "expiryInspection" accurately. If a valid future expiry date is printed, do NOT flag it as a defect. Flag only if expired (before ${todayIso}), near expiry (within ${sensor.expiringSoonDays} days), or clearly smudged/illegible.

ALLOWED DEFECT TAXONOMY:
${taxonomyText}
- Unclassified: Unclassified Visual Difference`;

  const callVision = (modelName: string) =>
    ai.models.generateContent({
      model: modelName,
      contents: {
        parts: [
          { inlineData: { mimeType: 'image/jpeg', data: encodedFrame.toString('base64') } },
          { text: promptText },
        ],
      },
      config: {
        thinkingConfig: {
          thinkingLevel:
            modelName === FRAME_VISION_FALLBACK_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
        },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            productDetected: { type: Type.BOOLEAN },
            productsDetectedCount: { type: Type.INTEGER },
            detectedProductName: { type: Type.STRING },
            detectedProductCategory: { type: Type.STRING },
            overallSummary: { type: Type.STRING },
            expiryInspection: {
              type: Type.OBJECT,
              properties: {
                isRelevantPackagedProduct: { type: Type.BOOLEAN },
                isVisibleOnTest: { type: Type.BOOLEAN },
                isReadableOnTest: { type: Type.BOOLEAN },
                rawTestExpiryText: { type: Type.STRING },
                parsedTestExpiryIso: { type: Type.STRING },
                manufacturingDateText: { type: Type.STRING },
                paoPeriodMonths: { type: Type.INTEGER },
                batchLotCode: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                bbox: {
                  type: Type.OBJECT,
                  properties: {
                    x: { type: Type.NUMBER },
                    y: { type: Type.NUMBER },
                    width: { type: Type.NUMBER },
                    height: { type: Type.NUMBER },
                  },
                  required: ['x', 'y', 'width', 'height'],
                },
                note: { type: Type.STRING },
              },
              required: [
                'isRelevantPackagedProduct',
                'isVisibleOnTest',
                'isReadableOnTest',
                'rawTestExpiryText',
                'parsedTestExpiryIso',
                'manufacturingDateText',
                'paoPeriodMonths',
                'batchLotCode',
                'confidence',
                'bbox',
                'note',
              ],
            },
            defects: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  width: { type: Type.NUMBER },
                  height: { type: Type.NUMBER },
                  areaName: { type: Type.STRING },
                  locationDescription: { type: Type.STRING },
                  defectCategory: { type: Type.STRING },
                  classification: { type: Type.STRING },
                  isConformityIssue: { type: Type.BOOLEAN },
                  severity: { type: Type.STRING },
                  confidence: { type: Type.NUMBER },
                  expectedCondition: { type: Type.STRING },
                  actualCondition: { type: Type.STRING },
                  recommendedAction: { type: Type.STRING },
                  measurementStatus: { type: Type.STRING },
                },
                required: [
                  'x',
                  'y',
                  'width',
                  'height',
                  'areaName',
                  'defectCategory',
                  'classification',
                  'severity',
                  'confidence',
                  'expectedCondition',
                  'actualCondition',
                  'recommendedAction',
                  'measurementStatus',
                ],
              },
            },
          },
          required: [
            'productDetected',
            'productsDetectedCount',
            'detectedProductName',
            'detectedProductCategory',
            'overallSummary',
            'expiryInspection',
            'defects',
          ],
        },
      },
    });

  let response;
  let activeModel = FRAME_VISION_MODEL;
  const attempts: string[] = [FRAME_VISION_MODEL, FRAME_VISION_MODEL, FRAME_VISION_FALLBACK_MODEL];
  for (let i = 0; i < attempts.length; i++) {
    const modelToUse = attempts[i];
    try {
      response = await callVision(modelToUse);
      activeModel = modelToUse;
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|timeout|ECONNRESET/i.test(
        msg,
      );
      if (isTransient && i < attempts.length - 1) {
        await new Promise((r) => setTimeout(r, 900 * (i + 1)));
        continue;
      }
      throw new Error(`Frame inspection failed: ${msg}`);
    }
  }

  const rawText = (response?.text || '').trim();
  const cleanJson = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleanJson) {
    throw new Error('Inspection engine returned an empty response for this frame.');
  }

  const parsed = JSON.parse(cleanJson) as {
    productDetected?: boolean;
    productsDetectedCount?: number;
    detectedProductName?: string;
    detectedProductCategory?: string;
    overallSummary?: string;
    expiryInspection?: any;
    defects?: Array<any>;
  };

  const productDetected = Boolean(parsed.productDetected);
  const productsDetectedCount = Math.max(
    productDetected ? 1 : 0,
    Math.round(Number(parsed.productsDetectedCount || 0)),
  );
  const detectedProductName = String(parsed.detectedProductName || '').trim() || null;
  const detectedProductCategory = String(parsed.detectedProductCategory || '').trim() || null;

  const totalImgPixels = Math.max(1, telemetry.width * telemetry.height);
  let regions: DefectRegion[] = [];

  for (const item of (parsed.defects || []).slice(0, 12)) {
    const bbox = clampFrameBox(item);
    if (!bbox) continue;
    const areaRatio = Number((bbox.width * bbox.height * 100).toFixed(2));
    const pixelArea = Math.round(bbox.width * bbox.height * totalImgPixels);
    const rawClass = String(item.classification || '').trim();
    const classification = ALLOWED_CLASSES.has(rawClass)
      ? rawClass
      : rawClass || 'Unclassified Visual Difference';
    const category: DefectCategoryGroup = item.defectCategory
      ? normalizeDefectCategory(item.defectCategory)
      : inferCategoryFromClassification(classification);
    const severity = normalizeSeverity(item.severity) || 'moderate';
    const confRaw = Number(item.confidence);
    const confidence = Number.isFinite(confRaw)
      ? Number(Math.max(0.1, Math.min(0.99, confRaw)).toFixed(3))
      : 0.82;
    const measRaw = String(item.measurementStatus || '').trim();
    const measurementStatus =
      !measRaw || /\b(mm|cm|inch|inches|mil)\b/i.test(measRaw)
        ? 'Measurement unavailable'
        : measRaw.slice(0, 120);

    regions.push({
      id: `dh_${crypto.randomBytes(4).toString('hex')}`,
      source: 'ai_vision',
      bbox,
      pixelArea,
      areaRatio,
      areaName: String(item.areaName || '').trim().slice(0, 80) || deriveSpatialAreaName(bbox),
      locationDescription:
        String(item.locationDescription || '').trim().slice(0, 180) ||
        deriveSpatialLocationDescription(bbox),
      defectCategory: category,
      classification,
      isConformityIssue:
        Boolean(item.isConformityIssue) || category === 'Identification & Specification',
      confidence,
      severity,
      status: 'pending',
      expectedCondition:
        String(item.expectedCondition || '').trim().slice(0, 260) ||
        'Intact surface, secure cap/seal, and legible packaging.',
      actualCondition:
        String(item.actualCondition || '').trim().slice(0, 260) ||
        'Visible anomaly detected in inspected frame.',
      recommendedAction:
        String(item.recommendedAction || '').trim().slice(0, 260) ||
        'Divert unit to Reject Bin for manual QA verification.',
      measurementStatus,
      evidenceNote: String(item.actualCondition || '').trim().slice(0, 260),
      reviewerNotes: '',
      createdBy: `Defect Hunter AI (${activeModel})`,
    });
  }

  let expiryInspection: ExpiryDateInspection | null = evaluateExpiryInspection(
    parsed.expiryInspection,
    todayIso,
    detectedProductCategory || sensor.productLineCategory,
    {
      expiringSoonDays: sensor.expiringSoonDays,
      mandatoryExpiryRequired: sensor.mandatoryExpiryCheck,
    },
  );

  const ocrProductMatch = productDetected
    ? detectJuiceOrBeautyProduct({
        detectedProductCategory,
        detectedProductName,
        hintProductCategory: sensor.productLineCategory,
        initialExpiry: expiryInspection,
      })
    : null;

  if (ocrProductMatch) {
    expiryInspection = await runExpiryOcrExtraction({
      refPath: null,
      actualPath: framePath,
      productMatch: ocrProductMatch,
      initialExpiry: expiryInspection,
      hintProductCategory: detectedProductCategory || sensor.productLineCategory,
      expiringSoonDays: sensor.expiringSoonDays,
      mandatoryExpiryRequired: sensor.mandatoryExpiryCheck,
    });
    regions = syncExpiryDefectRegions(
      regions,
      expiryInspection,
      telemetry.width,
      telemetry.height,
    );
  }

  // Deterministic binary PASS / REJECT decision for conveyor diverter gate
  const severeOrModerate = regions.filter(
    (r) => r.severity === 'critical' || r.severity === 'high' || r.severity === 'moderate',
  );
  const expiryReject =
    expiryInspection &&
    (expiryInspection.status === 'expired' ||
      expiryInspection.status === 'date_mismatch' ||
      expiryInspection.status === 'unreadable' ||
      (sensor.mandatoryExpiryCheck &&
        ocrProductMatch !== null &&
        expiryInspection.status === 'date_missing'));

  let verdict: 'PASS' | 'REJECT' = 'PASS';
  let verdictReason = '';

  if (!productDetected) {
    verdict = 'REJECT';
    verdictReason =
      'REJECT: No inspectable product unit detected in the optical inspection gate for this frame.';
  } else if (severeOrModerate.length > 0) {
    verdict = 'REJECT';
    const primary = severeOrModerate[0];
    verdictReason = `REJECT: Detected ${regions.length} defect(s) including ${primary.classification} (${primary.severity?.toUpperCase() || 'MODERATE'}).`;
  } else if (expiryReject) {
    verdict = 'REJECT';
    verdictReason = `REJECT: ${expiryInspection.note}`;
  } else if (regions.length > 1) {
    verdict = 'REJECT';
    verdictReason = `REJECT: ${regions.length} minor defects flagged in frame exceeding single-pass tolerance.`;
  } else {
    verdict = 'PASS';
    verdictReason =
      String(parsed.overallSummary || '').trim() ||
      `PASS: ${detectedProductName || 'Inspected unit'} cleared visual quality and shelf-life checks.`;
  }

  return {
    id: `dhf_${crypto.randomBytes(5).toString('hex')}`,
    sourceMode,
    timestampSec,
    frameUrl,
    imageWidth: telemetry.width,
    imageHeight: telemetry.height,
    productDetected,
    productsDetectedCount,
    detectedProductName,
    detectedProductCategory,
    verdict,
    verdictReason,
    defects: regions,
    expiryInspection,
    imageMetrics: {
      brightness: telemetry.brightness,
      sharpness: telemetry.sharpness,
      blurWarning: telemetry.blurWarning,
    },
    sensorSnapshot: {
      photoelectricTriggered: productDetected || sensor.autoTriggerEnabled,
      conveyorSpeedMpm: sensor.conveyorSpeedMpm,
      diverterGateAction: verdict === 'PASS' ? 'PASS_CHUTE' : 'REJECT_BIN',
    },
    engineLabel: `Defect Hunter Vision + OCR (${activeModel})`,
    processingMs: Date.now() - startedAt,
    analyzedAt: new Date().toISOString(),
  };
}
