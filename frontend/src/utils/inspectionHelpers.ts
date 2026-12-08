import type { BoundingBox } from '../types';

export function deriveDynamicSpatialAreaName(bbox: BoundingBox): string {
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
    return touchesEdge ? 'Central Span' : 'Center Surface Region';
  }
  if (touchesEdge) {
    return `${vertical}-${horizontal} Edge Region`;
  }
  return `${vertical}-${horizontal} Region`;
}

/**
 * Triggers native Save-as-PDF / Print dialog for an exported inspection report
 * using a hidden same-origin iframe (avoids window.open popup blocks).
 */
export async function printReportAsPdf(printUrl: string): Promise<void> {
  const res = await fetch(printUrl);
  if (!res.ok) {
    throw new Error(`Failed to prepare printable PDF report (HTTP ${res.status}).`);
  }
  const html = await res.text();

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    throw new Error('Unable to initialize PDF print frame.');
  }

  doc.open();
  doc.write(html);
  doc.close();

  await new Promise<void>((resolve) => {
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
        resolve();
      }
    }, 350);
  });
}
