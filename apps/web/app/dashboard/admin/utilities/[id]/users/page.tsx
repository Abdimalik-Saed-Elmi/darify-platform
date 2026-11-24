"use client";

import { use } from "react";
import { UtilityPageShell } from "../../_components/UtilityPageShell";
import { UtilityUserList } from "../../_components/users/List";

export default function UtilityCompanyUsersPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <UtilityPageShell>
      <UtilityUserList companyId={id} />
    </UtilityPageShell>
  );
}
