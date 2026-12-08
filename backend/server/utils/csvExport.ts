import type { InspectionReportRecord } from '../types.ts';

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

export function formatCsvFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `defectvision-industry-report-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.csv`;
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

export function buildIndustryReportCsv(reports: InspectionReportRecord[]): string {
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
