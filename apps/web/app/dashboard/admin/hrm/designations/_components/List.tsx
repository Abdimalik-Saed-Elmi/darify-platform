"use client";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, Briefcase } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import type { DesignationRow } from "../../_components/types";
import { filterOptions, getDesignationColumns } from "./Column";

export function DesignationList() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DesignationRow | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["hrm-designations"],
    queryFn: async () => {
      const res = await apiFetch<DesignationRow[]>(
        "/api/v1/admin/hrm/designations?includeInactive=true",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const resetForm = () => {
    setEditing(null);
    setName("");
    setCode("");
    setDescription("");
    setIsActive(true);
  };

  const openCreate = () => {
    resetForm();
    setOpen(true);
  };

  const openEdit = (row: DesignationRow) => {
    setEditing(row);
    setName(row.name);
    setCode(row.code || "");
    setDescription(row.description || "");
    setIsActive(row.isActive);
    setOpen(true);
  };

  const columns = useMemo(() => getDesignationColumns(openEdit), []);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        name: name.trim(),
        code: code.trim() || undefined,
        description: description.trim() || undefined,
        ...(editing ? { isActive } : {}),
      };
      if (!body.name) throw new Error("Name is required");

      const res = editing
        ? await apiFetch(`/api/v1/admin/hrm/designations/${editing.id}`, {
            method: "PUT",
            body: JSON.stringify(body),
          })
        : await apiFetch("/api/v1/admin/hrm/designations", {
            method: "POST",
            body: JSON.stringify(body),
          });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: editing ? "Designation updated" : "Designation created" });
      await queryClient.invalidateQueries({ queryKey: ["hrm-designations"] });
      setOpen(false);
      resetForm();
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading designations: {(error as Error).message}
      </div>
    );
  }

  const activeCount = rows.filter((r) => r.isActive && !r.isDeleted).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Designations
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Job titles and roles for your staff members.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-slate-800"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Add Designation
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-violet-50 to-indigo-50 px-4 py-3">
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{activeCount}</span> active
          </p>
        </div>
        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <Briefcase className="mb-4 h-12 w-12 text-violet-400" />
            <h2 className="text-base font-semibold text-slate-900">No designations yet</h2>
            <button type="button" onClick={openCreate} className="mt-5 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800">
              <PlusIcon className="mr-2 h-4 w-4" />
              Add first designation
            </button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            searchColumn="name"
            filterColumn="isActive"
            filterOptions={filterOptions}
            filterTitle="Status"
            variant="clean"
          />
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Designation" : "New Designation"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name <span className="text-red-500">*</span></Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Code</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            {editing ? (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-sm font-medium text-slate-900">Active</p>
                <Switch checked={isActive} onCheckedChange={setIsActive} />
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button className="bg-slate-900 hover:bg-slate-800" disabled={!name.trim() || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
