"use client";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, CreditCard } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import type { PaymentMethodRow } from "../../_components/types";
import { filterOptions, getPaymentMethodColumns } from "./Column";

export function PaymentMethodList() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentMethodRow | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const { data: methods = [], isLoading, error } = useQuery({
    queryKey: ["financial-payment-methods"],
    queryFn: async () => {
      const res = await apiFetch<PaymentMethodRow[]>(
        "/api/v1/admin/financial/payment-methods?includeInactive=true",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const resetForm = () => {
    setEditing(null);
    setName("");
    setDescription("");
  };

  const openCreate = () => {
    resetForm();
    setOpen(true);
  };

  const openEdit = (row: PaymentMethodRow) => {
    setEditing(row);
    setName(row.name);
    setDescription(row.description || "");
    setOpen(true);
  };

  const columns = useMemo(() => getPaymentMethodColumns(openEdit), []);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = { name, description: description || undefined };
      const res = editing
        ? await apiFetch(
            `/api/v1/admin/financial/payment-methods/${editing.id}`,
            { method: "PUT", body: JSON.stringify(body) },
          )
        : await apiFetch("/api/v1/admin/financial/payment-methods", {
            method: "POST",
            body: JSON.stringify(body),
          });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: () => {
      adminToast({ title: editing ? "Updated" : "Created" });
      queryClient.invalidateQueries({ queryKey: ["financial-payment-methods"] });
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
        Error loading payment methods: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Payment Methods
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Cash, bank transfer, cheque, and other payment types.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Add Method
        </button>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : methods.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <CreditCard className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">
              No payment methods yet
            </h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Add Cash, Bank Transfer, and other methods for recording payments.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Add first method
            </button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={methods}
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
            <DialogTitle>
              {editing ? "Edit Method" : "New Payment Method"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Name <span className="text-red-500">*</span>
              </Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Description
              </Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                className="bg-slate-900 hover:bg-slate-800"
                disabled={!name.trim() || saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
