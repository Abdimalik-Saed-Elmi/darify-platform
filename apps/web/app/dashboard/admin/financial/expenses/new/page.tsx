"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ExpenseForm } from "../_components/ExpenseForm";

function NewExpenseForm() {
  const searchParams = useSearchParams();
  const maintenanceRequestId = searchParams.get("maintenanceRequestId") ?? undefined;
  return <ExpenseForm defaultMaintenanceRequestId={maintenanceRequestId} />;
}

export default function NewExpensePage() {
  return (
    <Suspense fallback={null}>
      <NewExpenseForm />
    </Suspense>
  );
}
