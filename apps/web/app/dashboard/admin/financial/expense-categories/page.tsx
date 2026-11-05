"use client";

import { ExpenseCategoryList } from "./_components/List";

export default function FinancialExpenseCategoriesPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <ExpenseCategoryList />
      </div>
    </main>
  );
}
