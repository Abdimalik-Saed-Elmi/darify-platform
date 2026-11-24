"use client";

import { UtilityChargesList } from "./_components/UtilityChargesList";

export default function FinancialUtilityChargesPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <UtilityChargesList />
      </div>
    </main>
  );
}
