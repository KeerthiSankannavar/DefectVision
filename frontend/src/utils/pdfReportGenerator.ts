import type {
  DefectRegion,
  InspectionReport,
  OverallVerdict,
} from '../types';

export interface PdfReportInput {
  report: InspectionReport;
  regions: DefectRegion[];
  overallVerdict: OverallVerdict;
  summaryNotes: string;
}

const PDF_DOWNLOAD_FRAME_NAME = 'dv_pdf_download_frame';

export function getPdfDownloadFilename(
  report: Pick<InspectionReport, 'reportCode' | 'id'>,
): string {
  const safeCode = (report.reportCode || report.id || 'inspection').replace(
    /[^a-zA-Z0-9_-]/g,
    '_',
  );
  return `${safeCode}_inspection_report.pdf`;
}

function ensureHiddenDownloadFrame(): HTMLIFrameElement {
  const existing = document.querySelector<HTMLIFrameElement>(
    `iframe[name="${PDF_DOWNLOAD_FRAME_NAME}"]`,
  );
  if (existing) return existing;

  const iframe = document.createElement('iframe');
  iframe.name = PDF_DOWNLOAD_FRAME_NAME;
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);
  return iframe;
}

/**
 * Triggers a native external PDF file download via the server's
 * Content-Disposition: attachment endpoint so the PDF never opens inside
 * the website or an embedded iframe view.
 */
export function triggerServerPdfDownload(input: PdfReportInput): void {
  ensureHiddenDownloadFrame();

  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/api/inspections/export-pdf';
  form.target = PDF_DOWNLOAD_FRAME_NAME;
  form.style.display = 'none';

  const payloadInput = document.createElement('input');
  payloadInput.type = 'hidden';
  payloadInput.name = 'payload';
  payloadInput.value = JSON.stringify(input);

  form.appendChild(payloadInput);
  document.body.appendChild(form);
  form.submit();
  document.body.removeChild(form);
}

export async function generateInspectionPdfReport(
  input: PdfReportInput,
): Promise<void> {
  triggerServerPdfDownload(input);
}
