// ===== STUB of section E (contract) =====
// Section E owns ensureAssociationAccounts (contract §3, "The association's
// money in books"). Section C writes against the signature below and calls
// nothing else. Integration drops this file in favour of E's, which also
// decides the account codes and kinds. This stub only finds or creates one
// Ledger Account per role, in the association's Book (amendment A7: bookRef,
// opaque; null is the Company's own Book), so the levy run's postings can be
// tested.
import type { Prisma } from "@prisma/client";

type Db = Prisma.TransactionClient;

export type AssociationAccounts = {
  leviesReceivableId: string;
  fundId: string;
  ownerCreditId: string;
  bankAccountId?: string;
  /** The association's Book (A7). Every posting to these accounts carries it. */
  bookRef: string;
};

/** The stub's Book reference for an association. E decides the real one. */
export const associationBookRef = (associationId: string) => `assoc:${associationId}`;

const ROLES = [
  { role: "LEVIES_RECEIVABLE", kind: "ASSET", name: "Levies Receivable" },
  { role: "FUND", kind: "LIABILITY", name: "Association Fund" },
  { role: "OWNER_CREDIT", kind: "LIABILITY", name: "Owner Credit" },
] as const;

export async function ensureAssociationAccounts(
  db: Db,
  input: { companyId: string; associationId: string },
): Promise<AssociationAccounts> {
  const bookRef = associationBookRef(input.associationId);
  const ids: Record<string, string> = {};
  for (const r of ROLES) {
    const uniqueKey = `${input.companyId}:assoc:${input.associationId}:${r.role}`;
    const found = await db.ledgerAccount.findFirst({ where: { uniqueKey }, select: { id: true } });
    ids[r.role] =
      found?.id ??
      (
        await db.ledgerAccount.create({
          data: { companyId: input.companyId, kind: r.kind, name: r.name, uniqueKey, isBuiltIn: true, bookRef },
          select: { id: true },
        })
      ).id;
  }
  return { leviesReceivableId: ids.LEVIES_RECEIVABLE, fundId: ids.FUND, ownerCreditId: ids.OWNER_CREDIT, bookRef };
}
