import { resolveCompanyAccess } from "@/utils/company-access";
import type { CompanyWritability } from "@/business/core/facility/application/create-facility";

/**
 * Platform's answer to core's question "may this Company write?" (issue #103).
 *
 * Read-only mode is platform's: the Company, its switch and its membership. It is the same function
 * authenticate uses to set req.companyAccess, which the route's requireWritableCompany refuses on, so
 * the route and the service give one answer. Core declares the port; platform implements it; the
 * composition root binds the two (platform reads core, core reads only kernel - areas.ts).
 */
export const companyWritability: CompanyWritability = {
  async readOnlyReason(companyId: string): Promise<string | null> {
    const access = await resolveCompanyAccess(companyId);
    return access.readOnly ? access.reason ?? "READ_ONLY" : null;
  },
};
