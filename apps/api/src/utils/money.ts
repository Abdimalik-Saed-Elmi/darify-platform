/**
 * Money shown in a Company's own currency (Company.currency, an ISO code).
 * Kept in step with frontend/lib/money.ts.
 */
const SYMBOLS: Record<string, { symbol: string; spaced: boolean }> = {
  USD: { symbol: "$", spaced: false },
  KES: { symbol: "KSh", spaced: true },
  SOS: { symbol: "Sh.So.", spaced: true },
  EUR: { symbol: "€", spaced: false },
  GBP: { symbol: "£", spaced: false },
};

function normalize(code: string | null | undefined): string {
  return (code ?? "").trim().toUpperCase() || "USD";
}

export function currencySymbol(code: string | null | undefined): string {
  const c = normalize(code);
  return SYMBOLS[c]?.symbol ?? c;
}

export function formatMoney(amount: number, code: string | null | undefined): string {
  const c = normalize(code);
  const known = SYMBOLS[c];
  const value = Number.isFinite(amount) ? amount : 0;
  const digits = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const symbol = known?.symbol ?? c;
  const spaced = known ? known.spaced : true;
  return `${value < 0 ? "-" : ""}${symbol}${spaced ? " " : ""}${digits}`;
}
