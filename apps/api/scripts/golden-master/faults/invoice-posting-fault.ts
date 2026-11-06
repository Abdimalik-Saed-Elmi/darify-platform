/**
 * Fault injection for the M4 alarm (Tier 2), used as GM_BEFORE_EXERCISE:
 *
 *   GM_BEFORE_EXERCISE=scripts/golden-master/faults/invoice-posting-fault.ts \
 *     npm run golden-master:run -- --from-seed <seed> --out <dir>
 *
 * The FIRST Invoice journal planned after the seed (the scenario's manual Invoice for
 * Waberi Heights 305, created through POST /financial/invoices) throws once, as a books
 * posting fault would. Invoice creation catches that in syncInvoiceBooksNow and carries on,
 * so the request still succeeds and the Invoice is left unposted until its next change (here,
 * the WaafiPay payment W03 re-syncs it). Every later call runs the real plan.
 *
 * It changes no data and no code on disk: it replaces one export of the in-process module.
 * Run it against both the parent and the candidate commit; the difference between those two
 * runs is the alarm the candidate raises, and nothing else.
 */
import type { PrismaClient } from "@prisma/client";

export const FAULT_MESSAGE = "GM fault injection: the books posting of this Invoice failed";

export default async function invoicePostingFault(_client: PrismaClient): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const plans = require("../../../src/services/books/rent-posting-plans") as Record<string, unknown>;
  const real = plans.planInvoiceJournal as (...args: unknown[]) => unknown;
  let fired = false;
  plans.planInvoiceJournal = (...args: unknown[]) => {
    if (!fired) {
      fired = true;
      throw new Error(FAULT_MESSAGE);
    }
    return real(...args);
  };
  console.log("  fault injected: the first Invoice journal plan after the seed throws once");
}
