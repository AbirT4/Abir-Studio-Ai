import { jsPDF } from 'jspdf';

export interface DirectPrintResult {
  /** True if the native browser print dialog likely opened (blocked execution or fired afterprint). */
  openedNativeDialog: boolean;
}

function collectHeadStylesHtml(): string {
  const parts: string[] = [];
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    if (node.tagName === 'STYLE') {
      parts.push(`<style>${node.textContent || ''}</style>`);
    } else if (node.tagName === 'LINK') {
      const href = (node as HTMLLinkElement).href;
      if (href) {
        parts.push(`<link rel="stylesheet" href="${href}" />`);
      }
    }
  });
  return parts.join('\n');
}

function waitForIframeImages(doc: Document): Promise<void> {
  const imgs = Array.from(doc.querySelectorAll('img'));
  if (imgs.length === 0) return Promise.resolve();
  return Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) {
        return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        const done = () => {
          if (typeof img.decode === 'function') {
            img.decode().catch(() => {}).finally(resolve);
          } else {
            resolve();
          }
        };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
    })
  ).then(() => undefined);
}

/**
 * Prints a full-page 300 DPI sheet image (A4 or 4R) directly using an isolated hidden iframe.
 * Detects if a sandboxed iframe environment silently suppressed print().
 */
export async function printSheetImageDirect(
  dataUrl: string,
  pageSize: 'A4' | '4R',
  title: string
): Promise<DirectPrintResult> {
  const is4R = pageSize === '4R';
  const pageRule = is4R ? 'size: 4in 6in; margin: 0;' : 'size: A4 portrait; margin: 0;';
  const imgW = is4R ? '4in' : '210mm';
  const imgH = is4R ? '6in' : '297mm';

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  };

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      cleanup();
      return { openedNativeDialog: false };
    }

    doc.open();
    doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title.replace(/</g, '&lt;')}</title>
  <style>
    @page { ${pageRule} }
    * { box-sizing: border-box; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: ${imgW};
      height: ${imgH};
      background: #ffffff !important;
      overflow: hidden;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    img {
      display: block;
      width: ${imgW};
      height: ${imgH};
      object-fit: contain;
      page-break-inside: avoid;
      break-inside: avoid;
    }
  </style>
</head>
<body>
  <img src="${dataUrl}" alt="${title.replace(/"/g, '&quot;')}" />
</body>
</html>`);
    doc.close();

    await waitForIframeImages(doc);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    let afterPrintFired = false;
    win.addEventListener(
      'afterprint',
      () => {
        afterPrintFired = true;
        cleanup();
      },
      { once: true }
    );

    const start = performance.now();
    win.focus();
    win.print();
    const elapsed = performance.now() - start;

    cleanup();
    return { openedNativeDialog: afterPrintFired || elapsed > 80 };
  } catch {
    cleanup();
    return { openedNativeDialog: false };
  }
}

/**
 * Prints an HTML element (CV, Biodata, or Cash Memo) directly using an isolated hidden iframe
 * with all Tailwind & font stylesheets cloned so output matches screen preview exactly.
 */
export async function printHtmlContentDirect(
  innerHtml: string,
  title: string,
  pageMarginMm = 10
): Promise<DirectPrintResult> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  };

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      cleanup();
      return { openedNativeDialog: false };
    }

    const stylesHtml = collectHeadStylesHtml();

    doc.open();
    doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title.replace(/</g, '&lt;')}</title>
  ${stylesHtml}
  <style>
    @page { size: A4 portrait; margin: ${pageMarginMm}mm; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #0f172a !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
  </style>
</head>
<body class="bg-white text-slate-900">
  ${innerHtml}
</body>
</html>`);
    doc.close();

    await waitForIframeImages(doc);
    await new Promise((r) => setTimeout(r, 120));

    let afterPrintFired = false;
    win.addEventListener(
      'afterprint',
      () => {
        afterPrintFired = true;
        cleanup();
      },
      { once: true }
    );

    const start = performance.now();
    win.focus();
    win.print();
    const elapsed = performance.now() - start;

    cleanup();
    return { openedNativeDialog: afterPrintFired || elapsed > 80 };
  } catch {
    cleanup();
    return { openedNativeDialog: false };
  }
}

/**
 * Generates an Auto-Print PDF (embedded print trigger) at exact A4 or 4R physical dimensions.
 * Opening this PDF in Chrome, Edge, or Adobe Reader immediately launches the Print Dialog.
 */
export function downloadAutoPrintPdf(
  dataUrl: string,
  paper: 'A4' | '4R',
  filename: string
): void {
  const isA4 = paper === 'A4';
  const widthMm = isA4 ? 210 : 101.6;
  const heightMm = isA4 ? 297 : 152.4;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [widthMm, heightMm],
  });
  pdf.addImage(dataUrl, 'PNG', 0, 0, widthMm, heightMm, undefined, 'FAST');
  pdf.autoPrint({ variant: 'non-conform' });
  pdf.save(filename);
}
