import type { Prisma } from "@prisma/client";
import { NotFoundError } from "@/utils/errors";
import { ensureAssociationAccounts, type AssociationAccounts } from "@/services/books/association-accounts";

type Db = Prisma.TransactionClient;

/**
 * The association's accounts, read from its own record: the assoc-side caller
 * of books' `ensureAssociationAccounts`. books may not read `Association`
 * (books reads only core and platform), so the name and the bank money Account
 * (`Association.moneyAccountId`, section B) are read here and passed in.
 * C and D call this when they post a levy or a payment.
 */
export async function associationAccounts(
  db: Db,
  input: { companyId: string; associationId: string },
): Promise<AssociationAccounts & { associationName: string }> {
  const association = await db.association.findFirst({
    where: { id: input.associationId, companyId: input.companyId, isDeleted: false },
    select: { id: true, name: true, moneyAccountId: true },
  });
  if (!association) throw new NotFoundError("Association not found");
  const accounts = await ensureAssociationAccounts(db, {
    companyId: input.companyId,
    associationId: association.id,
    moneyAccountId: association.moneyAccountId,
    associationName: association.name,
  });
  return { ...accounts, associationName: association.name };
}
