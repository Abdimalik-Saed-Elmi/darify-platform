"use client";

import { use } from "react";
import { HrmPageShell } from "../../../_components/HrmPageShell";
import { SalaryStructureForm } from "../../_components/SalaryStructureForm";

export default function EditSalaryStructurePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <HrmPageShell>
      <SalaryStructureForm mode="edit" structureId={id} />
    </HrmPageShell>
  );
}
