"use client";

// Follows: app/dashboard/admin/financial/payments/record/page.tsx (catalogue row 11)

import { useParams } from "next/navigation";
import { RecordLevyPaymentForm } from "../../_components/RecordLevyPaymentForm";

export default function RecordLevyPaymentPage() {
  const params = useParams();
  return <RecordLevyPaymentForm associationId={params?.id as string} />;
}
