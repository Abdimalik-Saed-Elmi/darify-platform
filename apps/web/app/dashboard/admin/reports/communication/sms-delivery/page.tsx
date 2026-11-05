"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../../_components/ReportShell";
import { DateRangePicker } from "../../_components/DateRangePicker";
import { BuildingFilter } from "../../_components/BuildingFilter";
import { KpiCard } from "../../_components/KpiCard";
import { LineChartCard } from "../../_components/LineChartCard";
import { DonutCard } from "../../_components/DonutCard";
import { useAdminReportFilters } from "../../_components/useAdminReportFilters";
import { buildCommunicationReportQuery } from "../../_components/types";

type DeliveryReport = {
  counts: {
    total: number;
    delivered: number;
    failed: number;
    pendingOrSent: number;
  };
  deliveryRatePct: number | null;
  timeline: Array<{
    date: string;
    total: number;
    delivered: number;
    failed: number;
  }>;
  donut: Array<{ name: string; value: number }>;
};

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "FAILED", label: "Failed" },
  { value: "PENDING", label: "Pending" },
  { value: "SENT", label: "Sent" },
];

export default function SmsDeliveryReportPage() {
  const f = useAdminReportFilters();
  const [status, setStatus] = useState("");
  const [batchId, setBatchId] = useState("");

  const queryString = useMemo(
    () =>
      buildCommunicationReportQuery({
        from: f.from,
        to: f.to,
        buildingId: f.buildingId || undefined,
        status: status || undefined,
        batchId: batchId.trim() || undefined,
      }),
    [f.from, f.to, f.buildingId, status, batchId],
  );

  const { data, isLoading, error } = useQuery({
    queryKey: [
      "admin",
      "reports",
      "communication",
      "sms-delivery",
      f.from,
      f.to,
      f.buildingId,
      status,
      batchId,
    ],
    queryFn: async () => {
      const res = await apiFetch<DeliveryReport>(
        `/api/v1/admin/reports/communication/sms-delivery${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const lineData = useMemo(
    () =>
      (data?.timeline ?? []).map((row) => ({
        date: row.date,
        total: row.total,
        delivered: row.delivered,
        failed: row.failed,
      })),
    [data?.timeline],
  );

  const rateLabel =
    data?.deliveryRatePct != null ? `${data.deliveryRatePct}%` : "—";

  return (
    <ReportShell
      title="SMS delivery overview"
      description="Outbound SMS volume and outcomes for the selected window (company scope)."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "SMS delivery" },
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

      <div className="mt-4 flex flex-wrap gap-4">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Status
          </span>
          <select
            className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value || "all"} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[200px] flex-col gap-1 text-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Batch ID
          </span>
          <input
            className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm font-mono"
            placeholder="Optional"
            value={batchId}
            onChange={(e) => setBatchId(e.target.value)}
          />
        </label>
      </div>

      {isLoading ? (
        <p className="mt-6 text-sm text-zinc-500">Loading…</p>
      ) : error ? (
        <p className="mt-6 text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Total SMS" value={data.counts.total} />
            <KpiCard label="Delivered" value={data.counts.delivered} tone="success" />
            <KpiCard label="Failed" value={data.counts.failed} tone="danger" />
            <KpiCard label="Delivery rate (terminal)" value={rateLabel} tone="warning" />
          </section>

          <div className="mt-6">
            <LineChartCard
              title="Daily volume"
              subtitle="Total sends per day"
              data={lineData}
              xKey="date"
              dataKey="total"
              color="#0d9488"
            />
          </div>

          <div className="mt-6">
            <DonutCard
              title="Outcome mix"
              subtitle={`In-flight: ${data.counts.pendingOrSent}`}
              data={data.donut}
              nameKey="name"
              valueKey="value"
            />
          </div>
        </>
      ) : null}
    </ReportShell>
  );
}
