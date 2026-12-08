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
  type DefectRegion,
  type DefectSeverity,
  type ExpiryDateInspection,
  type ExpiryStatus,
  type OverallVerdict,
  type ProductViewAngle,
  type SeverityCriteria,
} from '../types.ts';

const ALLOWED_CLASSES = new Set<string>(DYNAMIC_DEFECT_CLASSIFICATIONS);
export const VISION_MODEL = 'gemini-4-hydrogen';

export const DEFAULT_SEVERITY_CRITERIA: SeverityCriteria = {
  lowMaxAreaPct: 0.45,
  moderateMaxAreaPct: 2.0,
  highMaxAreaPct: 5.0,
  maxAllowedDiffPct: 1.5,
  maxLowDefectsBeforeReview: 3,
  ignoreLightingAndBackground: true,
  strictConformityCheck: true,
  expiringSoonDays: 30,
  mandatoryExpiryRequired: true,
};

export function sanitizeSeverityCriteria(input?: Partial<SeverityCriteria>): SeverityCriteria {
  const low = Number(input?.lowMaxAreaPct);
  const mod = Number(input?.moderateMaxAreaPct);
  const high = Number(input?.highMaxAreaPct);
  const maxDiff = Number(input?.maxAllowedDiffPct);
  const maxLowCount = Number(input?.maxLowDefectsBeforeReview);
  const expDays = Number(input?.expiringSoonDays);

  const lowMaxAreaPct =
    Number.isFinite(low) && low >= 0.05 && low <= 25
      ? Number(low.toFixed(2))
      : DEFAULT_SEVERITY_CRITERIA.lowMaxAreaPct;

  const moderateMaxAreaPct =
    Number.isFinite(mod) && mod > lowMaxAreaPct && mod <= 50
      ? Number(mod.toFixed(2))
      : Math.max(Number((lowMaxAreaPct * 2).toFixed(2)), DEFAULT_SEVERITY_CRITERIA.moderateMaxAreaPct);

  const highMaxAreaPct =
    Number.isFinite(high) && high > moderateMaxAreaPct && high <= 80
      ? Number(high.toFixed(2))
      : Math.max(Number((moderateMaxAreaPct * 2).toFixed(2)), DEFAULT_SEVERITY_CRITERIA.highMaxAreaPct ?? 5.0);

  const maxAllowedDiffPct =
    Number.isFinite(maxDiff) && maxDiff >= 0.1 && maxDiff <= 30
      ? Number(maxDiff.toFixed(2))
      : DEFAULT_SEVERITY_CRITERIA.maxAllowedDiffPct;

  const maxLowDefectsBeforeReview =
    Number.isFinite(maxLowCount) && maxLowCount >= 0 && maxLowCount <= 25
      ? Math.round(maxLowCount)
      : DEFAULT_SEVERITY_CRITERIA.maxLowDefectsBeforeReview;

  const expiringSoonDays =
    Number.isFinite(expDays) && expDays >= 1 && expDays <= 365
      ? Math.round(expDays)
      : 30;

  return {
    lowMaxAreaPct,
    moderateMaxAreaPct,
    highMaxAreaPct,
    maxAllowedDiffPct,
    maxLowDefectsBeforeReview,
    ignoreLightingAndBackground:
      input?.ignoreLightingAndBackground !== undefined
        ? Boolean(input.ignoreLightingAndBackground)
        : true,
    strictConformityCheck:
      input?.strictConformityCheck !== undefined ? Boolean(input.strictConformityCheck) : true,
    expiringSoonDays,
    mandatoryExpiryRequired:
      input?.mandatoryExpiryRequired !== undefined
        ? Boolean(input.mandatoryExpiryRequired)
        : true,
  };
}

/**
 * Product-independent deterministic spatial area naming from normalized bounding box coordinates.
 */
export function deriveSpatialAreaName(bbox: BoundingBox): string {
  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;

  const vertical = cy < 0.33 ? 'Upper' : cy > 0.67 ? 'Lower' : 'Middle';
  const horizontal = cx < 0.33 ? 'Left' : cx > 0.67 ? 'Right' : 'Center';

  const touchesEdge =
    bbox.x < 0.06 ||
    bbox.y < 0.06 ||
    bbox.x + bbox.width > 0.94 ||
    bbox.y + bbox.height > 0.94;

  if (vertical === 'Middle' && horizontal === 'Center') {
    return touchesEdge ? 'Central Span' : 'Center Surface Zone';
  }
  if (touchesEdge) {
    return `${vertical}-${horizontal} Edge Zone`;
  }
  return `${vertical}-${horizontal} Zone`;
}

export function deriveSpatialLocationDescription(bbox: BoundingBox): string {
  const xPct = Math.round(bbox.x * 100);
  const yPct = Math.round(bbox.y * 100);
  const wPct = Math.max(1, Math.round(bbox.width * 100));
  const hPct = Math.max(1, Math.round(bbox.height * 100));
  return `${deriveSpatialAreaName(bbox)} (${xPct}% from left, ${yPct}% from top; ${wPct}%×${hPct}% span)`;
}

/**
 * Computes 4-level severity (low / moderate / high / critical) from configurable area criteria.
 */
export function computeCriteriaSeverity(
  areaRatioPct: number,
  criteria: SeverityCriteria,
): Exclude<DefectSeverity, null> {
  if (areaRatioPct <= criteria.lowMaxAreaPct) return 'low';
  if (areaRatioPct <= criteria.moderateMaxAreaPct) return 'moderate';
  if (areaRatioPct <= (criteria.highMaxAreaPct ?? 5.0)) return 'high';
  return 'critical';
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function toIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1990 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function toMonthEndIso(year: number, month: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
  if (year < 1990 || year > 2099 || month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return toIsoDate(year, month, lastDay);
}

function normalizeTwoDigitYear(yr: number): number {
  return yr < 100 ? 2000 + yr : yr;
}

export function parsePackagingDate(
  rawText: string | null | undefined,
  parsedIsoHint?: string | null,
): string | null {
  const hint =
    parsedIsoHint && /^\d{4}-\d{2}-\d{2}$/.test(parsedIsoHint.trim())
      ? parsedIsoHint.trim()
      : null;

  const cleaned = String(rawText || '')
    .replace(/\b(exp\.?|expiry|best\s*before|use\s*by|bbe|bb|ed|valid\s*thru|valid\s*until)\b/gi, ' ')
    .replace(/[:|,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned) {
    // 1. YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
    const ymd = cleaned.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (ymd) {
      const iso = toIsoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
      if (iso) return iso;
    }

    // 2. Named month with day: DD MMM YYYY or DD MMM YY
    const dmyNamed = cleaned.match(
      /\b(\d{1,2})\s+([a-z]{3,9})\s+(\d{2,4})\b/i,
    );
    if (dmyNamed) {
      const m = MONTH_MAP[dmyNamed[2].toLowerCase()];
      if (m) {
        const iso = toIsoDate(normalizeTwoDigitYear(Number(dmyNamed[3])), m, Number(dmyNamed[1]));
        if (iso) return iso;
      }
    }

    // 3. Named month first: MMM DD YYYY
    const mdyNamed = cleaned.match(
      /\b([a-z]{3,9})\s+(\d{1,2})\s+(\d{2,4})\b/i,
    );
    if (mdyNamed) {
      const m = MONTH_MAP[mdyNamed[1].toLowerCase()];
      if (m) {
        const iso = toIsoDate(normalizeTwoDigitYear(Number(mdyNamed[3])), m, Number(mdyNamed[2]));
        if (iso) return iso;
      }
    }

    // 4. DD/MM/YYYY or MM/DD/YYYY (or 2-digit year DD/MM/YY)
    const dmyOrMdy = cleaned.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
    if (dmyOrMdy) {
      const a = Number(dmyOrMdy[1]);
      const b = Number(dmyOrMdy[2]);
      const y = normalizeTwoDigitYear(Number(dmyOrMdy[3]));
      if (a > 12) {
        const iso = toIsoDate(y, b, a);
        if (iso) return iso;
      } else if (b > 12) {
        const iso = toIsoDate(y, a, b);
        if (iso) return iso;
      } else {
        const asDmy = toIsoDate(y, b, a);
        const asMdy = toIsoDate(y, a, b);
        if (hint && asMdy === hint) return asMdy;
        if (asDmy) return asDmy;
        if (asMdy) return asMdy;
      }
    }

    // 5. YYYY/MM or YYYY-MM
    const ym = cleaned.match(/\b(\d{4})[-/.](\d{1,2})\b/);
    if (ym) {
      const iso = toMonthEndIso(Number(ym[1]), Number(ym[2]));
      if (iso) return iso;
    }

    // 6. MM/YYYY or MM/YY
    const my = cleaned.match(/\b(\d{1,2})[-/.](\d{2,4})\b/);
    if (my) {
      const iso = toMonthEndIso(normalizeTwoDigitYear(Number(my[2])), Number(my[1]));
      if (iso) return iso;
    }

    // 7. Named month & year: MMM YYYY or MMM YY
    const mNamedY = cleaned.match(/\b([a-z]{3,9})\s+(\d{2,4})\b/i);
    if (mNamedY) {
      const m = MONTH_MAP[mNamedY[1].toLowerCase()];
      if (m) {
        const iso = toMonthEndIso(normalizeTwoDigitYear(Number(mNamedY[2])), m);
        if (iso) return iso;
      }
    }
  }

  if (hint) {
    const [y, m, d] = hint.split('-').map(Number);
    const valid = toIsoDate(y, m, d);
    if (valid) return valid;
  }
  return null;
}

function diffDaysUtc(targetIso: string, baseIso: string): number {
  const [ty, tm, td] = targetIso.split('-').map(Number);
  const [by, bm, bd] = baseIso.split('-').map(Number);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const baseMs = Date.UTC(by, bm - 1, bd);
  return Math.round((targetMs - baseMs) / (24 * 60 * 60 * 1000));
}

function toDisplayExpiryLabel(
  status: ExpiryStatus,
): ExpiryDateInspection['displayStatusLabel'] {
  if (status === 'valid') return 'VALID';
  if (status === 'expiring_soon') return 'EXPIRING SOON';
  if (status === 'expired') return 'EXPIRED';
  if (status === 'date_mismatch') return 'DATE MISMATCH';
  if (status === 'date_missing') return 'DATE MISSING';
  if (status === 'not_applicable') return 'NOT APPLICABLE';
  return 'MANUAL REVIEW';
}

export function evaluateExpiryInspection(
  raw: any,
  todayIsoInput?: string,
  hintProductCategory?: string,
  options?: {
    expiringSoonDays?: number;
    mandatoryExpiryRequired?: boolean;
    manualCorrected?: boolean;
    cropDataUrl?: string | null;
  },
): ExpiryDateInspection {
  const todayIso = todayIsoInput || new Date().toISOString().slice(0, 10);
  const expiringSoonThresholdDays = Math.max(
    1,
    Math.min(365, Math.round(Number(options?.expiringSoonDays || 30))),
  );
  const mandatoryExpiryRequired = options?.mandatoryExpiryRequired !== false;

  const cleanStr = (v: unknown): string | null => {
    const s = String(v ?? '').trim();
    return s.length > 0 ? s.slice(0, 120) : null;
  };

  const detectedExpiryText = cleanStr(raw?.rawTestExpiryText);
  const referenceExpiryText = cleanStr(raw?.rawMasterExpiryText);
  const manufacturingDateText = cleanStr(raw?.manufacturingDateText);
  const bestBeforeText = cleanStr(raw?.bestBeforeText);
  const mrpText = cleanStr(raw?.mrpText);
  const batchLotCode = cleanStr(raw?.batchLotCode);
  const paoRaw = Number(raw?.paoPeriodMonths);
  const paoPeriodMonths =
    Number.isFinite(paoRaw) && paoRaw > 0 && paoRaw <= 120 ? Math.round(paoRaw) : null;
  const parsedExpiryIsoDate = parsePackagingDate(
    detectedExpiryText || bestBeforeText,
    cleanStr(raw?.parsedTestExpiryIso),
  );
  const parsedMfgIsoDate = parsePackagingDate(manufacturingDateText, null);
  const parsedRefIso = parsePackagingDate(referenceExpiryText, null);

  const daysRemaining = parsedExpiryIsoDate ? diffDaysUtc(parsedExpiryIsoDate, todayIso) : null;
  const mfgAfterExpiryError =
    Boolean(parsedMfgIsoDate && parsedExpiryIsoDate && parsedMfgIsoDate > parsedExpiryIsoDate);
  const inconsistentDatesError = Boolean(raw?.inconsistentDatesError);

  const isRelevantHint = Boolean(
    hintProductCategory &&
      /food|beverage|juice|drink|cosmetic|beauty|consumer|packaging/i.test(hintProductCategory),
  );
  const isRelevant = Boolean(raw?.isRelevantPackagedProduct) || isRelevantHint;
  const isVisibleOnTest = Boolean(raw?.isVisibleOnTest);
  const isReadableOnTest = Boolean(raw?.isReadableOnTest);

  let status: ExpiryStatus = 'not_applicable';
  if (mfgAfterExpiryError || inconsistentDatesError) {
    status = 'date_mismatch';
  } else if (parsedExpiryIsoDate && daysRemaining !== null) {
    if (daysRemaining < 0) status = 'expired';
    else if (daysRemaining <= expiringSoonThresholdDays) status = 'expiring_soon';
    else status = 'valid';
  } else if ((detectedExpiryText || bestBeforeText) && !parsedExpiryIsoDate) {
    // Printed text exists but date format is invalid or unparseable
    status = 'manual_review';
  } else if (isVisibleOnTest && !isReadableOnTest) {
    status = 'manual_review';
  } else if (isRelevant && mandatoryExpiryRequired) {
    status = 'date_missing';
  } else if (isRelevant || paoPeriodMonths !== null || manufacturingDateText || batchLotCode) {
    status = 'not_visible';
  }

  let expiryMatchesReference: boolean | null = null;
  if (detectedExpiryText && referenceExpiryText) {
    if (parsedExpiryIsoDate && parsedRefIso) {
      expiryMatchesReference = parsedExpiryIsoDate === parsedRefIso;
    } else {
      expiryMatchesReference =
        detectedExpiryText.toLowerCase() === referenceExpiryText.toLowerCase();
    }
  }

  const confRaw = Number(raw?.confidence);
  const confidence =
    Number.isFinite(confRaw) && confRaw > 0
      ? Number(Math.max(0.1, Math.min(0.99, confRaw)).toFixed(3))
      : null;

  const rawBox = raw?.bbox;
  const hasBox =
    rawBox && Number(rawBox.width) > 0.005 && Number(rawBox.height) > 0.005;
  const bbox = hasBox ? clampBox(rawBox) : null;

  let note = cleanStr(raw?.note) || '';
  if (mfgAfterExpiryError) {
    note = `DATE MISMATCH: Manufacturing date (${manufacturingDateText || parsedMfgIsoDate}) is later than Expiry date (${detectedExpiryText || parsedExpiryIsoDate}).`;
  } else if (inconsistentDatesError) {
    note =
      note ||
      'DATE MISMATCH: Inconsistent printed dates detected across label/cap/neck stamps.';
  } else if (status === 'expired' && daysRemaining !== null) {
    note = `EXPIRED: Product expired on ${parsedExpiryIsoDate} (${Math.abs(daysRemaining)} day${Math.abs(daysRemaining) === 1 ? '' : 's'} past expiry${detectedExpiryText ? `; stamp "${detectedExpiryText}"` : ''}).`;
  } else if (status === 'expiring_soon' && daysRemaining !== null) {
    note = `EXPIRING SOON: ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} remaining until ${parsedExpiryIsoDate} (threshold ≤ ${expiringSoonThresholdDays} days${detectedExpiryText ? `; stamp "${detectedExpiryText}"` : ''}).`;
  } else if (status === 'valid' && daysRemaining !== null) {
    note = `VALID: ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} remaining until ${parsedExpiryIsoDate}${detectedExpiryText ? ` (stamp "${detectedExpiryText}")` : ''}.`;
  } else if (status === 'date_missing') {
    note =
      'DATE MISSING: Mandatory expiry / best-before stamp was not detected in this view. Manual Verification Required.';
  } else if (status === 'manual_review') {
    note =
      note ||
      'Manual Verification Required: Expiry / Best-Before stamp is smudged, occluded, or uses an invalid format.';
  } else if (status === 'not_visible') {
    note =
      paoPeriodMonths !== null
        ? `Cosmetic PAO symbol (${paoPeriodMonths}M after opening) detected; no printed fixed expiry date visible in this view.`
        : note ||
          'No printed expiry date visible in this view. Inspect Back, Neck, or Cap views for MFG/EXP stamps.';
  } else {
    note = note || 'No expiry date labeling applicable or detected on this product.';
  }

  return {
    status,
    displayStatusLabel: toDisplayExpiryLabel(status),
    detectedExpiryText,
    parsedExpiryIsoDate,
    referenceExpiryText,
    manufacturingDateText,
    parsedMfgIsoDate,
    bestBeforeText,
    mrpText,
    paoPeriodMonths,
    batchLotCode,
    daysRemaining,
    expiryMatchesReference,
    mfgAfterExpiryError,
    inconsistentDatesError,
    manualCorrected: Boolean(options?.manualCorrected),
    expiringSoonThresholdDays,
    cropDataUrl: options?.cropDataUrl ?? null,
    confidence,
    bbox,
    note,
  };
}

function computeVerdict(
  regions: DefectRegion[],
  differencePercentage: number,
  criteria: SeverityCriteria,
  expiryInspection?: ExpiryDateInspection | null,
): { verdict: OverallVerdict; rationale: string } {
  const active = regions.filter((r) => r.status !== 'rejected');
  const criticalCount = active.filter((r) => r.severity === 'critical').length;
  const highCount = active.filter((r) => r.severity === 'high').length;
  const moderateCount = active.filter((r) => r.severity === 'moderate').length;
  const lowCount = active.filter((r) => r.severity === 'low').length;
  const conformityCount = active.filter((r) => r.isConformityIssue).length;

  const maxDiff = criteria.maxAllowedDiffPct ?? 1.5;
  const maxLow = criteria.maxLowDefectsBeforeReview ?? 3;

  if (criticalCount > 0) {
    return {
      verdict: 'fail',
      rationale: `FAIL: ${criticalCount} critical defect${criticalCount === 1 ? '' : 's'} detected requiring immediate quarantine and engineering review.`,
    };
  }

  if (expiryInspection?.status === 'expired' || expiryInspection?.status === 'date_mismatch') {
    return {
      verdict: 'fail',
      rationale: `FAIL: ${expiryInspection.note}`,
    };
  }

  if (highCount > 0) {
    return {
      verdict: 'fail',
      rationale: `FAIL: ${highCount} high-severity defect${highCount === 1 ? '' : 's'} affecting safety, functionality, or product acceptance criteria.`,
    };
  }

  if (
    expiryInspection?.status === 'date_missing' &&
    criteria.mandatoryExpiryRequired !== false
  ) {
    return {
      verdict: 'manual_review',
      rationale: `MANUAL REVIEW: ${expiryInspection.note}`,
    };
  }

  if (
    expiryInspection?.status === 'manual_review' ||
    expiryInspection?.status === 'unreadable' ||
    expiryInspection?.status === 'expiring_soon'
  ) {
    return {
      verdict: 'manual_review',
      rationale: `MANUAL REVIEW: ${expiryInspection.note}`,
    };
  }

  if (conformityCount > 0 && criteria.strictConformityCheck !== false) {
    return {
      verdict: 'manual_review',
      rationale: `MANUAL REVIEW: ${conformityCount} product identification/specification conformity difference${conformityCount === 1 ? '' : 's'} detected; verify brand, model, or SKU match.`,
    };
  }

  if (moderateCount >= 3 || (active.length > 0 && differencePercentage > maxDiff * 3)) {
    return {
      verdict: 'fail',
      rationale: `FAIL: ${moderateCount} moderate defects / ${differencePercentage.toFixed(2)}% visual delta exceeds fail threshold (> ${(maxDiff * 3).toFixed(2)}%).`,
    };
  }

  if (moderateCount > 0 || lowCount > maxLow || (active.length > 0 && differencePercentage > maxDiff)) {
    return {
      verdict: 'manual_review',
      rationale: `MANUAL REVIEW: ${moderateCount} moderate and ${lowCount} low-severity finding${lowCount === 1 ? '' : 's'} require QA inspector sign-off against acceptance criteria (≤ ${maxDiff}% delta, ≤ ${maxLow} low cosmetic issues).`,
    };
  }

  if (active.length === 0) {
    return {
      verdict: 'pass',
      rationale: `PASS: No physical or specification conformity defects detected (compensated delta: ${differencePercentage.toFixed(2)}%).`,
    };
  }

  return {
    verdict: 'pass',
    rationale: `PASS: Only ${lowCount} minor cosmetic deviation${lowCount === 1 ? '' : 's'} within configured acceptance threshold (≤ ${maxLow} low issues, ≤ ${maxDiff}% delta).`,
  };
}

/**
 * Gemini is configured ONLY via the server-side backend env `GEMINI_API_KEY`.
 * Never read a `VITE_*` (frontend) variant; never ship the key to the browser.
 */
export function getGeminiApiKey(): string | undefined {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return apiKey ? apiKey : undefined;
}

export function isGeminiVisionConfigured(): boolean {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return false;
  // reject common placeholders so we don't claim AI is active when it isn't
  if (apiKey === 'MY_GEMINI_API_KEY') return false;
  if (/^(your[-_ ]?key|your[-_ ]?gemini|replace[-_ ]?me|xxx+|\.\.\.)$/i.test(apiKey)) return false;
  return true;
}

/** Scrub the API key (and common key shapes) from any string before logging. */
export function redactGeminiKey(text: unknown): string {
  let s = text instanceof Error ? text.message : String(text ?? '');
  const key = process.env.GEMINI_API_KEY;
  if (key && key.length >= 4) s = s.split(key).join('[REDACTED_GEMINI_API_KEY]');
  s = s.replace(/AIza[0-9A-Za-z_\-]{10,}/g, '[REDACTED_GEMINI_API_KEY]');
  s = s.replace(/(GEMINI_API_KEY\s*[=:]\s*)\S+/gi, '$1[REDACTED]');
  return s;
}

export interface DynamicEnrichmentResult {
  applied: boolean;
  model: string | null;
  note: string | null;
  environmentalVarianceNote: string | null;
  detectedProductName: string | null;
  detectedProductModel: string | null;
  detectedProductCategory: string | null;
  expiryInspection: ExpiryDateInspection | null;
  regions: DefectRegion[];
}

async function encodeImageForVision(filePath: string): Promise<string> {
  const buf = await sharp(filePath)
    .rotate()
    .resize(896, 896, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  return buf.toString('base64');
}

function clampBox(raw: any): BoundingBox | null {
  const x = Number(raw?.x);
  const y = Number(raw?.y);
  const width = Number(raw?.width);
  const height = Number(raw?.height);
  if (![x, y, width, height].every((n) => Number.isFinite(n))) return null;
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

export async function enrichWithDynamicVision(params: {
  refPath: string;
  actualPath: string;
  regions: DefectRegion[];
  differencePercentage: number;
  imageWidth: number;
  imageHeight: number;
  criteria: SeverityCriteria;
  viewAngle: ProductViewAngle;
  hintProductName?: string;
  hintProductModel?: string;
  hintProductCategory?: string;
}): Promise<DynamicEnrichmentResult> {
  const {
    refPath,
    actualPath,
    regions,
    differencePercentage,
    imageWidth,
    imageHeight,
    criteria,
    viewAngle,
    hintProductName,
    hintProductModel,
    hintProductCategory,
  } = params;

  if (!isGeminiVisionConfigured()) {
    return {
      applied: false,
      model: null,
      note: 'AI multimodal defect classifier is unavailable (GEMINI_API_KEY not configured on backend). Deterministic pixel-difference & alignment pipeline active.',
      environmentalVarianceNote: null,
      detectedProductName: null,
      detectedProductModel: null,
      detectedProductCategory: null,
      expiryInspection: null,
      regions,
    };
  }

  try {
    const [refB64, actB64] = await Promise.all([
      encodeImageForVision(refPath),
      encodeImageForVision(actualPath),
    ]);

    const ai = new GoogleGenAI({
      apiKey: getGeminiApiKey(),
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const regionsPayload = regions.slice(0, 20).map((r, index) => ({
      index,
      xPct: Number((r.bbox.x * 100).toFixed(1)),
      yPct: Number((r.bbox.y * 100).toFixed(1)),
      widthPct: Number((r.bbox.width * 100).toFixed(1)),
      heightPct: Number((r.bbox.height * 100).toFixed(1)),
      areaPct: Number((r.areaRatio ?? 0).toFixed(2)),
      baselineAreaName: r.areaName,
      source: r.source,
    }));

    const taxonomyText = Object.entries(DEFECT_TAXONOMY)
      .filter(([group]) => group !== 'Unclassified')
      .map(([group, items]) => `- ${group}: ${items.join(', ')}`)
      .join('\n');

    const todayIso = new Date().toISOString().slice(0, 10);

    const promptText = `You are an expert industrial quality assurance computer-vision inspection engine.
Image 1 is the Master / Reference Product Image (View Angle: ${viewAngle.toUpperCase()}).
Image 2 is the Test / Inspected Product Image (View Angle: ${viewAngle.toUpperCase()}).
TODAY'S REFERENCE DATE: ${todayIso}
${hintProductName ? `Inspector Product Name Hint (verify visually): "${hintProductName}"` : ''}
${hintProductModel ? `Inspector Model/SKU Hint (verify visually): "${hintProductModel}"` : ''}
${hintProductCategory ? `Inspector Product Category Hint (verify visually): "${hintProductCategory}"` : ''}

LIGHTING, CAMERA ANGLE & BACKGROUND ROBUSTNESS (CRITICAL):
- Do NOT flag differences caused solely by ambient lighting brightness, specular reflections, shadow shifts, minor camera perspective/angle differences, or background differences.
- If a pixel-difference candidate box below only reflects lighting, shadow, angle, or background variance rather than a genuine physical, dimensional, assembly, or conformity difference on the product itself, set "isEnvironmentalFalsePositive": true.

PRODUCT IDENTIFICATION & CONFORMITY RULES:
- Identify "detectedProductName", "detectedProductModel" (only if a model/part code is clearly legible, otherwise ""), and "detectedProductCategory" (e.g. Food & Beverage, Cosmetics & Beauty, Consumer & Packaging, Electronics, Mechanical Components, Automotive Parts, Plastic Products, Metal Products).
- Treat brand/logo mismatches, incorrect model numbers, incorrect product types, incorrect labels/serials, incorrect colour/finish, and size/dimension mismatches as product conformity issues ("isConformityIssue": true under "Identification & Specification" or "Dimensional & Geometric"), NOT automatically as physical surface damage.

EXPIRY DATE, SHELF-LIFE & COSMETIC PAO INSPECTION (CRITICAL FOR JUICE BOTTLES, FOOD/BEVERAGES & BEAUTY PRODUCTS):
- Inspect BOTH Image 1 (Master) and Image 2 (Test) carefully for printed, stamped, embossed, or laser-etched shelf-life markings:
  - Expiry / Best-Before / Use-By stamps: EXP, EXPIRY, BB, BBE, Best Before, Use By, ED, Valid Thru, Valid Until.
  - Manufacturing / Production dates: MFG, PD, MFD, PRD.
  - Batch / Lot codes: LOT, BATCH, L-code.
  - Cosmetic Period-After-Opening (PAO) open-jar icon (e.g. "6M", "12M", "24M").
- Populate the "expiryInspection" JSON object:
  - "isRelevantPackagedProduct": true for food, beverages, juice bottles, cosmetics, skincare, haircare, beauty products, supplements, pharmaceuticals, or packaged consumables; false for industrial metal/electronic/mechanical hardware without shelf-life dates.
  - "isVisibleOnTest": true if an expiry/best-before/use-by date region is visible on Image 2 (Test).
  - "isReadableOnTest": true if the expiry characters on Image 2 (Test) can be read clearly.
  - "rawTestExpiryText": exact verbatim expiry/BB/use-by string from Image 2 (Test), or "" if none.
  - "parsedTestExpiryIso": normalized "YYYY-MM-DD" date for the Test product expiry (if only month & year like "08/2025" or "AUG 25" is printed, use the last day of that month e.g. "2025-08-31"; "" if not visible/unreadable).
  - "rawMasterExpiryText": exact verbatim expiry string from Image 1 (Master), or "" if none.
  - "manufacturingDateText": verbatim MFG/PD date from Image 2 if visible, or "".
  - "paoPeriodMonths": integer months from cosmetic PAO open-jar symbol (e.g. 12 for 12M), or 0 if not present.
  - "batchLotCode": verbatim batch/lot code on Image 2 if visible, or "".
  - "confidence": 0..1 confidence in the expiry reading.
  - "bbox": normalized bounding box { x, y, width, height } (0..1) of the expiry/PAO/lot stamp on Image 2 (Test), or { x: 0, y: 0, width: 0, height: 0 } if not visible.
  - "note": short factual note on the Test expiry/shelf-life status relative to ${todayIso}.
- Do NOT flag a valid future expiry date as a physical defect merely because the Test bottle is from a newer/different valid batch than Master. ONLY flag an expiry defect if Test is expired (before ${todayIso}), near expiry (within 30 days), or if the expiry print on Test is smudged/illegible.

HONEST MEASUREMENTS RULE:
- Unless a calibrated physical scale or ruler with legible units is visible in the photos, NEVER invent physical dimensions in mm/cm/inches. Set "measurementStatus" to "Measurement unavailable".

ALLOWED DEFECT CATEGORIES & CLASSIFICATIONS:
${taxonomyText}
- Unclassified: Unclassified Visual Difference

SEVERITY DEFINITIONS:
- "low": Minor deviation or cosmetic issue (barely affects appearance, no functional impact)
- "moderate": Noticeable defect that may affect quality or customer acceptance
- "high": Major defect that may affect functionality, safety, assembly fit, or product acceptance
- "critical": Potentially serious structural/functional/safety defect or completely wrong product/expired consumable requiring immediate review

CV CANDIDATE REGIONS DETECTED BY ALIGNED PIXEL COMPARISON (measured exposure-compensated delta = ${differencePercentage.toFixed(2)}%):
${JSON.stringify(regionsPayload)}

STRICT LOCALIZED BOUNDING BOXES RULE (CRITICAL):
- NEVER draw or preserve a giant bounding box around the entire product or bottle.
- Every bounding box (either "refinedBbox" on an existing candidate or a box in "additionalDefects") MUST tightly enclose ONLY the specific localized defect region (for example: skewed cap ~0.18x0.12, torn label corner ~0.15x0.12, meniscus fill gap ~0.18x0.08, local dent/scratch spot).
- If a candidate CV region index covers a huge portion of the product/bottle (>35% of frame), supply a tight "refinedBbox" focused strictly on the actual localized defect (or mark "isEnvironmentalFalsePositive": true if it is only lighting/camera framing shift and emit separate tight boxes in "additionalDefects").

1. Evaluate EACH candidate region index above in "regionAssessments" (include "refinedBbox" whenever the candidate box can be tightened strictly around the defect).
2. Also inspect the FULL Master vs Test images for any genuine visible defects missed by pixel bounding boxes (e.g. missing components, wrong brand/model/label, cracks, misalignment, deformation, expired/illegible expiry stamp) and return up to 5 of them in "additionalDefects" with tight, localized normalized bounding boxes (x, y, width, height in 0..1). Do NOT duplicate boxes already covered by candidate regions.`;

    const generateOnce = () =>
      ai.models.generateContent({
        model: VISION_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType: 'image/jpeg', data: refB64 } },
            { inlineData: { mimeType: 'image/jpeg', data: actB64 } },
            { text: promptText },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedProductName: { type: Type.STRING },
              detectedProductModel: { type: Type.STRING },
              detectedProductCategory: { type: Type.STRING },
              environmentalVarianceNote: {
                type: Type.STRING,
                description:
                  'Brief note describing any lighting, angle, or background differences between Master and Test that were compensated/ignored.',
              },
              expiryInspection: {
                type: Type.OBJECT,
                properties: {
                  isRelevantPackagedProduct: { type: Type.BOOLEAN },
                  isVisibleOnTest: { type: Type.BOOLEAN },
                  isReadableOnTest: { type: Type.BOOLEAN },
                  rawTestExpiryText: { type: Type.STRING },
                  parsedTestExpiryIso: { type: Type.STRING },
                  rawMasterExpiryText: { type: Type.STRING },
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
                  'rawMasterExpiryText',
                  'manufacturingDateText',
                  'paoPeriodMonths',
                  'batchLotCode',
                  'confidence',
                  'bbox',
                  'note',
                ],
              },
              regionAssessments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    index: { type: Type.INTEGER },
                    isEnvironmentalFalsePositive: { type: Type.BOOLEAN },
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
                    evidenceNote: { type: Type.STRING },
                    refinedBbox: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                        width: { type: Type.NUMBER },
                        height: { type: Type.NUMBER },
                      },
                    },
                  },
                  required: [
                    'index',
                    'isEnvironmentalFalsePositive',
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
              additionalDefects: {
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
                    evidenceNote: { type: Type.STRING },
                    refinedBbox: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                        width: { type: Type.NUMBER },
                        height: { type: Type.NUMBER },
                      },
                    },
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
              'detectedProductName',
              'detectedProductModel',
              'detectedProductCategory',
              'environmentalVarianceNote',
              'expiryInspection',
              'regionAssessments',
              'additionalDefects',
            ],
          },
        },
      });

    let response;
    try {
      response = await generateOnce();
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (/503|UNAVAILABLE|high demand/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 1200));
        response = await generateOnce();
      } else {
        throw firstErr;
      }
    }

    const rawText = (response.text || '').trim();
    if (!rawText) {
      return {
        applied: false,
        model: VISION_MODEL,
        note: 'AI vision returned an empty response; pixel-difference regions preserved.',
        environmentalVarianceNote: null,
        detectedProductName: null,
        detectedProductModel: null,
        detectedProductCategory: null,
        expiryInspection: null,
        regions,
      };
    }

    const parsed = JSON.parse(rawText) as {
      detectedProductName?: string;
      detectedProductModel?: string;
      detectedProductCategory?: string;
      environmentalVarianceNote?: string;
      expiryInspection?: any;
      regionAssessments?: Array<any>;
      additionalDefects?: Array<any>;
    };

    const byIndex = new Map<number, any>();
    for (const item of parsed.regionAssessments || []) {
      if (typeof item?.index === 'number') {
        byIndex.set(item.index, item);
      }
    }

    let filteredLightingCount = 0;
    const enrichedRegions: DefectRegion[] = [];

    for (let idx = 0; idx < regions.length; idx++) {
      const region = regions[idx];
      const assess = byIndex.get(idx);
      if (!assess) {
        enrichedRegions.push(region);
        continue;
      }

      if (
        assess.isEnvironmentalFalsePositive &&
        criteria.ignoreLightingAndBackground !== false &&
        region.source !== 'yolo'
      ) {
        filteredLightingCount++;
        continue;
      }

      const cleanArea = String(assess.areaName || '').trim().slice(0, 80);
      const rawClass = String(assess.classification || '').trim();
      const validClass = ALLOWED_CLASSES.has(rawClass)
        ? rawClass
        : rawClass || 'Unclassified Visual Difference';
      const parsedCategory: DefectCategoryGroup = assess.defectCategory
        ? normalizeDefectCategory(assess.defectCategory)
        : inferCategoryFromClassification(validClass);
      const parsedSev = normalizeSeverity(assess.severity) || region.severity;
      const confVal = Number(assess.confidence);
      const validConf =
        region.source === 'yolo'
          ? region.confidence
          : Number.isFinite(confVal)
            ? Number(Math.max(0.05, Math.min(0.99, confVal)).toFixed(3))
            : null;

      const isConformity =
        Boolean(assess.isConformityIssue) ||
        parsedCategory === 'Identification & Specification';

      const finalClassification =
        region.source === 'yolo' ? region.classification : validClass;

      const expected = String(assess.expectedCondition || '').trim().slice(0, 260);
      const actual = String(assess.actualCondition || '').trim().slice(0, 260);
      const action = String(assess.recommendedAction || '').trim().slice(0, 260);
      const measRaw = String(assess.measurementStatus || '').trim();
      const measurementStatus =
        !measRaw || /\b(mm|cm|inch|inches|mil)\b/i.test(measRaw)
          ? 'Measurement unavailable'
          : measRaw.slice(0, 120);

      const refined = assess.refinedBbox ? clampBox(assess.refinedBbox) : null;
      const isWholeProductBox =
        region.bbox.width * region.bbox.height > 0.35 ||
        (region.bbox.width > 0.62 && region.bbox.height > 0.62);
      const validRefined =
        refined && refined.width * refined.height < 0.38 ? refined : null;
      const effectiveBbox = validRefined || region.bbox;
      if (!validRefined && isWholeProductBox && region.source !== 'yolo') {
        filteredLightingCount++;
        continue;
      }

      const effectiveAreaRatio = validRefined
        ? Number((effectiveBbox.width * effectiveBbox.height * 100).toFixed(2))
        : region.areaRatio;
      const effectivePixelArea = validRefined
        ? Math.round(effectiveBbox.width * effectiveBbox.height * Math.max(1, imageWidth * imageHeight))
        : region.pixelArea;

      enrichedRegions.push({
        ...region,
        bbox: effectiveBbox,
        areaRatio: effectiveAreaRatio,
        pixelArea: effectivePixelArea,
        areaName: cleanArea || (validRefined ? deriveSpatialAreaName(effectiveBbox) : region.areaName),
        locationDescription:
          String(assess.locationDescription || '').trim().slice(0, 180) ||
          deriveSpatialLocationDescription(effectiveBbox),
        defectCategory: parsedCategory,
        classification: finalClassification,
        isConformityIssue: isConformity,
        severity: parsedSev,
        confidence: validConf,
        expectedCondition: expected || 'Matches Master Reference specification and surface state.',
        actualCondition: actual || region.evidenceNote || 'Visual deviation observed in Test image.',
        recommendedAction:
          action ||
          (isConformity
            ? 'Verify product SKU, labeling, and BOM revision against batch order.'
            : 'Inspect physical unit and quarantine if defect exceeds tolerance.'),
        measurementStatus,
        evidenceNote:
          String(assess.evidenceNote || '').trim().slice(0, 260) ||
          actual ||
          region.evidenceNote,
      });
    }

    // Add AI-identified semantic/conformity/assembly defects not covered by CV boxes
    const totalImgPixels = Math.max(1, imageWidth * imageHeight);
    for (const add of (parsed.additionalDefects || []).slice(0, 5)) {
      const bbox = clampBox(add);
      if (!bbox) continue;
      // Reject giant whole-bottle boxes returned for single defects
      if (bbox.width * bbox.height > 0.42 || (bbox.width > 0.65 && bbox.height > 0.65)) {
        continue;
      }

      const overlapsExisting = enrichedRegions.some((existing) => {
        const ax1 = existing.bbox.x;
        const ay1 = existing.bbox.y;
        const ax2 = ax1 + existing.bbox.width;
        const ay2 = ay1 + existing.bbox.height;
        const bx1 = bbox.x;
        const by1 = bbox.y;
        const bx2 = bx1 + bbox.width;
        const by2 = by1 + bbox.height;
        const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
        const iy = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
        const inter = ix * iy;
        const minArea = Math.min(existing.bbox.width * existing.bbox.height, bbox.width * bbox.height);
        return minArea > 0 && inter / minArea > 0.55;
      });
      if (overlapsExisting) continue;

      const areaRatio = Number(((bbox.width * bbox.height) * 100).toFixed(2));
      const pixelArea = Math.round(bbox.width * bbox.height * totalImgPixels);
      const rawClass = String(add.classification || '').trim();
      const validClass = ALLOWED_CLASSES.has(rawClass)
        ? rawClass
        : rawClass || 'Unclassified Visual Difference';
      const parsedCategory: DefectCategoryGroup = add.defectCategory
        ? normalizeDefectCategory(add.defectCategory)
        : inferCategoryFromClassification(validClass);
      const parsedSev = normalizeSeverity(add.severity) || computeCriteriaSeverity(areaRatio, criteria);
      const confVal = Number(add.confidence);
      const validConf = Number.isFinite(confVal)
        ? Number(Math.max(0.1, Math.min(0.99, confVal)).toFixed(3))
        : 0.78;
      const isConformity =
        Boolean(add.isConformityIssue) ||
        parsedCategory === 'Identification & Specification';
      const measRaw = String(add.measurementStatus || '').trim();
      const measurementStatus =
        !measRaw || /\b(mm|cm|inch|inches|mil)\b/i.test(measRaw)
          ? 'Measurement unavailable'
          : measRaw.slice(0, 120);

      enrichedRegions.push({
        id: `ai_${crypto.randomBytes(4).toString('hex')}`,
        source: 'ai_vision',
        bbox,
        pixelArea,
        areaRatio,
        areaName: String(add.areaName || '').trim().slice(0, 80) || deriveSpatialAreaName(bbox),
        locationDescription:
          String(add.locationDescription || '').trim().slice(0, 180) ||
          deriveSpatialLocationDescription(bbox),
        defectCategory: parsedCategory,
        classification: validClass,
        isConformityIssue: isConformity,
        confidence: validConf,
        severity: parsedSev,
        status: 'pending',
        expectedCondition:
          String(add.expectedCondition || '').trim().slice(0, 260) ||
          'Conforms to Master Reference product geometry, assembly, and specification.',
        actualCondition:
          String(add.actualCondition || '').trim().slice(0, 260) ||
          'Deviation detected between Master Reference and Test image.',
        recommendedAction:
          String(add.recommendedAction || '').trim().slice(0, 260) ||
          'Review flagged area on inspected unit and verify conformity.',
        measurementStatus,
        evidenceNote:
          String(add.evidenceNote || '').trim().slice(0, 260) ||
          String(add.actualCondition || '').trim().slice(0, 260) ||
          '',
        reviewerNotes: '',
        createdBy: `AI Vision Inspector (${VISION_MODEL})`,
      });
    }

    const detectedName = String(parsed.detectedProductName || '').trim() || null;
    const detectedModel = String(parsed.detectedProductModel || '').trim() || null;
    const detectedCategory = String(parsed.detectedProductCategory || '').trim() || null;

    const expiryInspection = evaluateExpiryInspection(
      parsed.expiryInspection,
      todayIso,
      detectedCategory || hintProductCategory,
      {
        expiringSoonDays: criteria.expiringSoonDays,
        mandatoryExpiryRequired: criteria.mandatoryExpiryRequired,
      },
    );

    const hasExpiryRegion = enrichedRegions.some((r) =>
      /expir|use-by|best-before|shelf-life/i.test(r.classification),
    );

    if (
      !hasExpiryRegion &&
      (expiryInspection.status === 'expired' ||
        expiryInspection.status === 'expiring_soon' ||
        expiryInspection.status === 'date_mismatch' ||
        expiryInspection.status === 'date_missing' ||
        expiryInspection.status === 'manual_review' ||
        expiryInspection.status === 'unreadable')
    ) {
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

      enrichedRegions.unshift({
        id: `exp_${crypto.randomBytes(4).toString('hex')}`,
        source: 'ai_vision',
        bbox: fallbackBox,
        pixelArea,
        areaRatio,
        areaName: 'Expiry Date Stamp',
        locationDescription: deriveSpatialLocationDescription(fallbackBox),
        defectCategory: 'Identification & Specification',
        classification,
        isConformityIssue: true,
        confidence: expiryInspection.confidence ?? 0.9,
        severity,
        status: 'pending',
        expectedCondition: `Legible, non-expired shelf-life date after ${todayIso} (> ${criteria.expiringSoonDays ?? 30} days remaining).`,
        actualCondition: expiryInspection.note,
        recommendedAction,
        measurementStatus: 'Measurement unavailable',
        evidenceNote: expiryInspection.note,
        reviewerNotes: '',
        createdBy: `AI Vision Expiry Inspector (${VISION_MODEL})`,
      });
    }

    const baseEnvNote = String(parsed.environmentalVarianceNote || '').trim();
    const environmentalVarianceNote =
      filteredLightingCount > 0
        ? `${filteredLightingCount} lighting/angle/background-only CV region${filteredLightingCount === 1 ? '' : 's'} filtered out. ${baseEnvNote}`.trim()
        : baseEnvNote || null;

    return {
      applied: true,
      model: VISION_MODEL,
      note: null,
      environmentalVarianceNote,
      detectedProductName: detectedName,
      detectedProductModel: detectedModel,
      detectedProductCategory: detectedCategory,
      expiryInspection,
      regions: enrichedRegions,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const shortMsg = /503|UNAVAILABLE|high demand/i.test(rawMsg)
      ? 'AI classification model is temporarily busy (503). Deterministic pixel-difference regions and spatial locations are preserved below.'
      : /429|quota|RESOURCE_EXHAUSTED/i.test(rawMsg)
        ? 'AI classification API quota reached. Deterministic pixel-difference regions and spatial locations are preserved below.'
        : 'AI classification step unavailable for this run. Deterministic pixel-difference regions and spatial locations are preserved below.';
    return {
      applied: false,
      model: null,
      note: shortMsg,
      environmentalVarianceNote: null,
      detectedProductName: null,
      detectedProductModel: null,
      detectedProductCategory: null,
      expiryInspection: null,
      regions,
    };
  }
}

/**
 * Requirement 10: do NOT mark PASS when required inspection checks are skipped /
 * AI classifier not applied / inspection incomplete. Deterministic CV is kept as
 * fallback, but uncertain/incomplete => MANUAL REVIEW, not silent PASS.
 */
export function calculateOverallVerdict(
  regions: DefectRegion[],
  differencePercentage: number,
  criteria: SeverityCriteria,
  expiryInspection?: ExpiryDateInspection | null,
  options?: { requiredChecksComplete?: boolean; aiEnrichmentApplied?: boolean },
): { verdict: OverallVerdict; rationale: string } {
  const base = computeVerdict(regions, differencePercentage, criteria, expiryInspection);
  if (
    base.verdict === 'pass' &&
    (options?.requiredChecksComplete === false || options?.aiEnrichmentApplied === false)
  ) {
    return {
      verdict: 'manual_review',
      rationale:
        'MANUAL REVIEW: required inspection checks were not fully completed (e.g. Gemini classifier not applied or checks skipped); not marking PASS. ' +
        base.rationale,
    };
  }
  return base;
}