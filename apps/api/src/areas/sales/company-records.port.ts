import prisma from "@/lib/prisma";
import { registerCompanyRecordsPort } from "@/areas/platform/ports/company-records";

/** Sales' answer to "what still names this Company?" (src/areas/platform/ports/company-records.ts). */
export function registerSalesCompanyRecordsPort(): void {
  registerCompanyRecordsPort("sales", async (companyId) => [{ label: "deal", count: await prisma.deal.count({ where: { companyId } }) }]);
}
