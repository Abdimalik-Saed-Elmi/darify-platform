"use client";

import type { CSSProperties } from "react";
import jsPDF from "jspdf";
import html2canvas from "html2canvas-pro";
import { decodeHtmlEntities } from "@/lib/decode-html-entities";

const A4_WIDTH_MM = 210;
const MM_TO_PX = 3.779527559; // 1mm at 96 DPI

/** Off-screen mount styles — element must paint (no z-index:-1 or opacity:0). */
export const PDF_OFFSCREEN_MOUNT_STYLE: CSSProperties = {
  position: "fixed",
  left: "-9999px",
  top: 0,
  overflow: "visible",
  pointerEvents: "none",
};

/**
 * Preload + base64-convert <img> tags inside `element` so html2canvas can
 * render them reliably (CORS, lazy-loading edge cases, etc.). Mirrors the
 * approach in `frontend/template/pdf.tsx`.
 */
async function preloadAndConvertImages(element: HTMLElement): Promise<void> {
  const images = element.querySelectorAll("img");
  if (images.length === 0) return;

  const processedUrls = new Map<string, string>();

  const convertImageToBase64 = async (
    img: HTMLImageElement,
  ): Promise<string | null> => {
    const attrSrc = img.getAttribute("src") || img.src;
    const originalSrc = decodeHtmlEntities(attrSrc);
    if (originalSrc && originalSrc !== img.src && !originalSrc.startsWith("data:")) {
      img.src = originalSrc;
    }
    if (originalSrc.startsWith("data:")) return originalSrc;

    if (
      originalSrc.startsWith("/") ||
      originalSrc.startsWith(window.location.origin)
    ) {
      if (img.complete && img.naturalWidth > 0) {
        try {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          if (ctx) {
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            ctx.drawImage(img, 0, 0);
            return canvas.toDataURL("image/png");
          }
        } catch {
          // canvas tainted — fall through
        }
      }
      return originalSrc;
    }

    if (processedUrls.has(originalSrc)) {
      return processedUrls.get(originalSrc) || null;
    }

    try {
      const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(originalSrc)}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      const response = await fetch(proxyUrl, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!response.ok) throw new Error("proxy fetch failed");

      const blob = await response.blob();
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

      processedUrls.set(originalSrc, base64);
      return base64;
    } catch {
      return originalSrc;
    }
  };

  await Promise.all(
    Array.from(images).map(async (img: HTMLImageElement) => {
      try {
        if (img.src.startsWith("data:")) return;
        if (!img.complete || img.naturalWidth === 0) {
          await new Promise<void>((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
              resolve();
              return;
            }
            const timeout = setTimeout(() => resolve(), 1000);
            const cleanup = () => {
              clearTimeout(timeout);
              img.removeEventListener("load", onLoad);
              img.removeEventListener("error", onError);
            };
            const onLoad = () => {
              cleanup();
              resolve();
            };
            const onError = () => {
              cleanup();
              resolve();
            };
            img.addEventListener("load", onLoad, { once: true });
            img.addEventListener("error", onError, { once: true });
          });
        }
        const base64 = await convertImageToBase64(img);
        if (base64 && base64.startsWith("data:")) {
          img.src = base64;
        }
      } catch {
        // continue with original
      }
    }),
  );

  await new Promise((resolve) => setTimeout(resolve, 100));
}

export type GeneratePdfOptions = {
  filename: string;
  element: HTMLElement;
};

export type PdfBlobResult = {
  blob: Blob;
  /** Raw base64 without the data-URL prefix — ready for API upload. */
  base64: string;
};

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function assertValidPdfBuffer(buffer: ArrayBuffer): void {
  if (buffer.byteLength < 5) {
    throw new Error("Generated PDF is empty");
  }
  const header = String.fromCharCode(...new Uint8Array(buffer, 0, 5));
  if (!header.startsWith("%PDF")) {
    throw new Error("Generated PDF is invalid");
  }
}

async function waitForPaintReady(): Promise<void> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/** Wait until the template has layout, fonts, and images ready for capture. */
async function waitForElementReady(
  element: HTMLElement,
  minHeight = 50,
): Promise<void> {
  await waitForPaintReady();

  for (let attempt = 0; attempt < 40; attempt++) {
    const height = Math.max(
      element.scrollHeight || 0,
      element.offsetHeight || 0,
      element.getBoundingClientRect().height || 0,
    );
    if (height >= minHeight) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  await preloadAndConvertImages(element);
  await waitForPaintReady();
  await new Promise((resolve) => setTimeout(resolve, 150));
}

function applyCaptureStyles(element: HTMLElement, targetWidthPx: number): void {
  element.style.position = "fixed";
  element.style.left = "-9999px";
  element.style.top = "0";
  element.style.margin = "0";
  element.style.width = `${targetWidthPx}px`;
  element.style.height = "auto";
  element.style.overflow = "visible";
  element.style.transform = "none";
  element.style.zoom = "1";
  element.style.zIndex = "2147483647";
  element.style.backgroundColor = "#ffffff";
  element.style.opacity = "1";
  element.style.visibility = "visible";
  element.style.display = "block";
  element.style.filter = "none";
}

function regionNearWhiteRatio(data: Uint8ClampedArray): number {
  let nearWhite = 0;
  const pixels = data.length / 4;
  if (pixels === 0) return 1;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 248 && data[i + 1] > 248 && data[i + 2] > 248) {
      nearWhite++;
    }
  }
  return nearWhite / pixels;
}

/** Reject captures where html2canvas produced a blank white page. */
function assertCanvasHasContent(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas is empty - no content to convert to PDF");
  }

  if (canvas.width === 0 || canvas.height === 0) {
    throw new Error("Canvas is empty - no content to convert to PDF");
  }

  const sampleSize = Math.min(
    48,
    Math.max(8, Math.floor(canvas.width / 6)),
    Math.max(8, Math.floor(canvas.height / 6)),
  );
  const grid = [0.12, 0.5, 0.88];
  let regionsWithContent = 0;

  for (const fx of grid) {
    for (const fy of grid) {
      const x = Math.min(
        Math.floor(fx * (canvas.width - sampleSize)),
        canvas.width - sampleSize,
      );
      const y = Math.min(
        Math.floor(fy * (canvas.height - sampleSize)),
        canvas.height - sampleSize,
      );
      const { data } = ctx.getImageData(x, y, sampleSize, sampleSize);
      if (regionNearWhiteRatio(data) < 0.995) {
        regionsWithContent++;
      }
    }
  }

  if (regionsWithContent === 0) {
    throw new Error(
      "PDF capture produced a blank page — wait for the preview to load and try again",
    );
  }
}

function normalizeClonedCaptureTree(
  clonedDoc: Document,
  clonedElement: HTMLElement,
  targetWidthPx: number,
): void {
  clonedElement.style.width = `${targetWidthPx}px`;
  clonedElement.style.height = "auto";
  clonedElement.style.position = "relative";
  clonedElement.style.left = "0";
  clonedElement.style.top = "0";
  clonedElement.style.margin = "0";
  clonedElement.style.overflow = "visible";
  clonedElement.style.backgroundColor = "#ffffff";
  clonedElement.style.opacity = "1";
  clonedElement.style.visibility = "visible";
  clonedElement.style.display = "block";
  clonedElement.style.filter = "none";
  clonedElement.style.transform = "none";
  clonedElement.style.zoom = "1";

  let ancestor: HTMLElement | null = clonedElement.parentElement;
  while (
    ancestor &&
    ancestor !== clonedDoc.body &&
    ancestor !== clonedDoc.documentElement
  ) {
    ancestor.style.opacity = "1";
    ancestor.style.visibility = "visible";
    if (ancestor.style.display === "none") ancestor.style.display = "block";
    ancestor.style.transform = "none";
    ancestor.style.filter = "none";
    ancestor.style.zoom = "1";
    ancestor = ancestor.parentElement;
  }

  clonedDoc.querySelectorAll("img").forEach((img: HTMLImageElement) => {
    img.style.display = "block";
    img.style.visibility = "visible";
    img.style.opacity = "1";
    img.style.maxWidth = "100%";
    img.style.height = "auto";
  });

  clonedDoc.querySelectorAll("table").forEach((table: HTMLTableElement) => {
    table.style.width = "100%";
    table.style.tableLayout = "auto";
  });
}

/** Capture one element to a canvas at A4 width. */
async function captureElementCanvas(element: HTMLElement): Promise<HTMLCanvasElement> {
  const targetWidthPx = A4_WIDTH_MM * MM_TO_PX;

  await waitForElementReady(element);

  // Clone for capture so we never reparent the React-managed node (dialogs,
  // zoom previews) and html2canvas always sees a full-size, zoom-free tree.
  const captureRoot = element.cloneNode(true) as HTMLElement;
  captureRoot.setAttribute("aria-hidden", "true");
  applyCaptureStyles(captureRoot, targetWidthPx);
  document.body.appendChild(captureRoot);

  try {
    await waitForPaintReady();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await preloadAndConvertImages(captureRoot);
    await new Promise((resolve) => setTimeout(resolve, 150));

    const actualHeight = Math.max(
      captureRoot.scrollHeight || captureRoot.offsetHeight,
      captureRoot.getBoundingClientRect().height,
    );

    if (actualHeight < 50) {
      throw new Error(
        "Template has no rendered height — wait for content to load and try again",
      );
    }

    const canvas = await html2canvas(captureRoot, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      logging: false,
      backgroundColor: "#ffffff",
      imageTimeout: 8000,
      removeContainer: false,
      foreignObjectRendering: false,
      width: targetWidthPx,
      height: actualHeight,
      windowWidth: targetWidthPx,
      windowHeight: actualHeight,
      x: 0,
      y: 0,
      scrollX: 0,
      scrollY: 0,
      onclone: (clonedDoc, clonedElement) => {
        normalizeClonedCaptureTree(
          clonedDoc,
          clonedElement as HTMLElement,
          targetWidthPx,
        );
      },
    });

    if (canvas.width === 0 || canvas.height === 0) {
      throw new Error("Canvas is empty - no content to convert to PDF");
    }
    assertCanvasHasContent(canvas);
    return canvas;
  } finally {
    captureRoot.remove();
  }
}

function newA4Pdf(): jsPDF {
  return new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });
}

/** Draw a captured canvas on the current page, scaled down to fit A4 when taller. */
function drawCanvasOnPage(pdf: jsPDF, canvas: HTMLCanvasElement): void {
  const imgData = canvas.toDataURL("image/jpeg", 0.85);

  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = pdf.internal.pageSize.getHeight();
  const imgHeightMm = (canvas.height * pdfWidth) / canvas.width;

  const scale = Math.min(1, pdfHeight / imgHeightMm);
  const w = pdfWidth * scale;
  const h = imgHeightMm * scale;
  const x = (pdfWidth - w) / 2;
  const y = (pdfHeight - h) / 2;

  pdf.addImage(imgData, "JPEG", x, y, w, h, undefined, "FAST");
}

async function rasterizeElementToPdf(element: HTMLElement): Promise<jsPDF> {
  const canvas = await captureElementCanvas(element);
  const pdf = newA4Pdf();
  drawCanvasOnPage(pdf, canvas);
  return pdf;
}

/**
 * Multi-page: every descendant `[data-pdf-page]` (a 210mm × 297mm block)
 * becomes its own A4 page. Without page markers, behaves like the
 * single-page capture.
 */
async function rasterizePagesToPdf(root: HTMLElement): Promise<jsPDF> {
  const pages = Array.from(
    root.querySelectorAll<HTMLElement>("[data-pdf-page]"),
  );
  if (pages.length === 0) return rasterizeElementToPdf(root);
  const pdf = newA4Pdf();
  for (let i = 0; i < pages.length; i++) {
    const canvas = await captureElementCanvas(pages[i]);
    if (i > 0) pdf.addPage("a4", "portrait");
    drawCanvasOnPage(pdf, canvas);
  }
  return pdf;
}

function pdfToBlobResult(pdf: jsPDF): PdfBlobResult {
  const arrayBuffer = pdf.output("arraybuffer") as ArrayBuffer;
  assertValidPdfBuffer(arrayBuffer);
  const base64 = arrayBufferToBase64(arrayBuffer);
  const blob = new Blob([arrayBuffer], { type: "application/pdf" });
  return { blob, base64 };
}

/** Multi-page variant of `generatePdfBlobFromElement` (see `rasterizePagesToPdf`). */
export async function generateMultiPagePdfBlobFromElement(
  root: HTMLElement,
): Promise<PdfBlobResult> {
  return pdfToBlobResult(await rasterizePagesToPdf(root));
}

/** Multi-page variant of `generatePdfFromElement`: one A4 page per `[data-pdf-page]`. */
export async function generateMultiPagePdfFromElement({
  filename,
  element,
}: GeneratePdfOptions): Promise<void> {
  const pdf = await rasterizePagesToPdf(element);
  pdf.save(filename);
}

/**
 * Convert a fully rendered DOM element to a valid A4 PDF blob.
 */
export async function generatePdfBlobFromElement(
  element: HTMLElement,
): Promise<PdfBlobResult> {
  const pdf = await rasterizeElementToPdf(element);
  const arrayBuffer = pdf.output("arraybuffer") as ArrayBuffer;
  assertValidPdfBuffer(arrayBuffer);
  const base64 = arrayBufferToBase64(arrayBuffer);
  const blob = new Blob([arrayBuffer], { type: "application/pdf" });
  return { blob, base64 };
}

/**
 * Convert a fully rendered DOM element (typically a 210mm-wide A4 container)
 * to a single-page A4 PDF and trigger a download.
 */
export async function generatePdfFromElement({
  filename,
  element,
}: GeneratePdfOptions): Promise<void> {
  const pdf = await rasterizeElementToPdf(element);
  pdf.save(filename);
}

export function safePdfFilename(input: string, prefix: string): string {
  const safe = input.replace(/[^\w-]+/g, "-");
  return `${prefix}-${safe}.pdf`;
}
