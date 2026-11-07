// ===== STUB of section H (contract) =====
// Brief 8 contracts §3: section H owns this file and its real implementation (the title evidence
// chain and double-sale detection). Section G writes against the interface only. This stub lets
// every closing pass, so integration MUST replace this whole file with H's version. Nothing else in
// G depends on how the check works: G calls it before CLOSING -> CLOSED and, on DoubleSaleBlocked,
// keeps the Deal in CLOSING and returns `hold`.
import type { Prisma } from "@prisma/client";

/** The record a human takes to the parties (H's DoubleSaleHold). G only passes it through. */
export type DoubleSaleHoldRecord = { id: string; [field: string]: unknown };

/** Thrown by assertNoDoubleSale when the closing must not proceed. Carries the hold record. */
export class DoubleSaleBlocked extends Error {
  readonly statusCode = 409;
  constructor(
    readonly hold: DoubleSaleHoldRecord,
    message = "This sale is blocked: the unit may already be sold or in sale to someone else",
  ) {
    super(message);
    this.name = "DoubleSaleBlocked";
  }
}

/** STUB: never blocks. H's version checks the unit, coordinates and evidence chain. */
export async function assertNoDoubleSale(
  _db: Prisma.TransactionClient,
  _input: { companyId: string; dealId: string },
): Promise<void> {
  return;
}
