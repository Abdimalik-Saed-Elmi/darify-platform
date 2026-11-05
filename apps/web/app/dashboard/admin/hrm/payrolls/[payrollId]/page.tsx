"use client";

import { use } from "react";
import { HrmPageShell } from "../../_components/HrmPageShell";
import { PayrollBatchDetail } from "../_components/PayrollBatchDetail";

export default function PayrollDetailPage({
  params,
}: {
  params: Promise<{ payrollId: string }>;
}) {
  const { payrollId } = use(params);
  return (
    <HrmPageShell>
      <PayrollBatchDetail payrollId={payrollId} />
    </HrmPageShell>
  );
}
