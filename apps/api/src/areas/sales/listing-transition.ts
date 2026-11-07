// ===== STUB of section F (interface) =====
// F owns the Listing and its state machine: `transitionListing(db, { companyId, listingId, to,
// by: "DEAL", now? })` in src/areas/sales/listing.service.ts, with the deal moves LISTED ->
// UNDER_OFFER, UNDER_OFFER -> LISTED (fell through) and UNDER_OFFER -> SOLD (closing), as a
// conditional update. That file is not on G's branch. This stub has F's signature and does nothing;
// G calls it inside each Deal transition's transaction, so a refusal from F's version rolls the Deal
// transition back too. Integration deletes this file and points deal.service.ts at F's export.
import type { Prisma } from "@prisma/client";

export type DealListingMove = "UNDER_OFFER" | "LISTED" | "SOLD";

/** STUB: F's version moves the Listing's state (returning the row, or null if not found), refusing a move from the wrong state. */
export async function transitionListing(
  _db: Prisma.TransactionClient,
  _input: { companyId: string; listingId: string; to: DealListingMove; by: "DEAL"; now?: Date },
): Promise<null> {
  return null;
}
