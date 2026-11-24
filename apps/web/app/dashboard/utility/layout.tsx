import Layout from "@/app/sidebar/_components/Layout";
import { UtilityActiveCompanyBootstrap } from "./_components/UtilityActiveCompanyBootstrap";

export default function UtilityLayout({ children }: { children: React.ReactNode }) {
  return (
    <Layout chrome="client">
      <UtilityActiveCompanyBootstrap />
      {children}
    </Layout>
  );
}
