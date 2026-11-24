"use client";

import { HrmPageShell } from "../_components/HrmPageShell";
import { PayrollList } from "./_components/List";

export default function PayrollsPage() {
  return (
    <HrmPageShell>
      <PayrollList />
    </HrmPageShell>
  );
}
