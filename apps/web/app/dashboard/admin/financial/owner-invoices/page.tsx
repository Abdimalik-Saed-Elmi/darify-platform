"use client";

import { Suspense } from "react";
import { OwnerInvoiceList } from "./_components/OwnerInvoiceList";

/** Financial → Owner Invoices (owner service charge bills; separate from tenant Invoices). */
export default function OwnerInvoicesPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <Suspense fallback={null}>
          <OwnerInvoiceList />
        </Suspense>
      </div>
    </main>
  );
}
