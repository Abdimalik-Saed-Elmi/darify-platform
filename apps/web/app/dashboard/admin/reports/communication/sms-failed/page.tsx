"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { downloadAuthenticatedFile } from "@/lib/download-authenticated";
import { ReportShell } from "../../_components/ReportShell";
import { DateRangePicker } from "../../_components/DateRangePicker";
import { BuildingFilter } from "../../_components/BuildingFilter";
import { useAdminReportFilters } from "../../_components/useAdminReportFilters";
import { buildCommunicationReportQuery } from "../../_components/types";

type FailedRow = {
  id: string;
  toPhone: string;
  failureReason: string | null;
  createdAt: string;
  batchId: string | null;
  recipientScope: string | null;
  buildingId: string | null;
  buildingName: string | null;
};

type FailedReportPayload = {
  rows: FailedRow[];
  pagination: { page: number; limit: number; total: number };
};

export default function SmsFailedReportPage() {
  const f = useAdminReportFilters();
  const [batchId, setBatchId] = useState("");
  const [page, setPage] = useState(1);

  const queryString = useMemo(() => {
    const base = buildCommunicationReportQuery({
      from: f.from,
      to: f.to,
      buildingId: f.buildingId || undefined,
      batchId: batchId.trim() || undefined,
    });
    const q = new URLSearchParams(base.startsWith("?") ? base.slice(1) : "");
    q.set("page", String(page));
    q.set("limit", "25");
    const s = q.toString();
    return s ? `?${s}` : "?page=1&limit=25";
  }, [f.from, f.to, f.buildingId, batchId, page]);

  const { data, isLoading, error } = useQuery({
    queryKey: [
      "admin",
      "reports",
      "communication",
      "sms-failed",
      f.from,
      f.to,
      f.buildingId,
      batchId,
      page,
    ],
    queryFn: async () => {
      const res = await apiFetch<FailedReportPayload>(
        `/api/v1/admin/reports/communication/sms-failed${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const exportQs = useMemo(
    () =>
      buildCommunicationReportQuery({
        from: f.from,
        to: f.to,
        buildingId: f.buildingId || undefined,
        batchId: batchId.trim() || undefined,
        status: "FAILED",
      }),
    [f.from, f.to, f.buildingId, batchId],
  );

  const limit = data?.pagination.limit ?? 25;
  const total = data?.pagination.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <ReportShell
      title="Failed SMS"
      description="Delivery failures in range with optional building / batch filters."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Failed SMS" },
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
          setPage(1);
        }}
      />

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="flex min-w-[200px] flex-col gap-1 text-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Batch ID
          </span>
          <input
            className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm font-mono"
            placeholder="Optional"
            value={batchId}
            onChange={(e) => {
              setBatchId(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <Button
          type="button"
          variant="outline"
          className="gap-2"
          onClick={() =>
            downloadAuthenticatedFile(
              `/api/v1/admin/reports/communication/sms-export${exportQs}`,
              "sms-failed-export.csv",
            ).catch((err: unknown) =>
              alert(err instanceof Error ? err.message : "Export failed"),
            )
          }
        >
          <Download className="h-4 w-4" />
          Export CSV (failed filters)
        </Button>
      </div>

      {isLoading ? (
        <p className="mt-6 text-sm text-zinc-500">Loading…</p>
      ) : error ? (
        <p className="mt-6 text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <p className="mt-4 text-sm text-zinc-600">
            {total.toLocaleString()} failures in range · page {page} / {totalPages}
          </p>

          <div className="mt-4 overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-600">
                <tr>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Phone</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">Building</th>
                  <th className="px-3 py-2">Batch / scope</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-b border-zinc-100">
                    <td className="whitespace-nowrap px-3 py-2 text-zinc-700">
                      {new Date(r.createdAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{r.toPhone}</td>
                    <td className="px-3 py-2 text-zinc-800">
                      {r.failureReason ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-zinc-700">
                      {r.buildingName ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-xs text-zinc-600">
                      {r.batchId ? (
                        <>
                          <span className="font-mono">{r.batchId.slice(0, 8)}…</span>
                          {r.recipientScope ? (
                            <span className="ml-1 text-zinc-500">
                              ({r.recipientScope})
                            </span>
                          ) : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4">
            <DataTablePaginationControls
              pageIndex={page - 1}
              pageSize={limit}
              pageCount={totalPages}
              totalRows={total}
              onPageChange={(next) => setPage(next + 1)}
              showPageSize={false}
            />
          </div>
        </>
      ) : null}
    </ReportShell>
  );
}
