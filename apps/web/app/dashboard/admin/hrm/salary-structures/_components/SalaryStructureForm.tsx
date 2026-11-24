"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import type { AllowanceRow, DeductionRow, EmployeeRow, SalaryStructureRow } from "../../_components/types";
import { formatMoney } from "@/lib/money";
import { DateInput } from "@/components/ui/date-input";

type Props = { mode: "create" | "edit"; structureId?: string };

export function SalaryStructureForm({ mode, structureId }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [employeeId, setEmployeeId] = useState("");
  const [basicSalary, setBasicSalary] = useState("");
  const [allowanceIds, setAllowanceIds] = useState<string[]>([]);
  const [deductionIds, setDeductionIds] = useState<string[]>([]);
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [effectiveTo, setEffectiveTo] = useState("");
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);

  const { data: structure } = useQuery({
    queryKey: ["hrm-salary-structure", structureId],
    enabled: mode === "edit" && !!structureId,
    queryFn: async () => {
      const res = await apiFetch<SalaryStructureRow>(`/api/v1/admin/hrm/salary-structures/${structureId}`);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["hrm-staff-options"],
    queryFn: async () => {
      const res = await apiFetch<EmployeeRow[]>("/api/v1/admin/hrm/staff?includeInactive=true");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const { data: allowances = [] } = useQuery({
    queryKey: ["hrm-allowances"],
    queryFn: async () => {
      const res = await apiFetch<AllowanceRow[]>("/api/v1/admin/hrm/allowances?includeInactive=true");
      if (!res.success) throw new Error(formatApiError(res.error));
      return (res.data || []).filter((a) => a.isActive);
    },
  });

  const { data: deductions = [] } = useQuery({
    queryKey: ["hrm-deductions"],
    queryFn: async () => {
      const res = await apiFetch<DeductionRow[]>("/api/v1/admin/hrm/deductions?includeInactive=true");
      if (!res.success) throw new Error(formatApiError(res.error));
      return (res.data || []).filter((d) => d.isActive);
    },
  });

  useEffect(() => {
    if (!structure) return;
    setEmployeeId(structure.employeeId);
    setBasicSalary(String(structure.basicSalary));
    setAllowanceIds(structure.allowances?.map((a) => a.allowance.id) ?? []);
    setDeductionIds(structure.deductions?.map((d) => d.deduction.id) ?? []);
    setEffectiveFrom(structure.effectiveFrom.slice(0, 10));
    setEffectiveTo(structure.effectiveTo ? structure.effectiveTo.slice(0, 10) : "");
    setNotes(structure.notes || "");
    setIsActive(structure.isActive);
  }, [structure]);

  const grossPreview = useMemo(() => {
    const basic = Number(basicSalary) || 0;
    const allowanceTotal = allowances.filter((a) => allowanceIds.includes(a.id)).reduce((s, a) => s + a.amount, 0);
    return basic + allowanceTotal;
  }, [basicSalary, allowanceIds, allowances]);

  const toggleId = (ids: string[], setIds: (v: string[]) => void, id: string, checked: boolean) => {
    setIds(checked ? [...ids, id] : ids.filter((x) => x !== id));
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        employeeId,
        basicSalary: Number(basicSalary),
        allowanceIds,
        deductionIds,
        effectiveFrom,
        effectiveTo: effectiveTo || null,
        notes: notes.trim() || undefined,
        isActive,
      };
      const res = mode === "edit"
        ? await apiFetch(`/api/v1/admin/hrm/salary-structures/${structureId}`, { method: "PUT", body: JSON.stringify(body) })
        : await apiFetch("/api/v1/admin/hrm/salary-structures", { method: "POST", body: JSON.stringify(body) });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: mode === "edit" ? "Structure updated" : "Structure created" });
      await queryClient.invalidateQueries({ queryKey: ["hrm-salary-structures"] });
      if (mode === "edit" && structureId) {
        await queryClient.invalidateQueries({ queryKey: ["hrm-salary-structure", structureId] });
      }
      router.push("/dashboard/admin/hrm/salary-structures");
    },
    onError: (e) => adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/dashboard/admin/hrm/salary-structures" className="inline-flex items-center text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="mr-2 h-4 w-4" /> Back to structures
      </Link>
      <h1 className="text-2xl font-bold text-slate-900">{mode === "edit" ? "Edit Salary Structure" : "New Salary Structure"}</h1>
      <div className="space-y-6 rounded-xl border bg-white p-6 shadow-sm">
        <div className="space-y-2">
          <Label>Staff *</Label>
          <SearchableSelect
            value={employeeId}
            onValueChange={setEmployeeId}
            disabled={mode === "edit"}
            placeholder="Select staff"
            searchPlaceholder="Search staff…"
            emptyText="No staff found."
            options={employees.map((e) => ({
              value: e.id,
              label: e.fullName,
            }))}
          />
        </div>
        <div className="space-y-2">
          <Label>Basic Salary *</Label>
          <Input type="number" value={basicSalary} onChange={(e) => setBasicSalary(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Allowances</Label>
          <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border p-3">
            {allowances.map((a) => (
              <label key={a.id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={allowanceIds.includes(a.id)} onCheckedChange={(c) => toggleId(allowanceIds, setAllowanceIds, a.id, !!c)} />
                {a.name} ({formatMoney(a.amount)})
              </label>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Label>Deductions</Label>
          <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border p-3">
            {deductions.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={deductionIds.includes(d.id)} onCheckedChange={(c) => toggleId(deductionIds, setDeductionIds, d.id, !!c)} />
                {d.name} ({formatMoney(d.amount)})
              </label>
            ))}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm">
          <span className="text-slate-600">Gross Salary (auto): </span>
          <span className="font-semibold text-slate-900">{grossPreview.toLocaleString()}</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label>Effective From *</Label><DateInput value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} /></div>
          <div><Label>Effective To</Label><DateInput value={effectiveTo} onChange={(e) => setEffectiveTo(e.target.value)} /></div>
        </div>
        <div><Label>Notes</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        {mode === "edit" ? <div className="flex justify-between rounded-lg border px-4 py-3"><Label>Active</Label><Switch checked={isActive} onCheckedChange={setIsActive} /></div> : null}
        <div className="flex justify-end gap-2">
          <Button variant="outline" asChild><Link href="/dashboard/admin/hrm/salary-structures">Cancel</Link></Button>
          <Button className="bg-slate-900 hover:bg-slate-800" disabled={!employeeId || !basicSalary || !effectiveFrom || saveMutation.isPending} onClick={() => saveMutation.mutate()}>Save</Button>
        </div>
      </div>
    </div>
  );
}
