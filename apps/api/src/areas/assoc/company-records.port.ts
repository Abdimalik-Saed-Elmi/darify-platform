import prisma from "@/lib/prisma";
import { registerCompanyRecordsPort } from "@/areas/platform/ports/company-records";

/**
 * Association Management's answer to "what still names this Company?" (src/areas/platform/ports/company-records.ts).
 * Soft-deleted Associations count: their rows are still there.
 */
export function registerAssocCompanyRecordsPort(): void {
  registerCompanyRecordsPort("assoc", async (companyId) => {
    const byCompany = { where: { companyId } };
    const [associations, levies] = await Promise.all([prisma.association.count(byCompany), prisma.levy.count(byCompany)]);
    return [
      { label: "association", count: associations },
      { label: "levy", count: levies },
    ];
  });
}
