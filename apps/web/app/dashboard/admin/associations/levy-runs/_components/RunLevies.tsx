// Follows: app/dashboard/admin/financial/owner-invoices/_components/GenerateOwnerInvoices.tsx (catalogue rows 6, 7, 8;
// RUN-DECISIONS ruling 4): header, controls card, summary strip, a hand-written sheet, sticky footer, ConfirmActionDialog,
// result Dialog and a "Last result" button. The commit sends only the period. There is no preview endpoint (R9-3), so before
// the confirm the screen shows its inputs (the budget, the roster and quotas, the recorded exclusions) and computes nothing:
// every amount, residual and shortfall on screen is what the API returned.
"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarRange,
  CheckCircle2,
  FileStack,
  FileText,
  Loader2,
  Search,
  UserRound,
} from "lucide-react";
import { useSearchParams } from "next/navigation";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/data-table-cells";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { minorToMajor } from "@/lib/association-statements";
import { formatPercent } from "@/app/dashboard/admin/reports/_components/types";
import {
  formatOwnerInvoiceDate,
  formatOwnerInvoicePeriod,
  formatPeriodMonth,
  monthKey,
} from "@/lib/owner-invoices";
import { MonthPicker } from "@/app/dashboard/admin/financial/owner-invoices/_components/owner-invoice-form-ui";
import { AssociationPicker, ChooseAssociationEmpty, useAssociationParam } from "../../_levy/AssociationPicker";
import {
  LEVY_API,
  dayOf,
  levyKeys,
  monthOf,
  useAssociation,
  useBudgets,
  useUserNames,
  type AssociationStatement,
  type Levy,
  type LevyExclusion,
  type LevyRunResult,
  type PeriodOwnersRow,
} from "../../_levy/levy-api";
import { LevyExclusionDialog } from "./LevyExclusionDialog";
import { useAssociationUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { LevyNoticeDialog } from "./LevyNoticeDialog";

const money = (minor: number) => formatMoney(minorToMajor(minor));
const percent = (basisPoints: number | null) => (basisPoints === null ? "—" : formatPercent(basisPoints / 10_000));

const TONE = {
  levied: "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15",
  will: "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15",
  excluded: "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15",
};
const CHIP = {
  excluded: "border-amber-200 bg-amber-50 text-amber-800",
  carried: "border-sky-200 bg-sky-50 text-sky-700",
};

type Filter = "_all" | "excluded" | "carried";

type SheetRow = {
  key: string;
  unitId: string;
  unitNumber: string;
  floorNumber: number | null;
  owner: string | null;
  quotaBasisPoints: number | null;
  amountMinor: number | null;
  status: "levied" | "will" | "excluded";
  levy?: Levy;
  unitCents: number;
  ownerCents: number;
  exclusion?: { reason: string; by: string; at: string; shortfallMinor: number | null };
};

/** Who carried the rounding cent: the API's `residualHistory` when the run was just made, else read from the levies. */
type Carrier = { unitId: string; owners: string[]; cents: number | null };

function ResidualCard({
  carriers,
  ordered,
  unitLabel,
  personName,
  framed = true,
}: {
  carriers: Carrier[];
  ordered: boolean;
  unitLabel: (unitId: string) => string;
  personName: (personId: string) => string;
  framed?: boolean;
}) {
  return (
    <div className={cn(framed && "overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm")}>
      <div className={cn("border-b border-slate-100 px-4 py-3", !framed && "px-0 pt-0")}>
        <h2 className="text-sm font-semibold text-slate-900">Rounding cent: who carried it</h2>
        <p className="text-xs text-slate-500">
          A budget does not always divide to the cent. The cents left over are given out one at a time;
          {ordered ? " this is who took them, in the order they were given." : " this is who took them."}
        </p>
      </div>
      {carriers.length === 0 ? (
        <p className={cn("px-4 py-4 text-sm text-slate-500", !framed && "px-0")}>
          No cent was left over: the budget divided exactly.
        </p>
      ) : (
        <ul className={cn("divide-y divide-slate-100", !framed && "rounded-lg border border-slate-100")}>
          {carriers.map((c, i) => (
            <li key={c.unitId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
              {ordered && (
                <span className="w-5 text-xs font-medium tabular-nums text-slate-400">{i + 1}.</span>
              )}
              <span className="font-medium text-slate-900">Unit {unitLabel(c.unitId)}</span>
              <span className="text-xs text-slate-500">
                {c.cents !== null && c.cents > 0 ? `took ${c.cents} cent${c.cents === 1 ? "" : "s"}` : "took a cent"}
                {c.owners.length > 0 && (
                  <>
                    {" "}
                    · within the unit, carried by{" "}
                    <span className="font-medium text-slate-700">
                      {c.owners.map((p) => personName(p)).join(", ")}
                    </span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Run the levies for one association and period: confirm the inputs, run, and show the result. Both decisions the
 * committee will be asked about are on the sheet and in the result: the rounding cent and who carried it, and an
 * excluded unit's shortfall with its reason and who recorded it.
 */
export function RunLevies() {
  const { readOnly } = useAssociationUse();
  const associationId = useAssociationParam();
  const id = associationId ?? "";
  const params = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const nameOf = useUserNames();

  const [pickedMonth, setMonth] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("_all");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exclusionOpen, setExclusionOpen] = useState(false);
  const [result, setResult] = useState<LevyRunResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [noticeLevyId, setNoticeLevyId] = useState<string | null>(null);

  const budgets = useBudgets(id);
  // Open on the month asked for, else the current month, else the last live budget's month.
  const live = (budgets.data ?? []).filter((b) => !b.cancellation);
  const fallbackMonth =
    live.length && !live.some((b) => monthOf(b.periodStart) === monthKey())
      ? monthOf(live[live.length - 1].periodStart)
      : monthKey();
  const month = pickedMonth ?? params.get("month") ?? fallbackMonth;

  const validMonth = /^\d{4}-\d{2}$/.test(month);
  const periodStart = `${month}-01`;

  const association = useAssociation(id, validMonth ? periodStart : undefined);

  // The period's live budget (a cancelled one is no budget).
  const budget = useMemo(
    () => (budgets.data ?? []).find((b) => !b.cancellation && dayOf(b.periodStart) === periodStart),
    [budgets.data, periodStart],
  );


  const levies = useQuery({
    queryKey: levyKeys.levies(id, periodStart),
    enabled: validMonth && !!id,
    queryFn: async () => {
      const res = await apiFetch<Levy[]>(LEVY_API.levies(id, periodStart));
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not load the levies");
      return res.data;
    },
  });
  const exclusions = useQuery({
    queryKey: levyKeys.exclusions(id, periodStart),
    enabled: validMonth && !!id,
    queryFn: async () => {
      const res = await apiFetch<LevyExclusion[]>(LEVY_API.exclusions(id, periodStart));
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not load the exclusions");
      return res.data;
    },
  });
  const periodEnd = budget ? dayOf(budget.periodEnd) : null;
  const periodOwners = useQuery({
    queryKey: levyKeys.periodOwners(id, periodStart),
    enabled: !!periodEnd,
    queryFn: async () => {
      const res = await apiFetch<PeriodOwnersRow[]>(LEVY_API.periodOwners(id, periodStart, periodEnd as string));
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not load the owners");
      return res.data;
    },
  });
  const statement = useQuery({
    queryKey: levyKeys.statement(id, periodStart),
    enabled: !!periodEnd,
    queryFn: async () => {
      const res = await apiFetch<AssociationStatement>(LEVY_API.statement(id, periodStart, periodEnd as string));
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not load the statement");
      return res.data;
    },
  });

  const run = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<LevyRunResult>(LEVY_API.run(id), {
        method: "POST",
        body: JSON.stringify({ periodStart }),
      });
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Run failed");
      return { data: res.data, message: res.message };
    },
    onSuccess: ({ data, message }) => {
      setConfirmOpen(false);
      setResult(data);
      setResultOpen(true);
      if (data.status === "CREATED" || data.status === "RESUMED") {
        adminToast({
          title: `Created ${data.levies.length} levies`,
          description: data.run.exclusions?.length ? `${data.run.exclusions.length} unit(s) excluded` : undefined,
        });
      } else {
        adminToast({ title: data.status === "IN_PROGRESS" ? "Not changed" : "Already issued", description: message });
      }
      queryClient.invalidateQueries({ queryKey: levyKeys.all });
    },
    onError: (e: Error) => adminToast({ title: "Run failed", description: e.message, variant: "destructive" }),
  });

  const exclude = useMutation({
    mutationFn: async ({ unitIds, reason }: { unitIds: string[]; reason: string }) => {
      const res = await apiFetch(LEVY_API.exclusions(id), {
        method: "POST",
        body: JSON.stringify({ periodStart, unitIds, reason }),
      });
      if (!res.success) throw new Error(formatApiError(res.error) || "Could not record the exclusion");
    },
    onSuccess: () => {
      adminToast({ title: "Exclusion recorded" });
      setExclusionOpen(false);
      queryClient.invalidateQueries({ queryKey: levyKeys.all });
    },
    onError: (e: Error) => adminToast({ title: "Exclusion failed", description: e.message, variant: "destructive" }),
  });

  // ---- names: units and owners come from the association read as of the period's first day ----
  const units = useMemo(() => association.data?.units ?? [], [association.data]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  const personById = useMemo(() => {
    const m = new Map<string, string>();
    for (const u of units) for (const o of u.owners) if (o.personId && o.name) m.set(o.personId, o.name);
    return m;
  }, [units]);
  const unitLabel = (unitId: string) => unitById.get(unitId)?.unitNumber ?? "(no longer in the association)";
  const personName = (personId: string) => personById.get(personId) ?? "(owner not on the roster)";

  const levyList = useMemo(() => levies.data ?? [], [levies.data]);
  const exclusionList = useMemo(() => exclusions.data ?? [], [exclusions.data]);
  const excludedIds = useMemo(() => new Set(exclusionList.map((e) => e.unitId)), [exclusionList]);
  const issued = levyList.length > 0;

  const shortfallOf = (unitId: string): number | null => {
    const line = statement.data?.shortfall.lines.find((l) => l.unitId === unitId && dayOf(l.periodStart) === periodStart);
    if (line) return line.amountMinor;
    const fromRun = result?.run.exclusions?.find((e) => e.unitId === unitId);
    return fromRun ? fromRun.amountMinor : null;
  };

  // Units with no owner on some day (and nothing else wrong) are the ones that can be excluded.
  const candidates = useMemo(
    () =>
      (periodOwners.data ?? [])
        .filter((r) => {
          const kinds = new Set(r.result.issues.map((i) => i.kind));
          return kinds.has("UNOWNED") && kinds.size === 1 && !excludedIds.has(r.unitId);
        })
        .map((r) => ({
          unitId: r.unitId,
          unitNumber: unitById.get(r.unitId)?.unitNumber ?? "(unit)",
          floorNumber: unitById.get(r.unitId)?.floorNumber ?? null,
        })),
    [periodOwners.data, excludedIds, unitById],
  );

  const rows: SheetRow[] = useMemo(() => {
    const out: SheetRow[] = [];
    const order = [...units.map((u) => u.unitId), ...levyList.map((l) => l.unitId)].filter(
      (u, i, a) => a.indexOf(u) === i,
    );
    for (const unitId of order) {
      const u = unitById.get(unitId);
      const base = {
        unitId,
        unitNumber: u?.unitNumber ?? "(no longer in the association)",
        floorNumber: u?.floorNumber ?? null,
      };
      const unitLevies = levyList.filter((l) => l.unitId === unitId);
      if (unitLevies.length > 0) {
        for (const l of unitLevies) {
          out.push({
            ...base,
            key: l.id,
            owner: personById.get(l.personId) ?? "(owner not on the roster)",
            quotaBasisPoints: l.basisPoints,
            amountMinor: l.amountMinor,
            status: "levied",
            levy: l,
            unitCents: l.unitResidualMinor ?? 0,
            ownerCents: l.residualMinor,
          });
        }
        continue;
      }
      const ex = exclusionList.find((e) => e.unitId === unitId);
      if (ex) {
        out.push({
          ...base,
          key: `ex-${unitId}`,
          owner: u?.owners.map((o) => o.name).filter(Boolean).join(", ") || null,
          quotaBasisPoints: u?.quotaBasisPoints ?? null,
          amountMinor: null,
          status: "excluded",
          unitCents: 0,
          ownerCents: 0,
          exclusion: {
            reason: ex.reason,
            by: nameOf(ex.excludedById),
            at: formatOwnerInvoiceDate(dayOf(ex.createdAt)),
            shortfallMinor: shortfallOf(unitId),
          },
        });
      } else if (u) {
        out.push({
          ...base,
          key: `u-${unitId}`,
          owner: u.owners.map((o) => o.name).filter(Boolean).join(", ") || null,
          quotaBasisPoints: u.quotaBasisPoints,
          amountMinor: null,
          status: "will",
          unitCents: 0,
          ownerCents: 0,
        });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, unitById, personById, levyList, exclusionList, statement.data, result, nameOf]);

  const counts = {
    excluded: rows.filter((r) => r.status === "excluded").length,
    carried: new Set(rows.filter((r) => r.unitCents > 0).map((r) => r.unitId)).size,
  };
  const visibleRows = rows.filter(
    (r) => filter === "_all" || (filter === "excluded" ? r.status === "excluded" : r.unitCents > 0 || r.ownerCents > 0),
  );

  // Who carried the rounding cent: the run's own record when we have it, else the levies.
  const history = result && result.run.periodStart.slice(0, 10) === periodStart ? result.run.residualHistory : null;
  const carriers: Carrier[] = history
    ? history.units.map((unitId) => ({
        unitId,
        owners: history.owners?.[unitId] ?? [],
        cents: result?.run.unitAllocations?.find((a) => a.unitId === unitId)?.residualMinor ?? null,
      }))
    : [...new Set(levyList.filter((l) => (l.unitResidualMinor ?? 0) > 0).map((l) => l.unitId))].map((unitId) => ({
        unitId,
        owners: levyList.filter((l) => l.unitId === unitId && l.residualMinor > 0).map((l) => l.personId),
        cents: levyList.find((l) => l.unitId === unitId)?.unitResidualMinor ?? null,
      }));

  const rosterCount = units.length;
  const toLevy = rows.filter((r) => r.status === "will").length;
  const loading = association.isLoading || budgets.isLoading || levies.isLoading;
  const loadError = (association.error || budgets.error || levies.error || exclusions.error) as Error | null;
  const canRun = !!budget && !issued && validMonth && !run.isPending;
  const blocker = !validMonth
    ? "Pick a month"
    : budgets.isLoading
      ? null
      : !budget
        ? "There is no budget for this period"
        : issued
          ? "This period's levies were already issued"
          : null;

  if (!associationId) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Run Levies</h1>
        <AssociationPicker value={null} />
        <ChooseAssociationEmpty what="levy runs" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-28">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link
            href={`/dashboard/admin/associations/budgets?association=${id}`}
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-slate-500 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to budgets
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Run Levies{association.data ? ` · ${association.data.name}` : ""}
            {validMonth ? ` · ${formatPeriodMonth(month)}` : ""}
          </h1>
          <div className="mt-3">
            <AssociationPicker value={associationId} />
          </div>
          <p className="mt-3 max-w-2xl text-sm text-slate-500">
            One levy per owner per unit, splitting the period&apos;s budget over the units by participation
            quota and each unit&apos;s share over its owners. The amounts are worked out when you run it; running
            it twice creates no duplicates.
          </p>
        </div>
      </div>

      {/* Month / budget */}
      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[auto_1fr_auto]">
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5 text-xs text-slate-500">
            <CalendarRange className="size-3.5" />
            Levy period
          </Label>
          <MonthPicker value={month} onChange={setMonth} className="md:w-[220px]" />
          {budget && (
            <p className="text-[11px] font-medium text-slate-500">
              {formatOwnerInvoicePeriod(budget.periodStart, budget.periodEnd)}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-slate-500">Budget for the period</Label>
          {budget ? (
            <p className="text-sm text-slate-700">
              <span className="font-semibold tabular-nums text-slate-900">{money(budget.totalMinor)}</span>
              {budget.memo ? <span className="text-slate-500"> · {budget.memo}</span> : null}
            </p>
          ) : (
            <p className="text-sm text-slate-500">
              None.{" "}
              <Link
                href={`/dashboard/admin/associations/budgets?association=${id}`}
                className="font-medium text-sky-700 hover:underline"
              >
                Add a budget
              </Link>
            </p>
          )}
        </div>
        <div className="flex items-end">
          {(levies.isFetching || budgets.isFetching) && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Loader2 className="size-3.5 animate-spin" />
              Loading…
            </span>
          )}
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,170px))_1fr]">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Units</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {issued ? new Set(levyList.map((l) => l.unitId)).size : toLevy}
            <span className="text-sm font-normal text-slate-400"> / {rosterCount}</span>
          </p>
          <p className="text-[11px] text-slate-400">{issued ? "levied / in association" : "to levy / in association"}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Quota</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {percent(association.data?.quotaSum ?? null)}
          </p>
          <p className="text-[11px] text-slate-400">total in force</p>
        </div>
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-indigo-500">Budget to levy</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-indigo-900">
            {money(budget?.totalMinor ?? 0)}
          </p>
          <p className="text-[11px] text-indigo-400">{issued ? "issued" : "split by quota when run"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:col-span-3 lg:col-span-1">
          {(
            [
              ["excluded", "Excluded units", counts.excluded],
              ["carried", "Carried the cent", issued ? carriers.length : 0],
            ] as const
          ).map(([key, label, n]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter((cur) => (cur === key ? "_all" : key))}
              className={cn(
                "flex min-w-[140px] flex-1 items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                CHIP[key],
                n === 0 && "opacity-40",
                filter === key && "ring-2 ring-indigo-500/40",
              )}
            >
              <span className="text-[10px] font-medium uppercase tracking-wide">{label}</span>
              <span className="text-sm font-semibold tabular-nums">{n}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Sheet */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{issued ? "Levies" : "Inputs"}</h2>
            <p className="text-xs text-slate-500">
              {budget
                ? `${formatOwnerInvoicePeriod(budget.periodStart, budget.periodEnd)} · ${
                    issued ? "as issued" : "the units and quotas the budget will be split over"
                  }`
                : "Pick a period with a budget"}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {visibleRows.length !== rows.length && (
              <span className="text-xs text-slate-400">
                Showing {visibleRows.length} of {rows.length} rows
              </span>
            )}
            {!readOnly ? (
              <Button variant="outline" size="sm" disabled={!budget} onClick={() => setExclusionOpen(true)}>
                Exclude units
              </Button>
            ) : null}
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : loadError ? (
          <div className="flex items-center gap-2 px-5 py-10 text-sm text-red-700">
            <AlertTriangle className="h-4 w-4" />
            {loadError.message}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Building2 className="mb-3 h-12 w-12 text-slate-300" />
            <p className="font-medium text-slate-700">No units to levy</p>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              No unit belonged to this association on the first day of {validMonth ? formatPeriodMonth(month) : "this month"}.
            </p>
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Search className="mb-3 h-12 w-12 text-slate-300" />
            <p className="font-medium text-slate-700">No matching units</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="w-10 px-4 py-2.5 text-left font-medium">#</th>
                  <th className="px-4 py-2.5 text-left font-medium">Unit</th>
                  <th className="px-4 py-2.5 text-left font-medium">Owner</th>
                  <th className="px-4 py-2.5 text-right font-medium">Quota</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Levy</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r, i) => (
                  <tr
                    key={r.key}
                    className={cn(
                      "border-b border-slate-100 align-top transition-colors hover:bg-slate-50/60",
                      r.status !== "levied" && "text-slate-500",
                    )}
                  >
                    <td className="px-4 py-2.5 text-xs tabular-nums text-slate-400">{i + 1}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className="font-medium text-slate-900">{r.unitNumber}</span>
                      {r.floorNumber !== null && (
                        <span className="ml-1.5 text-xs text-slate-400">Floor {r.floorNumber}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.owner ? (
                        <div className="flex items-start gap-1.5">
                          <UserRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <p className="font-medium text-slate-900">{r.owner}</p>
                        </div>
                      ) : (
                        <span className="text-xs italic text-slate-400">No owner</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
                      {percent(r.quotaBasisPoints)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {r.amountMinor !== null ? (
                        <span className="font-semibold tabular-nums text-slate-900">{money(r.amountMinor)}</span>
                      ) : r.status === "excluded" ? (
                        <span className="text-xs font-medium text-amber-700">
                          {r.exclusion?.shortfallMinor != null ? `Shortfall ${money(r.exclusion.shortfallMinor)}` : "Shortfall"}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                      {r.unitCents > 0 && (
                        <p className="mt-0.5 text-[11px] font-normal text-sky-700">
                          Unit took {r.unitCents} residual cent{r.unitCents === 1 ? "" : "s"}
                        </p>
                      )}
                      {r.ownerCents > 0 && (
                        <p className="mt-0.5 text-[11px] font-normal text-sky-700">
                          Owner carried {r.ownerCents} cent{r.ownerCents === 1 ? "" : "s"} of the unit&apos;s share
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.status === "levied" ? (
                        <>
                          <StatusPill label="Levied" tone={TONE.levied} />
                          {r.levy?.reopened && (
                            <p className="mt-0.5 text-[11px] text-amber-700">
                              Reopened {formatOwnerInvoiceDate(dayOf(r.levy.reopenedOn))}
                            </p>
                          )}
                        </>
                      ) : r.status === "excluded" ? (
                        <>
                          <StatusPill label="Excluded" tone={TONE.excluded} />
                          <p className="mt-0.5 text-[11px] text-amber-700">{r.exclusion?.reason}</p>
                          <p className="text-[11px] text-slate-500">
                            Recorded by {r.exclusion?.by} on {r.exclusion?.at}
                          </p>
                        </>
                      ) : (
                        <StatusPill label="Will be levied" tone={TONE.will} />
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right text-xs">
                      {r.levy ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="font-mono font-medium text-slate-700">{r.levy.levyNumber}</span>
                          <button
                            type="button"
                            onClick={() => setNoticeLevyId(r.levy!.id)}
                            className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            Notice
                          </button>
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {issued && (
        <ResidualCard carriers={carriers} ordered={!!history} unitLabel={unitLabel} personName={personName} />
      )}

      {/* Sticky footer */}
      <div className="sticky bottom-4 z-20">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span className="text-slate-600">
              <span className="font-semibold tabular-nums text-slate-900">
                {issued ? levyList.length : toLevy}
              </span>{" "}
              {issued ? "levies issued" : `unit${toLevy !== 1 ? "s" : ""} to levy`}
            </span>
            <span className="text-slate-600">
              Budget{" "}
              <span className="text-lg font-semibold tabular-nums text-slate-900">{money(budget?.totalMinor ?? 0)}</span>
            </span>
            {!issued && candidates.length > 0 && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                <AlertTriangle className="size-3.5" />
                {candidates.length} unit{candidates.length !== 1 ? "s" : ""} with no owner on some day: exclude or fix
              </span>
            )}
            {blocker && <span className="text-xs text-slate-400">{blocker}</span>}
          </div>
          <div className="flex gap-2">
            {result && (
              <Button variant="outline" onClick={() => setResultOpen(true)}>
                Last result
              </Button>
            )}
            {!readOnly ? (
              <Button
                disabled={!canRun}
                onClick={() => setConfirmOpen(true)}
                className="bg-indigo-600 hover:bg-indigo-500"
              >
                {run.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <FileStack className="mr-2 h-4 w-4" />
                )}
                Run levies
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Run the levies?"
        description={
          <span className="block space-y-2">
            <span className="block">
              Issue the levies for <strong>{association.data?.name}</strong>,{" "}
              {budget ? formatOwnerInvoicePeriod(budget.periodStart, budget.periodEnd) : ""}.
            </span>
            <span className="block">
              Budget <strong>{money(budget?.totalMinor ?? 0)}</strong>, split over {toLevy} unit
              {toLevy !== 1 ? "s" : ""} (quotas total {percent(association.data?.quotaSum ?? null)}) and each
              unit&apos;s share over its owners.{" "}
              {counts.excluded > 0
                ? `${counts.excluded} unit${counts.excluded !== 1 ? "s are" : " is"} excluded, with the reason recorded; their share is not levied on anyone.`
                : "No unit is excluded."}
            </span>
            <span className="block">
              The amounts, the rounding cent and who carried it are worked out by the server and shown once the
              levies are issued.
            </span>
          </span>
        }
        confirmLabel="Run levies"
        tone="default"
        loading={run.isPending}
        loadingLabel="Running…"
        preventAutoClose
        onConfirm={() => run.mutate()}
      />

      <LevyExclusionDialog
        open={exclusionOpen}
        onOpenChange={setExclusionOpen}
        periodLabel={validMonth ? formatPeriodMonth(month) : "the period"}
        candidates={candidates}
        pending={exclude.isPending}
        onConfirm={(unitIds, reason) => exclude.mutate({ unitIds, reason })}
      />

      <LevyNoticeDialog associationId={id} levyId={noticeLevyId} onClose={() => setNoticeLevyId(null)} />

      <Dialog open={resultOpen && !!result} onOpenChange={setResultOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {result && result.status !== "IN_PROGRESS" ? (
                <CheckCircle2 className="size-5 text-emerald-600" />
              ) : (
                <AlertTriangle className="size-5 text-amber-600" />
              )}
              {result?.levies.length ?? 0} levies {result?.status === "CREATED" ? "created" : "issued"}
            </DialogTitle>
            <DialogDescription>
              {result?.status === "RESUMED"
                ? "An interrupted run for this period was completed."
                : result?.status === "EXISTS"
                  ? "This period's levies were already issued; nothing was changed."
                  : result?.status === "IN_PROGRESS"
                    ? "This period's levies are being issued by another request; nothing was changed."
                    : `The budget of ${money(result?.run.totalMinor ?? 0)} was levied for ${
                        result ? formatPeriodMonth(result.run.periodStart) : ""
                      }.`}
            </DialogDescription>
          </DialogHeader>
          {result && result.levies.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">Created</p>
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {result.levies.map((l) => (
                  <li
                    key={l.id}
                    className="flex items-center justify-between gap-2 rounded-md bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800 ring-1 ring-emerald-100"
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-mono font-semibold">{l.levyNumber}</span> · {personName(l.personId)} · Unit{" "}
                      {unitLabel(l.unitId)}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{money(l.amountMinor)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result && (
            <ResidualCard
              framed={false}
              carriers={(result.run.residualHistory?.units ?? []).map((unitId) => ({
                unitId,
                owners: result.run.residualHistory?.owners?.[unitId] ?? [],
                cents: result.run.unitAllocations?.find((a) => a.unitId === unitId)?.residualMinor ?? null,
              }))}
              ordered
              unitLabel={unitLabel}
              personName={personName}
            />
          )}
          {result && (result.run.exclusions?.length ?? 0) > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
                Excluded: not levied on anyone
              </p>
              <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                {result.run.exclusions!.map((e) => (
                  <li key={e.exclusionId} className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Unit {unitLabel(e.unitId)}</span>
                      <span className="font-semibold tabular-nums">Shortfall {money(e.amountMinor)}</span>
                    </div>
                    <p>{e.reason}</p>
                    <p className="text-amber-800/70">
                      Recorded by {nameOf(e.excludedById)} on {formatOwnerInvoiceDate(dayOf(e.excludedAt))}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setResultOpen(false)}>
              Keep reviewing
            </Button>
            <Button onClick={() => router.push(`/dashboard/admin/associations/budgets?association=${id}`)}>View budgets</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
