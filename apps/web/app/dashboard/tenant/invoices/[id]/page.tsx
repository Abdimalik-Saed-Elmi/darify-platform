"use client";

import { Suspense } from "react";
import { TenantInvoiceDetailView } from "../_components/InvoiceDetailView";

function InvoiceDetailFallback() {
  return (
    <div className="animate-pulse space-y-4 p-6">
      <div className="h-8 w-48 rounded bg-slate-200" />
      <div className="h-32 rounded-xl bg-slate-100" />
    </div>
  );
}

export default function TenantInvoiceDetailPage() {
  return (
    <Suspense fallback={<InvoiceDetailFallback />}>
      <TenantInvoiceDetailView />
    </Suspense>
  );
}
