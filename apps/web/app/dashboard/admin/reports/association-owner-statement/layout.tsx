import React from "react";
import { ModuleGuard } from "@/app/dashboard/admin/module-access/_components/ModuleGuard";

/**
 * OFF MEANS GONE HERE TOO (the owner, PLATFORM.md section 4) — the one place last night's guard
 * missed, found by a reviewer that had not written it.
 *
 * This report is association data, but it lives under Reports rather than under Associations, so it
 * sat outside the guard on `app/dashboard/admin/associations`. A company without the module would
 * have been sent away from every association screen except this one. His ruling names reports
 * explicitly: "out of the sidebar, off the dashboard, out of search, out of reports."
 */
const AssociationOwnerStatementLayout = ({ children }: { children: React.ReactNode }) => (
  <ModuleGuard capability="assoc">{children}</ModuleGuard>
);

export default AssociationOwnerStatementLayout;
