"use client";

// Follows: app/dashboard/admin/financial/payments/page.tsx (catalogue row 11)

import { useParams } from "next/navigation";
import { LevyPaymentList } from "../_components/LevyPaymentList";

export default function LevyPaymentsPage() {
  const params = useParams();
  const id = params?.id as string;
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <LevyPaymentList associationId={id} />
      </div>
    </main>
  );
}
