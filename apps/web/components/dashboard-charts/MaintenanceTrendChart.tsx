"use client";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";
import { BRAND } from "@/lib/brand-theme";
import { cn } from "@/lib/utils";
import { chartTooltipContentStyle } from "./constants";

export type MaintenanceTrendPoint = {
  date: string;
  timestamp?: string;
  total: number;
  open: number;
  inProgress: number;
  completed: number;
  cancelled: number;
};

function formatTick(dateStr: string) {
  if (!dateStr || dateStr.length < 10) return dateStr;
  const [, m, d] = dateStr.slice(0, 10).split("-");
  return `${m}/${d}`;
}

export function MaintenanceTrendChart({
  trend,
  height = 240,
  className,
  stacked = false,
}: {
  trend: MaintenanceTrendPoint[];
  height?: number;
  className?: string;
  /** When true, stacks open / in progress / completed (cancelled omitted for clarity). */
  stacked?: boolean;
}) {
  const data = trend.map((p) => ({
    label: formatTick(p.date),
    date: p.date,
    total: p.total,
    open: p.open,
    inProgress: p.inProgress,
    completed: p.completed,
  }));

  const maxY = Math.max(
    ...data.map((d) =>
      stacked ? d.open + d.inProgress + d.completed : d.total
    ),
    1
  );

  return (
    <div className={cn("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={BRAND.chartGrid} />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: BRAND.chartMuted }}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: BRAND.chartMuted }}
            domain={[0, Math.ceil(maxY * 1.1)]}
            allowDecimals={false}
          />
          <Tooltip
            formatter={(value, name) => [
              Number(value ?? 0).toLocaleString(),
              String(name ?? ""),
            ]}
            labelFormatter={(_, payload) =>
              payload?.[0]?.payload?.date
                ? String(payload[0].payload.date)
                : ""
            }
            contentStyle={chartTooltipContentStyle}
          />
          <Legend
            wrapperStyle={{ fontSize: 12 }}
            formatter={(value) => <span className="text-zinc-600">{value}</span>}
          />

          {!stacked ? (
            <>
              <defs>
                <linearGradient id="maintTrendTotal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={BRAND.chartAccent} stopOpacity={0.75} />
                  <stop offset="95%" stopColor={BRAND.chartAccent} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="total"
                name="Total requests"
                stroke={BRAND.chartAccent}
                strokeWidth={2}
                fill="url(#maintTrendTotal)"
                animationDuration={700}
              />
            </>
          ) : (
            <>
              <Area
                type="monotone"
                dataKey="completed"
                name="Completed"
                stackId="1"
                stroke="#10b981"
                fill="#10b981"
                fillOpacity={0.65}
                animationDuration={700}
              />
              <Area
                type="monotone"
                dataKey="inProgress"
                name="In progress"
                stackId="1"
                stroke="#f59e0b"
                fill="#f59e0b"
                fillOpacity={0.7}
                animationDuration={700}
              />
              <Area
                type="monotone"
                dataKey="open"
                name="Open"
                stackId="1"
                stroke="#ea580c"
                fill="#ea580c"
                fillOpacity={0.75}
                animationDuration={700}
              />
            </>
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
