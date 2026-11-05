"use client";

import { HrmPageShell } from "../_components/HrmPageShell";
import { StaffList } from "./_components/List";

export default function StaffPage() {
  return (
    <HrmPageShell>
      <StaffList />
    </HrmPageShell>
  );
}
