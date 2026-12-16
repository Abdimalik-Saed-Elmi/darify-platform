import prisma from "@/lib/prisma";
import { withAddedCompanyIdFrom } from "@/lib/added-company-id";
import { decodeStoredUrl } from "@/lib/sanitize";
import { withCacheBust } from "@/utils/cache-bust-url";

/**
 * Default PDF settings used when a company has not yet customized its
 * branded documents. Mirrors the EBB Air style baseline (slate / blue / purple).
 */
const DEFAULT_PDF_BRAND_COLOR = "#2563eb";
const DEFAULT_PDF_ACCENT_COLOR = "#7c3aed";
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

/**
 * Exported for one reason: so that a test can assert WHAT THIS DOES NOT ASK FOR.
 *
 * The dashboard pair left this select on 19 November 2026, once nothing read it. A reviewer then
 * pointed out that nothing HELD the removal: the boundary tests assert output values, and putting
 * `primaryColor: true` back changes no output, so only the second step - actually reading it - would
 * ever redden. Planted with harness/plant.mjs and confirmed: the gate stayed green (a hole).
 * A select is a question put to the database, and a guard has to be able to see the question.
 */
export const COMPANY_SELECT_FOR_PDF = {
  name: true,
  phone: true,
  email: true,
  address: true,
  domain: true,
  currency: true,
  logo: true,
  taxNumber: true,
  registrationNumber: true,
  updatedAt: true,
} as const;

type CompanyForPdf = {
  name: string;
  phone: string;
  email: string;
  address: string | null;
  domain: string | null;
  currency: string;
  logo: string | null;
  taxNumber: string | null;
  registrationNumber: string | null;
  updatedAt: Date;
};

function trimOrNull(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Baseline PDF toggles/colors when no `CompanyPdfSettings` row exists yet. */
export const PDF_SETTINGS_BASELINE = {
  pdfBrandColor: DEFAULT_PDF_BRAND_COLOR,
  pdfAccentColor: DEFAULT_PDF_ACCENT_COLOR,
  pdfHeaderLogoUrl: null as string | null,
  pdfCompanyName: null as string | null,
  pdfContactPhone: null as string | null,
  pdfContactPhoneAlt: null as string | null,
  pdfContactEmail: null as string | null,
  pdfContactAddress: null as string | null,
  pdfWebsite: null as string | null,
  pdfTaxId: null as string | null,
  pdfFooterText: null as string | null,
  pdfBankDetails: null as string | null,
  pdfSubtitle: null as string | null,
  pdfShowLogo: true,
  pdfShowQrCode: false,
  pdfShowBankDetails: false,
  pdfShowFooterContact: true,
  pdfShowTaxId: false,
  pdfShowWebsite: true,
  pdfShowPaidStamp: true,
  pdfShowSubtitle: true,
  pdfLogoWidth: DEFAULT_PDF_LOGO_WIDTH,
  pdfLogoHeight: DEFAULT_PDF_LOGO_HEIGHT,
};

/**
 * Virtual settings payload for the PDF settings form when no row exists yet.
 * Pre-fills contact/branding fields from the parent `Company` record.
 */
export function buildPdfSettingsFromCompany(company: CompanyForPdf) {
  return {
    ...PDF_SETTINGS_BASELINE,
    // NOT PRE-FILLED FROM THE DASHBOARD PAIR. The form used to open with `company.primaryColor` already
    // in the brand field, so an unreadable pair needed no malice to reach a document: an administrator
    // opening this screen and pressing Save persisted it. (Written when nothing on that screen measured
    // contrast. Its save does now - the owner, 19 November 2026, 06:30 - and this still stands: a
    // document's colours are the document's own pair, measured as such, never the dashboard's.)
    pdfBrandColor: DEFAULT_PDF_BRAND_COLOR,
    // Nor the accent, for the same reason: it too is painted into documents.
    pdfAccentColor: DEFAULT_PDF_ACCENT_COLOR,
    pdfHeaderLogoUrl: trimOrNull(company.logo),
    pdfCompanyName: trimOrNull(company.name),
    pdfContactPhone: trimOrNull(company.phone),
    pdfContactEmail: trimOrNull(company.email),
    pdfContactAddress: trimOrNull(company.address),
    pdfWebsite: trimOrNull(company.domain),
    pdfTaxId: trimOrNull(company.taxNumber),
  };
}

export async function getCompanyPdfSettings(companyId: string) {
  return prisma.companyPdfSettings.findUnique({
    where: { companyId },
  });
}

/**
 * Lazy-creates a `CompanyPdfSettings` row for a company. Used on explicit save
 * only — GET handlers must not call this.
 */
export async function getOrCreateCompanyPdfSettings(companyId: string) {
  let settings = await getCompanyPdfSettings(companyId);

  if (!settings) {
    settings = await prisma.companyPdfSettings.create({
      data: {
        companyId,
        pdfBrandColor: PDF_SETTINGS_BASELINE.pdfBrandColor,
        pdfAccentColor: PDF_SETTINGS_BASELINE.pdfAccentColor,
        pdfShowLogo: PDF_SETTINGS_BASELINE.pdfShowLogo,
        pdfShowQrCode: PDF_SETTINGS_BASELINE.pdfShowQrCode,
        pdfShowBankDetails: PDF_SETTINGS_BASELINE.pdfShowBankDetails,
        pdfShowFooterContact: PDF_SETTINGS_BASELINE.pdfShowFooterContact,
        pdfShowTaxId: PDF_SETTINGS_BASELINE.pdfShowTaxId,
        pdfShowWebsite: PDF_SETTINGS_BASELINE.pdfShowWebsite,
        pdfShowPaidStamp: PDF_SETTINGS_BASELINE.pdfShowPaidStamp,
        pdfShowSubtitle: PDF_SETTINGS_BASELINE.pdfShowSubtitle,
        pdfLogoWidth: PDF_SETTINGS_BASELINE.pdfLogoWidth,
        pdfLogoHeight: PDF_SETTINGS_BASELINE.pdfLogoHeight,
      },
    });
  }

  return settings;
}

/** Effective branding shape exposed to the frontend / PDF templates. */
export interface EffectiveCompanyPdfContext {
  companyName: string;
  logoUrl: string | null;
  brandColor: string;
  accentColor: string;
  contact: {
    phone: string | null;
    phoneAlt: string | null;
    email: string | null;
    address: string | null;
    website: string | null;
  };
  taxId: string | null;
  registrationNumber: string | null;
  footerText: string | null;
  bankDetails: string | null;
  subtitle: string | null;
  show: {
    logo: boolean;
    qrCode: boolean;
    bankDetails: boolean;
    footerContact: boolean;
    taxId: boolean;
    website: boolean;
    paidStamp: boolean;
    subtitle: boolean;
  };
  currency: string;
  logoWidth: number;
  logoHeight: number;
}

/**
 * Resolves the *effective* PDF context for a company by merging the
 * `Company` row with the optional `CompanyPdfSettings` overrides.
 *
 * Override > Company > sensible default.
 */
export async function resolveEffectivePdfContext(
  companyId: string,
): Promise<EffectiveCompanyPdfContext> {
  const [company, settings] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: COMPANY_SELECT_FOR_PDF,
    }),
    getCompanyPdfSettings(companyId),
  ]);

  if (!company) {
    throw new Error("Company not found");
  }

  const resolvedSettings = settings ?? PDF_SETTINGS_BASELINE;

  const pick = (override: string | null, base: string | null | undefined) => {
    const o = (override ?? "").trim();
    if (o.length > 0) return o;
    const b = (base ?? "").trim();
    return b.length > 0 ? b : null;
  };

  return {
    companyName:
      pick(resolvedSettings.pdfCompanyName, company.name) ?? "Company",
    logoUrl: withCacheBust(
      decodeStoredUrl(pick(resolvedSettings.pdfHeaderLogoUrl, company.logo)),
      company.updatedAt,
    ),
    // A DOCUMENT'S COLOUR DOES NOT FALL THROUGH TO THE COMPANY'S DASHBOARD PAIR, AND THIS IS A MONEY
    // SURFACE, SO THE REASON IS WORTH THE LINES.
    //
    // It used to read `company.primaryColor`. The company's dashboard pair is REFUSED ON THE SCREEN when
    // it fails contrast - the owner's ruling of 18 November 2026, 21:10 section 3 - but **the API did
    // not measure it** (queue item V), so an unreadable pair could be stored by a direct PUT. It paints
    // nothing on the dashboard, which is why that was judged bounded.
    //
    // (ITEM V IS CLOSED: since the owner's ruling of 19 November 2026, 06:30, every door measures -
    // src/areas/platform/company-colours.ts. This boundary stays all the same. A pair stored BEFORE
    // the doors measured is still on the record, and a readable dashboard colour is still not a
    // document's colour.)
    //
    // It was not bounded. `brandColor` is painted into the invoice, the bill, the owner invoice and the
    // association owner statement - `components/pdf-html/*PdfTemplate.tsx` - including the line that
    // carries the AMOUNT DUE. A stored `#fffde0` would have printed the figure a tenant owes in
    // near-white on white paper, and the PDF settings screen names nothing, because nothing there
    // measures anything. A reviewer found it; the bound was mine and it was wrong.
    //
    // So these fall to the baseline, exactly as `resolveEffectivePdfContextFromSettings` below already
    // did. A company that wants its brand on its documents sets it on the PDF settings screen, which is
    // where a document's colours have always actually come from: with no row, the baseline won anyway,
    // so this fallback was never the common path - it was only the dangerous one.
    brandColor: pick(resolvedSettings.pdfBrandColor, null) ?? DEFAULT_PDF_BRAND_COLOR,
    accentColor: pick(resolvedSettings.pdfAccentColor, null) ?? DEFAULT_PDF_ACCENT_COLOR,
    contact: {
      phone: pick(resolvedSettings.pdfContactPhone, company.phone),
      phoneAlt: pick(resolvedSettings.pdfContactPhoneAlt, null),
      email: pick(resolvedSettings.pdfContactEmail, company.email),
      address: pick(resolvedSettings.pdfContactAddress, company.address),
      website: pick(resolvedSettings.pdfWebsite, company.domain),
    },
    taxId: pick(resolvedSettings.pdfTaxId, company.taxNumber),
    registrationNumber: company.registrationNumber ?? null,
    footerText: pick(resolvedSettings.pdfFooterText, null),
    bankDetails: pick(resolvedSettings.pdfBankDetails, null),
    subtitle: pick(resolvedSettings.pdfSubtitle, null),
    show: {
      logo: resolvedSettings.pdfShowLogo,
      qrCode: resolvedSettings.pdfShowQrCode,
      bankDetails: resolvedSettings.pdfShowBankDetails,
      footerContact: resolvedSettings.pdfShowFooterContact,
      taxId: resolvedSettings.pdfShowTaxId,
      website: resolvedSettings.pdfShowWebsite,
      paidStamp: resolvedSettings.pdfShowPaidStamp,
      subtitle: resolvedSettings.pdfShowSubtitle !== false,
    },
    currency: company.currency,
    logoWidth: clampPdfLogoPx(
      resolvedSettings.pdfLogoWidth,
      DEFAULT_PDF_LOGO_WIDTH,
    ),
    logoHeight: clampPdfLogoPx(
      resolvedSettings.pdfLogoHeight,
      DEFAULT_PDF_LOGO_HEIGHT,
    ),
  };
}

const UTILITY_SELECT_FOR_PDF = {
  name: true,
  phone: true,
  email: true,
  address: true,
  parentCompanyId: true,
  isOwnCompanyUtility: true,
  updatedAt: true,
  parentCompany: {
    select: {
      currency: true,
      updatedAt: true,
    },
  },
} as const;

type UtilityForPdf = {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  parentCompanyId: string;
  isOwnCompanyUtility: boolean;
  updatedAt: Date;
  parentCompany: { currency: string; updatedAt: Date };
};

/** Virtual PDF settings for an external utility (no parent pre-fill). */
export function buildPdfSettingsFromUtility(utility: {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
}) {
  return {
    ...PDF_SETTINGS_BASELINE,
    pdfCompanyName: trimOrNull(utility.name),
    pdfContactPhone: trimOrNull(utility.phone),
    pdfContactEmail: trimOrNull(utility.email),
    pdfContactAddress: trimOrNull(utility.address),
  };
}

export async function getUtilityPdfSettings(utilityCompanyId: string) {
  return prisma.utilityCompanyPdfSettings.findUnique({
    where: { utilityCompanyId },
  });
}

export async function getOrCreateUtilityPdfSettings(utilityCompanyId: string) {
  let settings = await getUtilityPdfSettings(utilityCompanyId);

  if (!settings) {
    settings = await prisma.utilityCompanyPdfSettings.create({
      // ADR-054: on PostgreSQL the row names its Company, the Utility Company's parent.
      data: await withAddedCompanyIdFrom(
        {
          utilityCompanyId,
          pdfBrandColor: PDF_SETTINGS_BASELINE.pdfBrandColor,
          pdfAccentColor: PDF_SETTINGS_BASELINE.pdfAccentColor,
          pdfShowLogo: PDF_SETTINGS_BASELINE.pdfShowLogo,
          pdfShowQrCode: PDF_SETTINGS_BASELINE.pdfShowQrCode,
          pdfShowBankDetails: PDF_SETTINGS_BASELINE.pdfShowBankDetails,
          pdfShowFooterContact: PDF_SETTINGS_BASELINE.pdfShowFooterContact,
          pdfShowTaxId: PDF_SETTINGS_BASELINE.pdfShowTaxId,
          pdfShowWebsite: PDF_SETTINGS_BASELINE.pdfShowWebsite,
          pdfShowPaidStamp: PDF_SETTINGS_BASELINE.pdfShowPaidStamp,
          pdfShowSubtitle: PDF_SETTINGS_BASELINE.pdfShowSubtitle,
          pdfLogoWidth: PDF_SETTINGS_BASELINE.pdfLogoWidth,
          pdfLogoHeight: PDF_SETTINGS_BASELINE.pdfLogoHeight,
        },
        () =>
          prisma.utilityCompany
            .findUniqueOrThrow({ where: { id: utilityCompanyId }, select: { parentCompanyId: true } })
            .then((u) => u.parentCompanyId),
      ),
    });
  }

  return settings;
}

export async function resolveEffectiveUtilityPdfContext(
  utilityCompanyId: string,
): Promise<EffectiveCompanyPdfContext> {
  const utility = await prisma.utilityCompany.findFirst({
    where: { id: utilityCompanyId, isDeleted: false },
    select: UTILITY_SELECT_FOR_PDF,
  });

  if (!utility) {
    throw new Error("Service provider not found");
  }

  if (utility.isOwnCompanyUtility) {
    return resolveEffectivePdfContext(utility.parentCompanyId);
  }

  const settings = await getUtilityPdfSettings(utilityCompanyId);
  const resolvedSettings = settings ?? PDF_SETTINGS_BASELINE;
  const baseline = buildPdfSettingsFromUtility(utility);

  const pick = (override: string | null, base: string | null | undefined) => {
    const o = (override ?? "").trim();
    if (o.length > 0) return o;
    const b = (base ?? "").trim();
    return b.length > 0 ? b : null;
  };

  return {
    companyName:
      pick(resolvedSettings.pdfCompanyName, baseline.pdfCompanyName) ?? "Service provider",
    logoUrl: withCacheBust(
      decodeStoredUrl(pick(resolvedSettings.pdfHeaderLogoUrl, baseline.pdfHeaderLogoUrl)),
      utility.updatedAt,
    ),
    brandColor:
      pick(resolvedSettings.pdfBrandColor, baseline.pdfBrandColor) ??
      DEFAULT_PDF_BRAND_COLOR,
    accentColor:
      pick(resolvedSettings.pdfAccentColor, baseline.pdfAccentColor) ??
      DEFAULT_PDF_ACCENT_COLOR,
    contact: {
      phone: pick(resolvedSettings.pdfContactPhone, baseline.pdfContactPhone),
      phoneAlt: pick(resolvedSettings.pdfContactPhoneAlt, null),
      email: pick(resolvedSettings.pdfContactEmail, baseline.pdfContactEmail),
      address: pick(resolvedSettings.pdfContactAddress, baseline.pdfContactAddress),
      website: pick(resolvedSettings.pdfWebsite, null),
    },
    taxId: pick(resolvedSettings.pdfTaxId, null),
    registrationNumber: null,
    footerText: pick(resolvedSettings.pdfFooterText, null),
    bankDetails: pick(resolvedSettings.pdfBankDetails, null),
    subtitle: pick(resolvedSettings.pdfSubtitle, null),
    show: {
      logo: resolvedSettings.pdfShowLogo,
      qrCode: resolvedSettings.pdfShowQrCode,
      bankDetails: resolvedSettings.pdfShowBankDetails,
      footerContact: resolvedSettings.pdfShowFooterContact,
      taxId: resolvedSettings.pdfShowTaxId,
      website: resolvedSettings.pdfShowWebsite,
      paidStamp: resolvedSettings.pdfShowPaidStamp,
      subtitle: resolvedSettings.pdfShowSubtitle !== false,
    },
    currency: utility.parentCompany.currency,
    logoWidth: clampPdfLogoPx(
      resolvedSettings.pdfLogoWidth,
      DEFAULT_PDF_LOGO_WIDTH,
    ),
    logoHeight: clampPdfLogoPx(
      resolvedSettings.pdfLogoHeight,
      DEFAULT_PDF_LOGO_HEIGHT,
    ),
  };
}

export async function getUtilityPdfSettingsFormPayload(utilityCompanyId: string) {
  const utility = await prisma.utilityCompany.findFirst({
    where: { id: utilityCompanyId, isDeleted: false },
    select: UTILITY_SELECT_FOR_PDF,
  });

  if (!utility) {
    throw new Error("Service provider not found");
  }

  if (utility.isOwnCompanyUtility) {
    const [savedSettings, effective] = await Promise.all([
      getCompanyPdfSettings(utility.parentCompanyId),
      resolveEffectivePdfContext(utility.parentCompanyId),
    ]);
    const company = await prisma.company.findUnique({
      where: { id: utility.parentCompanyId },
      select: COMPANY_SELECT_FOR_PDF,
    });
    if (!company) throw new Error("Parent company not found");
    return {
      settings: savedSettings ?? buildPdfSettingsFromCompany(company),
      effective,
      isPersisted: Boolean(savedSettings),
      isOwnCompanyUtility: true,
      usesParentDefaults: true,
    };
  }

  const [savedSettings, effective] = await Promise.all([
    getUtilityPdfSettings(utilityCompanyId),
    resolveEffectiveUtilityPdfContext(utilityCompanyId),
  ]);

  return {
    settings: savedSettings ?? buildPdfSettingsFromUtility(utility),
    effective,
    isPersisted: Boolean(savedSettings),
    isOwnCompanyUtility: false,
    usesParentDefaults: false,
  };
}
