"use client";

import { Suspense } from "react";
import { NewOwnerInvoiceForm } from "../_components/NewOwnerInvoiceForm";

export default function NewOwnerInvoicePage() {
  return (
    <Suspense fallback={null}>
      <NewOwnerInvoiceForm />
    </Suspense>
  );
}
