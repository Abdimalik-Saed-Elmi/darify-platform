/**
 * Currency / date / status helpers for HTML PDF templates.
 *
 * Kept dependency-free so they can be imported on the server (e.g. for tests)
 * or in client components without bringing react-query along.
 */

import { formatMoney } from "@/lib/money";

/**
 * "$1,250.00" / "KSh 12,500.00". The PDF context carries the Company currency
 * (PdfSettings.currency); without one it falls back to the active Company's.
 */
export function formatPdfMoney(
  amount: number | null | undefined,
  currency?: string | null,
): string {
  return formatMoney(amount, currency);
}

export function formatPdfDate(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export type PdfStatus =
  | "PAID"
  | "PARTIAL"
  | "PARTIALLY_PAID"
  | "PENDING"
  | "OVERDUE"
  | "CANCELLED"
  | "REFUNDED";

export function statusBadgeStyle(status: PdfStatus): {
  background: string;
  color: string;
  border: string;
  label: string;
} {
  switch (status) {
    case "PAID":
      return {
        background: "#dcfce7",
        color: "#15803d",
        border: "#86efac",
        label: "PAID",
      };
    case "PENDING":
      return {
        background: "#dbeafe",
        color: "#1d4ed8",
        border: "#93c5fd",
        label: "UNPAID",
      };
    case "OVERDUE":
      return {
        background: "#fef3c7",
        color: "#b45309",
        border: "#fcd34d",
        label: "UNPAID",
      };
    case "PARTIAL":
    case "PARTIALLY_PAID":
      return {
        background: "#fef3c7",
        color: "#a16207",
        border: "#fcd34d",
        label: "PARTIALLY PAID",
      };
    case "CANCELLED":
    case "REFUNDED":
      return {
        background: "#f1f5f9",
        color: "#475569",
        border: "#cbd5e1",
        label: status === "REFUNDED" ? "REFUNDED" : "CANCELLED",
      };
  }
}

/** Lighten a hex color by mixing it with white. amount in [0,1]. */
export function lightenHex(hex: string, amount: number): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return hex;
  const num = parseInt(m[1], 16);
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;
  const lr = Math.round(r + (255 - r) * amount);
  const lg = Math.round(g + (255 - g) * amount);
  const lb = Math.round(b + (255 - b) * amount);
  return `#${[lr, lg, lb]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Build the EBB-style gradient header string from brand + accent. */
export function brandGradient(brand: string, accent: string): string {
  return `linear-gradient(135deg, ${brand} 0%, ${accent} 60%, ${lightenHex(
    accent,
    0.25,
  )} 100%)`;
}

/** Build the footer stroke gradient from brand → accent → light. */
export function footerStrokeGradient(brand: string, accent: string): string {
  return `linear-gradient(90deg, ${brand} 0%, ${accent} 50%, ${lightenHex(
    accent,
    0.35,
  )} 100%)`;
}
