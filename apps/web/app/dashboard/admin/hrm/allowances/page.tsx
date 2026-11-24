"use client";

import { HrmPageShell } from "../_components/HrmPageShell";
import { AllowanceList } from "./_components/List";

export default function AllowancesPage() {
  return (
    <HrmPageShell>
      <AllowanceList />
    </HrmPageShell>
  );
}
