/**
 * Meter Readings shown on an Invoice: for electricity and water lines only the
 * previous → current reading and the consumption. Serials, tariffs and reading
 * dates stay in the meter-readings report.
 */

export type InvoiceUtilityCharge = {
  type: "ELECTRICITY" | "WATER" | "WASTE" | string;
  previousReading: number | null;
  currentReading: number | null;
  unitsUsed: number | null;
  amount: number;
  /** Billing Period of this charge (may differ from the invoice's rent period). */
  periodStart?: string | null;
  periodEnd?: string | null;
};

/** Default consumption units (mirrors server DEFAULT_UNIT_LABEL). */
const UNIT_LABELS: Record<string, string> = {
  ELECTRICITY: "KW",
  WATER: "m³",
};

function fmt(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** "1,200 → 1,350 (150 KW)" per metered charge of `type`, or [] when none. */
export function meterReadingLines(
  charges: InvoiceUtilityCharge[] | null | undefined,
  type: string,
): string[] {
  if (type !== "ELECTRICITY" && type !== "WATER") return [];
  return (charges ?? [])
    .filter((c) => c.type === type && c.currentReading != null)
    .map((c) => {
      const prev = c.previousReading ?? 0;
      const current = c.currentReading as number;
      const used = c.unitsUsed ?? Math.max(0, current - prev);
      return `${fmt(prev)} → ${fmt(current)} (${fmt(used)} ${UNIT_LABELS[type]})`;
    });
}
