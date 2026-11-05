"use client";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, Tags } from "lucide-react";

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
import { invalidateExpenseRelatedCaches } from "@/lib/admin-query-invalidation";
import type { ExpenseCategoryRow } from "../../_components/types";
import { filterOptions, getExpenseCategoryColumns } from "./Column";

export function ExpenseCategoryList() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseCategoryRow | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);

  const { data: categories = [], isLoading, error } = useQuery({
    queryKey: ["financial-expense-categories"],
    queryFn: async () => {
      const res = await apiFetch<ExpenseCategoryRow[]>(
        "/api/v1/admin/expenses/categories?includeInactive=true",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const resetForm = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setIsActive(true);
  };

  const openCreate = () => {
    resetForm();
    setOpen(true);
  };

  const openEdit = (row: ExpenseCategoryRow) => {
    setEditing(row);
    setName(row.name);
    setDescription(row.description || "");
    setIsActive(row.isActive);
    setOpen(true);
  };

  const columns = useMemo(() => getExpenseCategoryColumns(openEdit), []);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        name: name.trim(),
        description: description.trim() || undefined,
        ...(editing ? { isActive } : {}),
      };
      if (!body.name) throw new Error("Name is required");

      const res = editing
        ? await apiFetch(
            `/api/v1/admin/expenses/categories/${editing.id}`,
            { method: "PUT", body: JSON.stringify(body) },
          )
        : await apiFetch("/api/v1/admin/expenses/categories", {
            method: "POST",
            body: JSON.stringify({
              name: body.name,
              description: body.description,
            }),
          });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: editing ? "Category updated" : "Category created" });
      await invalidateExpenseRelatedCaches(queryClient);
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
        Error loading expense categories: {(error as Error).message}
      </div>
    );
  }

  const activeCount = categories.filter((c) => c.isActive && !c.isDeleted).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Expense Categories
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Group expenses (e.g. Rent, Utilities, Payroll). Every expense must
            use one category.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-slate-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Add Category
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-orange-50 to-amber-50 px-4 py-3">
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{activeCount}</span>{" "}
            active categor{activeCount === 1 ? "y" : "ies"} ·{" "}
            <span className="font-semibold text-slate-900">
              {categories.length}
            </span>{" "}
            total
          </p>
        </div>

        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : categories.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-linear-to-br from-orange-100 to-amber-50 shadow-sm ring-1 ring-orange-200">
              <Tags className="h-8 w-8 text-orange-500" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              No categories yet
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-slate-500">
              Create a category (e.g. &quot;rent&quot;, &quot;Utilities&quot;)
              before logging expenses.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-5 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Add first category
            </button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={categories}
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
              {editing ? "Edit Category" : "New Expense Category"}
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
                placeholder="Internal notes…"
              />
            </div>
            {editing ? (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">Active</p>
                  <p className="text-xs text-slate-500">
                    Inactive categories cannot be picked for new expenses
                  </p>
                </div>
                <Switch checked={isActive} onCheckedChange={setIsActive} />
              </div>
            ) : null}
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
