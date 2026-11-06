/**
 * Fault injection for the M9 probe (Tier 2), used as GM_BEFORE_EXERCISE:
 *
 *   GM_BEFORE_EXERCISE=scripts/golden-master/faults/m9-unposted-probe-invoice.ts \
 *     npm run golden-master:run -- --from-seed <seed> --out <dir>
 *
 * Every Invoice journal plan for Waberi Heights 305 that carries no Security Deposit throws.
 * Only the M9 probe's April invoice matches (305's March invoice carries a deposit). Its creation
 * swallows the failure (syncInvoiceBooksNow), so the invoice exists but is NOT in the books: the
 * one state in which today's DELETE /invoices/:id removes the row. Run it against both the parent
 * and the candidate commit; the difference between the two runs is M9's.
 */
import type { PrismaClient } from "@prisma/client";

export const FAULT_MESSAGE = "GM fault injection: the M9 probe invoice is not posted";

export default async function m9UnpostedProbeInvoice(client: PrismaClient): Promise<void> {
  const unit = await client.unit.findFirstOrThrow({ where: { unitNumber: "305", building: { name: "Waberi Heights" } }, select: { id: true } });
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const plans = require("../../../src/services/books/rent-posting-plans") as Record<string, unknown>;
  const real = plans.planInvoiceJournal as (input: { unitId?: string | null; charges: Record<string, number> }) => unknown;
  plans.planInvoiceJournal = (input: { unitId?: string | null; charges: Record<string, number> }) => {
    if (input.unitId === unit.id && !(input.charges.SECURITY_DEPOSIT > 0)) throw new Error(FAULT_MESSAGE);
    return real(input);
  };
  console.log("  fault injected: Invoice journal plans for Waberi Heights 305 without a deposit throw");
}
