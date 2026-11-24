"use client";

import { use } from "react";
import { HrmPageShell } from "../../../_components/HrmPageShell";
import { PayrollDetail } from "../../_components/PayrollDetail";

export default function PayrollLineDetailPage({
  params,
}: {
  params: Promise<{ payrollId: string; lineId: string }>;
}) {
  const { payrollId, lineId } = use(params);
  return (
    <HrmPageShell>
      <PayrollDetail payrollId={payrollId} lineId={lineId} />
    </HrmPageShell>
  );
}
