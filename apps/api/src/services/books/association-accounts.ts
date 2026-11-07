// ===== STUB of section E (contract) =====
// Interface-identical to section E's file at spike/b8-e-assoc-statements-fund
// @ b05c6b1 (exports, input and return shape). It cannot be byte-identical:
// E's version writes `bookRef` on LedgerAccount and Account, fields E adds to
// the books schema, which this branch does not have. So this stub keeps every
// account in the Company's Book. Integration takes E's file in place of this
// one, together with E's schema and books.service changes.
import type { Prisma } from "@prisma/client";
import { ensureCashAndBankLedgerAccount } from "./books.service";

type Db = Prisma.TransactionClient;

export const ASSOCIATION_ACCOUNT = {
  LEVIES_RECEIVABLE: "LEVIES_RECEIVABLE",
  FUND: "FUND",
  OWNER_CREDIT: "OWNER_CREDIT",
} as const;
export type AssociationAccountRole = (typeof ASSOCIATION_ACCOUNT)[keyof typeof ASSOCIATION_ACCOUNT];

const DEFS: readonly { role: AssociationAccountRole; kind: "ASSET" | "LIABILITY"; name: string }[] = [
  { role: "LEVIES_RECEIVABLE", kind: "ASSET", name: "Levies Receivable" },
  { role: "FUND", kind: "LIABILITY", name: "Association Fund" },
  { role: "OWNER_CREDIT", kind: "LIABILITY", name: "Owner Credit" },
];

export function associationBookRef(associationId: string): string {
  return `assoc:${associationId}`;
}

export function associationLedgerUniqueKey(companyId: string, associationId: string, role: AssociationAccountRole): string {
  return `${companyId}:assoc:${associationId}:${role}`;
}

export type AssociationAccounts = {
  bookRef: string;
  leviesReceivableId: string;
  fundId: string;
  ownerCreditId: string;
  /** The bank's Ledger Account (the Cash & Bank mirror of moneyAccountId). */
  bankAccountId?: string;
  /** The books money Account itself (Account.id), for cash & bank postings. */
  moneyAccountId?: string;
};

export async function ensureAssociationAccounts(
  db: Db,
  input: { companyId: string; associationId: string; moneyAccountId?: string | null; associationName?: string | null },
): Promise<AssociationAccounts> {
  const ids = {} as Record<AssociationAccountRole, string>;
  const suffix = input.associationName?.trim() ? ` – ${input.associationName.trim()}` : "";
  for (const d of DEFS) {
    const uniqueKey = associationLedgerUniqueKey(input.companyId, input.associationId, d.role);
    const found = await db.ledgerAccount.findFirst({ where: { companyId: input.companyId, uniqueKey }, select: { id: true } });
    ids[d.role] =
      found?.id ??
      (
        await db.ledgerAccount.create({
          data: {
            companyId: input.companyId,
            kind: d.kind,
            name: `${d.name}${suffix}`.slice(0, 80),
            code: null,
            systemKey: null,
            cashAndBankAccountId: null,
            uniqueKey,
            isBuiltIn: true,
            isActive: true,
          },
          select: { id: true },
        })
      ).id;
  }
  const out: AssociationAccounts = {
    bookRef: associationBookRef(input.associationId),
    leviesReceivableId: ids.LEVIES_RECEIVABLE,
    fundId: ids.FUND,
    ownerCreditId: ids.OWNER_CREDIT,
  };
  if (input.moneyAccountId) {
    out.bankAccountId = (await ensureCashAndBankLedgerAccount(db, input.companyId, input.moneyAccountId)).id;
    out.moneyAccountId = input.moneyAccountId;
  }
  return out;
}
