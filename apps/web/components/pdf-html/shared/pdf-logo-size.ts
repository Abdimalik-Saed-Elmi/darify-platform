/** Matches current HTML PDF header logo box (~56px). */
export const DEFAULT_PDF_LOGO_WIDTH = 56;
export const DEFAULT_PDF_LOGO_HEIGHT = 56;
export const MIN_PDF_LOGO_PX = 24;
export const MAX_PDF_LOGO_PX = 180;

export function clampPdfLogoPx(
  value: unknown,
  fallback: number = DEFAULT_PDF_LOGO_HEIGHT,
): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_PDF_LOGO_PX, Math.max(MIN_PDF_LOGO_PX, Math.round(n)));
}

export function resolvePdfLogoSize(input: {
  logoWidth?: number | null;
  logoHeight?: number | null;
}): { width: number; height: number } {
  return {
    width: clampPdfLogoPx(input.logoWidth, DEFAULT_PDF_LOGO_WIDTH),
    height: clampPdfLogoPx(input.logoHeight, DEFAULT_PDF_LOGO_HEIGHT),
  };
}
