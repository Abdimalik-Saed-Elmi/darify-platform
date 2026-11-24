"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../../_components/ReportShell";
import { DateRangePicker } from "../../_components/DateRangePicker";
import { BuildingFilter } from "../../_components/BuildingFilter";
import { useAdminReportFilters } from "../../_components/useAdminReportFilters";
import { buildCommunicationReportQuery } from "../../_components/types";

type Row = {
  buildingId: string | null;
  label: string;
  total: number;
  delivered: number;
  failed: number;
  pendingOrSent: number;
};

export default function SmsByBuildingReportPage() {
  const f = useAdminReportFilters();

  const queryString = useMemo(
    () =>
      buildCommunicationReportQuery({
        from: f.from,
        to: f.to,
        buildingId: f.buildingId || undefined,
      }),
    [f.from, f.to, f.buildingId],
  );

  const { data, isLoading, error } = useQuery({
    queryKey: [
      "admin",
      "reports",
      "communication",
      "sms-by-building",
      f.from,
      f.to,
      f.buildingId,
    ],
    queryFn: async () => {
      const res = await apiFetch<{ rows: Row[] }>(
        `/api/v1/admin/reports/communication/sms-by-building${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  return (
    <ReportShell
      title="SMS by building"
      description="Counts grouped by denormalized SMS building (plus company-wide / unassigned)."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "SMS by building" },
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

      {isLoading ? (
        <p className="mt-6 text-sm text-zinc-500">Loading…</p>
      ) : error ? (
        <p className="mt-6 text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-3 py-2">Building</th>
                <th className="px-3 py-2">Total</th>
                <th className="px-3 py-2">Delivered</th>
                <th className="px-3 py-2">Failed</th>
                <th className="px-3 py-2">In flight</th>
                <th className="px-3 py-2">Terminal rate</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => {
                const term = r.delivered + r.failed;
                const rate =
                  term > 0 ? `${Math.round((r.delivered / term) * 1000) / 10}%` : "—";
                return (
                  <tr key={r.label + (r.buildingId ?? "null")} className="border-b border-zinc-100">
                    <td className="px-3 py-2 font-medium text-zinc-900">{r.label}</td>
                    <td className="px-3 py-2">{r.total}</td>
                    <td className="px-3 py-2 text-emerald-800">{r.delivered}</td>
                    <td className="px-3 py-2 text-rose-800">{r.failed}</td>
                    <td className="px-3 py-2 text-zinc-600">{r.pendingOrSent}</td>
                    <td className="px-3 py-2 text-zinc-700">{rate}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </ReportShell>
  );
}
