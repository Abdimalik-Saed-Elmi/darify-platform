"use client";

// Follows: app/dashboard/admin/buildings/page.tsx (thin wrapper around the screen). Menu route, section 2's flat path:
// /dashboard/admin/associations/payments?association=<id>

import { AssociationScope } from "../[id]/_components/AssociationScope";
import { LevyPaymentList } from "../[id]/_components/LevyPaymentList";

export default function PaymentsPage() {
  return (
    <AssociationScope title="Payments">
      {(id) => (
        <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">
            <LevyPaymentList associationId={id} />
          </div>
        </main>
      )}
    </AssociationScope>
  );
}
