"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, Package, Plus, Receipt } from "lucide-react";
import Link from "@/lib/portal-link";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { formatMoney as formatCompanyMoney } from "@/lib/money";

type SupplyUsage = {
  id: string;
  quantityUsed: number;
  /** Legacy typed cost per unit (usages from before Stock Batches). */
  unitCost: number | null;
  /** What it cost from the Stock Batches drawn; null when unknown. */
  cost: number | null;
  /** Part (or all) of the cost is not known yet. */
  costMissing: boolean;
  chargedToOwner?: boolean;
  unit?: { id: string; unitNumber: string } | null;
  reason: string | null;
  usedAt: string;
  item: { id: string; name: string };
  recordedBy: { id: string; name: string } | null;
};

type MaintenanceExpense = {
  id: string;
  title: string;
  amount: number;
  isOwnerChargeable: boolean;
  createdAt: string;
  category: { id: string; name: string };
  account: { id: string; name: string } | null;
  unit: { id: string; unitNumber: string } | null;
};

type MaintenanceCosts = {
  supplies: SupplyUsage[];
  expenses: MaintenanceExpense[];
  summary: {
    expensesTotal: number;
    suppliesTotal: number;
    total: number;
    uncostedSupplyCount: number;
  };
};

function formatMoney(n: number) {
  return formatCompanyMoney(n);
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** Supplies used and Expenses incurred for a Maintenance Request, with its total cost. */
export function MaintenanceCostSection({
  maintenanceRequestId,
}: {
  maintenanceRequestId: string;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["maintenance-costs", maintenanceRequestId],
    queryFn: async () => {
      const res = await apiFetch<MaintenanceCosts>(
        `/api/v1/admin/maintenance-requests/${maintenanceRequestId}/costs`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load costs");
      }
      return res.data;
    },
    enabled: !!maintenanceRequestId,
  });

  const query = `?maintenanceRequestId=${maintenanceRequestId}`;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Repair cost</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Supplies used and expenses recorded for this maintenance request.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline" className="border-slate-200">
            <Link href={`/dashboard/admin/inventory/usage${query}`}>
              <Package className="mr-1.5 h-3.5 w-3.5" />
              Use supplies
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="border-slate-200">
            <Link href={`/dashboard/admin/financial/expenses/new${query}`}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add expense
            </Link>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : error ? (
        <p className="px-5 py-6 text-sm text-red-600">
          {(error as Error).message}
        </p>
      ) : data ? (
        <div className="divide-y divide-slate-100">
          <div className="grid grid-cols-3 gap-3 px-5 py-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Expenses
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                {formatMoney(data.summary.expensesTotal)}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Supplies
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                {formatMoney(data.summary.suppliesTotal)}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total cost
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-teal-700">
                {formatMoney(data.summary.total)}
              </p>
            </div>
            {data.summary.uncostedSupplyCount > 0 ? (
              <p className="col-span-3 text-xs text-amber-700">
                {data.summary.uncostedSupplyCount} supply{" "}
                {data.summary.uncostedSupplyCount === 1 ? "line is" : "lines are"} missing a
                cost, so the total is too low.
              </p>
            ) : null}
          </div>

          <div className="px-5 py-4">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Receipt className="h-3.5 w-3.5" />
              Expenses ({data.expenses.length})
            </p>
            {data.expenses.length === 0 ? (
              <p className="text-sm text-slate-400">No expenses recorded.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.expenses.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <Link
                        href={`/dashboard/admin/financial/expenses/${e.id}/edit`}
                        className="font-medium text-slate-900 hover:underline"
                      >
                        {e.title}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {[
                          e.category.name,
                          e.unit ? `Unit ${e.unit.unitNumber}` : null,
                          e.account ? `Paid from ${e.account.name}` : null,
                          e.isOwnerChargeable ? "Owner charge" : null,
                          formatDate(e.createdAt),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                      {formatMoney(e.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="px-5 py-4">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Package className="h-3.5 w-3.5" />
              Supplies used ({data.supplies.length})
            </p>
            {data.supplies.length === 0 ? (
              <p className="text-sm text-slate-400">No supplies used.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.supplies.map((u) => (
                  <li key={u.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">
                        {u.item.name}{" "}
                        <span className="font-normal text-slate-500">× {u.quantityUsed}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {[
                          u.cost == null
                            ? "No cost recorded"
                            : u.costMissing
                              ? "Part of the cost is missing"
                              : u.quantityUsed > 0
                                ? `${formatMoney(Math.round((u.cost / u.quantityUsed) * 100) / 100)} each`
                                : null,
                          u.unit ? `Unit ${u.unit.unitNumber}` : null,
                          u.chargedToOwner ? "Charged to Owner" : null,
                          u.recordedBy?.name,
                          formatDate(u.usedAt),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <span className="shrink-0 tabular-nums text-slate-900">
                      {u.cost != null ? formatMoney(u.cost) : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
