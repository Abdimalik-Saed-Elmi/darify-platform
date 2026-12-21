"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { HrmPageShell } from "../../../../_components/HrmPageShell";
import type { PayrollLineDetail } from "../../../../_components/types";
import {
  formatPayrollAmount,
  formatPayrollPeriod,
  lineStatus,
} from "../../../_components/utils";

type BreakdownItem = { id: string; name: string; amount: number };

function BreakdownEditor({
  title,
  items,
  onChange,
  tone,
}: {
  title: string;
  items: BreakdownItem[];
  onChange: (items: BreakdownItem[]) => void;
  tone: "green" | "red";
}) {
  const border = tone === "green" ? "border-emerald-100" : "border-red-100";

  return (
    <div className={`space-y-3 rounded-xl border ${border} bg-white p-4`}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            onChange([
              ...items,
              { id: crypto.randomUUID(), name: "Custom", amount: 0 },
            ])
          }
        >
          <Plus className="mr-1 h-4 w-4" /> Add
        </Button>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">No items</p>
      ) : (
        <div className="space-y-2">
          {items.map((item, index) => (
            <div key={item.id} className="flex items-end gap-2">
              <div className="flex-1">
                <Label className="text-xs">Name</Label>
                <Input
                  value={item.name}
                  onChange={(e) => {
                    const next = [...items];
                    next[index] = { ...item, name: e.target.value };
                    onChange(next);
                  }}
                />
              </div>
              <div className="w-32">
                <Label className="text-xs">Amount</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={item.amount}
                  onChange={(e) => {
                    const next = [...items];
                    next[index] = { ...item, amount: Number(e.target.value) || 0 };
                    onChange(next);
                  }}
                />
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function EditPayrollLinePage({
  params,
}: {
  params: Promise<{ payrollId: string; lineId: string }>;
}) {
  const { payrollId, lineId } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [basicSalary, setBasicSalary] = useState(0);
  const [allowances, setAllowances] = useState<BreakdownItem[]>([]);
  const [deductions, setDeductions] = useState<BreakdownItem[]>([]);

  const { data: line, isLoading, error } = useQuery({
    queryKey: ["hrm-payroll-line", payrollId, lineId],
    queryFn: async () => {
      const res = await apiFetch<PayrollLineDetail>(
        `/api/v1/admin/hrm/payrolls/${payrollId}/lines/${lineId}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  useEffect(() => {
    if (!line) return;
    setBasicSalary(line.basicSalary);
    setAllowances(line.allowanceBreakdown ?? []);
    setDeductions(line.deductionBreakdown ?? []);
  }, [line]);

  // Not typed: what the staff member's advances still owe, as the server works it out when the line is saved.
  const advanceDeduction = line?.advanceDeduction ?? 0;
  const preview = useMemo(() => {
    const totalAllowances = allowances.reduce((s, a) => s + a.amount, 0);
    const totalDeductions = deductions.reduce((s, d) => s + d.amount, 0);
    const grossSalary = basicSalary + totalAllowances;
    const netSalary = Math.max(0, grossSalary - totalDeductions - advanceDeduction);
    return { totalAllowances, totalDeductions, grossSalary, netSalary };
  }, [allowances, deductions, basicSalary, advanceDeduction]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/v1/admin/hrm/payrolls/${payrollId}/lines/${lineId}`,
        {
          method: "PUT",
          body: JSON.stringify({
            basicSalary,
            allowanceBreakdown: allowances,
            deductionBreakdown: deductions,
          }),
        },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Payroll updated" });
      await queryClient.invalidateQueries({ queryKey: ["hrm-payroll-line", payrollId, lineId] });
      await queryClient.invalidateQueries({ queryKey: ["hrm-payroll", payrollId] });
      await queryClient.invalidateQueries({ queryKey: ["hrm-payrolls"] });
      router.push(`/dashboard/admin/hrm/payrolls/${payrollId}/${lineId}`);
    },
    onError: (e) =>
      adminToast({ title: "Error", description: (e as Error).message, variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <HrmPageShell>
        <p className="text-sm text-slate-500">Loading…</p>
      </HrmPageShell>
    );
  }

  if (error || !line) {
    return (
      <HrmPageShell>
        <p className="text-red-700">{(error as Error)?.message || "Payroll not found"}</p>
      </HrmPageShell>
    );
  }

  if (lineStatus(line) !== "DRAFT") {
    return (
      <HrmPageShell>
        <p className="text-red-700">Only draft payroll lines can be edited.</p>
        <Link
          href={`/dashboard/admin/hrm/payrolls/${payrollId}/${lineId}`}
          className="mt-4 inline-flex text-sm text-blue-600 hover:underline"
        >
          Back to payroll details
        </Link>
      </HrmPageShell>
    );
  }

  const staffName = line.employee?.fullName ?? "—";
  const period = formatPayrollPeriod(line.payroll.month, line.payroll.year);

  return (
    <HrmPageShell>
      <div className="mx-auto max-w-3xl space-y-6">
        <Link
          href={`/dashboard/admin/hrm/payrolls/${payrollId}/${lineId}`}
          className="inline-flex items-center text-sm text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Back
        </Link>

        <div>
          <h1 className="text-2xl font-bold text-slate-900">Edit Payroll</h1>
          <p className="mt-1 text-sm text-slate-500">
            {staffName} · {period}
          </p>
        </div>

        <div className="space-y-4 rounded-xl border bg-white p-6 shadow-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Basic Salary</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={basicSalary}
                onChange={(e) => setBasicSalary(Number(e.target.value) || 0)}
              />
            </div>
            <div>
              <Label>Advance Deduction</Label>
              <Input type="number" value={advanceDeduction} readOnly disabled />
              <p className="mt-1 text-xs text-slate-500">
                What this staff member&apos;s advances still owe. It is taken back when the line is processed.
              </p>
            </div>
          </div>

          <BreakdownEditor
            title="Allowances"
            items={allowances}
            onChange={setAllowances}
            tone="green"
          />
          <BreakdownEditor
            title="Deductions"
            items={deductions}
            onChange={setDeductions}
            tone="red"
          />

          <div className="rounded-xl bg-blue-50 px-4 py-4">
            <div className="flex items-center justify-between text-sm text-slate-600">
              <span>Gross Salary</span>
              <span className="font-semibold text-slate-900">
                {formatPayrollAmount(preview.grossSalary)}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-blue-700">Net Salary</span>
              <span className="text-xl font-bold tabular-nums text-blue-700">
                {formatPayrollAmount(preview.netSalary)}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" asChild>
              <Link href={`/dashboard/admin/hrm/payrolls/${payrollId}/${lineId}`}>Cancel</Link>
            </Button>
            <Button
              className="bg-orange-500 hover:bg-orange-600"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              Save Changes
            </Button>
          </div>
        </div>
      </div>
    </HrmPageShell>
  );
}
