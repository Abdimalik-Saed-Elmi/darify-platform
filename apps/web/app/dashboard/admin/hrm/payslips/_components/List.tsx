"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { PayslipRow } from "../../_components/types";
import { getPayslipColumns } from "./Column";

export function PayslipList() {
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["hrm-payslips"],
    queryFn: async () => {
      const res = await apiFetch<PayslipRow[]>("/api/v1/admin/hrm/payslips");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const columns = useMemo(() => getPayslipColumns(), []);

  if (error) return <div className="text-red-700">{(error as Error).message}</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Payslips</h1>
        <p className="text-sm text-slate-500">View payslips generated from payroll runs.</p>
      </div>
      <div className="rounded-xl border bg-white shadow-sm">
        {isLoading ? <div className="p-6"><DataTableSkeleton /></div> : rows.length === 0 ? (
          <div className="flex flex-col items-center py-20"><FileText className="h-12 w-12 text-teal-400" /><p className="mt-4 text-sm text-slate-500">No payslips yet — generate a payroll first.</p></div>
        ) : (
          <DataTable columns={columns} data={rows} searchColumn="employee" variant="clean" />
        )}
      </div>
    </div>
  );
}
