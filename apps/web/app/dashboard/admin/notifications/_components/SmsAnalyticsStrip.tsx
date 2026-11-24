"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Card } from "@/components/ui/card";
import { LineChartCard } from "../../reports/_components/LineChartCard";
import { Loader2 } from "lucide-react";

type SmsAnalytics = {
  rangeDays: number;
  total: number;
  delivered: number;
  failed: number;
  pendingOrSent: number;
  deliveryRatePct: number | null;
  timeline: {
    date: string;
    total: number;
    delivered: number;
    failed: number;
  }[];
  recentBatches: {
    id: string;
    recipientCount: number;
    recipientScope: string;
    createdAt: string;
  }[];
};

export function SmsAnalyticsStrip() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-sms-analytics", { days: 7 }],
    queryFn: async () => {
      const res = await apiFetch<SmsAnalytics>(
        "/api/v1/admin/sms/analytics?days=7",
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load SMS stats");
      }
      return res.data;
    },
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });

  if (isLoading) {
    return (
      <Card className="flex items-center gap-2 border-slate-200 bg-white/80 p-6 shadow-sm backdrop-blur">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
        <span className="text-sm text-slate-600">Loading SMS analytics…</span>
      </Card>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {(error as Error)?.message || "SMS analytics unavailable"}
      </Card>
    );
  }

  const chartData = data.timeline.map((t) => ({
    date: t.date.slice(5),
    total: t.total,
  }));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="SMS (7d)" value={data.total} hint="Outbound attempts" />
        <StatCard label="Delivered" value={data.delivered} hint="DLR confirmed" />
        <StatCard label="Failed" value={data.failed} hint="Send / DLR failures" />
        <StatCard
          label="Delivery rate"
          value={
            data.deliveryRatePct != null
              ? `${data.deliveryRatePct}%`
              : "—"
          }
          hint="Delivered ÷ (delivered + failed)"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <LineChartCard
            title="SMS activity"
            subtitle="Messages recorded per day (selected window)"
            data={chartData}
            dataKey="total"
            xKey="date"
            color="#4f46e5"
          />
        </div>
        <Card className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-zinc-900">Recent batches</h3>
          <p className="mb-3 text-sm text-zinc-500">
            Latest bulk sends from SMS → Send SMS
          </p>
          <ul className="max-h-[260px] space-y-2 overflow-auto text-sm">
            {data.recentBatches.length === 0 ? (
              <li className="text-zinc-500">No batches in this period.</li>
            ) : (
              data.recentBatches.map((b) => (
                <li
                  key={b.id}
                  className="rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2"
                >
                  <div className="font-medium text-zinc-900">
                    {b.recipientScope.replace(/_/g, " ").toLowerCase()}
                  </div>
                  <div className="text-xs text-zinc-600">
                    {b.recipientCount} recipients ·{" "}
                    {new Date(b.createdAt).toLocaleString()}
                  </div>
                </li>
              ))
            )}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function StatCard(props: {
  label: string;
  value: string | number;
  hint: string;
}) {
  return (
    <Card className="border-slate-200 bg-white/90 p-4 shadow-sm backdrop-blur">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {props.label}
      </p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{props.value}</p>
      <p className="mt-1 text-xs text-slate-600">{props.hint}</p>
    </Card>
  );
}
