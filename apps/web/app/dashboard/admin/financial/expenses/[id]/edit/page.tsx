"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2 } from "lucide-react";
import Link from "@/lib/portal-link";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { FinancialFormShell } from "../../../_components/FinancialFormShell";
import type { ExpenseRow } from "../../../_components/types";
import { ExpenseForm } from "../../_components/ExpenseForm";

export default function EditExpensePage() {
  const params = useParams();
  const expenseId = params.id as string;

  const { data: expense, isLoading, error } = useQuery({
    queryKey: ["expense", expenseId],
    queryFn: async () => {
      const res = await apiFetch<ExpenseRow>(
        `/api/v1/admin/expenses/${expenseId}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });

  if (isLoading) {
    return (
      <FinancialFormShell
        backHref="/dashboard/admin/financial/expenses"
        title="Edit Expense"
        subtitle="Loading expense details…"
      >
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
        </div>
      </FinancialFormShell>
    );
  }

  if (error || !expense) {
    return (
      <FinancialFormShell
        backHref="/dashboard/admin/financial/expenses"
        title="Expense not found"
        subtitle="This expense may have been removed."
      >
        <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
            <AlertTriangle className="h-6 w-6 text-red-500" />
          </div>
          <p className="text-sm text-red-700">
            {error instanceof Error ? error.message : "Expense not found"}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link href="/dashboard/admin/financial/expenses">Back to expenses</Link>
          </Button>
        </div>
      </FinancialFormShell>
    );
  }

  return <ExpenseForm initialData={expense} expenseId={expenseId} />;
}
