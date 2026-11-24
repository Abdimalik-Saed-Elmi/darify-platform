"use client";

import { useParams } from "next/navigation";
import { OwnerInvoiceDetailView } from "../_components/OwnerInvoiceDetailView";

export default function OwnerInvoiceDetailPage() {
  const params = useParams();
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <OwnerInvoiceDetailView invoiceId={params?.id as string} />
      </div>
    </main>
  );
}
