"use client";

import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import type { PayrollLineRow } from "../../_components/types";
import { formatPayrollAmount } from "./utils";

const COLORS = {
  basic: "#94a3b8",
  allowances: "#22c55e",
  deductions: "#ef4444",
  net: "#3b82f6",
};

type Props = {
  line: Pick<
    PayrollLineRow,
    | "basicSalary"
    | "totalAllowances"
    | "totalDeductions"
    | "advanceDeduction"
    | "netSalary"
    | "grossSalary"
  >;
};

export function PayrollDonutSummary({ line }: Props) {
  const totalDeductions = line.totalDeductions + line.advanceDeduction;

  const chartData = [
    { name: "Basic", value: line.basicSalary, color: COLORS.basic },
    { name: "Allowances", value: line.totalAllowances, color: COLORS.allowances },
    { name: "Deductions", value: totalDeductions, color: COLORS.deductions },
    { name: "Net", value: line.netSalary, color: COLORS.net },
  ].filter((d) => d.value > 0);

  const takeHomePct =
    line.grossSalary > 0
      ? Math.round((line.netSalary / line.grossSalary) * 100)
      : 100;

  const legend = [
    { label: "Basic", value: line.basicSalary, color: COLORS.basic },
    { label: "Allowances", value: line.totalAllowances, color: COLORS.allowances, signed: "+" },
    { label: "Deductions", value: totalDeductions, color: COLORS.deductions, signed: "-" },
    { label: "Net", value: line.netSalary, color: COLORS.net, bold: true },
  ];

  return (
    <div className="flex flex-col items-center">
      <div className="relative h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData.length ? chartData : [{ name: "Net", value: 1, color: COLORS.net }]}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={62}
              outerRadius={88}
              paddingAngle={2}
              strokeWidth={0}
            >
              {(chartData.length ? chartData : [{ name: "Net", value: 1, color: COLORS.net }]).map(
                (entry, i) => (
                  <Cell key={i} fill={entry.color} />
                ),
              )}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold text-blue-600">{takeHomePct}%</span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Take Home
          </span>
        </div>
      </div>
      <ul className="mt-2 w-full space-y-2">
        {legend.map((item) => (
          <li key={item.label} className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-slate-600">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.label}
            </span>
            <span
              className={`tabular-nums ${
                item.bold
                  ? "font-bold text-blue-600"
                  : item.signed === "+"
                    ? "text-emerald-600"
                    : item.signed === "-"
                      ? "text-red-600"
                      : "text-slate-900"
              }`}
            >
              {item.signed === "+" ? "+ " : item.signed === "-" ? "- " : ""}
              {formatPayrollAmount(item.value)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
