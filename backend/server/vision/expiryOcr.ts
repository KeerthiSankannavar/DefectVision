import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import sharp from 'sharp';
import type {
  BoundingBox,
  DefectRegion,
  DefectSeverity,
  ExpiryDateInspection,
} from '../types.ts';
import {
  deriveSpatialLocationDescription,
  evaluateExpiryInspection,
  isGeminiVisionConfigured,
  getGeminiApiKey,
  redactGeminiKey,
} from './dynamicClassifier.ts';

const OCR_MODEL = 'gemini-4-hydrogen';
const OCR_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export type OcrProductMatchType = 'juice_beverage' | 'beauty_cosmetic' | 'packaged_good';

const JUICE_BEVERAGE_REGEX =
  /\b(juice|beverage|drink|smoothie|nectar|soda|cola|water|tea|coffee|milk|oat|almond|kombucha|lemonade|cider|energy\s*drink|bottle|food|food\s*&\s*beverage|snack|yogurt|dairy|syrup|sauce)\b/i;

const BEAUTY_COSMETIC_REGEX =
  /\b(beauty|cosmetic|cosmetics|skincare|skin\s*care|haircare|hair\s*care|serum|cream|lotion|moisturizer|moisturiser|cleanser|toner|shampoo|conditioner|sunscreen|spf|makeup|lipstick|mascara|foundation|perfume|fragrance|cologne|balm|ointment|gel|body\s*wash|face\s*wash|facial|essence|retinol|cosmetics\s*&\s*beauty)\b/i;

const PACKAGED_GOOD_REGEX =
  /\b(consumer\s*&\s*packaging|pharmaceutical|supplement|vitamin|medicine|packaging|jar|tube|carton|can)\b/i;

export function detectJuiceOrBeautyProduct(params: {
  detectedProductCategory?: string | null;
  detectedProductName?: string | null;
  hintProductCategory?: string;
  hintProductName?: string;
  initialExpiry?: ExpiryDateInspection | null;
}): OcrProductMatchType | null {
  const combined = [
    params.detectedProductCategory,
    params.detectedProductName,
    params.hintProductCategory,
    params.hintProductName,
  ]
    .filter(Boolean)
    .join(' ');

  if (JUICE_BEVERAGE_REGEX.test(combined)) {
    return 'juice_beverage';
  }
  if (BEAUTY_COSMETIC_REGEX.test(combined)) {
    return 'beauty_cosmetic';
  }
  if (PACKAGED_GOOD_REGEX.test(combined)) {
    return 'packaged_good';
  }
  if (
    params.initialExpiry &&
    (params.initialExpiry.status !== 'not_applicable' ||
      Boolean(params.initialExpiry.detectedExpiryText) ||
      Boolean(params.initialExpiry.paoPeriodMonths) ||
      Boolean(params.initialExpiry.manufacturingDateText) ||
      Boolean(params.initialExpiry.batchLotCode))
  ) {
    return 'packaged_good';
  }
  return null;
}

async function encodeHighResOcrImage(filePath: string): Promise<string> {
  const buf = await sharp(filePath)
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .normalise()
    .sharpen({ sigma: 1.15 })
    .jpeg({ quality: 92 })
    .toBuffer();
  return buf.toString('base64');
}

async function encodeZoomedStampCrop(
  filePath: string,
  bbox: BoundingBox | null | undefined,
): Promise<string | null> {
  if (!bbox || bbox.width <= 0.01 || bbox.height <= 0.01) return null;
  try {
    const meta = await sharp(filePath).rotate().metadata();
    const imgW = meta.width || 0;
    const imgH = meta.height || 0;
    if (imgW < 40 || imgH < 40) return null;

    const padX = Math.max(0.06, bbox.width * 0.45);
    const padY = Math.max(0.06, bbox.height * 0.65);
    const x0 = Math.max(0, Math.floor((bbox.x - padX) * imgW));
    const y0 = Math.max(0, Math.floor((bbox.y - padY) * imgH));
    const x1 = Math.min(imgW, Math.ceil((bbox.x + bbox.width + padX) * imgW));
    const y1 = Math.min(imgH, Math.ceil((bbox.y + bbox.height + padY) * imgH));
    const w = Math.max(24, x1 - x0);
    const h = Math.max(24, y1 - y0);

    const cropBuf = await sharp(filePath)
      .rotate()
      .extract({ left: x0, top: y0, width: w, height: h })
      .resize(900, 900, { fit: 'inside', withoutEnlargement: false })
      .normalise()
      .sharpen({ sigma: 1.4 })
      .jpeg({ quality: 94 })
      .toBuffer();
    return cropBuf.toString('base64');
  } catch {
    return null;
  }
}

function extractExpiryCandidateFromOcrLines(lines: string[]): {
  expiryLine: string | null;
  mfgLine: string | null;
  lotLine: string | null;
  paoMonths: number | null;
} {
  let expiryLine: string | null = null;
  let mfgLine: string | null = null;
  let lotLine: string | null = null;
  let paoMonths: number | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (
      !expiryLine &&
      /\b(exp\.?|expiry|best\s*before|use\s*by|bbe|bb|ed|valid\s*(thru|until))\b/i.test(line)
    ) {
      expiryLine = line;
    }
    if (!mfgLine && /\b(mfg|mfd|pd|prd|prod\.?\s*date|packed)\b/i.test(line)) {
      mfgLine = line;
    }
    if (!lotLine && /\b(lot|batch|b\.?\s*no|l\d{2,})\b/i.test(line)) {
      lotLine = line;
    }
    if (paoMonths === null) {
      const paoMatch = line.match(/\b(3|6|9|12|18|24|36)\s*M\b/i);
      if (paoMatch) {
        paoMonths = Number(paoMatch[1]);
      }
    }
  }

  return { expiryLine, mfgLine, lotLine, paoMonths };
}

export async function runExpiryOcrExtraction(params: {
  refPath?: string | null;
  actualPath: string;
  productMatch: OcrProductMatchType;
  initialExpiry?: ExpiryDateInspection | null;
  hintProductCategory?: string;
  expiringSoonDays?: number;
  mandatoryExpiryRequired?: boolean;
}): Promise<ExpiryDateInspection> {
  const {
    refPath,
    actualPath,
    productMatch,
    initialExpiry,
    hintProductCategory,
    expiringSoonDays,
    mandatoryExpiryRequired,
  } = params;
  const todayIso = new Date().toISOString().slice(0, 10);

  if (!isGeminiVisionConfigured()) {
    return (
      initialExpiry || {
        status: 'not_visible',
        detectedExpiryText: null,
        parsedExpiryIsoDate: null,
        referenceExpiryText: null,
        manufacturingDateText: null,
        paoPeriodMonths: null,
        batchLotCode: null,
        daysRemaining: null,
        expiryMatchesReference: null,
        confidence: null,
        bbox: null,
        note: 'OCR expiry extractor requires GEMINI_API_KEY configuration.',
        ocrApplied: false,
        ocrProductMatch: productMatch,
        ocrEngine: null,
        ocrExtractedLines: [],
      }
    );
  }

  try {
    const hasMaster = Boolean(refPath && refPath !== actualPath);
    const [testHighResB64, masterHighResB64, zoomedCropB64] = await Promise.all([
      encodeHighResOcrImage(actualPath),
      hasMaster && refPath ? encodeHighResOcrImage(refPath) : Promise.resolve(null),
      encodeZoomedStampCrop(actualPath, initialExpiry?.bbox),
    ]);

    const ai = new GoogleGenAI({
      apiKey: getGeminiApiKey(),
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const domainLabel =
      productMatch === 'juice_beverage'
        ? 'juice bottle / food & beverage container'
        : productMatch === 'beauty_cosmetic'
          ? 'beauty / skincare / cosmetic product'
          : 'packaged consumer product';

    const promptText = `You are a specialized Optical Character Recognition (OCR) & Shelf-Life Validation engine for ${domainLabel} inspection.
Image 1 is the high-resolution sharpened TEST / Inspected Product image.
${hasMaster ? 'Image 2 is the high-resolution sharpened MASTER / Reference Product image.' : ''}
${zoomedCropB64 ? `Image ${hasMaster ? 3 : 2} is a 3x contrast-enhanced zoomed crop of the suspected date stamp area on the TEST product.` : ''}
TODAY'S REFERENCE DATE: ${todayIso}

TASK — EXTRACT ALL SHELF-LIFE, DATE & BATCH TEXT VIA OCR:
1. Scan bottle necks, shoulders, caps, bottom edges, back/side labels, crimped tube ends, and box flaps for inkjet, dot-matrix, thermal, stamped, or embossed text.
2. Transcribe every relevant date, lot/batch, or PAO text line verbatim into "rawOcrTextLines".
3. Extract:
   - "testExpiryText": exact verbatim Expiry / Best Before / Use By string from TEST (e.g., "EXP 01/2024", "BB 15 AUG 2026", "USE BY 2025-11-30", "BBE 03/27"), or "" if none is present.
   - "parsedTestExpiryIso": normalized "YYYY-MM-DD" date for "testExpiryText" (if month & year only like "01/2024" or "AUG 25", resolve to the last day of that month, e.g. "2024-01-31"; "" if absent/unreadable).
   - "masterExpiryText": ${hasMaster ? 'exact verbatim Expiry / Best Before string from MASTER, or "".' : '"" (single-frame capture mode).'}
   - "manufacturingDateText": verbatim MFG / MFD / PD / Production Date from TEST, or "".
   - "bestBeforeText": verbatim Best Before string from TEST if separate from EXP, or "".
   - "mrpText": verbatim MRP / retail price stamp from TEST if visible, or "".
   - "batchLotCode": verbatim Batch / Lot number from TEST, or "".
   - "paoPeriodMonths": integer months from any open-jar cosmetic PAO symbol (e.g., 6 for 6M, 12 for 12M, 24 for 24M), or 0 if not present.
   - "inconsistentDatesError": true ONLY if multiple printed dates on TEST contradict each other, else false.
   - "isExpiryAreaVisibleOnTest": true if a date/stamp zone is visible on the TEST product.
   - "isExpiryTextLegibleOnTest": true if the characters of the expiry date on TEST are legible.
   - "bbox": normalized { x, y, width, height } (0..1) around the expiry date / PAO / batch stamp on Image 1 (TEST), or { x: 0, y: 0, width: 0, height: 0 } if not visible.
   - "confidence": OCR reading confidence from 0.0 to 1.0.
   - "ocrSummaryNote": brief factual note about the extracted OCR strings and expiry validity against ${todayIso}.`;

    const parts: any[] = [
      { inlineData: { mimeType: 'image/jpeg', data: testHighResB64 } },
    ];
    if (masterHighResB64) {
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: masterHighResB64 } });
    }
    if (zoomedCropB64) {
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: zoomedCropB64 } });
    }
    parts.push({ text: promptText });

    const callOcr = (modelName: string) =>
      ai.models.generateContent({
        model: modelName,
        contents: { parts },
        config: {
          thinkingConfig: {
            thinkingLevel:
              modelName === OCR_FALLBACK_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rawOcrTextLines: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              testExpiryText: { type: Type.STRING },
              parsedTestExpiryIso: { type: Type.STRING },
              masterExpiryText: { type: Type.STRING },
              manufacturingDateText: { type: Type.STRING },
              bestBeforeText: { type: Type.STRING },
              mrpText: { type: Type.STRING },
              batchLotCode: { type: Type.STRING },
              paoPeriodMonths: { type: Type.INTEGER },
              inconsistentDatesError: { type: Type.BOOLEAN },
              isExpiryAreaVisibleOnTest: { type: Type.BOOLEAN },
              isExpiryTextLegibleOnTest: { type: Type.BOOLEAN },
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
              ocrSummaryNote: { type: Type.STRING },
            },
            required: [
              'rawOcrTextLines',
              'testExpiryText',
              'parsedTestExpiryIso',
              'masterExpiryText',
              'manufacturingDateText',
              'bestBeforeText',
              'mrpText',
              'batchLotCode',
              'paoPeriodMonths',
              'inconsistentDatesError',
              'isExpiryAreaVisibleOnTest',
              'isExpiryTextLegibleOnTest',
              'confidence',
              'bbox',
              'ocrSummaryNote',
            ],
          },
        },
      });

    let response;
    const ocrAttempts: string[] = [OCR_MODEL, OCR_MODEL, OCR_FALLBACK_MODEL];
    for (let i = 0; i < ocrAttempts.length; i++) {
      try {
        response = await callOcr(ocrAttempts[i]);
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient = /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|timeout|ECONNRESET/i.test(
          msg,
        );
        if (isTransient && i < ocrAttempts.length - 1) {
          await new Promise((r) => setTimeout(r, 900 * (i + 1)));
          continue;
        }
        throw err;
      }
    }

    const rawText = (response?.text || '').trim();
    const rawJson = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!rawJson) {
      return {
        ...(initialExpiry || {
          status: 'not_visible',
          detectedExpiryText: null,
          parsedExpiryIsoDate: null,
          referenceExpiryText: null,
          manufacturingDateText: null,
          paoPeriodMonths: null,
          batchLotCode: null,
          daysRemaining: null,
          expiryMatchesReference: null,
          confidence: null,
          bbox: null,
          note: 'OCR pass returned no text; initial inspection metadata preserved.',
        }),
        ocrApplied: false,
        ocrProductMatch: productMatch,
        ocrEngine: OCR_MODEL,
        ocrExtractedLines: [],
      };
    }

    const parsed = JSON.parse(rawJson) as {
      rawOcrTextLines?: string[];
      testExpiryText?: string;
      parsedTestExpiryIso?: string;
      masterExpiryText?: string;
      manufacturingDateText?: string;
      bestBeforeText?: string;
      mrpText?: string;
      batchLotCode?: string;
      paoPeriodMonths?: number;
      inconsistentDatesError?: boolean;
      isExpiryAreaVisibleOnTest?: boolean;
      isExpiryTextLegibleOnTest?: boolean;
      confidence?: number;
      bbox?: BoundingBox;
      ocrSummaryNote?: string;
    };

    const rawLines = Array.from(
      new Set(
        (parsed.rawOcrTextLines || [])
          .map((s) => String(s || '').trim())
          .filter(Boolean),
      ),
    ).slice(0, 14);

    const lineFallback = extractExpiryCandidateFromOcrLines(rawLines);
    const mergedExpiryText =
      String(parsed.testExpiryText || '').trim() ||
      lineFallback.expiryLine ||
      initialExpiry?.detectedExpiryText ||
      '';
    const mergedMasterExpiryText =
      String(parsed.masterExpiryText || '').trim() ||
      initialExpiry?.referenceExpiryText ||
      '';
    const mergedMfgText =
      String(parsed.manufacturingDateText || '').trim() ||
      lineFallback.mfgLine ||
      initialExpiry?.manufacturingDateText ||
      '';
    const mergedBestBefore = String(parsed.bestBeforeText || '').trim() || '';
    const mergedMrp = String(parsed.mrpText || '').trim() || '';
    const mergedLotCode =
      String(parsed.batchLotCode || '').trim() ||
      lineFallback.lotLine ||
      initialExpiry?.batchLotCode ||
      '';
    const mergedPao =
      Number(parsed.paoPeriodMonths) > 0
        ? Number(parsed.paoPeriodMonths)
        : lineFallback.paoMonths ?? initialExpiry?.paoPeriodMonths ?? 0;

    const finalBbox =
      parsed.bbox && parsed.bbox.width > 0.005 && parsed.bbox.height > 0.005
        ? parsed.bbox
        : initialExpiry?.bbox;

    // Produce a zoomed JPEG crop of the printed date stamp for UI & PDF preview
    let cropDataUrl: string | null = null;
    if (zoomedCropB64 && finalBbox === initialExpiry?.bbox) {
      cropDataUrl = `data:image/jpeg;base64,${zoomedCropB64}`;
    } else if (finalBbox) {
      const freshCropB64 = await encodeZoomedStampCrop(actualPath, finalBbox);
      if (freshCropB64) cropDataUrl = `data:image/jpeg;base64,${freshCropB64}`;
    }

    const evaluated = evaluateExpiryInspection(
      {
        isRelevantPackagedProduct: true,
        isVisibleOnTest:
          Boolean(parsed.isExpiryAreaVisibleOnTest) || Boolean(mergedExpiryText) || Boolean(mergedBestBefore),
        isReadableOnTest:
          Boolean(parsed.isExpiryTextLegibleOnTest) || Boolean(mergedExpiryText) || Boolean(mergedBestBefore),
        rawTestExpiryText: mergedExpiryText,
        parsedTestExpiryIso: parsed.parsedTestExpiryIso || initialExpiry?.parsedExpiryIsoDate || '',
        rawMasterExpiryText: mergedMasterExpiryText,
        manufacturingDateText: mergedMfgText,
        bestBeforeText: mergedBestBefore,
        mrpText: mergedMrp,
        paoPeriodMonths: mergedPao,
        batchLotCode: mergedLotCode,
        inconsistentDatesError: Boolean(parsed.inconsistentDatesError),
        confidence: parsed.confidence ?? initialExpiry?.confidence ?? 0.85,
        bbox: finalBbox,
        note: parsed.ocrSummaryNote || initialExpiry?.note || '',
      },
      todayIso,
      hintProductCategory || (productMatch === 'juice_beverage' ? 'Food & Beverage' : 'Cosmetics & Beauty'),
      {
        expiringSoonDays,
        mandatoryExpiryRequired,
        cropDataUrl,
      },
    );

    return {
      ...evaluated,
      ocrApplied: true,
      ocrProductMatch: productMatch,
      ocrEngine: `Sharp High-Res OCR + ${OCR_MODEL}`,
      ocrExtractedLines: rawLines,
    };
  } catch (err) {
    console.warn('[expiryOcr] OCR extraction fallback:', redactGeminiKey(err));
    return {
      ...(initialExpiry || {
        status: 'not_visible',
        detectedExpiryText: null,
        parsedExpiryIsoDate: null,
        referenceExpiryText: null,
        manufacturingDateText: null,
        paoPeriodMonths: null,
        batchLotCode: null,
        daysRemaining: null,
        expiryMatchesReference: null,
        confidence: null,
        bbox: null,
        note: 'OCR expiry extraction encountered a transient error.',
      }),
      ocrApplied: false,
      ocrProductMatch: productMatch,
      ocrEngine: null,
      ocrExtractedLines: [],
    };
  }
}

export function syncExpiryDefectRegions(
  regions: DefectRegion[],
  expiryInspection: ExpiryDateInspection | null,
  imageWidth: number,
  imageHeight: number,
): DefectRegion[] {
  if (!expiryInspection) return regions;

  const isExpiryDefect = (r: DefectRegion) =>
    r.id.startsWith('exp_') || /expir|use-by|best-before|shelf-life/i.test(r.classification);

  if (expiryInspection.status === 'valid') {
    // If high-res OCR successfully validated a date that initial pass flagged as illegible/expired, remove auto-generated expiry defect
    return regions.filter((r) => !isExpiryDefect(r));
  }

  if (
    expiryInspection.status !== 'expired' &&
    expiryInspection.status !== 'expiring_soon' &&
    expiryInspection.status !== 'date_mismatch' &&
    expiryInspection.status !== 'date_missing' &&
    expiryInspection.status !== 'manual_review' &&
    expiryInspection.status !== 'unreadable'
  ) {
    return regions;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const totalImgPixels = Math.max(1, imageWidth * imageHeight);
  const fallbackBox: BoundingBox = expiryInspection.bbox || {
    x: 0.3,
    y: 0.35,
    width: 0.4,
    height: 0.14,
  };
  const areaRatio = Number((fallbackBox.width * fallbackBox.height * 100).toFixed(2));
  const pixelArea = Math.round(fallbackBox.width * fallbackBox.height * totalImgPixels);
  const isExpired = expiryInspection.status === 'expired';
  const isMismatch = expiryInspection.status === 'date_mismatch';
  const isMissing = expiryInspection.status === 'date_missing';
  const isUnreadable =
    expiryInspection.status === 'unreadable' || expiryInspection.status === 'manual_review';

  const classification = isExpired
    ? 'Expired product or past use-by date'
    : isMismatch
      ? 'Expiry date mismatch or illegible print'
      : isMissing
        ? 'Missing mandatory expiry date'
        : isUnreadable
          ? 'Expiry date mismatch or illegible print'
          : 'Near expiry / short remaining shelf-life';
  const severity: Exclude<DefectSeverity, null> =
    isExpired || isMismatch ? 'critical' : isMissing || isUnreadable ? 'high' : 'moderate';
  const recommendedAction = isExpired
    ? 'Quarantine and reject expired unit immediately; do not distribute or sell.'
    : isMismatch
      ? 'Reject unit due to inconsistent or invalid MFG/EXP dates.'
      : isMissing || isUnreadable
        ? 'Re-inspect expiry stamp manually or reject unit due to missing/illegible date coding.'
        : 'Flag for priority shelf-life review and FIFO release verification.';

  const updatedRegion: DefectRegion = {
    id: `exp_${crypto.randomBytes(4).toString('hex')}`,
    source: 'ai_vision',
    bbox: fallbackBox,
    pixelArea,
    areaRatio,
    areaName: 'Expiry Date Stamp (OCR)',
    locationDescription: deriveSpatialLocationDescription(fallbackBox),
    defectCategory: 'Identification & Specification',
    classification,
    isConformityIssue: true,
    confidence: expiryInspection.confidence ?? 0.92,
    severity,
    status: 'pending',
    expectedCondition: `Legible, non-expired shelf-life date after ${todayIso} (> 30 days remaining).`,
    actualCondition: expiryInspection.note,
    recommendedAction,
    measurementStatus: 'Measurement unavailable',
    evidenceNote: expiryInspection.note,
    reviewerNotes: '',
    createdBy: expiryInspection.ocrEngine || `AI Vision OCR (${OCR_MODEL})`,
  };

  // Update existing expiry region(s) so severity & OCR note match latest validated OCR result
  const nonExpiry = regions.filter((r) => !r.id.startsWith('exp_'));
  const hasExistingSemanticExpiry = nonExpiry.some(isExpiryDefect);
  if (hasExistingSemanticExpiry) {
    return nonExpiry.map((r) =>
      isExpiryDefect(r)
        ? {
            ...r,
            classification,
            severity,
            actualCondition: expiryInspection.note,
            evidenceNote: expiryInspection.note,
            recommendedAction,
            confidence: expiryInspection.confidence ?? r.confidence,
          }
        : r,
    );
  }

  return [updatedRegion, ...nonExpiry];
}
