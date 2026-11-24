import prisma from "@/lib/prisma";

export async function assertTenantInCompany(
  tenantId: string,
  companyId: string,
) {
  return prisma.tenant.findFirst({
    where: {
      id: tenantId,
      companyId,
      isDeleted: false,
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
        },
      },
    },
  });
}
