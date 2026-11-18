/**
 * READ THIS BEFORE YOU "FINISH THE JOB" OF THE BRAND SWAP.
 *
 * On 18 November 2026 the product moved from navy and gold to green (app/globals.css). That swap
 * deliberately stopped at the door of this folder, of components/pdf/**, of app/api/notifications/**
 * and of every e-mail and PDF template. The colours in here are NOT leftovers.
 *
 * These are the documents our client sends to THEIR OWN customers - a receipt, a statement, a
 * notice. They carry the client company's branding (brandColor and accentColor below), not ours.
 * The owner, 18 November 2026, 15:25: "e-mail and PDF templates
 * keeping their own palette is correct and deliberate... Our brand must not reach them."
 *
 * So: do not point anything in here at --brand or --highlight, and do not replace a navy or an
 * orange in here with the product's green. This comment is the only thing the swap added.
 */

/**
 * Effective PDF branding context, resolved server-side by merging
 * `CompanyPdfSettings` overrides with the base `Company` row.
 *
 * Mirrors `EffectiveCompanyPdfContext` on the server.
 */
export type CompanyPdfContext = {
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
};

/** Sane defaults used when the API hasn't responded yet (for SSR / first paint). */
export const DEFAULT_PDF_CONTEXT: CompanyPdfContext = {
  companyName: "Company",
  logoUrl: null,
  brandColor: "#2563eb",
  accentColor: "#7c3aed",
  contact: {
    phone: null,
    phoneAlt: null,
    email: null,
    address: null,
    website: null,
  },
  taxId: null,
  registrationNumber: null,
  footerText: null,
  bankDetails: null,
  subtitle: null,
  show: {
    logo: true,
    qrCode: false,
    bankDetails: false,
    footerContact: true,
    taxId: false,
    website: true,
    paidStamp: true,
    subtitle: true,
  },
  currency: "USD",
  logoWidth: 56,
  logoHeight: 56,
};
