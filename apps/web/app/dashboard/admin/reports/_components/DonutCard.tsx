"use client";

import { Card } from "@/components/ui/card";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatMoney } from "@/lib/money";

const PALETTE = ["#ea580c", "#f97316", "#f59e0b", "#10b981", "#6366f1", "#a1a1aa"];

export function DonutCard({
  title,
  subtitle,
  data,
  nameKey,
  valueKey,
  money = false,
}: {
  title: string;
  subtitle?: string;
  data: Record<string, string | number>[];
  nameKey: string;
  valueKey: string;
  /** Values are Company-currency amounts (tooltip formatting). */
  money?: boolean;
}) {
  return (
    <Card className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="mb-2">
        <h2 className="text-lg font-semibold text-zinc-900">{title}</h2>
        {subtitle ? <p className="text-sm text-zinc-500">{subtitle}</p> : null}
      </div>
      <div className="h-[280px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey={valueKey}
              nameKey={nameKey}
              cx="50%"
              cy="50%"
              innerRadius={68}
              outerRadius={96}
              paddingAngle={2}
            >
              {data.map((_, i) => (
                <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip
              formatter={money ? (v) => formatMoney(Number(v ?? 0)) : undefined}
              contentStyle={{
                borderRadius: 12,
                border: "1px solid #e4e4e7",
                fontSize: 12,
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
