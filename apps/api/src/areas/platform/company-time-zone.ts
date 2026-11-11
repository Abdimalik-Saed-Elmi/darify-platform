import type { CompanyTimeZoneReader } from "@/areas/core/unit-handover";

/**
 * Brief 14 G8 (R9-32c): the Company's zone for a core service that may not read platform's Company
 * itself (areas.ts: core reads only kernel). Platform may read Company, so the reader lives here and
 * the composition root (src/routes/admin/unit/UnitHandover.Routes.ts) hands it in as a port, the way
 * pm's tenancy disclosure is. It returns the stored text as it is; the core service resolves it
 * (`resolveCompanyTimeZone`: a missing or unknown name reads as Africa/Mogadishu, R10-G2 default).
 */
export const readCompanyTimeZone: CompanyTimeZoneReader = async (db, companyId) => {
  const company = await db.company.findFirst({ where: { id: companyId, isDeleted: false }, select: { timezone: true } });
  return company?.timezone ?? null;
};
