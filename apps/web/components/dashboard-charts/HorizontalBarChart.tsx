"use client";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from "recharts";
import { BRAND } from "@/lib/brand-theme";
import { cn } from "@/lib/utils";
import { chartTooltipContentStyle } from "./constants";

export type HorizontalBarDatum = {
  name: string;
  value: number;
  color?: string;
};

export function HorizontalBarChart({
  data,
  height,
  valueLabel = "Count",
  className,
}: {
  data: HorizontalBarDatum[];
  /** Total chart height; defaults based on row count */
  height?: number;
  valueLabel?: string;
  className?: string;
}) {
  const chartHeight = height ?? Math.min(320, Math.max(140, data.length * 36 + 48));

  if (!data.length) {
    return (
      <div
        className={cn(
          "flex min-h-[120px] items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-zinc-50/80 text-sm text-zinc-500",
          className
        )}
      >
        No data to display
      </div>
    );
  }

  const defaultColors = [
    BRAND.chartAccent,
    BRAND.accentStrong,
    BRAND.chartMuted,
    "#10b981",
    "#f59e0b",
    "#6366f1",
    "#94a3b8",
  ];

  return (
    <div className={cn("w-full", className)} style={{ height: chartHeight }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 8, right: 16, left: 8, bottom: 8 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={BRAND.chartGrid} />
          <XAxis type="number" axisLine={false} tickLine={false} allowDecimals={false} />
          <YAxis
            type="category"
            dataKey="name"
            width={100}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: "#3f3f46" }}
          />
          <Tooltip
            formatter={(value) => [Number(value ?? 0).toLocaleString(), valueLabel]}
            contentStyle={chartTooltipContentStyle}
          />
          <Bar dataKey="value" radius={[0, 6, 6, 0]} animationDuration={600}>
            {data.map((entry, i) => (
              <Cell
                key={`${entry.name}-${i}`}
                fill={entry.color ?? defaultColors[i % defaultColors.length]}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
