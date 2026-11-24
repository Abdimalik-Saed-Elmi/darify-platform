"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, Wallet } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { SalaryStructureRow } from "../../_components/types";
import { getSalaryStructureColumns } from "./Column";

export function SalaryStructureList() {
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["hrm-salary-structures"],
    queryFn: async () => {
      const res = await apiFetch<SalaryStructureRow[]>("/api/v1/admin/hrm/salary-structures?includeInactive=true");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const columns = useMemo(() => getSalaryStructureColumns(), []);

  if (error) return <div className="text-red-700">{(error as Error).message}</div>;

  return (
    <div className="space-y-6">
      <div className="flex justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Salary Structures</h1>
          <p className="text-sm text-slate-500">Assign pay packages to staff with allowances and deductions.</p>
        </div>
        <Link href="/dashboard/admin/hrm/salary-structures/new" className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white hover:bg-slate-800">
          <PlusIcon className="mr-2 h-4 w-4" /> New Structure
        </Link>
      </div>
      <div className="rounded-xl border bg-white shadow-sm">
        {isLoading ? <div className="p-6"><DataTableSkeleton /></div> : rows.length === 0 ? (
          <div className="flex flex-col items-center py-20"><Wallet className="h-12 w-12 text-blue-400" /><p className="mt-4 text-sm text-slate-500">No salary structures yet</p></div>
        ) : (
          <DataTable columns={columns} data={rows} searchColumn="employee" variant="clean" />
        )}
      </div>
    </div>
  );
}
