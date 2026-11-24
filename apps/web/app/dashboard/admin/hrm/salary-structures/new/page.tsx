"use client";

import { HrmPageShell } from "../../_components/HrmPageShell";
import { SalaryStructureForm } from "../_components/SalaryStructureForm";

export default function NewSalaryStructurePage() {
  return (
    <HrmPageShell>
      <SalaryStructureForm mode="create" />
    </HrmPageShell>
  );
}
