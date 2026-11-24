// Follows: app/dashboard/admin/buildings/new/page.tsx (the one-line page that renders the wizard in
// create mode). This is the SAME form, entered by a different door.
//
// ASSOCIATION MANAGEMENT'S OWN DOOR (BUILDINGS-AND-OWNERS.md §10.1 and §4; the owner's ruling of
// 18 November 2026, 21:10 point 1). The plan's first fault: "a building can only be registered inside
// Property Management, so a company that bought Association Management alone cannot register a
// building without walking through a product it did not buy." This page is that door. It sits inside
// app/dashboard/admin/associations, so the module guard in that folder's layout already applies: a
// company without the module cannot reach it by a typed URL either (off means gone).
//
// There is no second form and no second code path: one BuildingFormWizard, one place a building is
// created. The door only decides which business block is shown, and it is ticked already - "the
// business line is decided by the door the user came through, which they have already chosen by being
// on that screen."
"use client";

import { BuildingFormWizard } from "@/app/dashboard/admin/buildings/_components/BuildingFormWizard";

export default function NewAssociationBuildingPage() {
  return <BuildingFormWizard mode="create" door="assoc" />;
}
