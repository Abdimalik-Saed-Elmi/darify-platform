import { describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { syncInvoiceBooks, recordPaymentInBooks } from "./rent-postings.service";
import { postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import { planPaymentEntries } from "@/services/financial/cash-and-bank-rules";
import { repostSupplierUtilities } from "./supplier-utility-repost.service";
import { BooksRepostGuardMissing, claimBooksRepost, ensureBooksRepostGuard } from "@/services/books/repost-guard";
import { isRetryableWriteConflict } from "@/services/financial/cash-and-bank-rules";
import { emptyCharges, type ChargeAmounts } from "./charges";

/**
 * Ruling D (the owner, 14 November 2026):
 *
 *   "Two processes re-posting one company's supplier bills — build it. Correctness must not depend
 *    on the deployment running one process. 'Today we run one' is true until the day someone scales
 *    it, and on that day nobody re-reads this decision. A supplier balance that can be left wrong
 *    with no alarm is worth four hours whatever the topology is today."
 *
 * The world is the one `supplier-utility.test.ts` uses: a Company whose own electricity provider
 * buys from Blue Sky Energy at 0.33 and sells at 0.40, one Invoice of rent 300 plus 100 kWh, paid
 * in full. Posted before the Provider had a Supplier, so all 40 was Company income; the re-post
 * moves Blue Sky's 33 to the Supplier. Every name and number is invented.
 *
 * WHAT THIS FILE CAN AND CANNOT PROVE — said plainly, because its first version claimed more than
 * it showed and the ledger review caught it (F1).
 *
 * The in-memory client detects a conflict only at COMMIT, and it conflicts on any two overlapping
 * writing transactions rather than on a shared document. So the ledger outcomes below are correct
 * here with or without the claim, and the property the design rests on — that the claim fails
 * FAST, before the work, because another run holds that one document — is structurally invisible
 * to it. **That property is proved in `src/services/books/repost-guard.mongo.test.ts`, against a
 * real mongod, through `claimBooksRepost` and the same transaction runner the re-post uses.**
 *
 * What these cases do hold, and what would break if the claim were deleted: that every transaction
 * of the re-post WRITES the guard (the version count below is one per transaction, and with no
 * claim the document stays at 0), that a contended run does not alarm, that the counters report
 * only committed work, and that the re-post's ledger result is right while the guard is in place.
 */

registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;
const ch = (c: Partial<ChargeAmounts>): ChargeAmounts => ({ ...emptyCharges(), ...c });

async function setup() {
  const db = new FakePrisma();
  db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  db.seed("supplier", { id: "blue", companyId: C, name: "Blue Sky Energy", isActive: true });
  db.seed("utilityCompany", {
    id: "power", parentCompanyId: C, name: "ST-Power supply", type: "ELECTRICITY", isOwnCompanyUtility: true,
    ratePerUnit: 0.4, buyingRate: 0.33, supplierId: null, isDeleted: false,
  });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-09-01"), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 1 });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });

  const ctx = { db, run };
  await issue(ctx);
  await pay(ctx, "p1", 340, ch({ RENT: 300, ELECTRICITY: 40 }), "2026-09-03");

  // The Provider gains its Supplier: the re-post is now due.
  await db.direct.utilityCompany.update({ where: { id: "power" }, data: { supplierId: "blue" } });
  await db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { utilitySupplierVersion: 0 } });
  return ctx;
}
type Ctx = { db: FakePrisma; run: <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T> };

async function issue(ctx: Ctx) {
  ctx.db.seed("invoice", {
    id: "i1",
    companyId: C,
    invoiceNumber: "INV-1",
    tenantId: "t1",
    unitId: "u1",
    buildingId: "b1",
    totalAmount: 340,
    rentAmount: 300,
    securityDepositAmount: null,
    includesSecurityDeposit: false,
    electricityAmount: 40,
    waterAmount: null,
    wasteAmount: null,
    paidAmount: 0,
    balance: 340,
    status: "PENDING",
    dueDate: day("2026-09-05"),
    invoiceDate: day("2026-09-02"),
    isDeleted: false,
  });
  ctx.db.seed("utilityCharge", {
    id: "uc1",
    companyId: C,
    type: "ELECTRICITY",
    utilityCompanyId: "power",
    invoiceId: "i1",
    unitId: "u1",
    leaseId: "l1",
    tenantId: "t1",
    unitsUsed: 100,
    amount: 40,
    periodStart: day("2026-08-01"),
    periodEnd: day("2026-08-31"),
    isDeleted: false,
  });
  await ctx.run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: "i1" }));
}

async function pay(ctx: Ctx, id: string, amount: number, allocation: ChargeAmounts, paidAt: string) {
  await ctx.run(async (tx) => {
    const payment = await tx.financialPayment.create({
      data: {
        id,
        companyId: C,
        invoiceId: "i1",
        unitId: "u1",
        tenantId: "t1",
        amount,
        accountId: "bank",
        paidAt: day(paidAt),
        receiptNumber: `RCT-${id}`,
        allocatedRent: allocation.RENT,
        allocatedDeposit: 0,
        allocatedElectricity: allocation.ELECTRICITY,
        allocatedWater: 0,
        allocatedWaste: 0,
      } as never,
    });
    await postCashAndBank(tx, { companyId: C, entries: planPaymentEntries(payment), referenceType: "PAYMENT", referenceId: payment.id, requireActive: true });
    return recordPaymentInBooks(tx, { companyId: C, payment, allocation });
  });
}


async function balance(ctx: Ctx, systemKey: string) {
  const a = ctx.db.all("ledgerAccount").find((x) => x.systemKey === systemKey)!;
  const t = (await getLedgerTotals(ctx.db.asGlobalClient, C)).get(a.id as string);
  return t ? r2(t.credit - t.debit) : 0;
}

const reversals = (ctx: Ctx) => ctx.db.all("journalEntry").filter((e) => e.reversalOfId).length;
const guardVersion = (ctx: Ctx) => (ctx.db.all("booksRepostGuard").find((g) => g.id === C)?.version as number | undefined) ?? null;

describe("ruling D: two processes may not re-post one Company's supplier bills at once", () => {
  it("every transaction of the re-post claims the Company's guard", async () => {
    const ctx = await setup();
    expect(guardVersion(ctx)).toBeNull();

    const out = await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run });

    expect(out).toEqual({ invoices: 1, payments: 1, failed: 0, contended: 0 });
    // One claim per Invoice transaction, and one for the stamp that writes "done".
    expect(guardVersion(ctx)).toBe(out.invoices + 1);
  });

  it("the guard is made before any transaction, so the claim inside one is an update and not an insert", async () => {
    const ctx = await setup();
    await ensureBooksRepostGuard(ctx.db.asGlobalClient as never, C);
    expect(guardVersion(ctx)).toBe(0);
    // Idempotent: a second process making it at the same moment changes nothing.
    await ensureBooksRepostGuard(ctx.db.asGlobalClient as never, C);
    expect(ctx.db.all("booksRepostGuard")).toHaveLength(1);
    expect(guardVersion(ctx)).toBe(0);
  });

  it("two re-posts running at the same time leave the books exactly as one does", async () => {
    const ctx = await setup();
    const [a, b] = await Promise.all([
      repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run }),
      repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run }),
    ]);

    // Neither run fails, and neither raises an alarm: a conflict is retried, not swallowed.
    expect(a.failed + b.failed).toBe(0);
    expect(ctx.db.all("postingFailure")).toHaveLength(0);

    // The books are what a single run leaves: Blue Sky's 33 out of the Company's utility income,
    // collected into Owed to Suppliers because the Invoice was paid in full.
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(7);
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(33);
    expect(await balance(ctx, "UNCOLLECTED_SUPPLIER_UTILITY")).toBe(0);

    // The proof that nothing was posted twice: one reversal for the Invoice and one for the
    // Payment, exactly as a single run makes, however the two runs interleaved.
    expect(reversals(ctx)).toBe(2);

    // The work was counted once, not twice. Since the ledger review (F9) the counters are added up
    // outside the transaction body, so a rolled-back attempt counts nothing: this says the Invoice
    // was re-posted by one run and the other found nothing to change.
    expect(a.invoices + b.invoices).toBe(1);
  });

  it("a second run started after the first has finished finds nothing due and touches nothing", async () => {
    const ctx = await setup();
    await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run });
    const claimed = guardVersion(ctx);
    const again = await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run });
    expect(again).toEqual({ invoices: 0, payments: 0, failed: 0, contended: 0 });
    // It returns before the guard is even made: no claim, no transaction, no write.
    expect(guardVersion(ctx)).toBe(claimed);
    expect(reversals(ctx)).toBe(2);
  });

  it("a claim with NO guard document is a permanent failure, not a contention dressed as one", async () => {
    const ctx = await setup();
    // Ledger review F7: nothing inside the retry loop re-creates the document, so calling this a
    // write conflict would burn five retries per Invoice and tell an operator to wait for
    // something that will never happen.
    await expect(claimBooksRepost(ctx.db.asGlobalClient as never, C)).rejects.toBeInstanceOf(BooksRepostGuardMissing);
    try {
      await claimBooksRepost(ctx.db.asGlobalClient as never, C);
    } catch (e) {
      expect((e as { code?: string }).code).toBeUndefined();
      expect(isRetryableWriteConflict(e)).toBe(false);
      expect(String((e as Error).message)).toMatch(/guard document for company/);
    }
  });

  it("one Company's guard is not another's", async () => {
    const ctx = await setup();
    await ensureBooksRepostGuard(ctx.db.asGlobalClient as never, C);
    await ensureBooksRepostGuard(ctx.db.asGlobalClient as never, "c2");
    await claimBooksRepost(ctx.db.asGlobalClient as never, C);
    expect(guardVersion(ctx)).toBe(1);
    expect(ctx.db.all("booksRepostGuard").find((g) => g.id === "c2")?.version).toBe(0);
  });
});
