import { decodeStoredUrl } from "@/lib/sanitize";
import { enterColour } from "./company-colours";

/**
 * THE LOOK OF A COMPANY'S DOCUMENTS, AND OF A SERVICE PROVIDER'S: ONE RULE, TWO DOORS (issue #233, P2-19). The Company's
 * form (PUT /admin/settings/pdf) and the utility portal's (PUT /utility/settings/pdf) take the same fields and refuse them
 * with the same sentences; PdfSettingsController.ts and UtilityPdfSettingsController.ts each carried a copy of it. Pure: no
 * database. What a document is drawn from is src/utils/pdf-settings.ts.
 */
export const DEFAULT_PDF_LOGO_WIDTH = 56;
export const DEFAULT_PDF_LOGO_HEIGHT = 56;
export const MIN_PDF_LOGO_PX = 24;
export const MAX_PDF_LOGO_PX = 180;

export function clampPdfLogoPx(value: unknown, fallback: number = DEFAULT_PDF_LOGO_HEIGHT): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_PDF_LOGO_PX, Math.max(MIN_PDF_LOGO_PX, Math.round(n)));
}

/** The only fields a save writes; anything else in the body is ignored. */
const STRING_FIELDS = [
  "pdfBrandColor",
  "pdfAccentColor",
  "pdfHeaderLogoUrl",
  "pdfCompanyName",
  "pdfContactPhone",
  "pdfContactPhoneAlt",
  "pdfContactEmail",
  "pdfContactAddress",
  "pdfWebsite",
  "pdfTaxId",
  "pdfFooterText",
  "pdfBankDetails",
  "pdfSubtitle",
] as const;

const BOOLEAN_FIELDS = [
  "pdfShowLogo",
  "pdfShowQrCode",
  "pdfShowBankDetails",
  "pdfShowFooterContact",
  "pdfShowTaxId",
  "pdfShowWebsite",
  "pdfShowPaidStamp",
  "pdfShowSubtitle",
] as const;

const NUMBER_FIELDS = [
  ["pdfLogoWidth", DEFAULT_PDF_LOGO_WIDTH],
  ["pdfLogoHeight", DEFAULT_PDF_LOGO_HEIGHT],
] as const;

/** Which role each document colour is measured in: the brand as a primary, the accent as a secondary. */
const PDF_COLOUR_ROLES = [
  ["pdfBrandColor", "primary"],
  ["pdfAccentColor", "secondary"],
] as const;

export type DocumentFields = Record<string, string | boolean | number | null>;

/** The columns a save writes for the fields sent, or the sentence that refuses the first field that fails its check. */
export function documentFieldsSent(body: Record<string, unknown>): { ok: true; data: DocumentFields } | { ok: false; error: string } {
  const data: DocumentFields = {};

  for (const key of STRING_FIELDS) {
    if (!(key in body)) continue;
    const raw = body[key];
    if (raw === null || raw === undefined || raw === "") {
      data[key] = null;
      continue;
    }
    if (typeof raw !== "string") return { ok: false, error: `${key} must be a string` };
    const trimmed = raw.trim();
    if (key === "pdfSubtitle" && trimmed.length > 240) return { ok: false, error: "pdfSubtitle must be 240 characters or fewer" };
    data[key] = key === "pdfHeaderLogoUrl" ? decodeStoredUrl(trimmed) : trimmed;
  }

  for (const key of BOOLEAN_FIELDS) {
    if (!(key in body)) continue;
    const raw = body[key];
    if (typeof raw !== "boolean") return { ok: false, error: `${key} must be a boolean` };
    data[key] = raw;
  }

  for (const [key, fallback] of NUMBER_FIELDS) {
    if (!(key in body)) continue;
    const raw = body[key];
    const n = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(n)) return { ok: false, error: `${key} must be a number` };
    data[key] = clampPdfLogoPx(n, fallback);
  }

  // A DOCUMENT'S COLOURS ENTER THROUGH THE SAME DOOR AS THE DASHBOARD'S (the owner, 19 November 2026, 06:30, section 4:
  // "the pdf pair also passes the same contrast boundary as the dashboard pair"): six digits, stored lower-cased, refused
  // by name when the text on it cannot be read. It is the colour that prints the amount due.
  for (const [key, role] of PDF_COLOUR_ROLES) {
    const v = data[key];
    if (typeof v !== "string" || v.length === 0) continue;
    const entered = enterColour(role, v);
    if (!entered.ok) return { ok: false, error: `${key}: ${entered.refusals.join(" ")}` };
    data[key] = entered.value;
  }

  return { ok: true, data };
}

/** The settings as the forms are answered: a logo address stored escaped is decoded. */
export function publicDocumentSettings<T extends { pdfHeaderLogoUrl?: string | null }>(settings: T): T {
  return { ...settings, pdfHeaderLogoUrl: decodeStoredUrl(settings.pdfHeaderLogoUrl) };
}

/** The parts of a document's context that the Company may switch off on its documents, with their switches. */
export type PrintedContext = { bankDetails: string | null; taxId: string | null; show: { bankDetails: boolean; taxId: boolean } };

/**
 * The context as a manager is given it: bank details and a tax number only where the Company prints them on its documents.
 * The registration number has no switch: every document prints it, so he is given it.
 */
export function documentContextForManager<T extends PrintedContext>(context: T): T {
  return { ...context, bankDetails: context.show.bankDetails ? context.bankDetails : null, taxId: context.show.taxId ? context.taxId : null };
}
