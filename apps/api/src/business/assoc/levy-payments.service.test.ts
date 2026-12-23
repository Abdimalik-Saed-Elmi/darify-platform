import { afterEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  sms: [] as { toPhoneRaw: string; body: string; relatedEntityType?: string | null }[],
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
// The existing seam for SMS: the platform sender is replaced, so nothing is sent.
vi.mock("@/services/sms/sms-outbound.service", () => ({
  sendSmsLogged: vi.fn(async (input: { toPhoneRaw: string; body: string; relatedEntityType?: string | null }) => {
    h.sms.push(input);
    return { smsMessageId: `sms${h.sms.length}`, status: "SENT", providerMessageId: null, failureReason: null };
  }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureChartOfAccounts, getLedgerTotals, postJournalEntry } from "@/services/books/books.service";
import { ensureAssociationAccounts } from "@/services/books/association-accounts";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import {
  correctLevyPaymentNow,
  listLevyPayments,
  recordGatewayLevyPayment,
  recordLevyPaymentNow,
  type RecordLevyPaymentInput,
} from "./levy-payments.service";
import { ageLevyAmounts, levyArrears, sendLevyArrearsReminders } from "./levy-arrears.service";

/**
 * Brief 8 D: a levy payment behaves like a rent payment. Receipt from the
 * counter, money into the association's Cash & Bank Account, a balanced
 * journal (Dr Cash & Bank / Cr Levies Receivable, any excess Cr Owner Credit),
 * M1 (manual overpayment refused; a gateway one recorded with an alarm row) and
 * C5 (nothing exempt). Applied oldest due first, each step numbered.
 */

const C = "c1";
const ASSOC = "as1";
const OWNER = "p1";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const year = String(new Date().getFullYear());

async function setup() {
  const db = new FakePrisma();
  h.db = db;
  h.sms = [];
  db.seed("company", { id: C, name: "Hodan Residences Ltd", currency: "USD" });
  db.seed("user", { id: "admin1", companyId: C, role: "ADMIN", isDeleted: false, isActive: true });
  db.seed("account", { id: "bank", companyId: C, name: "Association bank", balance: 0, isDeleted: false, isActive: true });
  db.seed("account", { id: "other", companyId: C, name: "Company bank", balance: 0, isDeleted: false, isActive: true });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-01-01"), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 1 });
  await ensureChartOfAccounts(db.direct, C);
  db.seed("association", { id: ASSOC, companyId: C, name: "Hodan Residences", periodApportionment: "WHOLE_PERIOD", isDeleted: false, moneyAccountId: "bank" });
  db.seed("person", { id: OWNER, companyId: C, name: "Faadumo Ali", phone: "615000001", isDeleted: false });
  db.seed("person", { id: "p2", companyId: C, name: "Cabdi Nuur", phone: null, isDeleted: false });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  const accounts = await run((tx) => ensureAssociationAccounts(tx, { companyId: C, associationId: ASSOC }));
  // Three periods' levies of 100.00, as section C's levy run posts them (Dr Levies Receivable / Cr Fund).
  const levy = (id: string, n: string, due: string, period: string, personId = OWNER, amountMinor = 10000) =>
    db.seed("levy", { id, companyId: C, associationId: ASSOC, levyRunId: `run-${period}`, unitId: "u1", personId, levyNumber: n, amountMinor, residualMinor: 0, dueDate: day(due), periodStart: day(period) });
  levy("lv-mar", "LEV-03", "2026-03-05", "2026-03-01");
  levy("lv-jan", "LEV-01", "2026-01-05", "2026-01-01");
  levy("lv-feb", "LEV-02", "2026-02-05", "2026-02-01");
  levy("lv-p2", "LEV-04", "2026-01-05", "2026-01-01", "p2", 5000);
  for (const l of db.all("levy")) {
    await run((tx) =>
      postJournalEntry(tx, {
        companyId: C,
        date: l.periodStart as Date,
        source: { type: "LEVY", id: l.id as string },
        memo: `Levy ${l.levyNumber}`,
        lines: [
          { ledgerAccountId: accounts.leviesReceivableId, debit: (l.amountMinor as number) / 100, fundRef: accounts.fundRef },
          { ledgerAccountId: accounts.fundId, credit: (l.amountMinor as number) / 100, fundRef: accounts.fundRef },
        ],
      }),
    );
  }
  const pay = (amountMinor: number, extra: Partial<RecordLevyPaymentInput> = {}) =>
    recordLevyPaymentNow({ companyId: C, associationId: ASSOC, personId: OWNER, amountMinor, paidAt: day("2026-03-20"), ...extra }, { client: db.runner });
  return { db, run, accounts, pay };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

/** Balance (debit - credit) of one Ledger Account, in minor units. */
async function balance(ctx: Ctx, ledgerAccountId: string) {
  // Integration (E, A7): levies post in the association's Book, so read that Book.
  const t = (await getLedgerTotals(ctx.db.direct, C, { bookRef: ctx.accounts.bookRef })).get(ledgerAccountId);
  return t ? Math.round(t.debit * 100) - Math.round(t.credit * 100) : 0;
}
async function bankLedger(ctx: Ctx) {
  const la = ctx.db.all("ledgerAccount").find((a) => a.cashAndBankAccountId === "bank")!;
  return balance(ctx, la.id as string);
}
/** Every journal entry balances, and so does the whole ledger. */
async function assertBalanced(ctx: Ctx) {
  for (const e of ctx.db.all("journalEntry")) {
    const lines = ctx.db.all("journalLine").filter((l) => l.journalEntryId === e.id);
    const dr = lines.reduce((s, l) => s + Math.round((l.debit as number) * 100), 0);
    const cr = lines.reduce((s, l) => s + Math.round((l.credit as number) * 100), 0);
    expect(dr, `entry ${e.memo}`).toBe(cr);
  }
  let dr = 0;
  let cr = 0;
  for (const t of (await getLedgerTotals(ctx.db.direct, C)).values()) {
    dr += Math.round(t.debit * 100);
    cr += Math.round(t.credit * 100);
  }
  expect(dr).toBe(cr);
}
const bankBalance = (ctx: Ctx) => ctx.db.all("account").find((a) => a.id === "bank")!.balance as number;
const lines = (ctx: Ctx, paymentId: string) => {
  const e = ctx.db.all("journalEntry").find((x) => x.sourceType === "LEVY_PAYMENT" && x.sourceId === paymentId && !x.reversalOfId)!;
  return ctx.db
    .all("journalLine")
    .filter((l) => l.journalEntryId === e.id)
    .map((l) => ({ account: l.ledgerAccountId, debit: l.debit, credit: l.credit }));
};
const cashAcct = (ctx: Ctx) => ctx.db.all("ledgerAccount").find((a) => a.cashAndBankAccountId === "bank")!.id;

afterEach(() => {
  delete process.env.ENABLED_MODULES;
});

describe("levy payments: applied oldest due first, posted like a rent payment", () => {
  it("a part payment across three periods' levies pays January, then February, then part of March", async () => {
    const ctx = await setup();
    const out = await ctx.pay(25050);
    expect(out.fit).toBe("PART");
    expect(out.payment).toMatchObject({ receiptNumber: `LRC-${year}-00001`, amountMinor: 25050, appliedMinor: 25050, overpaymentMinor: 0, applicationOrder: "OLDEST_DUE_FIRST", status: "PAID" });
    expect(out.allocations.map((a) => [a.levyId, a.amountMinor, a.sequence])).toEqual([
      ["lv-jan", 10000, 1],
      ["lv-feb", 10000, 2],
      ["lv-mar", 5050, 3],
    ]);
    // Dr Cash & Bank 250.50 / Cr Levies Receivable 250.50
    expect(lines(ctx, out.payment.id)).toEqual([
      { account: cashAcct(ctx), debit: 250.5, credit: 0 },
      { account: ctx.accounts.leviesReceivableId, debit: 0, credit: 250.5 },
    ]);
    expect(bankBalance(ctx)).toBe(250.5);
    expect(await bankLedger(ctx)).toBe(25050);
    expect(await balance(ctx, ctx.accounts.leviesReceivableId)).toBe(35000 - 25050);
    const txn = ctx.db.all("accountTransaction");
    expect(txn).toHaveLength(1);
    expect(txn[0]).toMatchObject({ accountId: "bank", type: "CREDIT", amount: 250.5, referenceType: "LEVY_PAYMENT", referenceId: out.payment.id });
    await assertBalanced(ctx);

    // The order is visible: the list carries each allocation's sequence and levy.
    const [listed] = await listLevyPayments(ctx.db.direct, { companyId: C, associationId: ASSOC });
    expect(listed.allocations.map((a) => [a.sequence, a.levyNumber])).toEqual([[1, "LEV-01"], [2, "LEV-02"], [3, "LEV-03"]]);
  });

  it("an exact payment settles the owner's levies and clears their receivable", async () => {
    const ctx = await setup();
    const out = await ctx.pay(30000);
    expect(out.fit).toBe("EXACT");
    expect(out.allocations.map((a) => a.amountMinor)).toEqual([10000, 10000, 10000]);
    // Only the other owner's 50.00 is still receivable.
    expect(await balance(ctx, ctx.accounts.leviesReceivableId)).toBe(5000);
    expect(await balance(ctx, ctx.accounts.ownerCreditId)).toBe(0);
    await assertBalanced(ctx);
  });

  it("a second payment continues where the first stopped, and receipts count up", async () => {
    const ctx = await setup();
    await ctx.pay(15000);
    const second = await ctx.pay(15000);
    expect(second.payment.receiptNumber).toBe(`LRC-${year}-00002`);
    expect(second.allocations.map((a) => [a.levyId, a.amountMinor, a.sequence])).toEqual([
      ["lv-feb", 5000, 1],
      ["lv-mar", 10000, 2],
    ]);
    await assertBalanced(ctx);
  });

  it("M1: a manual overpayment is refused, and nothing is written (no receipt number used)", async () => {
    const ctx = await setup();
    await expect(ctx.pay(30001)).rejects.toThrow("Payment exceeds what the levies still owe (300.00)");
    expect(ctx.db.all("levyPayment")).toHaveLength(0);
    expect(ctx.db.all("levyAllocation")).toHaveLength(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    expect(bankBalance(ctx)).toBe(0);
    expect((await ctx.pay(100)).payment.receiptNumber).toBe(`LRC-${year}-00001`);
  });

  it("brief 16 P3-A (ledger review F3): the Company's own Person cannot pay a levy; nothing is written and no receipt number is used", async () => {
    const ctx = await setup();
    ctx.db.seed("person", { id: "self", companyId: C, name: "Hodan Residences Ltd", isCompanySelf: true, isDeleted: false });
    const err = await ctx.pay(100, { personId: "self" }).catch((e) => e);
    expect(err).toMatchObject({ name: "LevyPaymentError", message: "The company itself cannot pay a levy", status: 400, code: "PAYER_IS_COMPANY" });
    expect(ctx.db.all("levyPayment")).toHaveLength(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    expect(bankBalance(ctx)).toBe(0);
    // An ordinary owner still pays, with the first receipt number.
    expect((await ctx.pay(100)).payment.receiptNumber).toBe(`LRC-${year}-00001`);
  });

  it("a gateway overpayment is recorded (the money is taken): the excess is Owner Credit, a liability, with the WAAFI_OVERPAYMENT row", async () => {
    const ctx = await setup();
    const input = { companyId: C, associationId: ASSOC, personId: OWNER, amountMinor: 35000, paidAt: day("2026-03-20"), gatewayReference: "WP-REF-1" };
    const out = await recordGatewayLevyPayment(input, { client: ctx.db.runner });
    expect(out.fit).toBe("OVER");
    expect(out.payment).toMatchObject({ appliedMinor: 30000, overpaymentMinor: 5000, gatewayReference: "WP-REF-1" });
    // Dr Cash & Bank 350 / Cr Levies Receivable 300 / Cr Owner Credit 50
    expect(lines(ctx, out.payment.id)).toEqual([
      { account: cashAcct(ctx), debit: 350, credit: 0 },
      { account: ctx.accounts.leviesReceivableId, debit: 0, credit: 300 },
      { account: ctx.accounts.ownerCreditId, debit: 0, credit: 50 },
    ]);
    expect(await balance(ctx, ctx.accounts.ownerCreditId)).toBe(-5000); // a credit balance: owed to the owner
    const credit = ctx.db.all("ledgerAccount").find((a) => a.id === ctx.accounts.ownerCreditId)!;
    expect(credit.kind).toBe("LIABILITY");
    const rows = ctx.db.all("postingFailure");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ operation: "WAAFI_OVERPAYMENT", sourceType: "LEVY_GATEWAY_PAYMENT", sourceId: "WP-REF-1", errorName: "OVERPAYMENT" });
    expect(rows[0].errorMessage).toMatch(/excess 50\.00 held as Owner Credit/);
    // At most one payment per gateway transaction: the same reference returns the first, with no second row.
    const again = await recordGatewayLevyPayment(input, { client: ctx.db.runner });
    expect(again.created).toBe(false);
    expect(again.payment.id).toBe(out.payment.id);
    expect(ctx.db.all("levyPayment")).toHaveLength(1);
    expect(ctx.db.all("postingFailure")).toHaveLength(1);
    // The arrears read shows the credit, separately from what is owed.
    const arrears = await levyArrears(ctx.db.direct, { companyId: C, associationId: ASSOC, asOf: day("2026-04-01") });
    expect(arrears.rows.find((r) => r.personId === OWNER)).toMatchObject({ openLevies: 0, ownerCreditMinor: 5000 });
    await assertBalanced(ctx);
  });

  it("a gateway payment that cannot be posted writes the WAAFI_APPROVED_NOT_RECORDED row; a manual one is refused whole, with no row", async () => {
    const ctx = await setup();
    ctx.db.all("account").find((a) => a.id === "bank")!.isActive = false;
    await expect(ctx.pay(10000)).rejects.toThrow(/Cash & Bank Account not found or inactive/);
    expect(ctx.db.all("postingFailure")).toHaveLength(0);
    await expect(
      recordGatewayLevyPayment({ companyId: C, associationId: ASSOC, personId: OWNER, amountMinor: 10000, paidAt: day("2026-03-20"), gatewayReference: "WP-REF-2" }, { client: ctx.db.runner }),
    ).rejects.toThrow(/inactive/);
    const rows = ctx.db.all("postingFailure");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ operation: "WAAFI_APPROVED_NOT_RECORDED", sourceId: "WP-REF-2", errorName: "FINALIZE_FAILED" });
    // Ledger review D-3: told apart from rent rows by a field, and no false promise of a retry.
    expect(rows[0].sourceType).toBe("LEVY_GATEWAY_PAYMENT");
    expect(rows[0].errorMessage).toMatch(/Nothing retries a levy payment/);
    // Atomic: no payment, allocation, cash or journal from either attempt.
    expect(ctx.db.all("levyPayment")).toHaveLength(0);
    expect(ctx.db.all("levyAllocation")).toHaveLength(0);
    expect(ctx.db.all("journalEntry").filter((e) => e.sourceType === "LEVY_PAYMENT")).toHaveLength(0);
  });

  it("a payment against an already-paid levy is refused", async () => {
    const ctx = await setup();
    await ctx.pay(10000, { levyIds: ["lv-jan"] });
    await expect(ctx.pay(5000, { levyIds: ["lv-jan"] })).rejects.toThrow("Cannot record payment on a fully paid levy (LEV-01)");
    // Naming a paid and an open levy is refused too: the request is about the paid one.
    await expect(ctx.pay(5000, { levyIds: ["lv-jan", "lv-feb"] })).rejects.toThrow(/fully paid levy \(LEV-01\)/);
    // Once everything is paid, a manual payment has nothing to go to (M1).
    await ctx.pay(20000);
    await expect(ctx.pay(100)).rejects.toThrow("Payment exceeds what the levies still owe (0.00)");
    await assertBalanced(ctx);
  });

  it("a levy payment lands only in the association's own Cash & Bank Account", async () => {
    const ctx = await setup();
    await expect(ctx.pay(100, { accountId: "other" })).rejects.toThrow(/association's own Cash & Bank Account/);
  });

  it("ledger review D-1: with no money Account of its own, an association takes no levy, never into the Company's bank", async () => {
    const ctx = await setup();
    ctx.db.all("association").find((a) => a.id === ASSOC)!.moneyAccountId = null;
    await expect(ctx.pay(100, { accountId: "other" })).rejects.toThrow("This association has no Cash & Bank Account to receive levies");
    await expect(ctx.pay(100)).rejects.toThrow("This association has no Cash & Bank Account to receive levies");
    expect(ctx.db.all("account").find((a) => a.id === "other")!.balance).toBe(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    expect(ctx.db.all("levyPayment")).toHaveLength(0);
  });

  it("C5 under concurrency: two payments for the last 100.00 cannot both take it", async () => {
    const ctx = await setup();
    await ctx.pay(20000);
    const results = await Promise.allSettled([ctx.pay(10000), ctx.pay(10000)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.message).toMatch(/exceeds what the levies still owe \(0\.00\)/);
    const paidMar = ctx.db.all("levyAllocation").filter((a) => a.levyId === "lv-mar").reduce((s, a) => s + (a.amountMinor as number), 0);
    expect(paidMar).toBe(10000);
    await assertBalanced(ctx);
  });
});

describe("levy payment corrections: a Reversal, never a delete", () => {
  it("cancels the payment (kept, with its allocations), reverses cash and journal, and records the right one", async () => {
    const ctx = await setup();
    const wrong = await ctx.pay(15000); // jan 100, feb 50
    const out = await correctLevyPaymentNow(
      { companyId: C, associationId: ASSOC, levyPaymentId: wrong.payment.id, reason: "Typed 150 instead of 120", cancelledById: "admin1", replacement: { amountMinor: 12000, paidAt: day("2026-03-20") } },
      { client: ctx.db.runner },
    );
    expect(out.cancelled).toMatchObject({ status: "CANCELLED", cancelReason: "Typed 150 instead of 120" });
    expect(out.replacement!.payment).toMatchObject({ replacesLevyPaymentId: wrong.payment.id, receiptNumber: `LRC-${year}-00002` });
    expect(out.replacement!.allocations.map((a) => [a.levyId, a.amountMinor, a.sequence])).toEqual([
      ["lv-jan", 10000, 1],
      ["lv-feb", 2000, 2],
    ]);
    // Nothing deleted: both payments and all four allocations are still there.
    expect(ctx.db.all("levyPayment")).toHaveLength(2);
    expect(ctx.db.all("levyAllocation")).toHaveLength(4);
    // The cash went in, out, and in again: 150 - 150 + 120.
    expect(ctx.db.all("accountTransaction").map((t) => [t.type, t.amount, t.referenceType])).toEqual([
      ["CREDIT", 150, "LEVY_PAYMENT"],
      ["DEBIT", 150, "LEVY_PAYMENT_CANCEL"],
      ["CREDIT", 120, "LEVY_PAYMENT"],
    ]);
    expect(bankBalance(ctx)).toBe(120);
    expect(await bankLedger(ctx)).toBe(12000);
    const original = ctx.db.all("journalEntry").find((e) => e.sourceId === wrong.payment.id && !e.reversalOfId)!;
    expect(original.reversedAt).toBeTruthy();
    expect(ctx.db.all("journalEntry").filter((e) => e.reversalOfId === original.id)).toHaveLength(1);
    expect(await balance(ctx, ctx.accounts.leviesReceivableId)).toBe(35000 - 12000);
    await assertBalanced(ctx);

    // The list shows both, the cancelled one with its original allocations.
    const listed = await listLevyPayments(ctx.db.direct, { companyId: C, associationId: ASSOC });
    expect(listed.map((p) => p.status).sort()).toEqual(["CANCELLED", "PAID"]);
  });

  it("refuses a correction with no reason, a second cancel, and a gateway payment", async () => {
    const ctx = await setup();
    const p = await ctx.pay(5000);
    const cancel = (id: string, reason: string) => correctLevyPaymentNow({ companyId: C, associationId: ASSOC, levyPaymentId: id, reason }, { client: ctx.db.runner });
    await expect(cancel(p.payment.id, "  ")).rejects.toThrow("Give a reason for cancelling this payment");
    await cancel(p.payment.id, "Duplicate entry");
    await expect(cancel(p.payment.id, "again")).rejects.toThrow("already cancelled");
    const g = await recordGatewayLevyPayment({ companyId: C, associationId: ASSOC, personId: OWNER, amountMinor: 5000, paidAt: day("2026-03-20"), gatewayReference: "WP-3" }, { client: ctx.db.runner });
    await expect(cancel(g.payment.id, "wrong")).rejects.toThrow(/gateway payments cannot be cancelled/);
    await assertBalanced(ctx);
  });
});

describe("levy arrears and the reminder", () => {
  it("ages at the books buckets' boundaries (current / 1-30 / 31-60 / over 60)", () => {
    const due = day("2026-01-10");
    const at = (days: number, hours = 0) => new Date(due.getTime() + days * 86_400_000 + hours * 3_600_000);
    const one = (asOf: Date) => {
      const b = ageLevyAmounts([{ amountMinor: 100, dueDate: due }], asOf);
      return (["current", "d1_30", "d31_60", "d60plus"] as const).find((k) => b[k] === 100);
    };
    expect(one(at(-1))).toBe("current");
    expect(one(at(0, 23))).toBe("current"); // the due date itself is not late
    expect(one(at(1))).toBe("d1_30");
    expect(one(at(30, 23))).toBe("d1_30");
    expect(one(at(31))).toBe("d31_60");
    expect(one(at(60, 23))).toBe("d31_60");
    expect(one(at(61))).toBe("d60plus");
    expect(ageLevyAmounts([{ amountMinor: 100, dueDate: due }, { amountMinor: 50, dueDate: at(15) }], at(40))).toEqual({
      current: 0, d1_30: 50, d31_60: 100, d60plus: 0, total: 150, overdue: 150,
    });
    expect(() => ageLevyAmounts([{ amountMinor: 1.5, dueDate: due }], due)).toThrow(/whole number/);
  });

  it("ages each owner's open levies through the books buckets", async () => {
    const ctx = await setup();
    await ctx.pay(15000); // jan paid, feb half paid
    const { rows, totals } = await levyArrears(ctx.db.direct, { companyId: C, associationId: ASSOC, asOf: day("2026-03-07") });
    const p1 = rows.find((r) => r.personId === OWNER)!;
    expect(p1).toMatchObject({ name: "Faadumo Ali", openLevies: 2, ownerCreditMinor: 0 });
    // feb due 5 Feb: 30 days late on 7 Mar (1-30); mar due 5 Mar: 2 days late (1-30).
    expect(p1.buckets).toMatchObject({ current: 0, d1_30: 15000, d31_60: 0, d60plus: 0, overdue: 15000, total: 15000 });
    expect(rows.find((r) => r.personId === "p2")!.buckets).toMatchObject({ d60plus: 5000 }); // due 5 Jan: 61 days
    expect(totals.total).toBe(20000);
  });

  // brief 9 integration (SW-c): the reminder reads the per-Company switch (SW's isModuleUsable: the
  // deployment's ENABLED_MODULES AND the Company's Entitlement), not the deployment switch alone.
  const entitle = (companyId: string, status: "active" | "suspended") =>
    h.db.seed("entitlement", { companyId, capability: "assoc", status, source: "manual_override", startsOn: day("2026-01-01"), endsOn: null, trialEndsOn: null });

  it("sends nothing while the assoc module is not released on the deployment, whatever the Company holds", async () => {
    await setup();
    entitle(C, "active");
    const out = await sendLevyArrearsReminders({ companyId: C, associationId: ASSOC, asOf: day("2026-03-07") });
    expect(out.status).toBe("SKIPPED_MODULE_OFF");
    expect(h.sms).toHaveLength(0);
  });

  it("a Company with assoc off (no Entitlement, or another Company's) gets no reminder, though the deployment releases assoc", async () => {
    await setup();
    process.env.ENABLED_MODULES = "sales, assoc";
    entitle("c-other", "active"); // another Company's Entitlement is not this Company's
    const out = await sendLevyArrearsReminders({ companyId: C, associationId: ASSOC, asOf: day("2026-03-07") });
    expect(out.status).toBe("SKIPPED_MODULE_OFF");
    expect(h.sms).toHaveLength(0);
  });

  it("a Company whose assoc has been switched OFF gets no reminder", async () => {
    // This case used to turn on the withdrawn read_only half-state, where sending an SMS counted as
    // a write. With two states (the owner, 16 November 2026) the question is simply: is it on?
    await setup();
    process.env.ENABLED_MODULES = "sales, assoc";
    entitle(C, "suspended");
    const out = await sendLevyArrearsReminders({ companyId: C, associationId: ASSOC, asOf: day("2026-03-07") });
    expect(out.status).toBe("SKIPPED_MODULE_OFF");
    expect(h.sms).toHaveLength(0);
  });

  it("a Company with assoc on (an active Entitlement) gets one SMS per overdue owner with a phone, through the platform sender and template", async () => {
    await setup();
    process.env.ENABLED_MODULES = "sales, assoc";
    entitle(C, "active");
    const out = await sendLevyArrearsReminders({ companyId: C, associationId: ASSOC, asOf: day("2026-03-07") });
    expect(out.status).toBe("SENT");
    expect(out.results).toEqual([
      { personId: OWNER, success: true, error: undefined },
      { personId: "p2", success: false, skipped: "NO_PHONE" },
    ]);
    expect(h.sms).toHaveLength(1);
    expect(h.sms[0]).toMatchObject({ toPhoneRaw: "615000001", relatedEntityType: "ASSOC_ASSOCIATION" });
    expect(h.sms[0].body).toBe(
      "Hi Faadumo Ali, levy reminder: $300.00 is overdue for Hodan Residences (oldest due 2026-01-05). Please pay at your earliest convenience. - Hodan Residences Ltd",
    );
  });
});
