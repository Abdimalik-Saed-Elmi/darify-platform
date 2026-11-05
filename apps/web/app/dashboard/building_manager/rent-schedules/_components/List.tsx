"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { formatLeaseLabelFromLease } from "@/lib/lease-display";
import { DataTable } from "@/components/ui/data-table";
import type { LeaseListRow } from "../../leases/_components/types";
import type { RentScheduleRow } from "../../leases/_components/types";
import type { AggregatedScheduleRow } from "./types";
import { columns } from "./Column";
import { formatMoney } from "@/lib/money";

const RELEVANT = new Set(["OVERDUE", "PENDING", "PARTIALLY_PAID"]);

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function RentScheduleAggregateList() {
  const { data: leases = [], isLoading: leasesLoading } = useQuery({
    queryKey: ["manager", "rent-schedules", "active-leases"],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("status", "ACTIVE");
      params.set("limit", "100");
      params.set("page", "1");
      const res = await apiFetch<LeaseListRow[]>(
        `/api/v1/manager/leases?${params.toString()}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load leases");
      }
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const scheduleQueries = useQueries({
    queries: leases.map((lease) => ({
      queryKey: ["manager", "lease", lease.id, "schedules", "rent-schedules-page"],
      queryFn: async () => {
        const res = await apiFetch<RentScheduleRow[]>(
          `/api/v1/manager/leases/${lease.id}/schedules`,
        );
        if (!res.success) {
          throw new Error(
            formatApiError(res.error) || "Failed to load schedules",
          );
        }
        return { lease, rows: res.data || [] };
      },
      staleTime: 60_000,
      enabled: leases.length > 0,
    })),
  });

  const flat: AggregatedScheduleRow[] = useMemo(() => {
    const out: AggregatedScheduleRow[] = [];
    for (const q of scheduleQueries) {
      if (!q.data) continue;
      const { lease, rows } = q.data;
      for (const schedule of rows) {
        if (!RELEVANT.has(schedule.status)) continue;
        out.push({
          schedule,
          leaseId: lease.id,
          contractNumber: lease.contractNumber,
          tenantName: formatLeaseLabelFromLease(lease),
          buildingName: lease.unit.building.name,
          unitNumber: lease.unit.unitNumber,
        });
      }
    }
    // Unit order (building, then unit number); earliest due date first per unit.
    return sortByUnit(
      out.sort((a, b) => a.schedule.dueDate.localeCompare(b.schedule.dueDate)),
      (r) => r.buildingName,
      (r) => r.unitNumber,
    );
  }, [scheduleQueries]);

  const stats = useMemo(() => {
    const today = startOfDay(new Date());
    const weekEnd = addDays(today, 7);
    let overdue = 0;
    let outstanding = 0;
    let upcoming = 0;
    for (const r of flat) {
      const s = r.schedule;
      const due = startOfDay(new Date(s.dueDate));
      if (s.status === "OVERDUE") {
        overdue += 1;
        outstanding += Math.max(0, s.expectedAmount - s.paidAmount);
      }
      if (
        (s.status === "PENDING" || s.status === "PARTIALLY_PAID") &&
        due >= today &&
        due <= weekEnd
      ) {
        upcoming += 1;
      }
    }
    return { overdue, outstanding, upcoming };
  }, [flat]);

  const schedulesLoading = scheduleQueries.some((q) => q.isLoading);

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-amber-50 to-orange-50 p-8 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-black text-slate-900">
              Rent schedules
            </h1>
            <p className="text-sm text-slate-600">
              Overdue and upcoming instalments across active leases.
            </p>
          </div>
          <CalendarClock className="h-10 w-10 text-amber-700 opacity-80" />
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
          <div className="text-xs font-bold uppercase text-slate-500">
            Overdue rows
          </div>
          <div className="mt-1 text-2xl font-black text-rose-700">
            {stats.overdue}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
          <div className="text-xs font-bold uppercase text-slate-500">
            Outstanding (overdue)
          </div>
          <div className="mt-1 text-2xl font-black text-slate-900">
            {formatMoney(stats.outstanding)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
          <div className="text-xs font-bold uppercase text-slate-500">
            Due in 7 days
          </div>
          <div className="mt-1 text-2xl font-black text-amber-800">
            {stats.upcoming}
          </div>
        </div>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white/90 p-6 shadow-sm backdrop-blur">
        {leasesLoading || schedulesLoading ? (
          <div className="space-y-3 py-8">
            <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : flat.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            No pending, partial, or overdue schedules on active leases.
          </p>
        ) : (
          <DataTable columns={columns} data={flat} />
        )}
      </section>
    </div>
  );
}
