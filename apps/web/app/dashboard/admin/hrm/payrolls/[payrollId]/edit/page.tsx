"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { HrmPageShell } from "../../../_components/HrmPageShell";
import type { PayrollRow } from "../../../_components/types";
import { formatPayrollPeriod } from "../../_components/utils";
import { DateInput } from "@/components/ui/date-input";

export default function EditPayrollPage({
  params,
}: {
  params: Promise<{ payrollId: string }>;
}) {
  const { payrollId } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [payDate, setPayDate] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");

  const { data: payroll, isLoading } = useQuery({
    queryKey: ["hrm-payroll", payrollId],
    queryFn: async () => {
      const res = await apiFetch<PayrollRow>(`/api/v1/admin/hrm/payrolls/${payrollId}`);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  useEffect(() => {
    if (!payroll) return;
    setPayDate(new Date(payroll.payDate).toISOString().slice(0, 10));
    setPeriodStart(new Date(payroll.periodStart).toISOString().slice(0, 10));
    setPeriodEnd(new Date(payroll.periodEnd).toISOString().slice(0, 10));
  }, [payroll]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/hrm/payrolls/${payrollId}`, {
        method: "PUT",
        body: JSON.stringify({ payDate, periodStart, periodEnd }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Payroll updated" });
      await queryClient.invalidateQueries({ queryKey: ["hrm-payrolls"] });
      await queryClient.invalidateQueries({ queryKey: ["hrm-payroll", payrollId] });
      router.push(`/dashboard/admin/hrm/payrolls/${payrollId}`);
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

  const period = payroll ? formatPayrollPeriod(payroll.month, payroll.year) : "";

  return (
    <HrmPageShell>
      <div className="mx-auto max-w-lg space-y-6">
        <Link
          href={`/dashboard/admin/hrm/payrolls/${payrollId}`}
          className="inline-flex items-center text-sm text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Back
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">Edit {period} Payroll</h1>
        <div className="space-y-4 rounded-xl border bg-white p-6 shadow-sm">
          <div>
            <Label>Pay Date</Label>
            <DateInput value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          </div>
          <div>
            <Label>Period Start</Label>
            <DateInput value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
          </div>
          <div>
            <Label>Period End</Label>
            <DateInput value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" asChild>
              <Link href={`/dashboard/admin/hrm/payrolls/${payrollId}`}>Cancel</Link>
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
