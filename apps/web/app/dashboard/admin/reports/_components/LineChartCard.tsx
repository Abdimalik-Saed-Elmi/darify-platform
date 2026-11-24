"use client";

import { Card } from "@/components/ui/card";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney } from "@/lib/money";

export function LineChartCard({
  title,
  subtitle,
  data,
  dataKey,
  xKey,
  color = "#ea580c",
  money = false,
}: {
  title: string;
  subtitle?: string;
  data: Record<string, string | number>[];
  dataKey: string;
  xKey: string;
  color?: string;
  /** Values are Company-currency amounts (axis + tooltip formatting). */
  money?: boolean;
}) {
  return (
    <Card className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-zinc-900">{title}</h2>
        {subtitle ? <p className="text-sm text-zinc-500">{subtitle}</p> : null}
      </div>
      <div className="h-[280px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
            <XAxis dataKey={xKey} tick={{ fontSize: 11 }} stroke="#71717a" />
            <YAxis
              tick={{ fontSize: 11 }}
              stroke="#71717a"
              tickFormatter={money ? (v) => formatMoney(Number(v), null, { compact: true }) : undefined}
            />
            <Tooltip
              formatter={money ? (v) => formatMoney(Number(v ?? 0)) : undefined}
              contentStyle={{
                borderRadius: 12,
                border: "1px solid #e4e4e7",
                fontSize: 12,
              }}
            />
            <Line
              type="monotone"
              dataKey={dataKey}
              stroke={color}
              strokeWidth={2}
              dot={{ r: 3 }}
              activeDot={{ r: 5 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
