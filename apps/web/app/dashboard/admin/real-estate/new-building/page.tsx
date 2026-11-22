// Follows: app/dashboard/admin/buildings/new/page.tsx. The same wizard, Real Estate's door.
//
// REAL ESTATE'S OWN DOOR (BUILDINGS-AND-OWNERS.md §10.1 and §4). Inside app/dashboard/admin/real-estate,
// so that folder's ModuleGuard already covers it: a company without the module never reaches it, by
// menu or by URL. The seller is the owner field on the form, required, searched across the whole
// company (§10.2: one owner record, and the kind is the attachment).
"use client";

import { BuildingFormWizard } from "@/app/dashboard/admin/buildings/_components/BuildingFormWizard";

export default function NewSalesBuildingPage() {
  return <BuildingFormWizard mode="create" door="sales" />;
}
