"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileText } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { cn } from "@/lib/utils";
import {
  OWNER_INVOICE_API,
  ownerInvoiceKeys,
  type OwnerInvoiceRow,
} from "@/lib/owner-invoices";
import { getOwnerInvoiceColumns } from "./OwnerInvoiceColumns";
import { OwnerInvoiceRowDialogs, useOwnerInvoiceRowActions } from "./OwnerInvoiceRowDialogs";

export { OwnerInvoiceStatusPill } from "./OwnerInvoiceColumns";

const PAGE_SIZE = 10;

const DEFAULT_DETAIL_HREF = (id: string) => `/dashboard/admin/financial/owner-invoices/${id}`;

export type OwnerInvoiceFilters = {
  ownerId?: string;
  search?: string;
  status?: string;
  month?: string;
};

/**
 * Server-paginated Owner Invoices for the Owner profile's "Owner invoices"
 * tab (`ownerId` set, owner column hidden) and the Owner portal (`readOnly`).
 * Same columns and action icons as Financial → Owner Invoices.
 * `detailHref` builds the row link (the Owner portal passes its own route).
 */
export function OwnerInvoicesTable({
  filters,
  hideOwner = false,
  title,
  description,
  actions,
  endpoint = OWNER_INVOICE_API.list,
  detailHref = DEFAULT_DETAIL_HREF,
  emptyText = "No owner invoices yet",
  readOnly = false,
}: {
  filters: OwnerInvoiceFilters;
  hideOwner?: boolean;
  title?: string;
  description?: string;
  actions?: ReactNode;
  endpoint?: string;
  detailHref?: (id: string) => string;
  emptyText?: string;
  /** Owner portal: view / preview / download only. */
  readOnly?: boolean;
}) {
  const [page, setPage] = useState(1);
  const [lastFilters, setLastFilters] = useState(filters);
  if (JSON.stringify(lastFilters) !== JSON.stringify(filters)) {
    setLastFilters(filters);
    setPage(1);
  }

  const params = { ...filters, page, endpoint };
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ownerInvoiceKeys.list(params),
    queryFn: async () => {
      const qs = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
      const res = await apiFetch<OwnerInvoiceRow[]>(`${endpoint}?${qs}`);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to load owner invoices");
      return { rows: res.data ?? [], pagination: res.pagination };
    },
    placeholderData: (prev) => prev,
    staleTime: 15 * 1000,
  });

  const { state: actionState, onAction, onClose } = useOwnerInvoiceRowActions();
  const columns = useMemo(
    () => getOwnerInvoiceColumns({ hideOwner, readOnly, detailHref, onAction }),
    // onAction only sets state, so it never needs to rebuild the columns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hideOwner, readOnly, detailHref],
  );

  const rows = data?.rows ?? [];
  const totalItems = data?.pagination?.totalItems ?? rows.length;
  const totalPages = data?.pagination?.totalPages ?? 1;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {(title || actions) && (
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
            {description && <p className="text-xs text-slate-500">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {error ? (
        <div className="flex items-center gap-2 px-5 py-8 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4" />
          {(error as Error).message}
        </div>
      ) : isLoading ? (
        <div className="p-6">
          <DataTableSkeleton />
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-4 flex size-14 items-center justify-center rounded-xl bg-muted">
            <FileText className="size-7 text-muted-foreground" />
          </div>
          <p className="text-sm font-semibold text-slate-800">{emptyText}</p>
        </div>
      ) : (
        <div className={cn(isFetching && "opacity-70 transition-opacity")}>
          <DataTable
            columns={columns}
            data={rows}
            variant="clean"
            hideToolbar
            hidePagination
            getRowId={(r) => r.id}
            getRowHref={(r) => detailHref(r.id)}
            externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
          />
          <div className="border-t border-slate-100 px-3 py-2">
            <DataTablePaginationControls
              pageIndex={page - 1}
              pageSize={PAGE_SIZE}
              pageCount={totalPages}
              totalRows={totalItems}
              onPageChange={(next) => setPage(next + 1)}
              showPageSize={false}
            />
          </div>
        </div>
      )}
      <OwnerInvoiceRowDialogs state={actionState} onClose={onClose} readOnly={readOnly} />
    </div>
  );
}
