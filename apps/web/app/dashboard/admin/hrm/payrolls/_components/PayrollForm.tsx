"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import type { EmployeeRow } from "../../_components/types";
import { DateInput } from "@/components/ui/date-input";

export function PayrollForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const now = new Date();
  const [year, setYear] = useState(String(now.getFullYear()));
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [payDate, setPayDate] = useState(now.toISOString().slice(0, 10));
  const [periodStart, setPeriodStart] = useState(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10));
  const [periodEnd, setPeriodEnd] = useState(new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10));
  const [employeeIds, setEmployeeIds] = useState<string[]>([]);

  const { data: employees = [] } = useQuery({
    queryKey: ["hrm-staff-options"],
    queryFn: async () => {
      const res = await apiFetch<EmployeeRow[]>("/api/v1/admin/hrm/staff");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const toggleEmployee = (id: string, checked: boolean) => {
    setEmployeeIds((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)));
  };

  const selectAll = () => setEmployeeIds(employees.map((e) => e.id));
  const clearAll = () => setEmployeeIds([]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        year: Number(year),
        month: Number(month),
        payDate,
        periodStart,
        periodEnd,
        employeeIds,
      };
      const res = await apiFetch("/api/v1/admin/hrm/payrolls", { method: "POST", body: JSON.stringify(body) });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({
        title: "Payroll draft created",
        description: "Open staff details to review and process.",
      });
      await queryClient.invalidateQueries({ queryKey: ["hrm-payrolls"] });
      router.push("/dashboard/admin/hrm/payrolls");
    },
    onError: (e) => adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/dashboard/admin/hrm/payrolls" className="inline-flex items-center text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="mr-2 h-4 w-4" /> Back to payrolls
      </Link>
      <h1 className="text-2xl font-bold text-slate-900">Generate Payroll</h1>
      <div className="space-y-6 rounded-xl border bg-white p-6 shadow-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label>Year *</Label><Input type="number" value={year} onChange={(e) => setYear(e.target.value)} /></div>
          <div><Label>Month *</Label><Input type="number" min="1" max="12" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
          <div><Label>Pay Date *</Label><DateInput value={payDate} onChange={(e) => setPayDate(e.target.value)} /></div>
          <div><Label>Period Start *</Label><DateInput value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} /></div>
          <div className="sm:col-span-2"><Label>Period End *</Label><DateInput value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></div>
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label>Staff *</Label>
            <div className="flex gap-2 text-xs">
              <button type="button" className="text-slate-600 underline" onClick={selectAll}>Select all</button>
              <button type="button" className="text-slate-600 underline" onClick={clearAll}>Clear</button>
            </div>
          </div>
          <p className="text-xs text-slate-500">Each selected staff member must have an active salary structure for the pay period.</p>
          <div className="max-h-60 space-y-2 overflow-y-auto rounded-lg border p-3">
            {employees.map((e) => (
              <label key={e.id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={employeeIds.includes(e.id)} onCheckedChange={(c) => toggleEmployee(e.id, !!c)} />
                {e.fullName} {e.employeeCode ? `(${e.employeeCode})` : ""}
              </label>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" asChild><Link href="/dashboard/admin/hrm/payrolls">Cancel</Link></Button>
          <Button className="bg-slate-900 hover:bg-slate-800" disabled={!employeeIds.length || saveMutation.isPending} onClick={() => saveMutation.mutate()}>Generate Payroll</Button>
        </div>
      </div>
    </div>
  );
}
