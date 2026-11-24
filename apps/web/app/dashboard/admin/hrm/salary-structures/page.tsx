"use client";

import { HrmPageShell } from "../_components/HrmPageShell";
import { SalaryStructureList } from "./_components/List";

export default function SalaryStructuresPage() {
  return (
    <HrmPageShell>
      <SalaryStructureList />
    </HrmPageShell>
  );
}
