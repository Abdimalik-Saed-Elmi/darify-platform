"use client";

import { useSearchParams, redirect } from "next/navigation";
import { usePortal } from "@/lib/portal";
import { RecordPaymentForm } from "../_components/RecordPaymentForm";

export default function RecordPaymentPage() {
  const searchParams = useSearchParams();
  const { basePath } = usePortal();
  const invoiceId = searchParams.get("invoiceId");

  if (!invoiceId) {
    redirect(`${basePath}/financial/invoices?status=UNPAID`);
  }

  return <RecordPaymentForm />;
}
