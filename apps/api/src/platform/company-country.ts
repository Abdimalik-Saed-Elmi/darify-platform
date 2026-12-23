import prisma from "@/lib/prisma";
import type { CompanyCountryReader } from "@/business/core/address/company-country-port";

/**
 * The Company's country (brief 17, R10-C3). Platform owns Company; core may not read it, so this is
 * the reader the composition root registers with core's building pin (company-country-port.ts).
 */
export const readCompanyCountry: CompanyCountryReader = async (companyId) => {
  const company = await prisma.company.findFirst({ where: { id: companyId }, select: { country: true } });
  return company?.country ?? null;
};
