"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { PayslipRow } from "../../_components/types";
import { formatMoney } from "@/lib/money";

const MONTHS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function PayslipDetail({ payslipId }: { payslipId: string }) {
  const { data: payslip, isLoading, error } = useQuery({
    queryKey: ["hrm-payslip", payslipId],
    queryFn: async () => {
      const res = await apiFetch<PayslipRow>(`/api/v1/admin/hrm/payslips/${payslipId}`);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  if (isLoading) return <p className="text-sm text-slate-500">Loading payslip…</p>;
  if (error || !payslip) return <p className="text-red-700">{(error as Error)?.message || "Not found"}</p>;

  const period = payslip.payroll
    ? `${MONTHS[payslip.payroll.month]} ${payslip.payroll.year}`
    : "—";

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href="/dashboard/admin/hrm/payslips" className="inline-flex items-center text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="mr-2 h-4 w-4" /> Back to payslips
      </Link>
      <div className="rounded-xl border bg-white p-8 shadow-sm">
        <div className="border-b pb-6 text-center">
          <h1 className="text-2xl font-bold text-slate-900">Payslip</h1>
          <p className="mt-1 text-sm text-slate-500">{period}</p>
        </div>
        <div className="grid gap-4 border-b py-6 sm:grid-cols-2">
          <div>
            <p className="text-xs uppercase text-slate-500">Employee</p>
            <p className="font-semibold text-slate-900">{payslip.employee?.fullName}</p>
            {payslip.employee?.designation?.name ? <p className="text-sm text-slate-600">{payslip.employee.designation.name}</p> : null}
          </div>
          <div>
            <p className="text-xs uppercase text-slate-500">Pay period</p>
            <p className="text-sm text-slate-700">
              {payslip.payroll ? `${new Date(payslip.payroll.periodStart).toLocaleDateString()} – ${new Date(payslip.payroll.periodEnd).toLocaleDateString()}` : "—"}
            </p>
            <p className="text-sm text-slate-700">Pay date: {payslip.payroll ? new Date(payslip.payroll.payDate).toLocaleDateString() : "—"}</p>
          </div>
        </div>
        <div className="space-y-3 py-6">
          <Row label="Basic Salary" value={payslip.basicSalary} />
          {(payslip.allowanceBreakdown || []).map((a) => (
            <Row key={a.id} label={`+ ${a.name}`} value={a.amount} />
          ))}
          <Row label="Gross Salary" value={payslip.grossSalary} bold />
          {(payslip.deductionBreakdown || []).map((d) => (
            <Row key={d.id} label={`− ${d.name}`} value={-d.amount} />
          ))}
          {payslip.advanceDeduction > 0 ? <Row label="− Advance Repayment" value={-payslip.advanceDeduction} /> : null}
          <Row label="Net Salary" value={payslip.netSalary} bold highlight />
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, bold, highlight }: { label: string; value: number; bold?: boolean; highlight?: boolean }) {
  return (
    <div className={`flex justify-between text-sm ${highlight ? "rounded-lg bg-slate-900 px-4 py-3 text-white" : ""}`}>
      <span className={bold && !highlight ? "font-semibold text-slate-900" : highlight ? "font-semibold" : "text-slate-600"}>{label}</span>
      <span className={bold ? "font-semibold tabular-nums" : "tabular-nums"}>{formatMoney(Math.abs(value))}</span>
    </div>
  );
}
