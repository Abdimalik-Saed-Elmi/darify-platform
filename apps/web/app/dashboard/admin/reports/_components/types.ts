import { formatMoney as formatCompanyMoney } from "@/lib/money";
/** Shared helpers for admin report pages (query → API). */

export type ReportGranularity = "monthly" | "quarterly" | "yearly";

export function defaultReportDateRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(
    Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 11, 1, 0, 0, 0, 0),
  );
  return { from: isoDateOnly(from), to: isoDateOnly(to) };
}

export function isoDateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function buildReportQuery(params: {
  from?: string;
  to?: string;
  buildingId?: string;
  granularity?: ReportGranularity;
}): string {
  const q = new URLSearchParams();
  if (params.from) q.set("from", params.from);
  if (params.to) q.set("to", params.to);
  if (params.buildingId) q.set("buildingId", params.buildingId);
  if (params.granularity) q.set("granularity", params.granularity);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** SMS / communication reports (+ optional status / batch). */
export function buildCommunicationReportQuery(params: {
  from?: string;
  to?: string;
  buildingId?: string;
  status?: string;
  batchId?: string;
}): string {
  const q = new URLSearchParams();
  if (params.from) q.set("from", params.from);
  if (params.to) q.set("to", params.to);
  if (params.buildingId) q.set("buildingId", params.buildingId);
  if (params.status) q.set("status", params.status);
  if (params.batchId) q.set("batchId", params.batchId);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Company-currency amount ("KSh 12,500.00"). `currency` overrides the Company's. */
export function formatMoney(n: number | null | undefined, currency?: string | null) {
  return formatCompanyMoney(n, currency);
}

export function formatPercent(ratio: number) {
  return `${(ratio * 100).toFixed(1)}%`;
}
