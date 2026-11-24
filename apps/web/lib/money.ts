/**
 * Money formatting — the one place that turns an amount into a display string.
 *
 * Every Company bills in a single currency (Company.currency, an ISO code).
 * Screens call `formatMoney(amount)` and get the logged-in Company's currency;
 * `CompanyCurrencyProvider` keeps the active code in sync with the profile.
 * Platform (global admin) screens have no Company and stay on USD.
 */

export const DEFAULT_CURRENCY = "USD";

/** Display symbols. Anything not listed renders as the ISO code + space. */
const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  KES: "KSh",
  SOS: "Sh.So.",
  EUR: "€",
  GBP: "£",
};

/** Symbols that read as part of the number ("$12") vs. a word ("KSh 12"). */
const TIGHT_SYMBOLS = new Set(["$", "€", "£"]);

/** Currencies offered in the Company profile picker. */
export const SUPPORTED_CURRENCIES: { code: string; label: string }[] = [
  { code: "USD", label: "US Dollar" },
  { code: "KES", label: "Kenyan Shilling" },
  { code: "SOS", label: "Somali Shilling" },
  { code: "EUR", label: "Euro" },
  { code: "GBP", label: "British Pound" },
];

export function normalizeCurrency(code: string | null | undefined): string {
  const c = (code ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(c) ? c : DEFAULT_CURRENCY;
}

// ---- active Company currency (set by CompanyCurrencyProvider) ----

let activeCurrency = DEFAULT_CURRENCY;

export function setActiveCurrency(code: string | null | undefined) {
  activeCurrency = normalizeCurrency(code);
}

export function getActiveCurrency(): string {
  return activeCurrency;
}

// ---- formatting ----

/** "$", "KSh", "Sh.So.", "€", "£"; unknown codes return the code itself. */
export function currencySymbol(code?: string | null): string {
  const c = code ? normalizeCurrency(code) : activeCurrency;
  return CURRENCY_SYMBOLS[c] ?? c;
}

/** Symbol with its trailing gap, ready to prepend: "$" or "KSh ". */
export function currencyPrefix(code?: string | null): string {
  const s = currencySymbol(code);
  return TIGHT_SYMBOLS.has(s) ? s : `${s} `;
}

export type FormatMoneyOptions = {
  /** Fraction digits (default 2). */
  decimals?: number;
  /** Drop the symbol, e.g. for cells under a "Amount (KSh)" header. */
  symbol?: boolean;
  /** Compact large values: "$12.5K", "KSh 1.2M" (chart axes, tiles). */
  compact?: boolean;
  /** Always show a sign: "+$50.00" / "-$50.00". */
  signed?: boolean;
};

const numberFormatCache = new Map<string, Intl.NumberFormat>();

function numberFormat(decimals: number, compact: boolean): Intl.NumberFormat {
  const key = `${decimals}:${compact}`;
  let nf = numberFormatCache.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat("en-US", compact
      ? { notation: "compact", maximumFractionDigits: 1 }
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    numberFormatCache.set(key, nf);
  }
  return nf;
}

/**
 * "$1,250.00", "KSh 12,500.00", "-$50.00".
 * `code` omitted (or null) → the active Company currency.
 */
export function formatMoney(
  amount: number | string | null | undefined,
  code?: string | null,
  opts: FormatMoneyOptions = {},
): string {
  const n = typeof amount === "string" ? Number(amount) : amount ?? 0;
  const value = Number.isFinite(n) ? (n as number) : 0;
  const { decimals = 2, symbol = true, compact = false, signed = false } = opts;

  const body = numberFormat(decimals, compact).format(Math.abs(value));
  const sign = value < 0 && body.replace(/[0.,]/g, "") !== "" ? "-" : signed && value > 0 ? "+" : "";
  return `${sign}${symbol ? currencyPrefix(code) : ""}${body}`;
}

/** Plain number with separators and fixed decimals, no symbol: "12,500.00". */
export function formatAmount(
  amount: number | string | null | undefined,
  decimals = 2,
): string {
  return formatMoney(amount, null, { decimals, symbol: false });
}

/** Column header / label suffix: "Amount (KSh)". */
export function withCurrency(label: string, code?: string | null): string {
  return `${label} (${currencySymbol(code)})`;
}

/**
 * Left padding for an <Input> with the currency symbol drawn inside it
 * (absolute span at left-3). Wider symbols ("KSh", "Sh.So.") need more room.
 */
export function currencyInputPadding(code?: string | null): string {
  const len = currencySymbol(code).length;
  if (len <= 1) return "pl-7";
  if (len <= 3) return "pl-12";
  return "pl-16";
}
