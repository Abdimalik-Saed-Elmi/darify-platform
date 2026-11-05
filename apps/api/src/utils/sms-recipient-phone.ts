import prisma from "@/lib/prisma";

/** Prefer linked User.phone; fallback Tenant.contactPhone for tenant-linked profiles. */
export async function resolveUserPhoneForSms(
  companyId: string,
  userId: string,
): Promise<string | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, companyId, isDeleted: false },
    select: { phone: true },
  });
  const direct = user?.phone?.trim();
  if (direct) return direct;

  const tenant = await prisma.tenant.findFirst({
    where: {
      userId,
      companyId,
      isDeleted: false,
      isActive: true,
    },
    select: { contactPhone: true },
    orderBy: { updatedAt: "desc" },
  });
  const t = tenant?.contactPhone?.trim();
  return t || null;
}
