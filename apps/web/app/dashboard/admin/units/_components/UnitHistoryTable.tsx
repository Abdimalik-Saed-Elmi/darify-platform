"use client";

// Follows: app/dashboard/admin/inventory/_components/StockHistorySection.tsx (catalogue row 35):
// the dated, attributed History table (Date, What badge from a TYPE_LABEL / TYPE_CLASS map,
// Details, By), newest first, with its empty state. The surrounding Section is the unit page's own
// (UnitDetailView.tsx, row 34), so this file holds only the table.

import { History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatUnitDate } from "./unit-media";
import type { UnitHistoryEvent, UnitHistoryEventType } from "./unit-history-api";

/** Business-language labels (CONTEXT.md "Unit Event"; the role words are the API's own, unit-roles.ts). */
const TYPE_LABEL: Record<UnitHistoryEventType, string> = {
  OWNERSHIP_BEGAN: "Ownership began",
  OWNERSHIP_ENDED: "Ownership ended",
  LEASED: "Leased",
  LEASE_TERMINATED: "Lease terminated",
  LEASE_RENEWED: "Lease renewed",
  ROLE_ATTACHED: "Role attached",
  ROLE_DETACHED: "Role detached",
  CORRECTION: "Correction",
  TITLE_EVIDENCE_RECORDED: "Title evidence recorded",
  DOUBLE_SALE_HOLD_RAISED: "Double-sale hold raised",
  DOUBLE_SALE_HOLD_RESOLVED: "Double-sale hold resolved",
};

/** A role event names its role (CONTEXT.md: the PM role is the Management Mandate; the others as the API labels them). */
const ROLE_LABEL: Record<string, { attached: string; detached: string }> = {
  PM_RENTAL_UNIT: { attached: "Mandate began", detached: "Mandate ended" },
  ASSOC_UNIT: { attached: "Joined Association", detached: "Left Association" },
  SALES_INVENTORY_ITEM: { attached: "Added to sales inventory", detached: "Taken out of sales inventory" },
};

/** Tones with the meanings pattern 14 records: emerald = began, slate = ended, amber = correction, rose = a hold. */
const TYPE_CLASS: Record<UnitHistoryEventType, string> = {
  OWNERSHIP_BEGAN: "border-emerald-200 bg-emerald-50 text-emerald-800",
  OWNERSHIP_ENDED: "border-slate-200 bg-slate-50 text-slate-700",
  LEASED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  LEASE_TERMINATED: "border-slate-200 bg-slate-50 text-slate-700",
  LEASE_RENEWED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  ROLE_ATTACHED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  ROLE_DETACHED: "border-slate-200 bg-slate-50 text-slate-700",
  CORRECTION: "border-amber-200 bg-amber-50 text-amber-800",
  TITLE_EVIDENCE_RECORDED: "border-slate-200 bg-slate-50 text-slate-700",
  DOUBLE_SALE_HOLD_RAISED: "border-rose-200 bg-rose-50 text-rose-800",
  DOUBLE_SALE_HOLD_RESOLVED: "border-slate-200 bg-slate-50 text-slate-700",
};

/** The Module names as CONTEXT.md gives them, for a handover's "from" and "to" (module codes, not ids). */
const MODULE_LABEL: Record<string, string> = {
  pm: "Property Management",
  assoc: "Association Management",
  sales: "Real Estate",
  core: "Core",
};

export function historyLabel(event: UnitHistoryEvent): string {
  const role = ROLE_LABEL[event.sourceKind];
  if (event.type === "ROLE_ATTACHED" && role) return role.attached;
  if (event.type === "ROLE_DETACHED" && role) return role.detached;
  return TYPE_LABEL[event.type] ?? event.type;
}

/** The handover an event belongs to, in words. The sale reference is an id and is not shown (ruling 6, R9-4). */
export function handoverDetails(event: UnitHistoryEvent): string | null {
  const h = event.handover;
  if (!h) return null;
  const from = MODULE_LABEL[h.from] ?? h.from;
  const to = MODULE_LABEL[h.to] ?? h.to;
  return `Handover from ${from} to ${to}, ${formatUnitDate(h.transferDate)}`;
}

/** Every Unit Event of the Unit, newest first. By is blank: the history read returns no user (R9-4). */
export function UnitHistoryTable({ events }: { events: UnitHistoryEvent[] }) {
  const rows = [...events].reverse();

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
        <History className="h-8 w-8 text-slate-300" />
        <p className="text-sm text-slate-500">Nothing recorded yet.</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            <th className="h-9 px-5 py-2">Date</th>
            <th className="h-9 px-5 py-2">What</th>
            <th className="h-9 px-5 py-2">Details</th>
            <th className="h-9 px-5 py-2">By</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => {
            const handover = handoverDetails(row);
            return (
              <tr key={row.id} className="hover:bg-slate-50/60">
                <td className="whitespace-nowrap px-5 py-3 text-slate-700">
                  {formatUnitDate(row.occurredOn)}
                </td>
                <td className="px-5 py-3">
                  <Badge variant="outline" className={TYPE_CLASS[row.type]}>
                    {historyLabel(row)}
                  </Badge>
                </td>
                <td className="px-5 py-3 text-slate-600">
                  {row.text || "—"}
                  {handover ? (
                    <span className="block text-xs text-slate-500">{handover}</span>
                  ) : null}
                </td>
                <td className="px-5 py-3">
                  <span className="text-slate-400">—</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
