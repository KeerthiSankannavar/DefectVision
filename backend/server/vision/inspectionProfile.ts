import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import sharp from 'sharp';
import {
  DEFECT_TAXONOMY,
  normalizeDefectCategory,
  type DefectCategoryGroup,
} from '../types.ts';
import { getGeminiApiKey, isGeminiVisionConfigured, redactGeminiKey, VISION_MODEL } from './dynamicClassifier.ts';

/**
 * Dynamic per-product Inspection Profile (requirement 3).
 * Generated with Gemini multimodal analysis through the existing backend.
 * Universal: NOT hardcoded to juice bottles. Only applicable checks are included.
 * Always returned for human review/edit; `confirmed` is false until the caller confirms.
 */
export interface InspectionProfile {
  productType: string;                 // e.g. "PET bottle", "PCB", "garment", "metal bracket", "unknown"
  productCategory: string;             // free-form + normalized `defectCategoryGroups`
  visibleComponents: string[];         // components actually visible
  productShape: string;                // silhouette/geometry description
  surfaceCharacteristics: string[];    // finish/texture/etc.
  inspectionZones: string[];           // important areas to inspect
  applicableDefectCategories: DefectCategoryGroup[]; // only relevant ones
  suggestedChecks: string[];           // product-specific checks; no irrelevant ones
  expiryRelevant: boolean;             // false for products where expiry doesn't apply
  dimensionalChecks: string[];         // e.g. ["length","diameter","thickness","hole spacing"]
  source: 'gemini' | 'fallback';
  model: string | null;
  note: string | null;
  confirmed: boolean;                  // false → user should review/edit before inspection
}

const EMPTY_PROFILE = (note: string, source: InspectionProfile['source']): InspectionProfile => ({
  productType: 'unknown',
  productCategory: 'Unclassified',
  visibleComponents: [],
  productShape: '',
  surfaceCharacteristics: [],
  inspectionZones: [],
  applicableDefectCategories: ['Unclassified'],
  suggestedChecks: [],
  expiryRelevant: false,               // do NOT require expiry unless relevant
  dimensionalChecks: [],
  source,
  model: null,
  note,
  confirmed: false,
});

async function encode(filePath: string): Promise<string> {
  const buf = await sharp(filePath).rotate().resize(896, 896, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return buf.toString('base64');
}

export async function buildInspectionProfile(params: {
  refPath: string;
  actualPath?: string | null;
  hintProductName?: string;
  hintProductModel?: string;
  hintProductCategory?: string;
  hints?: string;                      // user-provided extra context
}): Promise<InspectionProfile> {
  const { refPath, actualPath, hintProductName, hintProductModel, hintProductCategory, hints } = params;

  if (!isGeminiVisionConfigured()) {
    return EMPTY_PROFILE('Gemini not configured (GEMINI_API_KEY missing on backend). Deterministic CV only; no dynamic profile. Not claiming AI profile.', 'fallback');
  }

  try {
    const refB64 = await encode(refPath);
    const parts: any[] = [{ inlineData: { mimeType: 'image/jpeg', data: refB64 } }];
    if (actualPath && actualPath !== refPath) parts.push({ inlineData: { mimeType: 'image/jpeg', data: await encode(actualPath) } });
    parts.push({
      text:
        `You are a universal industrial quality-inspection engine. Identify the ACTUAL uploaded product (any industry; do not assume juice/beverage).\n` +
        `Image 1 = master reference; image 2 (if present) = test product.\n` +
        `${hintProductName ? `Name hint: "${hintProductName}". ` : ''}${hintProductModel ? `Model/SKU hint: "${hintProductModel}". ` : ''}${hintProductCategory ? `Category hint: "${hintProductCategory}". ` : ''}${hints ? `Extra: ${hints}` : ''}\n` +
        `Return JSON. Only include APPLICABLE inspection zones/checks/defect categories. Do NOT invent measurements, dates, serials, or specs. If unsure, use "unknown"/empty.\n` +
        `ALLOWED defect categories: ${Object.keys(DEFECT_TAXONOMY).join(', ')}, Unclassified.\n` +
        `expiryRelevant=true ONLY for food/beverage/cosmetic/pharma/packaged products with shelf-life dates; false otherwise.`,
    });

    const ai = new GoogleGenAI({ apiKey: getGeminiApiKey(), httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
    const res = await ai.models.generateContent({
      model: VISION_MODEL,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            productType: { type: Type.STRING },
            productCategory: { type: Type.STRING },
            visibleComponents: { type: Type.ARRAY, items: { type: Type.STRING } },
            productShape: { type: Type.STRING },
            surfaceCharacteristics: { type: Type.ARRAY, items: { type: Type.STRING } },
            inspectionZones: { type: Type.ARRAY, items: { type: Type.STRING } },
            applicableDefectCategories: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedChecks: { type: Type.ARRAY, items: { type: Type.STRING } },
            expiryRelevant: { type: Type.BOOLEAN },
            dimensionalChecks: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['productType','productCategory','visibleComponents','productShape','surfaceCharacteristics','inspectionZones','applicableDefectCategories','suggestedChecks','expiryRelevant','dimensionalChecks'],
        },
      },
    });

    const raw = (res.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    if (!raw) return { ...EMPTY_PROFILE('Gemini returned empty profile; fallback.', 'fallback') };
    const parsed = JSON.parse(raw) as any;
    const cats = Array.from(new Set((parsed.applicableDefectCategories || []).map((c: string) => normalizeDefectCategory(String(c))))) as DefectCategoryGroup[];

    return {
      productType: String(parsed.productType || 'unknown').slice(0, 120) || 'unknown',
      productCategory: String(parsed.productCategory || 'Unclassified').slice(0, 120) || 'Unclassified',
      visibleComponents: (parsed.visibleComponents || []).map((s: any) => String(s)).slice(0, 30),
      productShape: String(parsed.productShape || '').slice(0, 240),
      surfaceCharacteristics: (parsed.surfaceCharacteristics || []).map((s: any) => String(s)).slice(0, 20),
      inspectionZones: (parsed.inspectionZones || []).map((s: any) => String(s)).slice(0, 30),
      applicableDefectCategories: cats.length ? cats : ['Unclassified'],
      suggestedChecks: (parsed.suggestedChecks || []).map((s: any) => String(s)).slice(0, 40),
      expiryRelevant: Boolean(parsed.expiryRelevant),
      dimensionalChecks: (parsed.dimensionalChecks || []).map((s: any) => String(s)).slice(0, 30),
      source: 'gemini',
      model: VISION_MODEL,
      note: null,
      confirmed: false,               // require human review/edit before inspection
    };
  } catch (err) {
    return { ...EMPTY_PROFILE(`Profile generation error (${redactGeminiKey(err)}); fallback. Not claiming AI profile.`, 'fallback') };
  }
}
