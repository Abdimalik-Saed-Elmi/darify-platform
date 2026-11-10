// Follows: app/dashboard/admin/financial/expense-categories/page.tsx (catalogue row 5)
"use client";

import { Suspense } from "react";

import { BudgetList } from "./_components/BudgetList";

export default function AssociationBudgetsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <Suspense fallback={null}>
          <BudgetList />
        </Suspense>
      </div>
    </main>
  );
}
