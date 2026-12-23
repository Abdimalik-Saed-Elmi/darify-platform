import { describe, expect, it, vi } from "vitest";

/**
 * Brief 15 C, ledger review tests 2 to 4: the conversion's transfer Payment as the books' other readers
 * see it, on the in-memory client with `@/lib/prisma` pointed at it (as reservation-lease-hold.test.ts).
 * - a re-post (supplier-utility repost, payment split) and the books catch-up keep it a debit of
 *   Holding Deposits Held: dropping the flag there would turn it into cash;
 * - the cash reports leave it out, as they leave out a Security Deposit applied to rent (F5 is the
 *   named consequence: the holding deposit's cash is not in the payment-based collected reports);
 * - a conversion's excess refunded from a different Cash & Bank Account.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { getLedgerTotals } from "@/services/books/books.service";
import { HOLDING_DEPOSIT_ACCOUNTS } from "@/services/books/holding-deposit-accounts";
import { repostInvoicePayments } from "@/services/financial/supplier-utility-repost.service";
import { runBooksCatchUp } from "@/services/books/books-catch-up.service";
import { scopedFinancialPaymentWhere } from "@/services/report/collected-income.service";
import { getPlatformSummary } from "@/services/report/platform-report.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { convertReservation, createReservation, type PmDb } from "./reservation.service";

registerBooksModulePorts();

const C = "c0000000000000000000000c";
const BUILDING = "b00000000000000000000001";
const UNIT = "a00000000000000000000001";
const P1 = "d00000000000000000000001";
const T1 = "e10000000000000000000001";
const BANK = "e00000000000000000000001";
const PETTY = "e00000000000000000000002";
const LEASE = "f10000000000000000000001";
const INVOICE = "f20000000000000000000001";
const day = (d: string) => new Date(`${d}T09:00:00Z`);
const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const now = day("2026-11-07");
const r2 = (n: number) => Math.round(n * 100) / 100;

function setup() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  fake.seed("company", { id: C, currency: "USD", name: "Hamar Homes", timezone: "Africa/Mogadishu" });
  fake.seed("booksSettings", { companyId: C, booksStartDate: utc("2026-10-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("account", { id: BANK, companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  fake.seed("account", { id: PETTY, companyId: C, name: "Petty Cash", balance: 900, isDeleted: false, isActive: true });
  fake.seed("building", { id: BUILDING, companyId: C, name: "Waberi Heights", isDeleted: false });
  fake.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "305", floorNumber: 3, isDeleted: false });
  fake.seed("person", { id: P1, companyId: C, name: "Ayaan Prospect", origin: "BACKFILL_TENANT", isDeleted: false });
  fake.seed("tenant", { id: T1, companyId: C, personId: P1, displayName: "Ayaan Prospect", isActive: true, isDeleted: false });
  fake.seed("lease", {
    id: LEASE, companyId: C, unitId: UNIT, startDate: utc("2026-12-01"), endDate: utc("2027-11-30"), rentAmount: 500, securityDeposit: 400,
    status: "PENDING", occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1,
  });
  fake.seed("leaseTenant", { companyId: C, leaseId: LEASE, tenantId: T1, role: "PRIMARY", isActive: true, isDeleted: false });
  fake.seed("invoice", {
    id: INVOICE, companyId: C, invoiceNumber: "INV-26-000001", tenantId: T1, unitId: UNIT, buildingId: BUILDING, leaseId: LEASE,
    totalAmount: 400, rentAmount: 0, securityDepositAmount: 400, includesSecurityDeposit: true, waterAmount: 0, electricityAmount: 0, wasteAmount: 0,
    paidAmount: 0, balance: 400, status: "PENDING", dueDate: day("2026-12-01"), invoiceDate: day("2026-11-07"),
    periodStartDate: utc("2026-12-01"), periodEndDate: utc("2026-12-31"), isDeleted: false,
  });
  return fake;
}
const db = () => h.db.asGlobalClient as unknown as PmDb;

async function reserveAndConvert(extra: Record<string, unknown> = {}) {
  const r = await createReservation({ companyId: C, byUserId: null, now, unitId: UNIT, personId: P1, holdFrom: "2026-11-07", holdUntil: "2026-11-30", depositMinor: 50_000, moneyAccountId: BANK, occurredAt: now }, db());
  const at = day("2026-11-25");
  return convertReservation({ companyId: C, byUserId: null, now: at, occurredAt: at, reservationId: r.id, leaseId: LEASE, ...extra }, db());
}

async function balanceOf(fake: FakePrisma, pick: (a: Record<string, unknown>) => boolean, side: "debit" | "credit") {
  const account = fake.all("ledgerAccount").find(pick);
  if (!account) return 0;
  const t = (await getLedgerTotals(fake.direct, C)).get(account.id as string);
  return t ? r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit) : 0;
}
const held = (fake: FakePrisma) => balanceOf(fake, (a) => a.uniqueKey === `${C}:custom:${HOLDING_DEPOSIT_ACCOUNTS.HOLDING_DEPOSITS_HELD.customId}`, "credit");
const cashLedger = (fake: FakePrisma, accountId: string) => balanceOf(fake, (a) => a.cashAndBankAccountId === accountId, "debit");
const transfer = (fake: FakePrisma) => fake.all("financialPayment").find((p) => p.fromHoldingDeposit === true)!;

describe("the transfer Payment on the books' other paths (ledger review test 2)", () => {
  it("a re-post of the deposit Invoice's Payments keeps it a debit of Holding Deposits Held, never cash", async () => {
    const fake = setup();
    await reserveAndConvert();
    expect([await held(fake), await cashLedger(fake, BANK)]).toEqual([0, 400]);
    const invoice = await fake.asGlobalClient.invoice.findFirst({ where: { id: INVOICE } });
    // the cash-shaped plan differs from what is posted, so a dropped flag would reverse and re-post as cash
    await fake.asGlobalClient.$transaction((tx) => repostInvoicePayments(tx as never, C, invoice as never, { reason: "test re-post" }));
    expect([await held(fake), await cashLedger(fake, BANK)]).toEqual([0, 400]);
    const lines = fake.all("journalLine").filter((l) => fake.all("journalEntry").some((e) => e.id === l.journalEntryId && e.sourceType === "PAYMENT" && e.sourceId === transfer(fake).id));
    expect(lines.filter((l) => (l.debit as number) > 0 && fake.all("ledgerAccount").find((a) => a.id === l.ledgerAccountId)?.cashAndBankAccountId)).toEqual([]);
  });

  it("the books catch-up of an unposted transfer posts it from Holding Deposits Held, never as cash", async () => {
    const fake = setup();
    await reserveAndConvert();
    // as if the transfer's entry had never posted: the catch-up must post it the same way
    const entry = fake.all("journalEntry").find((e) => e.sourceType === "PAYMENT" && e.sourceId === transfer(fake).id)!;
    await fake.asGlobalClient.journalLine.deleteMany({ where: { journalEntryId: entry.id as string } });
    await fake.asGlobalClient.journalEntry.deleteMany({ where: { id: entry.id as string } });
    expect([await held(fake), await cashLedger(fake, BANK)]).toEqual([400, 400]);
    await runBooksCatchUp(C, { db: fake.asGlobalClient as never, run: (work) => fake.asGlobalClient.$transaction((tx) => work(tx as never)) as never });
    expect([await held(fake), await cashLedger(fake, BANK)]).toEqual([0, 400]);
    const reposted = fake.all("journalEntry").find((e) => e.sourceType === "PAYMENT" && e.sourceId === transfer(fake).id)!;
    expect(reposted.memo).toContain("(from Holding Deposit)");
  });
});

describe("the cash reports (ledger review test 3; F5 is the named consequence)", () => {
  it("leave the transfer out, as they leave out a Security Deposit applied to rent; a cash Payment stays in", async () => {
    const fake = setup();
    await reserveAndConvert();
    fake.seed("financialPayment", {
      id: "f30000000000000000000001", companyId: C, unitId: UNIT, tenantId: T1, accountId: BANK, paymentMethodId: "f40000000000000000000001",
      amount: 120, allocatedRent: 120, receiptNumber: "RCP-CASH", paymentMonth: "2026-11", paidAt: new Date(), status: "PAID", isDeleted: false,
    });
    const listed = await fake.asGlobalClient.financialPayment.findMany({ where: scopedFinancialPaymentWhere({ companyId: C }) });
    expect(listed.map((p) => p.id)).toEqual(["f30000000000000000000001"]);
    // the platform summary's collected cash this month: the cash Payment only
    await fake.asGlobalClient.financialPayment.updateMany({ where: { id: transfer(fake).id as string }, data: { paidAt: new Date() } });
    expect((await getPlatformSummary()).rentCollectedMTD).toBe(120);
  });
});

describe("a conversion's excess refunded from a different Cash & Bank Account (ledger review test 4)", () => {
  it("that Account pays the excess, and the refund's cash line is that Account's", async () => {
    const fake = setup();
    const converted = await reserveAndConvert({ refundAccountId: PETTY });
    expect(converted).toMatchObject({ state: "CONVERTED", depositAccountId: BANK, depositSettledAccountId: PETTY, transferredMinor: 40_000 });
    expect(fake.all("account").find((a) => a.id === BANK)!.balance).toBe(1500);
    expect(fake.all("account").find((a) => a.id === PETTY)!.balance).toBe(800);
    expect(fake.all("accountTransaction").map((t) => [t.accountId, t.type, t.amount, t.referenceType])).toEqual([
      [BANK, "CREDIT", 500, "HOLDING_DEPOSIT"],
      [PETTY, "DEBIT", 100, "HOLDING_DEPOSIT_REFUND"],
    ]);
    expect([await cashLedger(fake, BANK), await cashLedger(fake, PETTY), await held(fake)]).toEqual([500, -100, 0]);
    // and a Petty Cash too short for the excess refuses the whole conversion
    const short = setup();
    await short.asGlobalClient.account.updateMany({ where: { id: PETTY }, data: { balance: 50 } });
    await expect(reserveAndConvert({ refundAccountId: PETTY })).rejects.toThrow(/insufficient|balance|cover/i);
    expect(short.all("financialPayment")).toHaveLength(0);
    expect(await held(short)).toBe(500);
  });
});
