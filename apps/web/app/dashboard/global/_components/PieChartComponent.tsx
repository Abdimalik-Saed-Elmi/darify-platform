"use client";

import {
  ResponsiveContainer,
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";
import { chartTooltipContentStyle } from "@/components/dashboard-charts";

interface PieChartComponentProps {
  data: Array<{ name: string; value: number; color: string }>;
  height?: number;
  variant?: "pie" | "donut";
  /** Outer radius as % of container (pie uses larger default). */
  outerRadius?: number | `${number}%`;
  innerRadius?: number | `${number}%`;
  showLegend?: boolean;
  /** Tooltip value formatter; receives numeric value */
  valueFormatter?: (value: number) => string;
  hideSliceLabels?: boolean;
}

export default function PieChartComponent({
  data,
  height = 288,
  variant = "pie",
  outerRadius,
  innerRadius,
  showLegend = true,
  valueFormatter = (v) => v.toLocaleString(),
  hideSliceLabels = false,
}: PieChartComponentProps) {
  const outer =
    outerRadius ?? (variant === "donut" ? "72%" : "80%");
  const inner =
    innerRadius ?? (variant === "donut" ? "52%" : 0);

  const total = data.reduce((s, d) => s + d.value, 0);

  return (
    <div className="flex flex-col justify-center" style={{ height }}>
      <ResponsiveContainer width="100%" height={showLegend ? "72%" : "100%"}>
        <RechartsPieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            labelLine={false}
            innerRadius={inner}
            outerRadius={outer}
            fill="#8884d8"
            dataKey="value"
            paddingAngle={variant === "donut" ? 2 : 0}
            label={
              hideSliceLabels || total === 0
                ? false
                : (props) => {
                  const pct = ((props.percent as number) * 100).toFixed(0);
                  return `${props.name}: ${pct}%`;
                }
            }
            animationDuration={600}
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.color} stroke="transparent" />
            ))}
          </Pie>
          <Tooltip
            formatter={(value) => {
              const n = Number(value ?? 0);
              return [
                total > 0
                  ? `${valueFormatter(n)} (${Math.round((n / total) * 100)}%)`
                  : valueFormatter(n),
                "",
              ];
            }}
            contentStyle={chartTooltipContentStyle}
          />
        </RechartsPieChart>
      </ResponsiveContainer>
      {!showLegend ? null : (
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-2 pb-1">
          {data.map((type) => (
            <div key={type.name} className="flex items-center text-xs text-zinc-600">
              <span
                className="mr-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: type.color }}
              />
              <span>
                {type.name}: {type.value.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
