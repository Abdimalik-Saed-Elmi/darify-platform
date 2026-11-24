"use client";

import { ResponsiveContainer, LineChart as RechartsLineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, Legend } from "recharts";
import { BRAND } from "@/lib/brand-theme";

const COLORS = {
  primary: BRAND.chartAccent,
  accent: BRAND.chartMuted,
};

interface LineChartComponentProps {
  data: Array<{ name: string; agencies: number; airlines: number }>;
  height?: number;
}

export default function LineChartComponent({ data, height = 288 }: LineChartComponentProps) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsLineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={BRAND.chartGrid} />
          <XAxis dataKey="name" axisLine={false} tickLine={false} />
          <YAxis
            axisLine={false}
            tickLine={false}
            tickFormatter={(value) => `$${(value / 1000)}k`}
          />
          <Tooltip
            formatter={(value) => [`$${Number(value ?? 0).toLocaleString()}`, '']}
            contentStyle={{
              backgroundColor: 'white',
              border: 'none',
              borderRadius: '8px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)'
            }}
          />
          <Legend />
          <Line
            type="monotone"
            dataKey="agencies"
            name="Agencies"
            stroke={COLORS.primary}
            strokeWidth={3}
            dot={{ stroke: COLORS.primary, fill: 'white', strokeWidth: 2, r: 4 }}
            activeDot={{ r: 6 }}
          />
          <Line
            type="monotone"
            dataKey="airlines"
            name="Airlines"
            stroke={COLORS.accent}
            strokeWidth={3}
            dot={{ stroke: COLORS.accent, fill: 'white', strokeWidth: 2, r: 4 }}
            activeDot={{ r: 6 }}
          />
        </RechartsLineChart>
      </ResponsiveContainer>
    </div>
  );
}

