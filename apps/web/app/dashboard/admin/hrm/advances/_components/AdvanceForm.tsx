"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import type { AccountOption, EmployeeRow } from "../../_components/types";
import { DateInput } from "@/components/ui/date-input";

export function AdvanceForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [employeeId, setEmployeeId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [requestDate, setRequestDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");

  const { data: employees = [] } = useQuery({
    queryKey: ["hrm-staff-options"],
    queryFn: async () => {
      const res = await apiFetch<EmployeeRow[]>("/api/v1/admin/hrm/staff");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: async () => {
      const res = await apiFetch<AccountOption[]>("/api/v1/admin/financial/accounts");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        employeeId,
        accountId,
        amount: Number(amount),
        requestDate,
        repaymentType: "LUMP_SUM" as const,
        reason: reason.trim() || undefined,
      };
      const res = await apiFetch("/api/v1/admin/hrm/advances", { method: "POST", body: JSON.stringify(body) });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Advance requested" });
      await queryClient.invalidateQueries({ queryKey: ["hrm-advances"] });
      router.push("/dashboard/admin/hrm/advances");
    },
    onError: (e) => adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href="/dashboard/admin/hrm/advances" className="inline-flex items-center text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="mr-2 h-4 w-4" /> Back to advances
      </Link>
      <h1 className="text-2xl font-bold text-slate-900">Request Salary Advance</h1>
      <div className="space-y-4 rounded-xl border bg-white p-6 shadow-sm">
        <div><Label>Staff *</Label>
          <SearchableSelect
            value={employeeId}
            onValueChange={setEmployeeId}
            placeholder="Select staff"
            searchPlaceholder="Search staff…"
            emptyText="No staff found."
            options={employees.map((e) => ({
              value: e.id,
              label: e.fullName,
            }))}
          />
        </div>
        <div><Label>Pay from (Cash &amp; Bank) *</Label>
          <SearchableSelect
            value={accountId}
            onValueChange={setAccountId}
            placeholder="Select Cash & Bank Account"
            searchPlaceholder="Search Cash & Bank…"
            emptyText="No Cash & Bank Accounts found."
            options={accounts.map((a) => ({
              value: a.id,
              label: a.name,
            }))}
          />
        </div>
        <div><Label>Amount *</Label><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div><Label>Request Date *</Label><DateInput value={requestDate} onChange={(e) => setRequestDate(e.target.value)} /></div>
        <div><Label>Repayment Type</Label><Input value="Lump Sum" disabled /></div>
        <div><Label>Reason</Label><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" asChild><Link href="/dashboard/admin/hrm/advances">Cancel</Link></Button>
          <Button className="bg-slate-900 hover:bg-slate-800" disabled={!employeeId || !accountId || !amount || saveMutation.isPending} onClick={() => saveMutation.mutate()}>Submit Request</Button>
        </div>
      </div>
    </div>
  );
}
