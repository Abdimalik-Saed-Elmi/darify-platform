"use client";

// Follows: app/dashboard/admin/reports/association-owner-statement/page.tsx (catalogue row 15)

import { useParams } from "next/navigation";
import { AssociationStatementView } from "../_components/AssociationStatementView";

export default function AssociationStatementPage() {
  const params = useParams();
  return <AssociationStatementView associationId={params?.id as string} />;
}
