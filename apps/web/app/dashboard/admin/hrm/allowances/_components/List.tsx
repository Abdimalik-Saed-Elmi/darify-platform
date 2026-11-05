"use client";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, Coins } from "lucide-react";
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
import type { AllowanceRow } from "../../_components/types";
import { filterOptions, getAllowanceColumns } from "./Column";

export function AllowanceList() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AllowanceRow | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [isTaxable, setIsTaxable] = useState(false);
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["hrm-allowances"],
    queryFn: async () => {
      const res = await apiFetch<AllowanceRow[]>("/api/v1/admin/hrm/allowances?includeInactive=true");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const resetForm = () => {
    setEditing(null);
    setName("");
    setCode("");
    setAmount("");
    setIsTaxable(false);
    setDescription("");
    setIsActive(true);
  };

  const openEdit = (row: AllowanceRow) => {
    setEditing(row);
    setName(row.name);
    setCode(row.code || "");
    setAmount(String(row.amount));
    setIsTaxable(row.isTaxable);
    setDescription(row.description || "");
    setIsActive(row.isActive);
    setOpen(true);
  };

  const columns = useMemo(() => getAllowanceColumns(openEdit), []);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        name: name.trim(),
        code: code.trim() || undefined,
        type: "FIXED_AMOUNT" as const,
        amount: Number(amount),
        isTaxable,
        description: description.trim() || undefined,
        ...(editing ? { isActive } : {}),
      };
      if (!body.name || !body.amount) throw new Error("Name and amount are required");
      const res = editing
        ? await apiFetch(`/api/v1/admin/hrm/allowances/${editing.id}`, { method: "PUT", body: JSON.stringify(body) })
        : await apiFetch("/api/v1/admin/hrm/allowances", { method: "POST", body: JSON.stringify(body) });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: editing ? "Allowance updated" : "Allowance created" });
      await queryClient.invalidateQueries({ queryKey: ["hrm-allowances"] });
      setOpen(false);
      resetForm();
    },
    onError: (e) => adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  if (error) {
    return <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">{(error as Error).message}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Allowances</h1>
          <p className="mt-1 text-sm text-slate-500">Fixed allowances added to basic salary.</p>
        </div>
        <button type="button" onClick={() => { resetForm(); setOpen(true); }} className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800">
          <PlusIcon className="mr-2 h-4 w-4" /> Add Allowance
        </button>
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {isLoading ? <div className="p-6"><DataTableSkeleton /></div> : rows.length === 0 ? (
          <div className="flex flex-col items-center py-20"><Coins className="h-12 w-12 text-emerald-400" /><p className="mt-4 text-sm text-slate-500">No allowances yet</p></div>
        ) : (
          <DataTable columns={columns} data={rows} searchColumn="name" filterColumn="isActive" filterOptions={filterOptions} filterTitle="Status" variant="clean" />
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? "Edit Allowance" : "New Allowance"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><Label>Name *</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><Label>Code</Label><Input value={code} onChange={(e) => setCode(e.target.value)} /></div>
            <div><Label>Type</Label><Input value="Fixed Amount" disabled /></div>
            <div><Label>Amount *</Label><Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="flex items-center justify-between rounded-lg border px-4 py-3">
              <Label>Taxable</Label><Switch checked={isTaxable} onCheckedChange={setIsTaxable} />
            </div>
            <div><Label>Description</Label><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></div>
            {editing ? <div className="flex items-center justify-between rounded-lg border px-4 py-3"><Label>Active</Label><Switch checked={isActive} onCheckedChange={setIsActive} /></div> : null}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button className="bg-slate-900 hover:bg-slate-800" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>Save</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
