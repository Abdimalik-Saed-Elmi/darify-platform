"use client";

// Follows: app/dashboard/admin/buildings/page.tsx (thin wrapper around the screen). Menu route, section 2's flat path:
// /dashboard/admin/associations/statements?association=<id>

import { AssociationScope } from "../[id]/_components/AssociationScope";
import { AssociationStatementView } from "../[id]/_components/AssociationStatementView";

export default function StatementsPage() {
  return (
    <AssociationScope title="Statements">
      {(id) => (
        <AssociationStatementView associationId={id} />
      )}
    </AssociationScope>
  );
}
