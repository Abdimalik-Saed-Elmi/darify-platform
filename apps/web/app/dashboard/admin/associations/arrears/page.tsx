"use client";

// Follows: app/dashboard/admin/buildings/page.tsx (thin wrapper around the screen). Menu route, section 2's flat path:
// /dashboard/admin/associations/arrears?association=<id>

import { AssociationScope } from "../[id]/_components/AssociationScope";
import { LevyArrearsPage } from "../[id]/_components/LevyArrearsPage";

export default function ArrearsPage() {
  return (
    <AssociationScope title="Arrears">
      {(id) => (
        <LevyArrearsPage associationId={id} />
      )}
    </AssociationScope>
  );
}
