"use client";

import { Card } from "@/components/ui/card";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney } from "@/lib/money";

export function BarChartCard({
  title,
  subtitle,
  data,
  xKey,
  barKey,
  color = "#ea580c",
  layout = "horizontal",
  money = false,
}: {
  title: string;
  subtitle?: string;
  data: Record<string, string | number>[];
  xKey: string;
  barKey: string;
  color?: string;
  layout?: "horizontal" | "vertical";
  /** Values are Company-currency amounts (axis + tooltip formatting). */
  money?: boolean;
}) {
  const vertical = layout === "vertical";
  return (
    <Card className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-zinc-900">{title}</h2>
        {subtitle ? <p className="text-sm text-zinc-500">{subtitle}</p> : null}
      </div>
      <div className="h-[300px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout={vertical ? "vertical" : "horizontal"}
            margin={{ top: 8, right: 12, left: vertical ? 80 : 8, bottom: vertical ? 8 : 48 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
            {vertical ? (
              <>
                <XAxis
                  type="number"
                  tick={{ fontSize: 11 }}
                  stroke="#71717a"
                  tickFormatter={money ? (v) => formatMoney(Number(v), null, { compact: true }) : undefined}
                />
                <YAxis
                  type="category"
                  dataKey={xKey}
                  width={72}
                  tick={{ fontSize: 10 }}
                  stroke="#71717a"
                />
              </>
            ) : (
              <>
                <XAxis
                  dataKey={xKey}
                  tick={{ fontSize: 10 }}
                  stroke="#71717a"
                  angle={-25}
                  textAnchor="end"
                  height={70}
                />
                <YAxis
                  tick={{ fontSize: 11 }}
                  stroke="#71717a"
                  tickFormatter={money ? (v) => formatMoney(Number(v), null, { compact: true }) : undefined}
                />
              </>
            )}
            <Tooltip
              formatter={money ? (v) => formatMoney(Number(v ?? 0)) : undefined}
              contentStyle={{
                borderRadius: 12,
                border: "1px solid #e4e4e7",
                fontSize: 12,
              }}
            />
            <Bar dataKey={barKey} fill={color} radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
