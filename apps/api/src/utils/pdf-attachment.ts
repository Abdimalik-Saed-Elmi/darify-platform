export type PdfAttachmentInput = {
  base64: string;
  filename: string;
};

export function parsePdfBase64(base64: string): Buffer {
  const trimmed = base64.trim();
  const marker = ";base64,";
  const markerIdx = trimmed.indexOf(marker);
  const raw = (
    markerIdx >= 0
      ? trimmed.slice(markerIdx + marker.length)
      : trimmed.replace(/^data:[^;]+;base64,/, "")
  ).replace(/\s/g, "");
  if (!raw) {
    throw new Error("PDF attachment is empty");
  }
  const buf = Buffer.from(raw, "base64");
  if (buf.length === 0) {
    throw new Error("PDF attachment is invalid");
  }
  assertValidPdfBuffer(buf);
  return buf;
}

export function sanitizePdfFilename(filename: string, fallback: string): string {
  const trimmed = filename.trim();
  if (!trimmed) return fallback;
  const safe = trimmed.replace(/[^\w.\-]+/g, "-");
  return safe.toLowerCase().endsWith(".pdf") ? safe : `${safe}.pdf`;
}

/** Ensure buffer is a non-empty PDF before emailing or sending on WhatsApp. */
export function assertValidPdfBuffer(buf: Buffer): void {
  if (buf.length < 5) {
    throw new Error("PDF attachment is empty or truncated");
  }
  const header = buf.subarray(0, 5).toString("ascii");
  if (!header.startsWith("%PDF")) {
    throw new Error("PDF attachment is not a valid PDF file");
  }
}
