import React from "react";
import { ModuleGuard } from "@/app/dashboard/admin/module-access/_components/ModuleGuard";

/**
 * Every Association Management screen sits behind the switch (the owner, PLATFORM.md section 4:
 * "off means invisible"). A company without the module, or a staff login without a grant, is sent
 * back to its own dashboard rather than shown the frame of a page it cannot use.
 */
const AssociationsLayout = ({ children }: { children: React.ReactNode }) => (
  <ModuleGuard capability="assoc">{children}</ModuleGuard>
);

export default AssociationsLayout;
