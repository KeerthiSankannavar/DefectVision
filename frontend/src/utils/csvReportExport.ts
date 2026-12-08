import type { InspectionBatch, InspectionReport } from '../types';

export interface BatchShiftProductionRow {
  batchId: string;
  date: string;
  shiftLine: string;
  productsProduced: number;
  goodProducts: number;
  defectProducts: number;
  defectRatePct: string;
}

export const BASELINE_BATCH_PRODUCTION_LOGS: readonly BatchShiftProductionRow[] = [
  {
    batchId: 'DV-BATCH-2026-1206-A',
    date: '2026-12-06',
    shiftLine: 'Morning Shift · Line 01',
    productsProduced: 48500,
    goodProducts: 48392,
    defectProducts: 108,
    defectRatePct: '0.22%',
  },
  {
    batchId: 'DV-BATCH-2026-1205-B',
    date: '2026-12-05',
    shiftLine: 'Night Shift · Line 02',
    productsProduced: 146400,
    goodProducts: 146034,
    defectProducts: 366,
    defectRatePct: '0.25%',
  },
  {
    batchId: 'DV-BATCH-2026-1204-A',
    date: '2026-12-04',
    shiftLine: 'Morning Shift · Line 01',
    productsProduced: 158000,
    goodProducts: 157605,
    defectProducts: 395,
    defectRatePct: '0.25%',
  },
  {
    batchId: 'DV-BATCH-2026-1203-B',
    date: '2026-12-03',
    shiftLine: 'Evening Shift · Line 02',
    productsProduced: 152000,
    goodProducts: 151620,
    defectProducts: 380,
    defectRatePct: '0.25%',
  },
  {
    batchId: 'DV-BATCH-2026-1202-A',
    date: '2026-12-02',
    shiftLine: 'Morning Shift · Line 01',
    productsProduced: 156000,
    goodProducts: 155610,
    defectProducts: 390,
    defectRatePct: '0.25%',
  },
  {
    batchId: 'DV-BATCH-2026-1201-B',
    date: '2026-12-01',
    shiftLine: 'Night Shift · Line 02',
    productsProduced: 152000,
    goodProducts: 151592,
    defectProducts: 408,
    defectRatePct: '0.27%',
  },
];

export const BATCH_SHIFT_CSV_HEADERS = [
  'Batch ID',
  'Date',
  'Shift / Line',
  'No. of Products Produced',
  'No. of Good Products',
  'No. of Defect Products',
  'Defect Rate (%)',
] as const;

export const INDUSTRY_CSV_HEADERS = [
  'Inspection ID',
  'Timestamp',
  'Batch Code',
  'Product Name',
  'Cap & Seal Status',
  'Fill Level (ml)',
  'Bottle Body Condition',
  'Label & OCR Status',
  'Expiry Date (EXP)',
  'Defect Type',
  'SSIM Score (%)',
  'Final Verdict',
] as const;

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const normalized = raw.replace(/\r\n|\r|\n/g, ' ');
  if (/[",]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function formatExcelTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatExcelDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function getIndustryCsvFilename(
  prefix = 'defectvision-batch-production-report',
  date = new Date(),
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.csv`;
}

export function mapBatchToProductionRow(batch: InspectionBatch): BatchShiftProductionRow {
  const produced = Math.max(0, Number(batch.completedCount || batch.totalItems || 0));
  const good = Math.max(0, Number(batch.passCount || 0));
  const defective = Math.max(0, produced - good);
  const rate = produced > 0 ? ((defective / produced) * 100).toFixed(2) : '0.00';
  return {
    batchId: batch.batchCode || batch.id,
    date: formatExcelDate(batch.createdAt),
    shiftLine: `${batch.productName || 'Production Batch'} · ${(batch.viewAngle || 'front').toUpperCase()} Line`,
    productsProduced: produced,
    goodProducts: good,
    defectProducts: defective,
    defectRatePct: `${rate}%`,
  };
}

export function buildBatchProductionCsv(rows: readonly BatchShiftProductionRow[]): string {
  const headerLine = BATCH_SHIFT_CSV_HEADERS.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) =>
    [
      row.batchId,
      row.date,
      row.shiftLine,
      row.productsProduced,
      row.goodProducts,
      row.defectProducts,
      row.defectRatePct,
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function downloadCsvContent(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function summarizeReportVerdict(verdict: string): string {
  switch (verdict) {
    case 'pass':
      return 'PASS';
    case 'fail':
      return 'FAIL';
    case 'manual_review':
    case 'conditional':
      return 'MANUAL REVIEW';
    default:
      return 'PENDING';
  }
}

export function buildClientIndustryReportCsv(reports: InspectionReport[]): string {
  const headerLine = INDUSTRY_CSV_HEADERS.map(escapeCsvCell).join(',');

  const dataLines = reports.map((rep) => {
    const regions = Array.isArray(rep.regions) ? rep.regions : [];
    const capRegion = regions.find((r) =>
      /cap|seal|closure|lid|neck/i.test(`${r.areaName} ${r.classification}`),
    );
    const fillRegion = regions.find((r) =>
      /fill|level|volume|liquid|underfill|overfill/i.test(`${r.areaName} ${r.classification}`),
    );
    const bodyRegion = regions.find((r) =>
      /body|glass|crack|dent|scratch|surface|chip/i.test(`${r.areaName} ${r.classification}`),
    );
    const labelRegion = regions.find((r) =>
      /label|print|ocr|text|barcode|date|skew/i.test(`${r.areaName} ${r.classification}`),
    );

    const capSealStatus = capRegion ? `Issue: ${capRegion.classification}` : 'OK';
    const volMatch = `${rep.productName} ${rep.productCategory}`.match(/(\d{2,4})\s*ml/i);
    const fillLevel = fillRegion
      ? `Out of Spec (${fillRegion.classification})`
      : volMatch
        ? `${volMatch[1]} ml`
        : '250 ml (Optimal)';
    const bodyCondition = bodyRegion ? `Defect: ${bodyRegion.classification}` : 'Intact';
    const ocrStatus =
      rep.expiryInspection?.displayStatusLabel ||
      (labelRegion ? `Check: ${labelRegion.classification}` : 'Verified');
    const expiryDate =
      rep.expiryInspection?.parsedExpiryIsoDate ||
      rep.expiryInspection?.detectedExpiryText ||
      'N/A';
    const defectType =
      regions.length > 0 ? regions.map((r) => r.classification).join('; ') : 'None';
    const ssimScore = Math.max(
      0,
      Math.min(100, 100 - Number(rep.differencePercentage || 0)),
    ).toFixed(1);

    const row = [
      rep.reportCode || rep.id,
      formatExcelTimestamp(rep.createdAt),
      rep.expiryInspection?.batchLotCode || rep.productSku || 'N/A',
      rep.productName || 'Inspected Bottle',
      capSealStatus,
      fillLevel,
      bodyCondition,
      ocrStatus,
      expiryDate,
      defectType,
      ssimScore,
      summarizeReportVerdict(rep.overallVerdict),
    ];
    return row.map(escapeCsvCell).join(',');
  });

  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}
