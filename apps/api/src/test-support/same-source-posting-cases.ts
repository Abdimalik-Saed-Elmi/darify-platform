/**
 * #227: TWO REQUESTS THAT POST THE SAME SOURCE, OR REVERSE THE SAME ENTRY, AT ONCE. The same cases on both engines:
 * same-source-posting.race.postgres.test.ts and same-source-posting.mongo.test.ts each give this module their real
 * client. Side A is held before it commits until side B has met its uncommitted entry (src/test-support/pg-race.ts).
 * The chart of accounts exists beforehand, so the only thing the two can lose to each other is the entry itself.
 * Every case asserts MongoDB's answer: both requests do their work, the source has one active entry, equal to what
 * the source says now, and nothing is reported as a PostingFailure.
 */
import { beforeEach, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { hexId, race, record, type Raw } from "./pg-race";

export type PostingEngine = { name: "postgres" | "mongo"; prisma: PrismaClient; raw: Raw; schema: string };
type Tx = import("@prisma/client").Prisma.TransactionClient;

const day = (m: number, d: number) => new Date(Date.UTC(2026, m - 1, d));

export function sameSourcePostingCases(engine: () => PostingEngine): void {
  let C: string;
  let tenant: string;
  let method: string;
  let admin: string;
  let n = 0;
  const db = () => engine().prisma;
  const inMoneyTransaction = async <T>(work: (tx: Tx) => Promise<T>) =>
    (await import("@/services/financial/cash-and-bank-posting.service")).withCashAndBankTransaction(work);

  beforeEach(async () => {
    const tag = `${process.pid}.${++n}`;
    C = (await db().company.create({ data: { name: "Same Source Homes (invented)", phone: "+252610000000", email: `same.source.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    await db().booksSettings.create({ data: { companyId: C, booksStartDate: day(1, 1) } });
    await (await import("@/services/books/books.service")).ensureChartOfAccounts(db(), C);
    tenant = (await db().tenant.create({ data: { companyId: C, displayName: "Same Source Tenant" } })).id;
    method = (await db().paymentMethod.create({ data: { companyId: C, name: "Cash" } })).id;
    admin = (await db().user.create({ data: { name: "Same Source Admin", email: `same.source.admin.${tag}@example.test`, password: "not-a-login", role: "ADMIN", companyId: C } as never })).id;
  });

  const invoice = () =>
    db().invoice.create({ data: { companyId: C, invoiceNumber: `SS-${++n}`, tenantId: tenant, unitId: hexId(0x5a0000 + ++n), totalAmount: 100, rentAmount: 0, waterAmount: 100, balance: 100, invoiceDate: day(3, 1), dueDate: day(3, 5), periodStartDate: day(3, 1), periodEndDate: day(3, 31) } });
  const changeTo = (id: string, amount: number) => db().invoice.update({ where: { id }, data: { totalAmount: amount, waterAmount: amount, balance: amount } });
  const poster = async (id: string) => {
    const { syncInvoiceBooksNow } = await import("@/services/financial/rent-postings.service");
    return () => syncInvoiceBooksNow(C, id).then(() => "done");
  };
  const till = (name: string) => db().account.create({ data: { companyId: C, name, type: "CASH", balance: 0, bookRef: null } });
  const payer = async (invoiceId: string, k: string, amount: number) => {
    const account = await till(`Till ${k}`);
    const { createPayment } = await import("@/business/pm/payments/infrastructure/payment-handlers");
    return async (): Promise<number> => {
      let status = 200;
      const res = { status(c: number) { status = c; return res; }, json() { return res; } };
      const body = { invoiceId, tenantId: tenant, amount, paymentMethodId: method, accountId: account.id, paymentMonth: "2026-03", paidAt: "2026-03-10T09:00:00.000Z", receiptNumber: `SS-R-${n}-${k}` };
      await createPayment({ user: { id: admin, companyId: C, role: "ADMIN" }, body, params: {}, query: {} } as never, res as never);
      return status;
    };
  };

  const state = async () => {
    const entries = await db().journalEntry.findMany({ where: { companyId: C }, select: { sourceType: true, sourceId: true, totalAmount: true, reversedAt: true, reversalOfId: true } });
    const kind = (e: (typeof entries)[number]) => (e.reversalOfId ? "reversal" : e.reversedAt ? "reversed" : "active");
    return {
      entries: entries.map((e) => `${e.sourceType} ${e.totalAmount} ${kind(e)}`).sort(),
      invoices: (await db().invoice.findMany({ where: { companyId: C }, select: { paidAmount: true, balance: true } })),
      payments: (await db().financialPayment.findMany({ where: { companyId: C }, select: { amount: true } })).map((p) => p.amount).sort(),
      tills: (await db().account.findMany({ where: { companyId: C }, select: { balance: true } })).map((a) => a.balance).sort(),
      postingFailures: await db().postingFailure.findMany({ where: { companyId: C }, select: { operation: true, errorName: true } }),
    };
  };
  const collide = async <A, B>(name: string, a: () => Promise<A>, b: () => Promise<B>) => {
    const out = await race(engine().raw, engine().schema, a, b);
    const after = await state();
    record(`${engine().name}-${name}`, { ...out, after });
    const answers = [out.a, out.b].map((s) => (s.ok ? s.value : `${s.error.code ?? ""} ${s.error.message}`));
    return { answers, after, triesOfB: out.attempts.B };
  };
  const expectCollided = (tries: number) => expect(tries).toBeGreaterThan(1);

  it("1. one Invoice first posted twice at once: one active entry", async () => {
    const inv = await invoice();
    const post = await poster(inv.id);
    const { answers, after, triesOfB } = await collide("1-first-post", post, post);
    expect(after).toMatchObject({ entries: ["INVOICE 100 active"], postingFailures: [] });
    expect(answers).toEqual(["done", "done"]);
    expectCollided(triesOfB);
  });

  it("2. one changed Invoice re-posted twice at once: reversed once, one active entry", async () => {
    const inv = await invoice();
    const post = await poster(inv.id);
    await post();
    await changeTo(inv.id, 130);
    const { after, triesOfB } = await collide("2-repost", post, post);
    expect(after).toMatchObject({ entries: ["INVOICE 100 reversal", "INVOICE 100 reversed", "INVOICE 130 active"], postingFailures: [] });
    expectCollided(triesOfB);
  });

  it("3. the second request holds newer lines: the books end at the Invoice's newest amount", async () => {
    const inv = await invoice();
    const post = await poster(inv.id);
    const { after, triesOfB } = await collide("3-newer-lines", post, async () => {
      await changeTo(inv.id, 150); // while the first, which read 100, has not committed
      return post();
    });
    expect(after).toMatchObject({ entries: ["INVOICE 100 reversal", "INVOICE 100 reversed", "INVOICE 150 active"], postingFailures: [] });
    expectCollided(triesOfB);
  });

  it("4. two part Payments on an Invoice not yet in the books: both are taken", async () => {
    const inv = await invoice();
    const { answers, after, triesOfB } = await collide("4-two-payments", await payer(inv.id, "A", 40), await payer(inv.id, "B", 60));
    expect(answers).toEqual([201, 201]);
    expect(after).toEqual({ entries: ["INVOICE 100 active", "PAYMENT 40 active", "PAYMENT 60 active"], invoices: [{ paidAmount: 100, balance: 0 }], payments: [40, 60], tills: [40, 60], postingFailures: [] });
    expectCollided(triesOfB);
  });

  const paidForty = (invoiceEntries: string[], total: number) => ({ entries: [...invoiceEntries, "PAYMENT 40 active"], invoices: [{ paidAmount: 40, balance: total - 40 }], payments: [40], tills: [40], postingFailures: [] });

  it("5. a Payment, then its Invoice's own first posting", async () => {
    const inv = await invoice();
    const { answers, after, triesOfB } = await collide("5-payment-then-first-post", await payer(inv.id, "A", 40), await poster(inv.id));
    expect(answers).toEqual([201, "done"]);
    expect(after).toEqual(paidForty(["INVOICE 100 active"], 100));
    expectCollided(triesOfB);
  });

  it("6. an Invoice's own first posting, then a Payment on it: the Payment is taken", async () => {
    const inv = await invoice();
    const { answers, after, triesOfB } = await collide("6-first-post-then-payment", await poster(inv.id), await payer(inv.id, "B", 40));
    expect(answers).toEqual(["done", 201]);
    expect(after).toEqual(paidForty(["INVOICE 100 active"], 100));
    expectCollided(triesOfB);
  });

  const changedInvoice = async () => {
    const inv = await invoice();
    await (await poster(inv.id))();
    await changeTo(inv.id, 130);
    return inv;
  };
  const reposted = ["INVOICE 100 reversal", "INVOICE 100 reversed", "INVOICE 130 active"];

  it("7. a changed Invoice re-posted, then a Payment on it: the Payment is taken", async () => {
    const inv = await changedInvoice();
    const { answers, after, triesOfB } = await collide("7-repost-then-payment", await poster(inv.id), await payer(inv.id, "B", 40));
    expect(answers).toEqual(["done", 201]);
    expect(after).toEqual(paidForty(reposted, 130));
    expectCollided(triesOfB);
  });

  it("8. a Payment on a changed Invoice, then its re-posting", async () => {
    const inv = await changedInvoice();
    const { answers, after, triesOfB } = await collide("8-payment-then-repost", await payer(inv.id, "A", 40), await poster(inv.id));
    expect(answers).toEqual([201, "done"]);
    expect(after).toEqual(paidForty(reposted, 130));
    expectCollided(triesOfB);
  });

  it("9. one source reversed twice at once: one reversal, and the second finds nothing to reverse", async () => {
    const inv = await invoice();
    await (await poster(inv.id))();
    const { reverseJournalEntry } = await import("@/services/books/books.service");
    const reverse = () => inMoneyTransaction(async (tx) => (await reverseJournalEntry(tx, { companyId: C, source: { type: "INVOICE", id: inv.id } })).status);
    const { answers, after, triesOfB } = await collide("9-two-reversals", reverse, reverse);
    expect(answers).toEqual(["REVERSED", "NOTHING_TO_REVERSE"]);
    expect(after.entries).toEqual(["INVOICE 100 reversal", "INVOICE 100 reversed"]);
    expectCollided(triesOfB);
  });

  it("10. one Manual Journal reversed twice at once: its cash is taken back once, the second is refused in words", async () => {
    const account = await till("Till");
    const { createLedgerAccount, ensureChartOfAccounts } = await import("@/services/books/books.service");
    await ensureChartOfAccounts(db(), C); // the till's own Ledger Account
    const cash = await db().ledgerAccount.findFirstOrThrow({ where: { companyId: C, cashAndBankAccountId: account.id } });
    const income = await createLedgerAccount(db(), C, { uniqueKey: `${C}:sundry`, kind: "REVENUE", name: "Sundry", code: "4998", systemKey: null, cashAndBankAccountId: null, isBuiltIn: false } as Parameters<typeof createLedgerAccount>[2]);
    const { createManualJournal, reverseManualJournal } = await import("@/services/books/accounting.service");
    const journal = await inMoneyTransaction((tx) => createManualJournal(tx, C, { date: "2026-03-02", memo: "Sundry cash", lines: [{ ledgerAccountId: cash.id, debit: 25 }, { ledgerAccountId: income.id, credit: 25 }] } as never, admin));
    expect((await state()).tills).toEqual([25]);
    const reverse = () => inMoneyTransaction((tx) => reverseManualJournal(tx, C, journal.id, { reason: "Entered twice" }, admin)).then(() => "reversed");
    const { answers, after, triesOfB } = await collide("10-manual-journal-reversed-twice", reverse, reverse);
    expect(answers[0]).toBe("reversed");
    expect(answers[1]).toContain("This Journal Entry is already reversed");
    expect(after.entries).toEqual(["MANUAL 25 reversal", "MANUAL 25 reversed"]);
    expect(after.tills).toEqual([0]);
    expectCollided(triesOfB);
  });
}
