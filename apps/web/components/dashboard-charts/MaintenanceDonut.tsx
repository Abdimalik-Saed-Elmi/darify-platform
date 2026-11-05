"use client";

import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
} from "recharts";
import { cn } from "@/lib/utils";
import {
  MAINTENANCE_STATUS_ORDER,
  MAINTENANCE_STATUS_COLORS,
  MAINTENANCE_STATUS_LABELS,
  chartTooltipContentStyle,
} from "./constants";
import type { MaintenanceByStatus } from "./types";

function toChartData(maintenanceByStatus: MaintenanceByStatus) {
  return MAINTENANCE_STATUS_ORDER.map((status) => ({
    key: status,
    name: MAINTENANCE_STATUS_LABELS[status],
    value: maintenanceByStatus[status] ?? 0,
    color: MAINTENANCE_STATUS_COLORS[status],
  }));
}

export function MaintenanceDonut({
  maintenanceByStatus,
  height = 220,
  className,
}: {
  maintenanceByStatus: MaintenanceByStatus;
  height?: number;
  className?: string;
}) {
  const data = toChartData(maintenanceByStatus);
  const total = data.reduce((s, d) => s + d.value, 0);

  if (total === 0) {
    return (
      <div
        className={cn(
          "flex min-h-[160px] flex-col items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-zinc-50/80 text-center text-sm text-zinc-500",
          className
        )}
        style={{ height }}
      >
        <p>No maintenance data yet</p>
      </div>
    );
  }

  return (
    <div className={cn("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            innerRadius={54}
            outerRadius={78}
            paddingAngle={2}
            dataKey="value"
            nameKey="name"
            animationDuration={600}
          >
            {data.map((entry) => (
              <Cell key={entry.key} fill={entry.color} stroke="transparent" />
            ))}
          </Pie>
          <Tooltip
            formatter={(value, name) => {
              const n = Number(value ?? 0);
              return [
                `${n.toLocaleString()} (${Math.round((n / total) * 100)}%)`,
                String(name ?? ""),
              ];
            }}
            contentStyle={chartTooltipContentStyle}
          />
          <Legend
            verticalAlign="bottom"
            height={36}
            formatter={(value) => (
              <span className="text-xs text-zinc-600">{value}</span>
            )}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
