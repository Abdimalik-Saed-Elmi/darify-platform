"use client";

import { use } from "react";
import { HrmPageShell } from "../../_components/HrmPageShell";
import { PayslipDetail } from "../_components/PayslipDetail";

export default function PayslipDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <HrmPageShell>
      <PayslipDetail payslipId={id} />
    </HrmPageShell>
  );
}
