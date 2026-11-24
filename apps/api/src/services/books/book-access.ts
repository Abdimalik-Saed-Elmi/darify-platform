/**
 * Brief 9 SW: may the Company's PM-side books screens show a row of another Book? (books; reads
 * platform only, ADR-041(b).)
 *
 * An association keeps its own Book in the shared ledger tables, tagged `bookRef = "assoc:<id>"`
 * (ADR-009; association-accounts.ts). The Company's own books screens list only the Company's Book
 * (`COMPANY_BOOK`), but several of them also load ONE row by id: a Ledger Account's history, a Journal
 * Entry, a Cash & Bank Account and its statement. Given an association row's id, those answered it,
 * whatever the Company's Entitlement. This is the check they now make on the row they loaded:
 *
 *   - the Company's own Book (no `bookRef`): always visible, and the store is not read at all, so
 *     every PM answer is unchanged (the golden master holds no `bookRef` row);
 *   - a Module's Book: visible only while the Company may use that Module in this mode (layers 0 and
 *     1: released, and Current Use allows it - full or none, with no half-state since 16 Nov 2026);
 *   - a Book reference no catalogue row claims: never (fail closed).
 *
 * A row that is not visible is answered exactly as a row that does not exist (Plan p.27: "the record
 * simply does not appear"), through each caller's existing not-found path.
 */
import prisma from "@/lib/prisma";
import { capabilityOfBookRef } from "@/areas/platform/entitlements/catalogue";
import { companyMayUse } from "@/areas/platform/access/module-access";
import type { AccessMode } from "@/areas/platform/entitlements/current-use";

export async function bookRowVisible(companyId: string | null | undefined, bookRef: string | null | undefined, mode: AccessMode): Promise<boolean> {
  const capability = capabilityOfBookRef(bookRef);
  if (capability === null) return true;
  if (capability === "unknown") return false;
  return companyMayUse(capability, companyId, mode);
}

type RefRow = { bookRef: string | null } | null;
type RefReader = { findFirst: (args: { where: { id: string; companyId: string }; select: { bookRef: true } }) => Promise<RefRow> };

/**
 * Is the row with this id visible? `bookRef` is hidden from whole-row reads by FROZEN_RESPONSE_OMIT
 * (src/lib/prisma-client-options.ts), so it is read here by an explicit select, and nothing about the
 * caller's own query or response changes. A row that does not exist answers true: the caller's own
 * not-found path answers it, as before.
 */
async function idVisible(reader: RefReader, companyId: string, id: string, mode: AccessMode): Promise<boolean> {
  const row = await reader.findFirst({ where: { id, companyId }, select: { bookRef: true } });
  return row ? bookRowVisible(companyId, row.bookRef, mode) : true;
}

export const ledgerAccountVisible = (companyId: string, id: string, mode: AccessMode) => idVisible(prisma.ledgerAccount as unknown as RefReader, companyId, id, mode);
export const journalEntryVisible = (companyId: string, id: string, mode: AccessMode) => idVisible(prisma.journalEntry as unknown as RefReader, companyId, id, mode);
export const cashAndBankAccountVisible = (companyId: string, id: string, mode: AccessMode) => idVisible(prisma.account as unknown as RefReader, companyId, id, mode);
