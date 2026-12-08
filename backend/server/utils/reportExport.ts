import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DefectRegion, InspectionReportRecord } from '../types.ts';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FRONTEND_DIR = path.resolve(BACKEND_DIR, '..', 'frontend');

function toDataUri(urlPath: string): string {
  if (!urlPath) return '';
  if (urlPath.startsWith('data:')) return urlPath;
  const clean = urlPath.replace(/^\/+/, '');
  const backendAbs = path.join(BACKEND_DIR, clean);
  const frontendAbs = path.join(FRONTEND_DIR, clean);
  const abs = fs.existsSync(backendAbs) ? backendAbs : frontendAbs;
  if (!fs.existsSync(abs)) return urlPath;
  const ext = path.extname(abs).toLowerCase().replace('.', '');
  const mime =
    ext === 'png'
      ? 'image/png'
      : ext === 'webp'
        ? 'image/webp'
        : 'image/jpeg';
  const buf = fs.readFileSync(abs);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function boxColor(r: DefectRegion): string {
  if (r.status === 'rejected') return '#94A3B8';
  if (r.severity === 'critical') return '#9F1239';
  if (r.severity === 'high') return '#E11D48';
  if (r.severity === 'moderate') return '#F59E0B';
  return '#10B981';
}

function formatVerdict(v: string): string {
  const s = (v || '').toLowerCase();
  if (s === 'pass') return 'PASS';
  if (s === 'fail') return 'FAIL';
  if (s === 'manual_review' || s === 'conditional') return 'MANUAL REVIEW';
  return 'PENDING';
}

function buildAnnotatedSvgBoxes(report: InspectionReportRecord): string {
  const w = report.imageWidth || 960;
  const h = report.imageHeight || 720;
  const rects = report.regions
    .map((r, idx) => {
      const x = (r.bbox.x * w).toFixed(1);
      const y = (r.bbox.y * h).toFixed(1);
      const bw = (r.bbox.width * w).toFixed(1);
      const bh = (r.bbox.height * h).toFixed(1);
      const color = boxColor(r);
      const dash = r.status === 'rejected' ? 'stroke-dasharray="6 4"' : '';
      const labelY = Math.max(18, r.bbox.y * h - 6).toFixed(1);
      const labelText = `#${idx + 1} ${esc(r.areaName || 'Region')}`;
      return `
        <rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="none" stroke="${color}" stroke-width="3" ${dash} />
        <rect x="${x}" y="${Number(labelY) - 14}" width="${Math.max(44, labelText.length * 7.2)}" height="18" fill="${color}" rx="2" />
        <text x="${Number(x) + 4}" y="${Number(labelY) - 1}" fill="#ffffff" font-size="11" font-family="ui-monospace, SFMono-Regular, monospace" font-weight="700">${labelText}</text>
      `;
    })
    .join('');

  return `<svg class="bbox-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${rects}</svg>`;
}

export function generateHtmlReportDossier(report: InspectionReportRecord): string {
  const refUri = toDataUri(report.originalImageUrl);
  const actUri = toDataUri(report.actualImageUrl);
  const overlayUri = toDataUri(report.diffOverlayUrl);
  const diffImgUri = report.diffImageUrl ? toDataUri(report.diffImageUrl) : '';

  const engineLabel =
    report.detectionEngine === 'yolo'
      ? `Trained YOLO Model (${esc(report.modelName || 'Custom Weights')})`
      : report.aiEnrichmentModel
        ? `Aligned CV + AI Vision (${esc(report.aiEnrichmentModel)})`
        : 'Aligned Computer Vision Difference Engine';

  const activeRegions = report.regions.filter((r) => r.status !== 'rejected');
  const severitySummary = {
    critical: activeRegions.filter((r) => r.severity === 'critical').length,
    high: activeRegions.filter((r) => r.severity === 'high').length,
    moderate: activeRegions.filter((r) => r.severity === 'moderate').length,
    low: activeRegions.filter((r) => r.severity === 'low').length,
  };

  const rowsHtml = report.regions
    .map(
      (r, idx) => `
      <tr>
        <td class="mono">#${idx + 1}</td>
        <td>
          <strong>${esc(r.defectCategory || 'Unclassified')}</strong><br/>
          <span>${esc(r.classification)}</span>
          ${r.isConformityIssue ? '<div style="font-size:10px;color:#F59E0B;font-weight:600;">Conformity Issue</div>' : ''}
        </td>
        <td>
          <strong>${esc(r.areaName || 'Detected Region')}</strong><br/>
          <span class="mono" style="font-size:10px;color:#64748B;">${esc(r.locationDescription || `x:${(r.bbox.x * 100).toFixed(1)}% y:${(r.bbox.y * 100).toFixed(1)}%`)}</span>
        </td>
        <td><span class="sev sev-${esc(r.severity || 'none')}">${esc(r.severity ? r.severity.toUpperCase() : 'UNASSIGNED')}</span></td>
        <td class="mono">${r.confidence !== null ? `${(r.confidence * 100).toFixed(1)}%` : 'N/A'}</td>
        <td>
          <div><strong>Expected:</strong> ${esc(r.expectedCondition || 'Matches Master Reference')}</div>
          <div style="margin-top:3px;"><strong>Observed:</strong> ${esc(r.actualCondition || r.evidenceNote || '—')}</div>
          <div style="margin-top:3px;color:#64748B;"><strong>Measurement:</strong> ${esc(r.measurementStatus || 'Measurement unavailable')}</div>
        </td>
        <td>${esc(r.recommendedAction || r.reviewerNotes || 'Review unit and confirm disposition')}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>DEFECTVISION Inspection Report ${esc(report.reportCode)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #F1F5F9; color: #0F172A; margin: 0; padding: 32px; line-height: 1.5; }
    .container { max-width: 1180px; margin: 0 auto; background: #FFFFFF; border: 1px solid #CBD5E1; padding: 36px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #0F172A; padding-bottom: 20px; margin-bottom: 24px; }
    .brand { font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #F59E0B; font-weight: 700; }
    h1 { margin: 6px 0 4px; font-size: 24px; }
    .meta { font-size: 12px; color: #64748B; }
    .verdict { font-size: 13px; font-weight: 700; padding: 8px 16px; border: 1.5px solid #0F172A; text-transform: uppercase; white-space: nowrap; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 24px; }
    .stat { border: 1px solid #CBD5E1; padding: 12px 14px; background: #F1F5F9; }
    .stat-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #64748B; }
    .stat-value { font-size: 18px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .images { display: grid; grid-template-columns: repeat(${diffImgUri ? 4 : 3}, 1fr); gap: 12px; margin-bottom: 26px; }
    .img-card { border: 1px solid #CBD5E1; padding: 10px; background: #0F172A; color: #F8FAFC; }
    .img-stage { position: relative; width: 100%; height: 200px; background: #090C12; overflow: hidden; }
    .img-stage img, .img-stage .bbox-svg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
    .img-caption { font-size: 11px; margin-top: 8px; color: #F59E0B; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-top: 12px; }
    th, td { border-bottom: 1px solid #CBD5E1; padding: 9px 7px; text-align: left; vertical-align: top; }
    th { background: #F1F5F9; font-weight: 600; text-transform: uppercase; font-size: 10px; color: #64748B; }
    .mono { font-family: ui-monospace, SFMono-Regular, monospace; }
    .sev { display: inline-block; padding: 2px 6px; font-size: 10px; font-weight: 700; border-radius: 3px; }
    .sev-critical { background: #7F1D1D; color: #FFFFFF; }
    .sev-high { background: #E11D48; color: #FFFFFF; }
    .sev-moderate { background: #F59E0B; color: #090C12; }
    .sev-low { background: #10B981; color: #FFFFFF; }
    .sev-none { background: #CBD5E1; color: #64748B; }
    .notes { border: 1px solid #CBD5E1; padding: 16px; background: #F1F5F9; margin-top: 24px; }
    @page { size: A4 landscape; margin: 12mm; }
    @media print {
      body { background: #ffffff; padding: 0; }
      .container { border: none; padding: 0; max-width: none; }
      .img-card { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .sev { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="brand">DEFECTVISION INDUSTRIAL QUALITY INSPECTION REPORT</div>
        <h1>${esc(report.reportCode)} — ${esc(report.productName)}</h1>
        <div class="meta">
          Category: <strong>${esc(report.productCategory || 'Industrial Product')}</strong> ·
          Model / SKU: ${esc(report.productSku)} ·
          View: <strong>${esc((report.viewAngle || 'front').toUpperCase())}</strong> ·
          Inspector: ${esc(report.inspectorName)} ·
          Date: ${esc(new Date(report.createdAt).toLocaleString())}
        </div>
      </div>
      <div class="verdict">Status: ${esc(formatVerdict(report.overallVerdict))}</div>
    </div>

    <div class="grid">
      <div class="stat"><div class="stat-label">Difference Area</div><div class="stat-value">${report.differencePercentage.toFixed(2)}%</div></div>
      <div class="stat"><div class="stat-label">Total Defects Detected</div><div class="stat-value">${activeRegions.length} active (${report.regions.length} flagged)</div></div>
      <div class="stat"><div class="stat-label">Severity Breakdown</div><div class="stat-value" style="font-size:13px">${severitySummary.critical} Crit · ${severitySummary.high} High · ${severitySummary.moderate} Mod · ${severitySummary.low} Low</div></div>
      <div class="stat"><div class="stat-label">Detection Pipeline</div><div class="stat-value" style="font-size:12px">${engineLabel}</div></div>
    </div>

    ${
      report.expiryInspection &&
      (report.expiryInspection.status !== 'not_applicable' ||
        report.expiryInspection.ocrApplied ||
        report.expiryInspection.detectedExpiryText ||
        report.expiryInspection.paoPeriodMonths)
        ? `<div class="notes" style="margin-top:0;margin-bottom:22px;">
            <strong>${report.expiryInspection.ocrApplied ? 'OCR Expiry Date &amp; Batch Verification' : 'Expiry Date &amp; Shelf-Life Verification'} (${esc(report.expiryInspection.displayStatusLabel || report.expiryInspection.status.replace('_', ' ').toUpperCase())}):</strong>
            <span>${esc(report.expiryInspection.note)}</span>
            <div class="meta" style="margin-top:6px;">
              EXP: <strong>${esc(report.expiryInspection.detectedExpiryText || '—')}</strong> ·
              Parsed ISO: <strong>${esc(report.expiryInspection.parsedExpiryIsoDate || '—')}</strong> ·
              Days Remaining: <strong>${report.expiryInspection.daysRemaining !== null ? `${report.expiryInspection.daysRemaining}d` : '—'}</strong> ·
              MFG: <strong>${esc(report.expiryInspection.manufacturingDateText || '—')}</strong> ·
              Batch / Lot: <strong>${esc(report.expiryInspection.batchLotCode || '—')}</strong>
              ${report.expiryInspection.mrpText ? ` · MRP: <strong>${esc(report.expiryInspection.mrpText)}</strong>` : ''}
            </div>
            ${
              report.expiryInspection.ocrExtractedLines && report.expiryInspection.ocrExtractedLines.length > 0
                ? `<div class="meta" style="margin-top:6px;">OCR Read: ${report.expiryInspection.ocrExtractedLines.map((line) => `<code>${esc(line)}</code>`).join(' · ')}</div>`
                : ''
            }
          </div>`
        : ''
    }

    <div class="images">
      <div class="img-card">
        <div class="img-stage"><img src="${refUri}" alt="Master Reference" /></div>
        <div class="img-caption">01. Master / Reference Image</div>
      </div>
      <div class="img-card">
        <div class="img-stage"><img src="${actUri}" alt="Test Image" /></div>
        <div class="img-caption">02. Test / Inspected Product</div>
      </div>
      <div class="img-card">
        <div class="img-stage">
          <img src="${actUri}" alt="Inspected Base" />
          ${overlayUri ? `<img src="${overlayUri}" alt="Difference Overlay" />` : ''}
          ${buildAnnotatedSvgBoxes(report)}
        </div>
        <div class="img-caption">03. Annotated Overlay &amp; Boxes</div>
      </div>
      ${
        diffImgUri
          ? `<div class="img-card">
        <div class="img-stage"><img src="${diffImgUri}" alt="Difference Image" /></div>
        <div class="img-caption">04. Difference Map</div>
      </div>`
          : ''
      }
    </div>

    <h2 style="font-size:16px;margin:0 0 4px;">Detected Defects, Conformity &amp; Corrective Actions</h2>
    <table>
      <thead>
        <tr>
          <th>#</th><th>Category &amp; Defect</th><th>Location / Section</th><th>Severity</th><th>Confidence</th><th>Expected vs Observed</th><th>Recommended Corrective Action</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="7">No defect regions recorded for this inspection.</td></tr>'}
      </tbody>
    </table>

    <div class="notes">
      <strong>Inspection Disposition &amp; Summary Notes:</strong><br/>
      ${report.verdictRationale ? `<p style="margin:6px 0 0;font-weight:600">${esc(report.verdictRationale)}</p>` : ''}
      <p style="margin:6px 0 0">${esc(report.reviewerSummaryNotes || 'No summary notes provided.')}</p>
    </div>
  </div>
</body>
</html>`;
}
