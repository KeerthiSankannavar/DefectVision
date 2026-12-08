import type {
  BatchInspectionItem,
  DashboardSummary,
  DefectHunterFrameResult,
  DefectRegion,
  DetectedProduct,
  ExpiryDateInspection,
  InspectionBatch,
  InspectionReport,
  OverallVerdict,
  User,
  VisionAnalysisResult,
  VisionCapabilities,
} from '../types';

import { supabase } from '../lib/supabase';
import {
  buildClientIndustryReportCsv,
  getIndustryCsvFilename,
} from '../utils/csvReportExport';

// Backend base URL from env. Empty string = same origin. No secrets here.
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
export const LOCAL_AUTH_TOKEN_KEY = 'defectvision_session_token';

async function getAccessToken(): Promise<string | null> {
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) return data.session.access_token;
  }
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(LOCAL_AUTH_TOKEN_KEY) : null;
  } catch {
    return null;
  }
}

async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${url}`, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const rawText = await res.text();

  let data: any = null;
  let isJson = false;
  if (contentType.includes('json')) {
    try { data = JSON.parse(rawText); isJson = true; } catch { isJson = false; }
  }

  // Detect HTML / SPA fallback clearly instead of silently using it.
  const looksHtml =
    contentType.includes('text/html') ||
    /^\s*<(!doctype|html|\?xml)/i.test(rawText);
  const target = `${API_BASE || '(same origin / Vite proxy)'}${url}`;

  if (!res.ok) {
    const serverMsg =
      (isJson && (data?.error || data?.message)) ||
      `Request failed with status ${res.status}`;
    throw new Error(`${serverMsg} (HTTP ${res.status} at ${target})`);
  }

  if (looksHtml) {
    throw new Error(
      `API returned HTML instead of JSON for ${target} (HTTP ${res.status}). ` +
      `The Inspector backend is likely not running, or /api is not proxied to Express. ` +
      `Start it with "npm run server" (tsx server.ts; backend PORT=3000 unless PORT env is set) ` +
      `and ensure Vite proxies /api. No silent fallback.`,
    );
  }

  if (!isJson) {
    // Try a last parse only for JSON bodies mislabeled by content-type; else fail clearly.
    try { data = JSON.parse(rawText); isJson = true; } catch { /* fall through */ }
    if (!isJson) {
      throw new Error(
        `Expected JSON from ${target} but received ${contentType || 'unknown content-type'} (HTTP ${res.status}). No silent fallback.`,
      );
    }
  }

  if (data === null) {
    throw new Error(`Empty/non-JSON response from ${target} (HTTP ${res.status}).`);
  }
  return data as T;
}

export interface ConveyorInspectionEventPayload {
  id: string;
  bottleNumber: number;
  verdict: 'GOOD' | 'DEFECT';
  sourceMode: 'video_upload' | 'live_camera';
  timestampSec: number | null;
  displayTime: string;
  reason: string;
  details: string;
}

export interface ConveyorInspectionRunRecord {
  id: string;
  runId: string;
  sourceMode: 'video_upload' | 'live_camera';
  videoName: string;
  totalBottles: number;
  goodProducts: number;
  defectProducts: number;
  passYieldPct: number;
  eventLog: ConveyorInspectionEventPayload[];
  createdAt: string;
  updatedAt: string;
}

export interface ConveyorInspectionsSummary {
  totalRuns: number;
  totalBottles: number;
  goodProducts: number;
  defectProducts: number;
  passYieldPct: number;
}

const LOCAL_INSPECTIONS_KEY = 'defectvision_local_inspections';

function readLocalInspections(): ConveyorInspectionRunRecord[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(LOCAL_INSPECTIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalInspections(runs: ConveyorInspectionRunRecord[]) {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(LOCAL_INSPECTIONS_KEY, JSON.stringify(runs.slice(0, 100)));
  } catch {
    // ignore storage errors
  }
}

function summarizeConveyorRuns(inspections: ConveyorInspectionRunRecord[]): ConveyorInspectionsSummary {
  const totalBottles = inspections.reduce((s, r) => s + (r.totalBottles || 0), 0);
  const goodProducts = inspections.reduce((s, r) => s + (r.goodProducts || 0), 0);
  const defectProducts = inspections.reduce((s, r) => s + (r.defectProducts || 0), 0);
  const passYieldPct =
    totalBottles > 0 ? Number(((goodProducts / totalBottles) * 100).toFixed(1)) : 100;
  return {
    totalRuns: inspections.length,
    totalBottles,
    goodProducts,
    defectProducts,
    passYieldPct,
  };
}

export const api = {
  // Auth is handled by relative /api/auth/* with localStorage fallback
  me: () => apiRequest<{ user: User }>('/api/auth/me'),

  listConveyorInspections: async (): Promise<{
    inspections: ConveyorInspectionRunRecord[];
    summary: ConveyorInspectionsSummary;
  }> => {
    try {
      const remote = await apiRequest<{
        inspections: ConveyorInspectionRunRecord[];
        summary: ConveyorInspectionsSummary;
      }>('/api/inspections');
      const local = readLocalInspections();
      const merged = [...(remote.inspections || [])];
      for (const item of local) {
        if (!merged.some((r) => r.runId === item.runId)) {
          merged.push(item);
        }
      }
      merged.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      writeLocalInspections(merged);
      return { inspections: merged, summary: summarizeConveyorRuns(merged) };
    } catch {
      const local = readLocalInspections();
      return { inspections: local, summary: summarizeConveyorRuns(local) };
    }
  },

  saveConveyorInspection: async (payload: {
    runId: string;
    sourceMode: 'video_upload' | 'live_camera';
    videoName?: string;
    totalBottles: number;
    goodProducts: number;
    defectProducts: number;
    passYieldPct?: number;
    eventLog?: ConveyorInspectionEventPayload[];
  }): Promise<ConveyorInspectionRunRecord> => {
    const nowIso = new Date().toISOString();
    const localRecord: ConveyorInspectionRunRecord = {
      id: `run_local_${payload.runId}`,
      runId: payload.runId,
      sourceMode: payload.sourceMode,
      videoName: payload.videoName || 'Conveyor Run',
      totalBottles: payload.totalBottles,
      goodProducts: payload.goodProducts,
      defectProducts: payload.defectProducts,
      passYieldPct:
        payload.passYieldPct ??
        (payload.totalBottles > 0
          ? Number(((payload.goodProducts / payload.totalBottles) * 100).toFixed(1))
          : 100),
      eventLog: (payload.eventLog || []).slice(0, 100),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const existing = readLocalInspections();
    const idx = existing.findIndex((r) => r.runId === payload.runId);
    if (idx >= 0) existing[idx] = { ...existing[idx], ...localRecord, createdAt: existing[idx].createdAt };
    else existing.unshift(localRecord);
    writeLocalInspections(existing);

    try {
      const res = await apiRequest<{ inspection: ConveyorInspectionRunRecord }>('/api/inspections', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return res.inspection;
    } catch {
      return localRecord;
    }
  },

  getDashboardSummary: () => apiRequest<DashboardSummary>('/api/dashboard/summary'),

  getVisionCapabilities: () => apiRequest<VisionCapabilities>('/api/vision/capabilities'),

  analyzeInspection: (formData: FormData) =>
    apiRequest<VisionAnalysisResult>('/api/inspections/analyze', {
      method: 'POST',
      body: formData,
    }),

  listDetectedProducts: () =>
    apiRequest<{ products: DetectedProduct[] }>('/api/products/detected'),

  deleteDetectedProduct: (id: string) =>
    apiRequest<{ success: boolean }>(`/api/products/detected/${id}`, {
      method: 'DELETE',
    }),

  analyzeDefectHunterFrame: (formData: FormData) =>
    apiRequest<{ result: DefectHunterFrameResult; storedProduct?: DetectedProduct | null }>(
      '/api/defect-hunter/analyze-frame',
      {
        method: 'POST',
        body: formData,
      },
    ),

  listBatches: () => apiRequest<{ batches: InspectionBatch[] }>('/api/inspections/batches'),

  getBatch: (id: string) => apiRequest<{ batch: InspectionBatch }>(`/api/inspections/batches/${id}`),

  createBatch: (formData: FormData) =>
    apiRequest<{ batch: InspectionBatch }>('/api/inspections/batches', {
      method: 'POST',
      body: formData,
    }),

  processBatchItem: (batchId: string, formData: FormData) =>
    apiRequest<{
      batch: InspectionBatch;
      item: BatchInspectionItem;
      report: InspectionReport;
      analysis: VisionAnalysisResult;
    }>(`/api/inspections/batches/${batchId}/items`, {
      method: 'POST',
      body: formData,
    }),

  finalizeBatch: (batchId: string) =>
    apiRequest<{ batch: InspectionBatch }>(`/api/inspections/batches/${batchId}/finalize`, {
      method: 'POST',
    }),

  deleteBatch: (batchId: string) =>
    apiRequest<{ success: boolean }>(`/api/inspections/batches/${batchId}`, {
      method: 'DELETE',
    }),

  listReports: (params?: { search?: string; verdict?: string; productId?: string }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.verdict) query.set('verdict', params.verdict);
    if (params?.productId) query.set('productId', params.productId);
    const qs = query.toString();
    return apiRequest<{ reports: InspectionReport[] }>(
      `/api/inspections/reports${qs ? `?${qs}` : ''}`,
    );
  },

  getReport: (id: string) => apiRequest<{ report: InspectionReport }>(`/api/inspections/reports/${id}`),

  saveReport: (payload: {
    productId: string;
    productSku?: string;
    productName?: string;
    productCategory?: string;
    viewAngle?: string;
    originalImageUrl: string;
    actualImageUrl: string;
    diffOverlayUrl: string;
    diffImageUrl?: string | null;
    imageWidth: number;
    imageHeight: number;
    detectionEngine: 'yolo' | 'opencv_diff';
    modelName: string | null;
    aiEnrichmentModel?: string | null;
    alignmentApplied: boolean;
    lightingNormalized?: boolean;
    sensitivity: number;
    differencePercentage: number;
    regions: DefectRegion[];
    overallVerdict: OverallVerdict;
    verdictRationale?: string;
    severityCriteria?: Record<string, any>;
    expiryInspection?: ExpiryDateInspection | null;
    reviewerSummaryNotes: string;
    status: 'draft' | 'finalized';
  }) =>
    apiRequest<{ report: InspectionReport }>('/api/inspections/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateReport: (
    id: string,
    payload: {
      productId?: string;
      productSku?: string;
      productName?: string;
      productCategory?: string;
      viewAngle?: string;
      regions?: DefectRegion[];
      overallVerdict?: OverallVerdict;
      verdictRationale?: string;
      expiryInspection?: ExpiryDateInspection | null;
      reviewerSummaryNotes?: string;
      status?: 'draft' | 'finalized';
    },
  ) =>
    apiRequest<{ report: InspectionReport }>(`/api/inspections/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteReport: (id: string) =>
    apiRequest<{ success: boolean }>(`/api/inspections/reports/${id}`, {
      method: 'DELETE',
    }),

  downloadReport: (id: string, format: 'html' | 'json' | 'pdf', filename: string) =>
    downloadAuthedFile(`/api/inspections/reports/${id}/export?format=${format}`, filename),
  getExportUrl: (id: string, format: 'html' | 'json' | 'pdf') =>
    `${API_BASE}/api/inspections/reports/${id}/export?format=${format}`,
  exportReportsCsv: async (
    params: { search?: string; verdict?: string } = {},
    fallbackReports: InspectionReport[] = [],
  ): Promise<{ filename: string; usedOfflineFallback: boolean }> => {
    const filename = getIndustryCsvFilename();
    const sp = new URLSearchParams();
    if (params.search) sp.set('search', params.search);
    if (params.verdict && params.verdict !== 'all') sp.set('verdict', params.verdict);
    const qs = sp.toString();
    const url = `${API_BASE}/api/reports/export-csv${qs ? `?${qs}` : ''}`;

    try {
      const token = await getAccessToken();
      const headers = new Headers();
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const res = await fetch(url, { headers });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) {
          triggerBlobDownload(blob, filename);
          return { filename, usedOfflineFallback: false };
        }
      }
      if (res.status === 404 && fallbackReports.length === 0) {
        throw new Error('No inspection logs available to export yet.');
      }
      if (res.status >= 400 && res.status < 500 && fallbackReports.length === 0) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || 'No inspection logs available to export yet.');
      }
    } catch (err: any) {
      if (fallbackReports.length === 0) {
        throw new Error(err?.message || 'No inspection logs available to export yet.');
      }
    }

    if (fallbackReports.length === 0) {
      throw new Error('No inspection logs available to export yet.');
    }
    const csv = buildClientIndustryReportCsv(fallbackReports);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, filename);
    return { filename, usedOfflineFallback: true };
  },
};


/** Trigger a browser download from a Blob (no HTML fallback). */
function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'download';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Authenticated download (requirement: don't expose keys; don't return HTML).
 * `<a href>` can't send Authorization, so we fetch with the Supabase token,
 * verify a real file response, then save a Blob. No silent fallback.
 */
export async function downloadAuthedFile(url: string, filename: string, options: RequestInit = {}): Promise<void> {
  const token = await getAccessToken();
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${API_BASE}${url}`, { ...options, headers });
  if (!res.ok) {
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    let msg = `Download failed (HTTP ${res.status}).`;
    if (contentType.includes('json')) { try { const j = JSON.parse(text); msg = j?.error || j?.message || msg; } catch { /* */ } }
    else if (/^\s*<(!doctype|html|\?xml)/i.test(text)) msg = `Download returned HTML instead of a file (HTTP ${res.status}). Backend/auth misconfigured.`;
    throw new Error(msg);
  }
  const blob = await res.blob();
  if (blob.size === 0) throw new Error('Download returned an empty file.');
  triggerBlobDownload(blob, filename);
}