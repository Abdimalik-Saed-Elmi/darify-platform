"use client";

import { use } from "react";
import { UtilityCompanyForm } from "../../_components/UtilityCompanyForm";

export default function EditUtilityCompanyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return <UtilityCompanyForm mode="edit" companyId={id} />;
}
