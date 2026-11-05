"use client";

import { use } from "react";
import { StaffForm } from "../../_components/StaffForm";

export default function EditStaffPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffForm mode="edit" employeeId={id} />;
}
