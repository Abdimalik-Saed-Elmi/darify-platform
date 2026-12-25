import type { Prisma } from "@prisma/client";
import { hiddenSmsRelatedEntityTypes, optionalFieldNotIn } from "@/platform/access/hidden-traces";

/**
 * The messages and the batches of a Company that its SMS lists may hold. The messages of a Module the Company may not read are
 * left out (platform/access/hidden-traces.ts), and so is a batch that holds no other message. A batch with no message yet stays.
 */
export async function visibleSmsWhere(companyId: string): Promise<{ messages: Prisma.SmsMessageWhereInput; batches: Prisma.SmsBatchWhereInput }> {
  const hidden = await hiddenSmsRelatedEntityTypes(companyId);
  if (!hidden.length) return { messages: { companyId }, batches: { companyId } };
  const messages: Prisma.SmsMessageWhereInput = {
    companyId,
    AND: [optionalFieldNotIn<Prisma.SmsMessageWhereInput>("relatedEntityType", hidden, "SmsMessage")],
  };
  const holdsNoHidden: Prisma.SmsBatchWhereInput = { messages: { none: { companyId, relatedEntityType: { in: hidden } } } };
  return { messages, batches: { companyId, AND: [{ OR: [holdsNoHidden, { messages: { some: messages } }] }] } };
}
