"use client";

import { PaymentList } from "./_components/List";

export default function FinancialPaymentsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <PaymentList />
      </div>
    </main>
  );
}
