"use client";

// Follows: app/dashboard/admin/buildings/page.tsx (thin wrapper around the screen). Menu route, section 2's flat path:
// /dashboard/admin/associations/reconciliation?association=<id>

import { AssociationScope } from "../[id]/_components/AssociationScope";
import { LevyReconciliationPage } from "../[id]/_components/LevyReconciliationPage";

export default function ReconciliationPage() {
  return (
    <AssociationScope title="Reconciliation">
      {(id) => (
        <LevyReconciliationPage associationId={id} />
      )}
    </AssociationScope>
  );
}
