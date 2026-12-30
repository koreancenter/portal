import { sanitizePdfPathSegment } from './officialPdf';
import { materializeDocumentListMarkers } from './koreanOfficialLists';

export interface RenderedOfficialPdf {
  base64: string;
  fileName: string;
  sha256Hex: string;
  sizeBytes: number;
}

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const PAGE_MARGIN_MM = 8;

function waitForImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll('img'));
  if (images.length === 0) return Promise.resolve();

  return Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            if (typeof img.decode === 'function') {
              img.decode().then(() => resolve()).catch(() => resolve());
            } else {
              resolve();
            }
            return;
          }
          const done = () => {
            img.removeEventListener('load', done);
            img.removeEventListener('error', done);
            resolve();
          };
          img.addEventListener('load', done);
          img.addEventListener('error', done);
        })
    )
  ).then(() => undefined);
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Captures a `.kcn-printable-doc` HTMLElement at 2x DPI on a white background,
 * paginates cleanly into A4 portrait (210mm x 297mm) PDF, and returns
 * base64 PDF content + filename + SHA-256 hex digest.
 *
 * Uses dynamic imports so `html2canvas-pro` and `jspdf` stay completely out of
 * the initial entry bundle.
 */
export async function renderOfficialDocToPdfBase64(
  element: HTMLElement,
  docNumber?: string
): Promise<RenderedOfficialPdf> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  await waitForImages(element);
  // Allow one layout frame after fonts & images settle
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas-pro'),
    import('jspdf'),
  ]);

  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
    imageTimeout: 10000,
    onclone: (_document, clonedElement) => materializeDocumentListMarkers(clonedElement),
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // Full-page A4 canvases (.kcn-a4-page) already carry internal paper padding,
  // so render edge-to-edge (0mm margin) to let full-bleed header/footer backgrounds
  // fill the PDF page without an extra outer white border.
  const pageMarginMm = element.classList.contains('kcn-a4-page') ? 0 : PAGE_MARGIN_MM;
  const printableWidthMm = A4_WIDTH_MM - pageMarginMm * 2;
  const printableHeightMm = A4_HEIGHT_MM - pageMarginMm * 2;
  const pxPerMm = canvas.width / printableWidthMm;
  const pageSliceHeightPx = Math.floor(printableHeightMm * pxPerMm);

  let offsetY = 0;
  let pageIndex = 0;

  while (offsetY < canvas.height) {
    const sliceHeightPx = Math.min(pageSliceHeightPx, canvas.height - offsetY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;

    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        offsetY,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx
      );
    }

    const sliceDataUrl = sliceCanvas.toDataURL('image/jpeg', 0.94);
    const renderedHeightMm = sliceHeightPx / pxPerMm;

    if (pageIndex > 0) {
      pdf.addPage('a4', 'portrait');
    }
    pdf.addImage(
      sliceDataUrl,
      'JPEG',
      pageMarginMm,
      pageMarginMm,
      printableWidthMm,
      renderedHeightMm,
      undefined,
      'FAST'
    );

    offsetY += sliceHeightPx;
    pageIndex += 1;
  }

  const arrayBuffer = pdf.output('arraybuffer');
  const pdfBytes = new Uint8Array(arrayBuffer);
  const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
  const sha256Hex = bufferToHex(digest);
  const base64 = uint8ArrayToBase64(pdfBytes);

  const safeNum = sanitizePdfPathSegment(docNumber || 'official-document', 'official-document');
  const fileName = `${safeNum}.pdf`;

  return {
    base64,
    fileName,
    sha256Hex,
    sizeBytes: pdfBytes.byteLength,
  };
}

/**
 * Triggers a direct browser download from a base64 PDF payload.
 */
export function downloadPdfFromBase64(base64: string, fileName: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/pdf' });
  downloadPdfBlob(blob, fileName);
}

/**
 * Triggers a direct browser download from a PDF Blob.
 */
export function downloadPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
