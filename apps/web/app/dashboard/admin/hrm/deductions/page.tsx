"use client";

import { HrmPageShell } from "../_components/HrmPageShell";
import { DeductionList } from "./_components/List";

export default function DeductionsPage() {
  return (
    <HrmPageShell>
      <DeductionList />
    </HrmPageShell>
  );
}
