"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { ReportShell } from "../_components/ReportShell";
import { DateRangePicker } from "../_components/DateRangePicker";
import { BuildingFilter } from "../_components/BuildingFilter";
import { DonutCard } from "../_components/DonutCard";
import { LineChartCard } from "../_components/LineChartCard";
import { BarChartCard } from "../_components/BarChartCard";
import { KpiCard } from "../_components/KpiCard";
import { useAdminReportFilters } from "../_components/useAdminReportFilters";
import { formatMoney } from "../_components/types";

type ExpenseAnalysisResponse = {
  byCategory: Array<{ categoryId: string; categoryName: string; total: number }>;
  byMonth: Array<{ month: string; total: number }>;
  byBuilding: Array<{
    buildingId: string | null;
    buildingName: string;
    total: number;
  }>;
  grandTotal: number;
};

export default function ExpenseAnalysisReportPage() {
  const f = useAdminReportFilters();

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "reports", "expense-analysis", f.from, f.to, f.buildingId],
    queryFn: async () => {
      const res = await apiFetch<ExpenseAnalysisResponse>(
        `/api/v1/admin/reports/expense-analysis${f.queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Report failed");
      return res.data;
    },
  });

  const catDonut = (data?.byCategory ?? []).map((c) => ({
    name: c.categoryName,
    value: c.total,
  }));

  const line = (data?.byMonth ?? []).map((m) => ({ month: m.month, total: m.total }));

  const bar = (data?.byBuilding ?? []).map((b) => ({
    name:
      b.buildingName.length > 22 ? `${b.buildingName.slice(0, 20)}…` : b.buildingName,
    total: b.total,
  }));

  return (
    <ReportShell
      title="Expense analysis"
      description="Company expenses by category, month, and building. Unit-only scope has no building linkage in the ledger — charts may be empty."
      crumbs={[
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Reports", href: "/dashboard/admin/reports" },
        { label: "Expense analysis" },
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
      <DateRangePicker from={f.from} to={f.to} onChange={(r) => { f.setFrom(r.from); f.setTo(r.to); }} />

      {isLoading ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <KpiCard label="Grand total" value={formatMoney(data.grandTotal)} />
          <div className="grid gap-6 lg:grid-cols-2">
            <DonutCard
              money
              title="By category"
              data={catDonut}
              nameKey="name"
              valueKey="value"
            />
            <LineChartCard
              money
              title="By month"
              data={line}
              xKey="month"
              dataKey="total"
              color="#6366f1"
            />
          </div>
          <BarChartCard
            money
            title="By building"
            data={bar}
            xKey="name"
            barKey="total"
            layout="vertical"
            color="#78716c"
          />
        </>
      ) : null}
    </ReportShell>
  );
}
