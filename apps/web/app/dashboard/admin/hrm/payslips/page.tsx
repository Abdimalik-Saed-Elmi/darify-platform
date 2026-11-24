"use client";

import { HrmPageShell } from "../_components/HrmPageShell";
import { PayslipList } from "./_components/List";

export default function PayslipsPage() {
  return (
    <HrmPageShell>
      <PayslipList />
    </HrmPageShell>
  );
}
