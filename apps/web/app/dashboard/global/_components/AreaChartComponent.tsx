"use client";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { BRAND } from "@/lib/brand-theme";
import { chartTooltipContentStyle } from "@/components/dashboard-charts";

interface AreaChartComponentProps {
  data: Array<{ name: string; value: number }>;
  height?: number;
  /** Axis & tooltip number formatting */
  valueFormatter?: (value: number) => string;
  tooltipLabel?: string;
  gradientId?: string;
}

export default function AreaChartComponent({
  data,
  height = 288,
  valueFormatter = (v) => `$${v.toLocaleString()}`,
  tooltipLabel = "System Fees",
  gradientId = "colorRevenue",
}: AreaChartComponentProps) {
  const strokeColor = BRAND.chartAccent;

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={BRAND.chartGrid} />
          <XAxis dataKey="name" axisLine={false} tickLine={false} />
          <YAxis
            axisLine={false}
            tickLine={false}
            tickFormatter={valueFormatter}
          />
          <Tooltip
            formatter={(value) => [
              valueFormatter(Number(value ?? 0)),
              tooltipLabel,
            ]}
            contentStyle={chartTooltipContentStyle}
          />
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={strokeColor} stopOpacity={0.8} />
              <stop offset="95%" stopColor={strokeColor} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke={strokeColor}
            fill={`url(#${gradientId})`}
            strokeWidth={3}
            animationDuration={700}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
