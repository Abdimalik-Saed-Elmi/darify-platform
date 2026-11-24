import React from "react";
import { ModuleGuard } from "@/app/dashboard/admin/module-access/_components/ModuleGuard";

/** The same guard for Real Estate: off means gone, for a typed URL as much as for the sidebar. */
const RealEstateLayout = ({ children }: { children: React.ReactNode }) => (
  <ModuleGuard capability="sales">{children}</ModuleGuard>
);

export default RealEstateLayout;
