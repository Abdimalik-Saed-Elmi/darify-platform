"use client";

// Follows: app/dashboard/admin/financial/payments/record/page.tsx (catalogue row 24)

import { useParams } from "next/navigation";
import { ReserveDepositForm } from "../../_components/ReserveDepositForm";

export default function ReserveDepositPage() {
  const params = useParams();
  return <ReserveDepositForm dealId={params?.id as string} />;
}
