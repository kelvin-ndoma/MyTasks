"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmt = (v: number) => `KSh ${v.toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;

export function CashflowChart({ data }: { data: { month: string; cash: number; salary: number; expenses: number }[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Monthly client cash, net salary and business expenses">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: 8, right: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} />
          <YAxis tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} tickLine={false} axisLine={false} fontSize={12} width={40} />
          <Tooltip formatter={(v) => fmt(Number(v))} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="cash" name="Client cash" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
          <Bar dataKey="salary" name="Salary (net)" fill="var(--chart-4)" radius={[3, 3, 0, 0]} />
          <Bar dataKey="expenses" name="Business expenses" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
