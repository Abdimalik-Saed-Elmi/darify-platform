"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../../_components/ReportShell";
import { DateRangePicker } from "../../_components/DateRangePicker";
import { BuildingFilter } from "../../_components/BuildingFilter";
import { KpiCard } from "../../_components/KpiCard";
import { useAdminReportFilters } from "../../_components/useAdminReportFilters";
import { buildCommunicationReportQuery } from "../../_components/types";

type EffectivenessPayload = {
  remindersSent: number;
  recoveredWithinWindow: number;
  windowDays: number;
  recoveryRatePct: number | null;
};

export default function RentReminderEffectivenessReportPage() {
  const f = useAdminReportFilters();
  const [windowDays, setWindowDays] = useState(7);

  const queryString = useMemo(() => {
    const base = buildCommunicationReportQuery({
      from: f.from,
      to: f.to,
      buildingId: f.buildingId || undefined,
    });
    const q = new URLSearchParams(base.startsWith("?") ? base.slice(1) : "");
    q.set("windowDays", String(windowDays));
    const s = q.toString();
    return s ? `?${s}` : `?windowDays=${windowDays}`;
  }, [f.from, f.to, f.buildingId, windowDays]);

  const { data, isLoading, error } = useQuery({
    queryKey: [
      "admin",
      "reports",
      "communication",
      "rent-reminder-effectiveness",
      f.from,
      f.to,
      f.buildingId,
      windowDays,
    ],
    queryFn: async () => {
      const res = await apiFetch<EffectivenessPayload>(
        `/api/v1/admin/reports/communication/rent-reminder-effectiveness${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const rateLabel =
    data?.recoveryRatePct != null ? `${data.recoveryRatePct}%` : "—";

  return (
    <ReportShell
      title="Rent reminder effectiveness"
      description="Rent-due reminder SMS linked to rent schedules: share with a completed payment on the same schedule within N days after the message."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Reminder effectiveness" },
      ]}
      toolbar={
        <BuildingFilter
          buildings={f.buildings}
          value={f.buildingId}
          onChange={f.setBuildingId}
          disabled={f.buildingsLoading}
        />
      }
    >
      <DateRangePicker
        from={f.from}
        to={f.to}
        onChange={(r) => {
          f.setFrom(r.from);
          f.setTo(r.to);
        }}
      />

      <label className="mt-4 flex max-w-xs flex-col gap-1 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Recovery window (days)
        </span>
        <input
          type="number"
          min={1}
          max={90}
          className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm"
          value={windowDays}
          onChange={(e) =>
            setWindowDays(
              Math.min(90, Math.max(1, Number(e.target.value) || 7)),
            )
          }
        />
      </label>

      {isLoading ? (
        <p className="mt-6 text-sm text-zinc-500">Loading…</p>
      ) : error ? (
        <p className="mt-6 text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Reminder SMS rows" value={data.remindersSent} />
          <KpiCard
            label={`Paid within ${data.windowDays}d`}
            value={data.recoveredWithinWindow}
            tone="success"
          />
          <KpiCard label="Recovery rate" value={rateLabel} tone="warning" />
          <KpiCard
            label="Definition"
            value={`Schedule-linked REMINDER rows`}
            hint="Uses Reminder → rent schedule and payment paidAt in window after SMS."
          />
        </section>
      ) : null}
    </ReportShell>
  );
}
