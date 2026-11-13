// Follows: app/dashboard/admin/inventory/_components/StockHistorySection.tsx (catalogue row 35; pattern 23 dated rows;
// pattern 14 local STATUS map; pattern 13 owner-invoice UTC date formatters)
import Link from "@/lib/portal-link";
import { Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { formatMoney } from "@/lib/money";
import { minorToMajor } from "@/lib/association-statements";

import type { BuildingBusinessesResponse } from "./building-businesses-types";

type RowStatus = "ACTIVE" | "ENDED" | "LOCKED";

const STATUS: Record<RowStatus, { label: string; tone: string }> = {
  ACTIVE: { label: "Active", tone: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  ENDED: { label: "Ended", tone: "border-slate-200 bg-slate-50 text-slate-700" },
  LOCKED: { label: "Locked", tone: "border-slate-200 bg-slate-50 text-slate-700" },
};

export type BusinessRow = {
  key: string;
  name: string;
  from: string | null;
  to: string | null;
  unitCount: number | null;
  status: RowStatus;
  summary: React.ReactNode;
  lockedText?: string;
};

/** One row per period, ordered by start date; a business at Current Use none is one LOCKED row; a business never in shows none. */
export function buildBusinessRows(data: BuildingBusinessesResponse | undefined): BusinessRow[] {
  if (!data) return [];
  const dated: BusinessRow[] = [];
  const locked: BusinessRow[] = [];
  for (const entry of data.businesses) {
    if (entry.use === "none") {
      locked.push({
        key: `${entry.business}-locked`,
        name: entry.name,
        from: null,
        to: null,
        unitCount: null,
        status: "LOCKED",
        summary: null,
        lockedText: `This needs the ${entry.name} module.`,
      });
      continue;
    }
    if (entry.business === "sales") {
      for (const p of entry.periods) {
        const cur = p.currency;
        dated.push({
          key: `sales-${p.id}`,
          name: entry.name,
          from: p.effectiveFrom,
          to: p.effectiveTo,
          unitCount: p.unitCount,
          status: p.effectiveTo ? "ENDED" : "ACTIVE",
          summary: (
            <span className="tabular-nums">
              {p.costMinor != null ? formatMoney(minorToMajor(p.costMinor), cur) : "—"}
              {" → "}
              {p.soldCount > 0 ? formatMoney(minorToMajor(p.soldTotalMinor), cur) : "—"}
            </span>
          ),
        });
      }
    } else if (entry.business === "assoc") {
      for (const p of entry.periods) {
        dated.push({
          key: `assoc-${p.id}`,
          name: entry.name,
          from: p.effectiveFrom,
          to: p.effectiveTo,
          unitCount: p.unitCount,
          status: p.effectiveTo ? "ENDED" : "ACTIVE",
          summary: (
            <Link
              href={`/dashboard/admin/associations/${p.associationId}`}
              className="font-medium text-slate-900 transition-colors hover:text-slate-600"
            >
              {p.associationName}
            </Link>
          ),
        });
      }
    } else {
      for (const p of entry.periods) {
        dated.push({
          key: `pm-${p.id}`,
          name: entry.name,
          from: p.effectiveFrom,
          to: p.effectiveTo,
          unitCount: p.unitCount,
          status: p.effectiveTo ? "ENDED" : "ACTIVE",
          summary: null,
        });
      }
    }
  }
  dated.sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
  return [...dated, ...locked];
}

/** R10-A10: an association building has no single owner; the screen says so rather than leave an owner slot blank. */
export const NO_SINGLE_OWNER =
  "This building has no single owner: its flats are owned separately and the association runs the shared parts.";

/** True when the building has an association attachment in force (read from the rows the building page already loads). */
export function hasActiveAssociation(rows: BusinessRow[]): boolean {
  return rows.some((r) => r.key.startsWith("assoc-") && r.status === "ACTIVE");
}

/** formatOwnerInvoiceDate reads the ISO (UTC) day: "01 Oct 2026" becomes "Oct 2026". */
function monthYear(value: string): string {
  return formatOwnerInvoiceDate(value).slice(3);
}

/** "Jan 2026 – Mar 2026" for an ended period, "since Jun 2026" for an open one. */
function periodText(from: string, to: string | null): string {
  return to ? `${monthYear(from)} – ${monthYear(to)}` : `since ${monthYear(from)}`;
}

export function BuildingBusinessesTable({ rows }: { rows: BusinessRow[] }) {
  return (
    <div className="-m-5 overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            <th className="h-9 px-5 py-2">Business</th>
            <th className="h-9 px-5 py-2">Period</th>
            <th className="h-9 px-5 py-2 text-right">Units</th>
            <th className="h-9 px-5 py-2">Details</th>
            <th className="h-9 px-5 py-2">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.key} className="hover:bg-slate-50/60">
              <td className="px-5 py-3 font-medium text-slate-900">{row.name}</td>
              {row.status === "LOCKED" ? (
                <td colSpan={3} className="px-5 py-3 text-slate-500">
                  {row.lockedText}
                </td>
              ) : (
                <>
                  <td className="whitespace-nowrap px-5 py-3 text-slate-700">
                    {periodText(row.from as string, row.to)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-slate-800">
                    {row.unitCount} {row.unitCount === 1 ? "unit" : "units"}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{row.summary ?? "—"}</td>
                </>
              )}
              <td className="px-5 py-3">
                <Badge variant="outline" className={STATUS[row.status].tone}>
                  {row.status === "LOCKED" && <Lock className="mr-1 h-3 w-3" />}
                  {STATUS[row.status].label}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
