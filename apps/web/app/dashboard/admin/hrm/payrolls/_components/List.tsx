"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, CalendarDays } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { PayrollRow } from "../../_components/types";
import { getPayrollColumns } from "./Column";

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function PayrollList() {
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["hrm-payrolls"],
    queryFn: async () => {
      const res = await apiFetch<PayrollRow[]>("/api/v1/admin/hrm/payrolls");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const columns = useMemo(() => getPayrollColumns(MONTHS), []);

  if (error) return <div className="text-red-700">{(error as Error).message}</div>;

  return (
    <div className="space-y-6">
      <div className="flex justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Payrolls</h1>
          <p className="text-sm text-slate-500">Generate monthly payroll for selected staff.</p>
        </div>
        <Link href="/dashboard/admin/hrm/payrolls/new" className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white hover:bg-slate-800">
          <PlusIcon className="mr-2 h-4 w-4" /> Generate Payroll
        </Link>
      </div>
      <div className="rounded-xl border bg-white shadow-sm">
        {isLoading ? <div className="p-6"><DataTableSkeleton /></div> : rows.length === 0 ? (
          <div className="flex flex-col items-center py-20"><CalendarDays className="h-12 w-12 text-sky-400" /><p className="mt-4 text-sm text-slate-500">No payrolls yet</p></div>
        ) : (
          <DataTable columns={columns} data={rows} variant="clean" />
        )}
      </div>
    </div>
  );
}
