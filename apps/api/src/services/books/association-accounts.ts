// ===== STUB of section E (contract) =====
// Brief 8 contract §3: section E owns `ensureAssociationAccounts` and the
// account codes. Section D writes against this interface only; integration
// takes E's file in place of this one. The names and codes below are
// placeholders, not a decision. Amendment A7: E creates these in the
// association's own Book; this stub has no `bookRef` field to write, so it
// only returns the reference.
import type { Prisma } from "@prisma/client";

type Db = Prisma.TransactionClient;

export type AssociationAccounts = {
  leviesReceivableId: string;
  fundId: string;
  /** Money an owner paid beyond what was owed: a liability, never income. */
  ownerCreditId: string;
  bankAccountId?: string;
  /** Amendment A7: the association's own Book; every posting for it carries this. */
  bookRef: string;
};

const SEEDS = [
  { slot: "leviesReceivableId", key: "LEVIES_RECEIVABLE", kind: "ASSET", name: "Levies Receivable" },
  { slot: "fundId", key: "FUND", kind: "LIABILITY", name: "Association Fund" },
  { slot: "ownerCreditId", key: "OWNER_CREDIT", kind: "LIABILITY", name: "Owner Credit" },
] as const;

/** The association's Ledger Accounts (created if missing). */
export async function ensureAssociationAccounts(
  db: Db,
  input: { companyId: string; associationId: string },
): Promise<AssociationAccounts> {
  const out: Record<string, string> = {};
  for (const s of SEEDS) {
    const uniqueKey = `${input.companyId}:assoc:${input.associationId}:${s.key}`;
    const found = await db.ledgerAccount.findFirst({ where: { uniqueKey }, select: { id: true } });
    out[s.slot] =
      found?.id ??
      (
        await db.ledgerAccount.create({
          data: { companyId: input.companyId, kind: s.kind, name: s.name, uniqueKey, isBuiltIn: false, isActive: true },
          select: { id: true },
        })
      ).id;
  }
  return { ...(out as unknown as Omit<AssociationAccounts, "bookRef">), bookRef: `assoc:${input.associationId}` };
}
