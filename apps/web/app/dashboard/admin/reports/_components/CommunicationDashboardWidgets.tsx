"use client";

import Link from "@/lib/portal-link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Bell, Radio } from "lucide-react";
import { apiFetch } from "@/lib/api-client";

type AlertsPayload = {
  alerts: Array<{
    id: string;
    severity: string;
    title: string;
    detail: string;
    metric?: number;
  }>;
};

type MonitorPayload = {
  recent: Array<{
    id: string;
    toPhone: string;
    status: string;
    createdAt: string;
    source?: string | null;
  }>;
  recentFailures: Array<{
    id: string;
    toPhone: string;
    failureReason: string | null;
    createdAt: string;
  }>;
};

function severityClass(sev: string) {
  if (sev === "critical") return "border-red-200 bg-red-50/80 text-red-900";
  if (sev === "warning") return "border-amber-200 bg-amber-50/80 text-amber-950";
  return "border-sky-200 bg-sky-50/70 text-sky-950";
}

export function CommunicationDashboardWidgets() {
  const alertsQuery = useQuery({
    queryKey: ["admin", "communication", "alerts"],
    queryFn: async () => {
      const res = await apiFetch<AlertsPayload>(
        "/api/v1/admin/communication/alerts",
      );
      if (!res.success || !res.data) throw new Error(res.error || "Alerts");
      return res.data;
    },
    refetchInterval: 60_000,
  });

  const monitorQuery = useQuery({
    queryKey: ["admin", "communication", "monitor"],
    queryFn: async () => {
      const res = await apiFetch<MonitorPayload>(
        "/api/v1/admin/communication/monitor?limit=15",
      );
      if (!res.success || !res.data) throw new Error(res.error || "Monitor");
      return res.data;
    },
    refetchInterval: 25_000,
  });

  const alerts = alertsQuery.data?.alerts ?? [];
  const recent = monitorQuery.data?.recent ?? [];
  const failures = monitorQuery.data?.recentFailures ?? [];

  return (
    <article className="flex flex-col gap-4 rounded-3xl border border-teal-200 bg-white/90 p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radio className="h-5 w-5 text-teal-700" />
          <div>
            <h3 className="text-lg font-black text-slate-900">Live monitor</h3>
            <p className="text-xs text-slate-600">
              Refreshes every ~25s · failures & recent sends
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/admin/notifications"
          className="text-sm font-semibold text-primary hover:underline"
        >
          SMS
        </Link>
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Alerts
        </p>
        {alertsQuery.isLoading ? (
          <p className="text-sm text-zinc-500">Loading alerts…</p>
        ) : alertsQuery.isError ? (
          <p className="text-sm text-red-600">{(alertsQuery.error as Error).message}</p>
        ) : alerts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-zinc-200 p-4 text-sm text-zinc-500">
            No operational alerts right now.
          </p>
        ) : (
          <ul className="space-y-2">
            {alerts.map((a) => (
              <li
                key={a.id}
                className={`rounded-2xl border px-3 py-2 text-sm ${severityClass(a.severity)}`}
              >
                <div className="flex items-start gap-2">
                  <Bell className="mt-0.5 h-4 w-4 shrink-0 opacity-80" />
                  <div>
                    <p className="font-semibold">{a.title}</p>
                    <p className="mt-0.5 text-xs opacity-90">{a.detail}</p>
                    {a.metric != null ? (
                      <p className="mt-1 text-xs font-bold opacity-95">
                        Metric: {a.metric}
                      </p>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Recent failures
          </p>
          {monitorQuery.isLoading ? (
            <p className="text-xs text-zinc-500">Loading…</p>
          ) : (
            <ul className="max-h-44 space-y-2 overflow-y-auto text-xs">
              {failures.map((r) => (
                <li
                  key={r.id}
                  className="rounded-xl border border-rose-100 bg-rose-50/60 px-2 py-1.5 text-rose-950"
                >
                  <span className="font-mono">{r.toPhone}</span>
                  <span className="mx-1 text-rose-700">·</span>
                  {r.failureReason ?? "Failed"}
                </li>
              ))}
              {!failures.length && (
                <li className="text-zinc-500">No recent failures.</li>
              )}
            </ul>
          )}
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Recent traffic
          </p>
          {monitorQuery.isLoading ? (
            <p className="text-xs text-zinc-500">Loading…</p>
          ) : (
            <ul className="max-h-44 space-y-2 overflow-y-auto text-xs">
              {recent.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center gap-x-2 rounded-xl border border-zinc-100 bg-zinc-50/80 px-2 py-1"
                >
                  <span className="rounded-full bg-white px-1.5 py-0.5 font-semibold text-zinc-800">
                    {r.status}
                  </span>
                  <span className="font-mono text-zinc-700">{r.toPhone}</span>
                  {r.source ? (
                    <span className="text-zinc-500">({r.source})</span>
                  ) : null}
                </li>
              ))}
              {!recent.length && (
                <li className="text-zinc-500">No messages yet.</li>
              )}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-amber-100 bg-amber-50/50 p-3 text-xs text-amber-950">
        <div className="flex gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Spike detection compares rolling 7-day failure ratios. Rent reminders tied to
            schedules appear in the effectiveness report after SMS attribution is populated.
          </p>
        </div>
      </div>
    </article>
  );
}
