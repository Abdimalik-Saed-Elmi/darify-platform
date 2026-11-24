"use client";

import { usePathname, useSearchParams, redirect } from "next/navigation";
import { RecordPaymentForm } from "../_components/RecordPaymentForm";

export default function RecordPaymentPage() {
  const searchParams = useSearchParams();
  const invoiceId = searchParams.get("invoiceId");

  if (!invoiceId) {
    redirect("/dashboard/admin/financial/invoices?status=UNPAID");
  }

  return <RecordPaymentForm />;
}
