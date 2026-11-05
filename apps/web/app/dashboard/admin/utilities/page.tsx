"use client";

import { UtilityPageShell } from "./_components/UtilityPageShell";
import { UtilityCompanyList } from "./_components/List";

export default function UtilitiesPage() {
  return (
    <UtilityPageShell>
      <UtilityCompanyList />
    </UtilityPageShell>
  );
}
