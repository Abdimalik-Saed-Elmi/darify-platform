import { UserRole } from '@prisma/client';
import prisma from '@/lib/prisma';

/**
 * User recorded as creator on `SmsMessage` rows. Uses the explicit sender when
 * given, otherwise the company's oldest active ADMIN (automated sends).
 */
export async function resolveSmsActorUserId(
  companyId: string,
  explicit?: string | null,
): Promise<string | undefined> {
  if (explicit) return explicit;
  const u = await prisma.user.findFirst({
    where: {
      companyId,
      role: UserRole.ADMIN,
      isDeleted: false,
      isActive: true,
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  return u?.id;
}
