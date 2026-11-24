"use client";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, MinusCircle } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import type { DeductionRow } from "../../_components/types";
import { filterOptions, getDeductionColumns } from "./Column";

export function DeductionList() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DeductionRow | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [isTaxable, setIsTaxable] = useState(false);
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["hrm-deductions"],
    queryFn: async () => {
      const res = await apiFetch<DeductionRow[]>("/api/v1/admin/hrm/deductions?includeInactive=true");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const resetForm = () => { setEditing(null); setName(""); setCode(""); setAmount(""); setIsTaxable(false); setDescription(""); setIsActive(true); };
  const openEdit = (row: DeductionRow) => { setEditing(row); setName(row.name); setCode(row.code || ""); setAmount(String(row.amount)); setIsTaxable(row.isTaxable); setDescription(row.description || ""); setIsActive(row.isActive); setOpen(true); };
  const columns = useMemo(() => getDeductionColumns(openEdit), []);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim(), code: code.trim() || undefined, type: "FIXED_AMOUNT" as const, amount: Number(amount), isTaxable, description: description.trim() || undefined, ...(editing ? { isActive } : {}) };
      if (!body.name || !body.amount) throw new Error("Name and amount are required");
      const res = editing ? await apiFetch(`/api/v1/admin/hrm/deductions/${editing.id}`, { method: "PUT", body: JSON.stringify(body) }) : await apiFetch("/api/v1/admin/hrm/deductions", { method: "POST", body: JSON.stringify(body) });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => { adminToast({ title: editing ? "Deduction updated" : "Deduction created" }); await queryClient.invalidateQueries({ queryKey: ["hrm-deductions"] }); setOpen(false); resetForm(); },
    onError: (e) => adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  if (error) return <div className="text-red-700">{(error as Error).message}</div>;

  return (
    <div className="space-y-6">
      <div className="flex justify-between gap-4">
        <div><h1 className="text-2xl font-bold text-slate-900">Deductions</h1><p className="text-sm text-slate-500">Fixed deductions subtracted from gross salary.</p></div>
        <button type="button" onClick={() => { resetForm(); setOpen(true); }} className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white hover:bg-slate-800"><PlusIcon className="mr-2 h-4 w-4" />Add Deduction</button>
      </div>
      <div className="rounded-xl border bg-white shadow-sm">{isLoading ? <div className="p-6"><DataTableSkeleton /></div> : <DataTable columns={columns} data={rows} searchColumn="name" filterColumn="isActive" filterOptions={filterOptions} filterTitle="Status" variant="clean" />}</div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Edit Deduction" : "New Deduction"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><Label>Name *</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><Label>Code</Label><Input value={code} onChange={(e) => setCode(e.target.value)} /></div>
            <div><Label>Type</Label><Input value="Fixed Amount" disabled /></div>
            <div><Label>Amount *</Label><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="flex justify-between border rounded-lg px-4 py-3"><Label>Taxable</Label><Switch checked={isTaxable} onCheckedChange={setIsTaxable} /></div>
            <div><Label>Description</Label><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></div>
            {editing ? <div className="flex justify-between border rounded-lg px-4 py-3"><Label>Active</Label><Switch checked={isActive} onCheckedChange={setIsActive} /></div> : null}
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button className="bg-slate-900" onClick={() => saveMutation.mutate()}>Save</Button></div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
