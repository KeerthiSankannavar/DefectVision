import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsPDF } from 'jspdf';
import sharp from 'sharp';
import type { DefectRegion, InspectionReportRecord, OverallVerdict } from '../types.ts';

export interface ServerPdfInput {
  report: InspectionReportRecord;
  regions?: DefectRegion[];
  overallVerdict?: OverallVerdict;
  summaryNotes?: string;
}

interface LoadedImageData {
  dataUrl: string;
  width: number;
  height: number;
}

const COLORS = {
  obsidian: [14, 13, 11] as [number, number, number],
  cream: [248, 245, 238] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  border: [228, 222, 201] as [number, number, number],
  textDark: [23, 21, 15] as [number, number, number],
  textMuted: [110, 103, 90] as [number, number, number],
  textLight: [243, 238, 227] as [number, number, number],
  gold: [168, 132, 62] as [number, number, number],
  goldBright: [201, 164, 92] as [number, number, number],
  emerald: [47, 122, 100] as [number, number, number],
  burgundy: [155, 52, 70] as [number, number, number],
  crimson: [100, 17, 34] as [number, number, number],
  amber: [186, 124, 42] as [number, number, number],
};

function formatVerdictLabel(verdict: OverallVerdict | string | null | undefined): string {
  const s = String(verdict || '').toLowerCase();
  if (s === 'pass') return 'PASS';
  if (s === 'fail') return 'FAIL';
  if (s === 'manual_review' || s === 'conditional') return 'MANUAL REVIEW';
  return 'PENDING';
}

function getVerdictColor(verdict: OverallVerdict): [number, number, number] {
  if (verdict === 'pass') return COLORS.emerald;
  if (verdict === 'fail') return COLORS.burgundy;
  return COLORS.gold;
}

function getSeverityColor(severity: string | null | undefined): [number, number, number] {
  const s = (severity || '').toLowerCase();
  if (s === 'critical') return COLORS.crimson;
  if (s === 'high') return COLORS.burgundy;
  if (s === 'moderate' || s === 'medium') return COLORS.amber;
  if (s === 'low') return COLORS.emerald;
  return COLORS.textMuted;
}

function sanitizeText(value: unknown, fallback = '-'): string {
  const text = String(value ?? '')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 0 ? text : fallback;
}

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FRONTEND_DIR = path.resolve(BACKEND_DIR, '..', 'frontend');

function resolveSafeLocalImagePath(urlOrPath: string): string | null {
  if (!urlOrPath || urlOrPath.startsWith('data:') || /^https?:\/\//i.test(urlOrPath)) {
    return null;
  }
  const clean = urlOrPath.split('?')[0].replace(/^\/+/, '');
  const allowedRoots = [
    { root: path.resolve(BACKEND_DIR, 'uploads'), candidate: path.resolve(BACKEND_DIR, clean) },
    { root: path.resolve(FRONTEND_DIR, 'src', 'assets'), candidate: path.resolve(FRONTEND_DIR, clean) },
  ];
  for (const entry of allowedRoots) {
    if (entry.candidate.startsWith(entry.root + path.sep) && fs.existsSync(entry.candidate)) {
      return entry.candidate;
    }
  }
  return null;
}

async function loadImageAsJpegServer(urlOrPath: string | null | undefined): Promise<LoadedImageData | null> {
  if (!urlOrPath) return null;
  try {
    let rawBuffer: Buffer | null = null;
    if (urlOrPath.startsWith('data:image/')) {
      const commaIdx = urlOrPath.indexOf(',');
      if (commaIdx > 0) {
        rawBuffer = Buffer.from(urlOrPath.slice(commaIdx + 1), 'base64');
      }
    } else {
      const localPath = resolveSafeLocalImagePath(urlOrPath);
      if (localPath) {
        rawBuffer = fs.readFileSync(localPath);
      }
    }
    if (!rawBuffer || rawBuffer.length === 0) return null;

    const { data, info } = await sharp(rawBuffer)
      .rotate()
      .resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: { r: 14, g: 13, b: 11 } })
      .jpeg({ quality: 84 })
      .toBuffer({ resolveWithObject: true });

    return {
      dataUrl: `data:image/jpeg;base64,${data.toString('base64')}`,
      width: Math.max(1, info.width),
      height: Math.max(1, info.height),
    };
  } catch {
    return null;
  }
}

export async function generateServerInspectionPdf({
  report,
  regions: overrideRegions,
  overallVerdict: overrideVerdict,
  summaryNotes: overrideNotes,
}: ServerPdfInput): Promise<{ buffer: Buffer; filename: string }> {
  const regions = Array.isArray(overrideRegions)
    ? overrideRegions
    : Array.isArray(report.regions)
      ? report.regions
      : [];
  const overallVerdict: OverallVerdict = overrideVerdict || report.overallVerdict || 'pending';
  const summaryNotes =
    typeof overrideNotes === 'string' ? overrideNotes : report.reviewerSummaryNotes || '';

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const footerSpace = 14;
  let y = 0;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - footerSpace) {
      doc.addPage();
      doc.setFillColor(...COLORS.obsidian);
      doc.rect(0, 0, pageWidth, 12, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.goldBright);
      doc.text('DEFECTVISION', margin, 7.8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLORS.textLight);
      doc.text(
        `${sanitizeText(report.reportCode)}  |  ${sanitizeText(report.productSku)} - ${sanitizeText(report.productName)}`,
        pageWidth - margin,
        7.8,
        { align: 'right' },
      );
      y = 18;
    }
  };

  const [origImg, actualImg, diffOverlayImg, diffMapImg] = await Promise.all([
    loadImageAsJpegServer(report.originalImageUrl),
    loadImageAsJpegServer(report.actualImageUrl),
    loadImageAsJpegServer(report.diffOverlayUrl),
    report.diffImageUrl ? loadImageAsJpegServer(report.diffImageUrl) : Promise.resolve(null),
  ]);

  // ===== PAGE 1 HEADER BANNER =====
  doc.setFillColor(...COLORS.obsidian);
  doc.rect(0, 0, pageWidth, 34, 'F');

  doc.setFillColor(...COLORS.goldBright);
  doc.rect(0, 34, pageWidth, 1.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...COLORS.textLight);
  doc.text('DEFECT', margin, 13);
  const defectWidth = doc.getTextWidth('DEFECT');
  doc.setTextColor(...COLORS.goldBright);
  doc.text('VISION', margin + defectWidth, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(185, 178, 164);
  doc.text('INDUSTRIAL QUALITY INSPECTION REPORT', margin, 19.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.white);
  doc.text(sanitizeText(report.productName, 'Industrial Component'), margin, 27.5);

  const verdictText = `STATUS: ${formatVerdictLabel(overallVerdict)}`;
  const verdictColor = getVerdictColor(overallVerdict);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const badgeW = Math.max(40, doc.getTextWidth(verdictText) + 10);
  const badgeX = pageWidth - margin - badgeW;
  doc.setFillColor(...verdictColor);
  doc.roundedRect(badgeX, 9.5, badgeW, 8.5, 1.8, 1.8, 'F');
  doc.setTextColor(...COLORS.white);
  doc.text(verdictText, badgeX + badgeW / 2, 15.1, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLORS.goldBright);
  doc.text(
    `${sanitizeText(report.reportCode)}  |  ${(report.viewAngle || 'front').toUpperCase()} VIEW  |  ${sanitizeText(report.status, 'DRAFT').toUpperCase()}`,
    pageWidth - margin,
    24.5,
    { align: 'right' },
  );
  doc.setTextColor(185, 178, 164);
  doc.text(
    `Date & Time: ${report.createdAt ? new Date(report.createdAt).toLocaleString() : new Date().toLocaleString()}`,
    pageWidth - margin,
    29.5,
    { align: 'right' },
  );

  y = 42;

  // ===== SECTION 1: PRODUCT & INSPECTION OVERVIEW =====
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.textDark);
  doc.text('1. Product & Inspection Overview', margin, y);
  y += 3;

  const activeRegions = regions.filter((r) => r.status !== 'rejected');
  const critCount = activeRegions.filter((r) => r.severity === 'critical').length;
  const highCount = activeRegions.filter((r) => r.severity === 'high').length;
  const modCount = activeRegions.filter((r) => r.severity === 'moderate').length;
  const lowCount = activeRegions.filter((r) => r.severity === 'low').length;

  const engineLabel =
    report.detectionEngine === 'yolo'
      ? `YOLO (${sanitizeText(report.modelName, 'Configured Model')})`
      : report.aiEnrichmentModel
        ? `Aligned CV + ${sanitizeText(report.aiEnrichmentModel)}`
        : 'Aligned CV Visual Difference';

  const metaRows: Array<[string, string, string, string]> = [
    [
      'Product Name',
      sanitizeText(report.productName),
      'Model / SKU',
      sanitizeText(report.productSku),
    ],
    [
      'Category',
      sanitizeText(report.productCategory, 'Industrial Product'),
      'Inspector / View',
      `${sanitizeText(report.inspectorName, 'Inspector')} | ${(report.viewAngle || 'front').toUpperCase()}`,
    ],
    [
      'Pipeline',
      engineLabel,
      'Difference Area',
      `${Number(report.differencePercentage || 0).toFixed(2)}% (Norm: ${report.lightingNormalized !== false ? 'Yes' : 'No'})`,
    ],
  ];

  const exp = report.expiryInspection;
  if (
    exp &&
    (exp.status !== 'not_applicable' ||
      exp.ocrApplied ||
      exp.detectedExpiryText ||
      exp.manufacturingDateText ||
      exp.batchLotCode)
  ) {
    const expValue = exp.detectedExpiryText
      ? `${sanitizeText(exp.detectedExpiryText)}${exp.parsedExpiryIsoDate ? ` (${exp.parsedExpiryIsoDate})` : ''} - ${sanitizeText(exp.displayStatusLabel || exp.status.replace('_', ' ').toUpperCase())}`
      : sanitizeText(exp.displayStatusLabel || exp.status.replace('_', ' ').toUpperCase());
    const extraMeta = [
      exp.manufacturingDateText ? `MFG: ${sanitizeText(exp.manufacturingDateText)}` : null,
      exp.batchLotCode ? `Lot: ${sanitizeText(exp.batchLotCode)}` : null,
      exp.mrpText ? `MRP: ${sanitizeText(exp.mrpText)}` : null,
      exp.daysRemaining !== null && exp.daysRemaining !== undefined
        ? exp.daysRemaining >= 0
          ? `${exp.daysRemaining}d left`
          : `${Math.abs(exp.daysRemaining)}d expired`
        : null,
    ]
      .filter(Boolean)
      .join(' | ');
    metaRows.push([
      'OCR Expiry',
      expValue,
      'MFG / Lot / Rem',
      extraMeta || sanitizeText(exp.referenceExpiryText, '-'),
    ]);
  }

  const metaCardH = metaRows.length * 7.8 + 4;
  doc.setFillColor(...COLORS.cream);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentWidth, metaCardH, 2, 2, 'FD');

  const halfW = contentWidth / 2;
  let rowY = y + 5.8;
  for (const [k1, v1, k2, v2] of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.textMuted);
    doc.text(k1.toUpperCase(), margin + 3.5, rowY);
    doc.text(k2.toUpperCase(), margin + halfW + 3.5, rowY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.0);
    doc.setTextColor(...COLORS.textDark);
    const v1Text = doc.splitTextToSize(v1, halfW - 33)[0] || v1;
    const v2Text = doc.splitTextToSize(v2, halfW - 33)[0] || v2;
    doc.text(v1Text, margin + 30, rowY);
    doc.text(v2Text, margin + halfW + 30, rowY);
    rowY += 7.8;
  }

  y += metaCardH + 4;

  const kpis = [
    { label: 'TOTAL DEFECTS', value: String(activeRegions.length), accent: COLORS.textDark },
    { label: 'CRITICAL / HIGH', value: `${critCount} / ${highCount}`, accent: COLORS.burgundy },
    { label: 'MODERATE', value: String(modCount), accent: COLORS.amber },
    { label: 'LOW', value: String(lowCount), accent: COLORS.emerald },
    {
      label: 'OVERALL STATUS',
      value: formatVerdictLabel(overallVerdict),
      accent: verdictColor,
    },
  ];
  const kpiGap = 2.5;
  const kpiW = (contentWidth - kpiGap * (kpis.length - 1)) / kpis.length;
  const kpiH = 15;

  kpis.forEach((kpi, idx) => {
    const kx = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(...COLORS.white);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(kx, y, kpiW, kpiH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.textMuted);
    doc.text(kpi.label, kx + kpiW / 2, y + 5.2, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.6);
    doc.setTextColor(...kpi.accent);
    doc.text(kpi.value, kx + kpiW / 2, y + 11.8, { align: 'center' });
  });

  y += kpiH + 7;

  // ===== SECTION 2: VISUAL EVIDENCE =====
  ensureSpace(64);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.textDark);
  doc.text('2. Reference, Test & Difference Visual Evidence', margin, y);
  y += 3.5;

  const imageSlots = [
    {
      title: 'Master / Reference Image',
      url: report.originalImageUrl,
      loaded: origImg,
    },
    {
      title: 'Test / Inspected Image',
      url: report.actualImageUrl,
      loaded: actualImg,
    },
    {
      title: diffMapImg ? 'Difference Map Image' : 'Difference Heatmap Overlay',
      url: report.diffImageUrl || report.diffOverlayUrl,
      loaded: diffMapImg || diffOverlayImg,
    },
  ];

  const imgGap = 3.5;
  const cardW = (contentWidth - imgGap * 2) / 3;
  const imgBoxH = 34;
  const cardH = imgBoxH + 17;

  imageSlots.forEach((slot, idx) => {
    const cx = margin + idx * (cardW + imgGap);
    doc.setFillColor(...COLORS.cream);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(cx, y, cardW, cardH, 1.8, 1.8, 'FD');

    doc.setFillColor(...COLORS.obsidian);
    doc.rect(cx + 1.5, y + 1.5, cardW - 3, imgBoxH, 'F');

    if (slot.loaded) {
      const boxW = cardW - 3;
      const aspect = slot.loaded.width / Math.max(1, slot.loaded.height);
      let drawW = boxW;
      let drawH = boxW / aspect;
      if (drawH > imgBoxH) {
        drawH = imgBoxH;
        drawW = imgBoxH * aspect;
      }
      const dx = cx + 1.5 + (boxW - drawW) / 2;
      const dy = y + 1.5 + (imgBoxH - drawH) / 2;
      doc.addImage(slot.loaded.dataUrl, 'JPEG', dx, dy, drawW, drawH);
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(180, 175, 165);
      doc.text('Preview unavailable', cx + cardW / 2, y + 1.5 + imgBoxH / 2, {
        align: 'center',
      });
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.textDark);
    doc.text(slot.title, cx + 2, y + imgBoxH + 6);

    doc.setFont('courier', 'normal');
    doc.setFontSize(6.1);
    doc.setTextColor(...COLORS.textMuted);
    const refLines = doc.splitTextToSize(sanitizeText(slot.url, 'No image path'), cardW - 4);
    doc.text(refLines.slice(0, 2), cx + 2, y + imgBoxH + 10);
  });

  y += cardH + 7;

  // ===== SECTION 3: OVERALL STATUS & INSPECTOR NOTES =====
  const rationaleLine = report.verdictRationale ? `${report.verdictRationale}\n` : '';
  const notesText = sanitizeText(
    `${rationaleLine}${summaryNotes || ''}`,
    'No summary notes recorded for this inspection.',
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  const wrappedNotes = doc.splitTextToSize(notesText, contentWidth - 8);
  const notesBoxH = Math.max(16, wrappedNotes.length * 4.3 + 8);

  ensureSpace(notesBoxH + 12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.textDark);
  doc.text('3. Overall Inspection Disposition & Summary', margin, y);
  y += 3.5;

  doc.setFillColor(...COLORS.cream);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(margin, y, contentWidth, notesBoxH, 1.8, 1.8, 'FD');

  doc.setFillColor(...COLORS.gold);
  doc.rect(margin, y, 1.6, notesBoxH, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(...COLORS.textDark);
  doc.text(wrappedNotes, margin + 5, y + 6);

  y += notesBoxH + 7;

  // ===== SECTION 4: DETAILED DEFECT FINDINGS =====
  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.textDark);
  doc.text(`4. Detailed Defect & Conformity Findings (${regions.length})`, margin, y);
  y += 4;

  if (regions.length === 0) {
    doc.setFillColor(...COLORS.cream);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(margin, y, contentWidth, 14, 1.8, 1.8, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(...COLORS.emerald);
    doc.text(
      'No defects or conformity mismatches detected against Master Reference.',
      margin + 4,
      y + 8.5,
    );
    y += 18;
  } else {
    regions.forEach((region, index) => {
      const catText = sanitizeText(region.defectCategory, 'Unclassified');
      const clsText = sanitizeText(region.classification, 'Unclassified Visual Difference');
      const sevText = region.severity ? region.severity.toUpperCase() : 'UNRATED';
      const confText =
        typeof region.confidence === 'number' ? `${(region.confidence * 100).toFixed(1)}%` : 'N/A';
      const locText = sanitizeText(
        region.locationDescription || region.areaName,
        'Detected Region',
      );
      const expectedText = sanitizeText(
        region.expectedCondition,
        'Conforms to Master Reference standard.',
      );
      const actualText = sanitizeText(
        region.actualCondition || region.evidenceNote,
        'Visual deviation observed.',
      );
      const actionText = sanitizeText(
        region.recommendedAction || region.reviewerNotes,
        'Review unit and confirm disposition.',
      );
      const measText = sanitizeText(region.measurementStatus, 'Measurement unavailable');

      const expLines = doc.splitTextToSize(`Expected: ${expectedText}`, contentWidth - 8);
      const actLines = doc.splitTextToSize(`Observed: ${actualText}`, contentWidth - 8);
      const recLines = doc.splitTextToSize(`Action: ${actionText}`, contentWidth - 8);
      const locLines = doc.splitTextToSize(
        `Section / Location: ${sanitizeText(region.areaName, 'Region')} - ${locText}  |  Measurement: ${measText}`,
        contentWidth - 8,
      );

      const blockH =
        12 + (expLines.length + actLines.length + recLines.length + locLines.length) * 3.9 + 5;

      ensureSpace(blockH + 3);

      doc.setFillColor(...(index % 2 === 0 ? COLORS.white : COLORS.cream));
      doc.setDrawColor(...COLORS.border);
      doc.roundedRect(margin, y, contentWidth, blockH, 1.6, 1.6, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...COLORS.textDark);
      const headerStr = `#${index + 1}  ${clsText}${region.isConformityIssue ? ' [Conformity]' : ''}`;
      doc.text(doc.splitTextToSize(headerStr, contentWidth - 72)[0], margin + 3.5, y + 5.8);

      const sevColor = getSeverityColor(region.severity);
      doc.setFillColor(...sevColor);
      doc.roundedRect(pageWidth - margin - 52, y + 2.3, 21, 5.2, 1, 1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...COLORS.white);
      doc.text(sevText, pageWidth - margin - 41.5, y + 5.8, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...COLORS.textMuted);
      doc.text(
        `Conf: ${confText} | ${sanitizeText(region.status, 'pending').toUpperCase()}`,
        pageWidth - margin - 3,
        y + 5.8,
        { align: 'right' },
      );

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...COLORS.gold);
      doc.text(`Category: ${catText}`, margin + 3.5, y + 10.4);

      let cy = y + 14.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.7);
      doc.setTextColor(...COLORS.textMuted);
      doc.text(locLines, margin + 3.5, cy);
      cy += locLines.length * 3.9;

      doc.setTextColor(...COLORS.textDark);
      doc.text(expLines, margin + 3.5, cy);
      cy += expLines.length * 3.9;

      doc.text(actLines, margin + 3.5, cy);
      cy += actLines.length * 3.9;

      doc.setFont('helvetica', 'bold');
      doc.text(recLines, margin + 3.5, cy);

      y += blockH + 3;
    });
  }

  // ===== PAGE FOOTERS =====
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 10.5, pageWidth - margin, pageHeight - 10.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.textMuted);
    doc.text(
      `DEFECTVISION Quality Inspection Report  |  ${sanitizeText(report.reportCode)}  |  ${sanitizeText(report.productSku)}`,
      margin,
      pageHeight - 6.2,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 6.2, {
      align: 'right',
    });
  }

  const safeCode = (report.reportCode || report.id || 'inspection').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `${safeCode}_inspection_report.pdf`;
  const buffer = Buffer.from(doc.output('arraybuffer'));
  return { buffer, filename };
}
