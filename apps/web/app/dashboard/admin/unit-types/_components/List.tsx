"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Layers, Plus, Tag } from "lucide-react";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { adminToast } from "@/lib/admin-toast";
import { invalidateUnitTypeRelatedCaches } from "@/lib/admin-query-invalidation";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

import { AssignUnitTypeToUnitsDialog } from "./AssignUnitTypeToUnitsDialog";
import { buildUnitTypeColumns } from "./Column";
import { UnitTypeFormDialog } from "./UnitTypeFormDialog";
import { UnitTypeGroupCreateDialog } from "./UnitTypeGroupCreateDialog";
import {
  EMPTY_UNIT_TYPE_FORM,
  unitTypeFormToPayload,
  unitTypeToForm,
  type UnitTypeBulkResult,
  type UnitTypeFormValues,
  type UnitTypeRow,
} from "./types";

const PAGE_SIZE = 50;

export function UnitTypeList() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<UnitTypeRow | null>(null);
  const [deleting, setDeleting] = useState<UnitTypeRow | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assigning, setAssigning] = useState<UnitTypeRow | null>(null);

  const filters = useMemo(
    () => ({ search, page, limit: PAGE_SIZE }),
    [search, page],
  );

  const { data = [], isLoading, error } = useQuery({
    queryKey: ["unit-types", filters],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(filters.page),
        limit: String(filters.limit),
      });
      if (filters.search.trim()) params.set("search", filters.search.trim());
      const response = await apiFetch<UnitTypeRow[]>(
        `/api/v1/admin/unit-types?${params}`,
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to fetch unit types",
        );
      }
      return response.data ?? [];
    },
    staleTime: 30 * 1000,
  });

  const createMutation = useMutation({
    mutationFn: async (items: Record<string, unknown>[]) => {
      const response = await apiFetch<UnitTypeBulkResult>(
        "/api/v1/admin/unit-types/bulk",
        {
          method: "POST",
          body: JSON.stringify({ items }),
        },
      );
      const result: UnitTypeBulkResult = response.data ?? {
        created: [],
        errors: [],
      };
      if (
        !response.success &&
        result.created.length === 0 &&
        result.errors.length === 0
      ) {
        throw new Error(
          formatApiError(response.error) || "Failed to create unit types",
        );
      }
      return result;
    },
    onSuccess: async (result) => {
      if (result.created.length > 0) {
        adminToast({
          title:
            result.created.length === 1
              ? "Unit type created"
              : `${result.created.length} unit types created`,
          description:
            result.errors.length > 0
              ? `${result.errors.length} row${result.errors.length === 1 ? "" : "s"} could not be saved`
              : undefined,
        });
        await invalidateUnitTypeRelatedCaches(queryClient);
      } else if (result.errors.length > 0) {
        adminToast({
          title: "Could not create",
          description: result.errors[0]?.error,
          variant: "destructive",
        });
      }
    },
    onError: (err: Error) => {
      adminToast({
        title: "Could not create",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      values,
    }: {
      id: string;
      values: UnitTypeFormValues;
    }) => {
      const response = await apiFetch<UnitTypeRow>(
        `/api/v1/admin/unit-types/${id}`,
        {
          method: "PUT",
          body: JSON.stringify(
            unitTypeFormToPayload(values, { includeActive: true }),
          ),
        },
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to update unit type",
        );
      }
      return response.data;
    },
    onSuccess: async () => {
      adminToast({ title: "Unit type updated" });
      setEditing(null);
      await invalidateUnitTypeRelatedCaches(queryClient);
    },
    onError: (err: Error) => {
      adminToast({
        title: "Could not update",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiFetch(`/api/v1/admin/unit-types/${id}`, {
        method: "DELETE",
      });
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to delete unit type",
        );
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Unit type deleted" });
      setDeleting(null);
      await invalidateUnitTypeRelatedCaches(queryClient);
    },
    onError: (err: Error) => {
      adminToast({
        title: "Could not delete",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const openAssign = (row: UnitTypeRow | null) => {
    setAssigning(row);
    setAssignOpen(true);
  };

  const columns = useMemo(
    () =>
      buildUnitTypeColumns({
        onEdit: setEditing,
        onAssign: openAssign,
        onDelete: setDeleting,
      }),
    [],
  );

  const hasPrev = page > 1;
  const hasNext = data.length === PAGE_SIZE;

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-white p-8 shadow-sm">
        <div className="mb-3 flex items-center gap-2 text-rose-700">
          <AlertCircle className="h-5 w-5" />
          <h1 className="text-lg font-semibold">Failed to load unit types</h1>
        </div>
        <p className="text-sm text-slate-600">
          {error instanceof Error ? error.message : "Unexpected error"}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
              <Layers className="h-5 w-5 text-slate-600" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                Unit Types
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Reusable layouts (e.g. 2+1) that auto-fill rooms, baths, laundry,
                kitchens, and size on apartments.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => openAssign(null)}
            >
              <Tag className="mr-2 h-4 w-4" />
              Assign to units
            </Button>
            <Button
              onClick={() => setCreateOpen(true)}
              className="bg-slate-900 hover:bg-slate-800"
            >
              <Plus className="mr-2 h-4 w-4" />
              New unit type
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <Label className="text-xs text-slate-500">Search</Label>
        <Input
          className="mt-1.5 max-w-md"
          placeholder="Search by name…"
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        {isLoading ? (
          <div className="animate-pulse space-y-3 p-4">
            <div className="h-10 rounded-lg bg-slate-100" />
            <div className="h-10 rounded-lg bg-slate-100" />
            <div className="h-10 rounded-lg bg-slate-100" />
          </div>
        ) : data.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
            <div className="rounded-full bg-slate-100 p-3">
              <Layers className="h-5 w-5 text-slate-500" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">No unit types yet</h3>
              <p className="mt-1 text-sm text-slate-500">
                Create types like 1+1 or 3+1, then assign them to apartments.
              </p>
            </div>
            <Button onClick={() => setCreateOpen(true)} variant="outline">
              <Plus className="mr-2 h-4 w-4" />
              Create first type
            </Button>
          </div>
        ) : (
          <>
            <DataTable
              columns={columns}
              data={data}
              variant="clean"
              hidePagination
              hideToolbar
              externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
            />
            <div className="mt-3 border-t border-slate-100 pt-3">
              <DataTablePaginationControls
                pageIndex={page - 1}
                pageSize={PAGE_SIZE}
                canPreviousPage={hasPrev}
                canNextPage={hasNext}
                onPageChange={(next) => setPage(next + 1)}
                showPageSize={false}
              />
            </div>
          </>
        )}
      </section>

      <AssignUnitTypeToUnitsDialog
        open={assignOpen}
        onOpenChange={(open) => {
          setAssignOpen(open);
          if (!open) setAssigning(null);
        }}
        unitType={assigning}
        unitTypes={data}
      />

      <UnitTypeGroupCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        isPending={createMutation.isPending}
        onSubmit={(items) => createMutation.mutateAsync(items)}
      />

      <UnitTypeFormDialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title="Edit unit type"
        description="Changes apply to future assignments; existing units keep their current values until reassigned."
        initialValues={editing ? unitTypeToForm(editing) : EMPTY_UNIT_TYPE_FORM}
        showActiveToggle
        isPending={updateMutation.isPending}
        onSubmit={(values) => {
          if (!editing) return;
          updateMutation.mutate({ id: editing.id, values });
        }}
      />

      <AlertDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete unit type?</AlertDialogTitle>
            <AlertDialogDescription>
              Soft-delete <strong>{deleting?.name}</strong>. A type that units
              still use cannot be deleted: reassign those units first. Once
              deleted, the type no longer appears in selectors.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleting) deleteMutation.mutate(deleting.id);
              }}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
