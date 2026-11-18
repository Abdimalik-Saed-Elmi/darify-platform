import Layout from "@/app/sidebar/_components/Layout";
import React from "react";

export default function TenantLayout({ children }: { children: React.ReactNode }) {
  return <Layout chrome="client">{children}</Layout>;
}
