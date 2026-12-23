/**
 * #223: TWO REQUESTS THAT ARE BOTH THE FIRST TO NEED A ROW. The same cases on both engines:
 * books-first-use.race.postgres.test.ts and books-first-use.mongo.test.ts each give this module their real client.
 *
 * Side A is held after its transaction's work, before it commits, until side B has met A's uncommitted row
 * (src/test-support/pg-race.ts): on PostgreSQL B is then waiting on A's lock, on MongoDB B's attempt has been refused.
 * Every case asserts MongoDB's answer: both requests do their work, and the row they share exists once.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { hexId, race, record, type Raw } from "./pg-race";

export type FirstUseEngine = { name: "postgres" | "mongo"; prisma: PrismaClient; raw: Raw; schema: string };
type Tx = import("@prisma/client").Prisma.TransactionClient;
type Reply = { status: number; body: Record<string, unknown> };

const day = (m: number, d: number) => new Date(Date.UTC(2026, m - 1, d));

export function booksFirstUseCases(engine: () => FirstUseEngine): void {
  let C: string;
  let n = 0;
  const id = () => hexId(0xb00c0000 + ++n);
  const db = () => engine().prisma;
  const collide = <A, B>(a: () => Promise<A>, b: () => Promise<B>) => race(engine().raw, engine().schema, a, b);
  const note = (name: string, data: unknown) => record(`${engine().name}-${name}`, data);
  const inMoneyTransaction = async <T>(work: (tx: Tx) => Promise<T>) =>
    (await import("@/services/financial/cash-and-bank-posting.service")).withCashAndBankTransaction(work);

  beforeEach(async () => {
    C = (await db().company.create({ data: { name: "First Use Homes (invented)", phone: "+252610000000", email: `first.use.${process.pid}.${++n}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
  });

  const booksStarted = () => db().booksSettings.create({ data: { companyId: C, booksStartDate: day(1, 1) } });
  /** An open Invoice of 100, all water (no rent: no Owner, no fee). */
  const invoice = async (tenantId = id(), unitId = id()) =>
    db().invoice.create({ data: { companyId: C, invoiceNumber: `FU-${++n}`, tenantId, unitId, totalAmount: 100, rentAmount: 0, waterAmount: 100, balance: 100, invoiceDate: day(3, 1), dueDate: day(3, 5), periodStartDate: day(3, 1), periodEndDate: day(3, 31) } });

  const books = async () => {
    const accounts = await db().ledgerAccount.findMany({ where: { companyId: C }, select: { uniqueKey: true } });
    const entries = await db().journalEntry.findMany({ where: { companyId: C }, select: { sourceType: true, sourceId: true, totalAmount: true } });
    return {
      accounts: accounts.map((a) => a.uniqueKey.slice(a.uniqueKey.indexOf(":") + 1)).sort(),
      entries: entries.map((e) => ({ source: e.sourceType, of: e.sourceId, total: e.totalAmount })),
      postingFailures: await db().postingFailure.findMany({ where: { companyId: C }, select: { operation: true, errorName: true } }),
    };
  };

  it("1. two Invoices posted at once: both are in the books, their Ledger Accounts exist once, no PostingFailure", async () => {
    await booksStarted();
    const [i1, i2] = [await invoice(), await invoice()];
    const { syncInvoiceBooksNow } = await import("@/services/financial/rent-postings.service");
    const out = await collide(() => syncInvoiceBooksNow(C, i1.id), () => syncInvoiceBooksNow(C, i2.id));
    const after = await books();
    note("1-two-invoices", { ...out, after });
    expect(after.postingFailures).toEqual([]);
    expect(after.entries.map((e) => e.of).sort()).toEqual([i1.id, i2.id].sort());
    expect(new Set(after.accounts).size).toBe(after.accounts.length);
    expect(out.attempts.B).toBeGreaterThan(1); // the two did collide
  });

  it("2. two Payments at once (each posts inside its own transaction): both are saved and in the books", async () => {
    await booksStarted();
    const tenant = await db().tenant.create({ data: { companyId: C, displayName: "First Use Tenant" } });
    const method = await db().paymentMethod.create({ data: { companyId: C, name: "Cash" } });
    const user = await db().user.create({ data: { name: "First Use Admin", email: `first.use.admin.${process.pid}.${++n}@example.test`, password: "not-a-login", role: "ADMIN", companyId: C } as never });
    const { createPayment } = await import("@/business/pm/payments/infrastructure/payment-handlers");
    const till = (name: string) => db().account.create({ data: { companyId: C, name, type: "CASH", balance: 0, bookRef: null } });
    // Two tills and two typed receipt numbers: the two transactions share no row before the Ledger Accounts.
    const pay = async (k: string) => {
      const [inv, account] = [await invoice(tenant.id), await till(`Till ${k}`)];
      return async (): Promise<Reply> => {
        const reply: Reply = { status: 200, body: {} };
        const res = { status(c: number) { reply.status = c; return res; }, json(b: Record<string, unknown>) { reply.body = b; return res; } };
        const body = { invoiceId: inv.id, tenantId: tenant.id, amount: 100, paymentMethodId: method.id, accountId: account.id, paymentMonth: "2026-03", paidAt: "2026-03-10T09:00:00.000Z", receiptNumber: `FU-R-${k}` };
        await createPayment({ user: { id: user.id, companyId: C, role: "ADMIN" }, body, params: {}, query: {} } as never, res as never);
        return reply;
      };
    };
    const out = await collide(await pay("A"), await pay("B"));
    const after = await books();
    const payments = await db().financialPayment.findMany({ where: { companyId: C }, select: { id: true, amount: true } });
    const tills = (await db().account.findMany({ where: { companyId: C }, select: { balance: true } })).map((a) => a.balance);
    note("2-two-payments", { ...out, after, payments, tills });
    expect([out.a, out.b].map((s) => (s.ok ? s.value.status : s.error))).toEqual([201, 201]);
    expect(payments.map((p) => p.amount)).toEqual([100, 100]);
    expect(tills).toEqual([100, 100]);
    expect(after.entries.filter((e) => e.source === "PAYMENT").map((e) => e.of).sort()).toEqual(payments.map((p) => p.id).sort());
    expect(after.postingFailures).toEqual([]);
    expect(new Set(after.accounts).size).toBe(after.accounts.length);
    expect(out.attempts.B).toBeGreaterThan(1);
  });

  it("3. the Company's books settings, first needed by two money transactions at once: one row, and both use it", async () => {
    const { ensureBooksSettings } = await import("@/services/books/books.service");
    const take = () => inMoneyTransaction(async (tx) => (await ensureBooksSettings(tx, C)).id);
    const out = await collide(take, take);
    const rows = await db().booksSettings.findMany({ where: { companyId: C }, select: { id: true } });
    note("3-books-settings", { ...out, rows });
    expect(rows).toHaveLength(1);
    expect([out.a, out.b].map((s) => (s.ok ? s.value : s.error))).toEqual([rows[0].id, rows[0].id]);
    expect(out.attempts.B).toBeGreaterThan(1);
  });

  it("4. a Unit's letting guard, first claimed by two owner charges at once: one guard, claimed twice", async () => {
    const building = await db().building.create({ data: { companyId: C, name: "First Use Heights" } });
    const unit = await db().unit.create({ data: { companyId: C, buildingId: building.id, unitNumber: "101", floorNumber: 1 } });
    const { openPmBuildingAttachment } = await import("@/business/pm/building-attachment.service");
    await openPmBuildingAttachment(db(), { companyId: C, buildingId: building.id, effectiveFrom: day(1, 1), ownerRecorded: false });
    const { claimOwnerChargeUnit } = await import("@/services/owner-charge.service");
    const claim = () => inMoneyTransaction((tx) => claimOwnerChargeUnit(tx, C, unit.id));
    const out = await collide(claim, claim);
    const guards = await db().unitLettingGuard.findMany({ where: { companyId: C }, select: { id: true, version: true } });
    note("4-letting-guard", { ...out, guards });
    expect([out.a, out.b].map((s) => (s.ok ? "done" : s.error))).toEqual(["done", "done"]);
    expect(guards).toEqual([{ id: unit.id, version: 2 }]);
    expect(out.attempts.B).toBeGreaterThan(1);
  });

  describe("what must not change", () => {
    it("5. outside a transaction the loser still reads the winner's row (no retry is needed or made)", async () => {
      const { createLedgerAccount } = await import("@/services/books/books.service");
      const seed = { uniqueKey: `${C}:outside`, kind: "REVENUE", name: "Outside", code: "4999", systemKey: null, cashAndBankAccountId: null, isBuiltIn: false } as Parameters<typeof createLedgerAccount>[2];
      const [a, b] = [await createLedgerAccount(db(), C, seed), await createLedgerAccount(db(), C, seed)];
      expect(b.id).toBe(a.id);
    });

    it("6. a real duplicate inside a money transaction is still P2002, tried once", async () => {
      await db().expenseCategory.create({ data: { companyId: C, name: "Twice", isActive: true, isDeleted: false } });
      let tries = 0;
      const err = await inMoneyTransaction(async (tx) => {
        tries++;
        return tx.expenseCategory.create({ data: { companyId: C, name: "Twice", isActive: true, isDeleted: false } });
      }).then(() => null, (e: unknown) => e as { code?: string });
      expect(err?.code).toBe("P2002");
      expect(tries).toBe(1);
    });
  });

  it("7. two Owner Invoices post in plain transactions (no retry runner): the second is refused with a write conflict, whole", async () => {
    await booksStarted();
    const { postOwnerInvoiceIssued } = await import("@/services/books/owner-postings.service");
    const issue = (k: string) => {
      const inv = { id: id(), invoiceNumber: `FU-OI-${k}`, ownerId: id(), invoiceDate: day(3, 1) };
      return () => db().$transaction((tx) => postOwnerInvoiceIssued(tx, { companyId: C, invoice: inv, lines: [{ amount: 50 }] }));
    };
    const out = await collide(issue("A"), issue("B"));
    const after = await books();
    note("7-owner-invoices-plain-transaction", { ...out, after });
    expect(out.a.ok).toBe(true);
    expect(out.b.ok ? "posted" : out.b.error.code).toBe("P2034"); // MongoDB's answer
    expect(after.entries).toHaveLength(1);
    expect(new Set(after.accounts).size).toBe(after.accounts.length);
  });
}
