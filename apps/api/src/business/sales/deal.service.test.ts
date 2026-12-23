import { beforeEach, describe, expect, it, vi } from "vitest";

// The existing storage seam: with no Spaces credentials, uploadFile stores nothing remotely and
// returns a fallback:// URL. Cleared before any import, so no test can ever reach real Spaces.
vi.hoisted(() => {
  delete process.env.DO_SPACES_ACCESS_KEY_ID;
  delete process.env.DO_SPACES_SECRET_ACCESS_KEY;
});
vi.mock("@/lib/prisma", () => ({ default: {} }));

// H's check is stubbed as a pass-through; the tests make it block on demand.
const block = vi.hoisted(() => ({ hold: null as null | { id: string; matchedDealId?: string } }));
vi.mock("@/business/sales/double-sale", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/business/sales/double-sale")>();
  return {
    ...real,
    assertNoDoubleSale: vi.fn(async () => {
      if (block.hold) throw new real.DoubleSaleBlocked(block.hold as never);
    }),
  };
});

// F's Listing moves are stubbed; the tests record what the Deal asked of the Listing.
vi.mock("@/business/sales/listing.service", () => ({ transitionListing: vi.fn(async () => null) }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { transitionListing } from "@/business/sales/listing.service";
import { assertNoDoubleSale } from "@/business/sales/double-sale";
import { getLedgerTotals } from "@/services/books/books.service";
import { SALES_DEPOSIT_ACCOUNTS } from "@/services/books/sales-deposit-accounts";
import {
  attachSignedPaper,
  close,
  DealStateChanged,
  fallThrough,
  forfeit,
  getDeal,
  openOffer,
  reserve,
  startClosing,
  withdraw,
  type SalesDb,
} from "./deal.service";
import { IllegalDealTransition } from "./deal-rules";

const C = "c0000000000000000000000c";
const UNIT = "a00000000000000000000001";
const LISTING = "b00000000000000000000001";
const BUYER = "d00000000000000000000001";
const SELLER = "d00000000000000000000002";
const BANK = "e00000000000000000000001";
const STAFF = "f00000000000000000000001";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T09:00:00Z`);
const now = day("2026-11-07");
const r2 = (n: number) => Math.round(n * 100) / 100;

function setup(options: { started?: boolean; owners?: number } = {}) {
  const fake = new FakePrisma({ schema: true });
  fake.seed("company", { id: C, currency: "USD", name: "Hodan Realty" });
  if (options.started !== false) fake.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("account", { id: BANK, companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  fake.seed("unit", { id: UNIT, companyId: C, unitNumber: "12A", floorNumber: 1, isDeleted: false });
  fake.seed("listing", { id: LISTING, companyId: C, salesInventoryItemId: "c00000000000000000000001", unitId: UNIT, askingPriceMinor: 12_000_000, state: "LISTED" });
  fake.seed("person", { id: BUYER, companyId: C, name: "Ayaan Buyer", origin: "BACKFILL_TENANT", isDeleted: false });
  fake.seed("person", { id: SELLER, companyId: C, name: "Faarax Seller", origin: "BACKFILL_OWNER_USER", isDeleted: false });
  // brief 9 SA: closing writes the buyer onto the Unit's title chain (R6-H-3), so the Unit has one, held by the seller.
  fake.seed("titleChain", { id: "a70000000000000000000001", companyId: C, unitId: UNIT, plotNumber: "Invented 12", latitude: 2.0469, longitude: 45.3182 });
  fake.seed("titleLink", { id: "a71000000000000000000001", companyId: C, titleChainId: "a70000000000000000000001", sequence: 1, ownerPersonId: SELLER, acquiredOn: day("2015-01-01"), acquiredOnPrecision: "DAY", relinquishedOn: null, relinquishedOnPrecision: "DAY", acquiredBy: "PURCHASE" });
  for (let i = 0; i < (options.owners ?? 1); i++) {
    fake.seed("ownership", { companyId: C, unitId: UNIT, ownerId: `owner${i}`, personId: i === 0 ? SELLER : `d0000000000000000000000${i + 2}`, isActive: true, isDeleted: false, startDate: day("2020-01-01") });
  }
  const db = fake.asGlobalClient as unknown as SalesDb;
  return { fake, db };
}
type Ctx = ReturnType<typeof setup>;

const by = { companyId: C, byUserId: STAFF, now };

function ledgerAccount(ctx: Ctx, customId: string) {
  return ctx.fake.all("ledgerAccount").find((a) => a.uniqueKey === `${C}:custom:${customId}`);
}
async function balance(ctx: Ctx, id: string | undefined, side: "debit" | "credit") {
  if (!id) return 0;
  const t = (await getLedgerTotals(ctx.fake.direct, C)).get(id);
  return t ? r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit) : 0;
}
const heldBalance = (ctx: Ctx) => balance(ctx, ledgerAccount(ctx, SALES_DEPOSIT_ACCOUNTS.BUYER_DEPOSITS_HELD.customId)?.id as string, "credit");
const owedToSellers = (ctx: Ctx) => balance(ctx, ledgerAccount(ctx, SALES_DEPOSIT_ACCOUNTS.OWED_TO_SELLERS.customId)?.id as string, "credit");
const bankBalance = (ctx: Ctx) => ctx.fake.all("account").find((a) => a.id === BANK)!.balance as number;
const bankLedger = (ctx: Ctx) => balance(ctx, ctx.fake.all("ledgerAccount").find((a) => a.cashAndBankAccountId === BANK)?.id as string, "debit");

/** Every Journal Entry balances, and no sales entry ever touches an income account. */
function expectBooksSound(ctx: Ctx) {
  const lines = ctx.fake.all("journalLine");
  const byEntry = new Map<string, number>();
  for (const l of lines) byEntry.set(l.journalEntryId as string, r2((byEntry.get(l.journalEntryId as string) ?? 0) + (l.debit as number) - (l.credit as number)));
  for (const [entry, net] of byEntry) expect({ entry, net }).toEqual({ entry, net: 0 });
  const kinds = new Map(ctx.fake.all("ledgerAccount").map((a) => [a.id as string, a.kind as string]));
  const salesEntries = new Set(ctx.fake.all("journalEntry").filter((e) => String(e.sourceType).startsWith("SALES_")).map((e) => e.id as string));
  for (const l of lines.filter((l) => salesEntries.has(l.journalEntryId as string))) {
    expect(kinds.get(l.ledgerAccountId as string)).not.toBe("REVENUE");
  }
}

/** The postings of one deal, as `sourceType: Dr account / Cr account amount`, for the report. */
function postings(ctx: Ctx) {
  const cash = new Map(ctx.fake.all("account").map((a) => [a.id as string, a.name as string]));
  const names = new Map(ctx.fake.all("ledgerAccount").map((a) => [a.id as string, (a.cashAndBankAccountId ? cash.get(a.cashAndBankAccountId as string) : a.name) as string]));
  return ctx.fake
    .all("journalEntry")
    .filter((e) => String(e.sourceType).startsWith("SALES_"))
    .map((e) => {
      const ls = ctx.fake.all("journalLine").filter((l) => l.journalEntryId === e.id);
      const side = (s: "debit" | "credit") => ls.filter((l) => (l[s] as number) > 0).map((l) => `${names.get(l.ledgerAccountId as string)} ${l[s]}`).join(" + ");
      return `${e.sourceType}: Dr ${side("debit")} / Cr ${side("credit")}`;
    });
}

async function offer(ctx: Ctx, extra: Record<string, unknown> = {}) {
  return openOffer({ ...by, listingId: LISTING, buyerPersonId: BUYER, offerPriceMinor: 11_500_000, occurredAt: day("2026-11-01"), note: "Offer by phone", ...extra }, ctx.db);
}
async function reserved(ctx: Ctx, depositMinor = 2_500_000) {
  const deal = await offer(ctx);
  return reserve({ ...by, dealId: deal.id, depositMinor, moneyAccountId: BANK, agreedPriceMinor: 11_800_000, occurredAt: day("2026-11-02") }, ctx.db);
}

beforeEach(() => {
  block.hold = null;
  vi.mocked(assertNoDoubleSale).mockClear();
  vi.mocked(transitionListing).mockClear();
});

describe("a sale end to end", () => {
  it("offer -> reservation -> closing -> closed: every posting balances and the deposit is never income", async () => {
    const ctx = setup();
    const deal = await offer(ctx);
    expect(deal).toMatchObject({ state: "OFFER", unitId: UNIT, sellerPersonId: SELLER, buyerPersonId: BUYER, currency: "USD", depositMinor: 0 });

    const r = await reserve({ ...by, dealId: deal.id, depositMinor: 2_500_000, moneyAccountId: BANK, agreedPriceMinor: 11_800_000, occurredAt: day("2026-11-02") }, ctx.db);
    expect(r).toMatchObject({ state: "RESERVATION", depositMinor: 2_500_000, agreedPriceMinor: 11_800_000, depositAccountId: BANK, depositOutcome: null });
    expect(await heldBalance(ctx)).toBe(25000);
    expect(bankBalance(ctx)).toBe(26000);
    expect(await bankLedger(ctx)).toBe(25000);
    expectBooksSound(ctx);

    await startClosing({ ...by, dealId: deal.id, occurredAt: day("2026-11-05") }, ctx.db);
    const result = await close({ ...by, dealId: deal.id, occurredAt: day("2026-11-06") }, ctx.db);
    expect(result.closed).toBe(true);
    expect(assertNoDoubleSale).toHaveBeenCalledWith(ctx.db, { companyId: C, dealId: deal.id }, { byUserId: STAFF, byPersonId: null });
    expect(result.deal).toMatchObject({ state: "CLOSED", depositOutcome: "APPLIED_TO_PRICE" });

    // The deposit left the held liability for what is owed to the seller; the cash is still in the bank.
    expect(await heldBalance(ctx)).toBe(0);
    expect(await owedToSellers(ctx)).toBe(25000);
    expect(bankBalance(ctx)).toBe(26000);
    expectBooksSound(ctx);
    expect(postings(ctx)).toEqual([
      "SALES_DEPOSIT_RECEIVED: Dr Salaam Bank 25000 / Cr Buyer Deposits Held 25000",
      "SALES_DEPOSIT_APPLIED: Dr Buyer Deposits Held 25000 / Cr Owed to Sellers 25000",
    ]);
    // Both sales accounts are liabilities.
    for (const spec of Object.values(SALES_DEPOSIT_ACCOUNTS)) expect(ledgerAccount(ctx, spec.customId)).toMatchObject({ kind: "LIABILITY", code: spec.code });
    // The cash movement is on the money rails, referenced to the deal.
    expect(ctx.fake.all("accountTransaction")).toEqual([
      expect.objectContaining({ accountId: BANK, type: "CREDIT", amount: 25000, referenceType: "SALES_DEPOSIT", referenceId: deal.id }),
    ]);

    // Every transition is dated, attributed and recorded.
    const view = await getDeal({ companyId: C, dealId: deal.id }, ctx.db);
    expect(view.events.map((e) => [e.kind, e.fromState, e.toState, e.occurredAt.toISOString().slice(0, 10), e.byUserId])).toEqual([
      ["TRANSITION", "LISTED", "OFFER", "2026-11-01", STAFF],
      ["TRANSITION", "OFFER", "RESERVATION", "2026-11-02", STAFF],
      ["TRANSITION", "RESERVATION", "CLOSING", "2026-11-05", STAFF],
      ["TRANSITION", "CLOSING", "CLOSED", "2026-11-06", STAFF],
    ]);
    expect(view.events[0].note).toBe("Offer by phone");
    expect(view.events[1].facts).toMatchObject({ effect: "RECEIVE", amountMinor: 2_500_000, accountId: BANK });
    expect(view.events[3].facts).toMatchObject({ effect: "APPLY", amountMinor: 2_500_000, to: "OWED_TO_SELLERS" });
    expect(view.events.every((e) => e.facts && typeof (e.facts as Record<string, unknown>).effect === "string")).toBe(true);
    // The Deal told the Listing explicitly: under offer at reservation, sold at closing.
    expect(vi.mocked(transitionListing).mock.calls.map(([, i]) => [i.listingId, i.to, i.by])).toEqual([
      [LISTING, "UNDER_OFFER", "DEAL"],
      [LISTING, "SOLD", "DEAL"],
    ]);
  });

  it("stores the signed papers as core Documents through the existing storage, linked to the deal", async () => {
    const ctx = setup();
    const deal = await reserved(ctx);
    const file = { originalname: "reservation-signed.pdf", mimetype: "application/pdf", size: 1234, buffer: Buffer.from("%PDF-1.4"), fieldname: "file" } as Express.Multer.File;
    const link = await attachSignedPaper({ companyId: C, dealId: deal.id, kind: "RESERVATION_AGREEMENT", file, uploadedById: STAFF }, ctx.db);
    expect(link).toMatchObject({ dealId: deal.id, kind: "RESERVATION_AGREEMENT", byUserId: STAFF });
    const [doc] = ctx.fake.all("document");
    expect(doc).toMatchObject({ id: link.documentId, companyId: C, unitId: UNIT, type: "SALES_RESERVATION_AGREEMENT", fileName: "reservation-signed.pdf", uploadedById: STAFF });
    expect(String(doc.url)).toMatch(/^fallback:\/\//);
    expect((await getDeal({ companyId: C, dealId: deal.id }, ctx.db)).documents).toHaveLength(1);
    await expect(attachSignedPaper({ companyId: C, dealId: deal.id, kind: "SELFIE", file, uploadedById: STAFF }, ctx.db)).rejects.toThrow(/paper kind/);
  });
});

describe("the deposit coming back", () => {
  it("a withdrawn reservation refunds the deposit with an explicit refund posting", async () => {
    const ctx = setup();
    const deal = await reserved(ctx);
    const out = await withdraw({ ...by, dealId: deal.id, occurredAt: day("2026-11-03"), note: "Buyer changed their mind" }, ctx.db);
    expect(out).toMatchObject({ state: "WITHDRAWN", depositOutcome: "REFUNDED", depositSettledAccountId: BANK });
    expect(await heldBalance(ctx)).toBe(0);
    expect(await owedToSellers(ctx)).toBe(0);
    expect(bankBalance(ctx)).toBe(1000);
    expect(await bankLedger(ctx)).toBe(0);
    expectBooksSound(ctx);
    expect(postings(ctx)).toEqual([
      "SALES_DEPOSIT_RECEIVED: Dr Salaam Bank 25000 / Cr Buyer Deposits Held 25000",
      "SALES_DEPOSIT_REFUND: Dr Buyer Deposits Held 25000 / Cr Salaam Bank 25000",
    ]);
    expect(ctx.fake.all("accountTransaction").map((t) => [t.type, t.amount, t.referenceType])).toEqual([
      ["CREDIT", 25000, "SALES_DEPOSIT"],
      ["DEBIT", 25000, "SALES_DEPOSIT_REFUND"],
    ]);
    const view = await getDeal({ companyId: C, dealId: deal.id }, ctx.db);
    expect(view.events.at(-1)).toMatchObject({ fromState: "RESERVATION", toState: "WITHDRAWN", note: "Buyer changed their mind", facts: expect.objectContaining({ effect: "REFUND", amountMinor: 2_500_000 }) });
  });

  it("a withdrawn offer (no deposit yet) posts nothing", async () => {
    const ctx = setup();
    const deal = await offer(ctx);
    const out = await withdraw({ ...by, dealId: deal.id }, ctx.db);
    expect(out).toMatchObject({ state: "WITHDRAWN", depositOutcome: null });
    expect(ctx.fake.all("journalEntry")).toHaveLength(0);
    expect(ctx.fake.all("accountTransaction")).toHaveLength(0);
  });

  it("a deal that falls through at closing refunds the deposit, from another account if asked", async () => {
    const ctx = setup();
    ctx.fake.seed("account", { id: "e00000000000000000000002", companyId: C, name: "Cash box", balance: 30000, isDeleted: false, isActive: true });
    const deal = await reserved(ctx);
    await startClosing({ ...by, dealId: deal.id }, ctx.db);
    const out = await fallThrough({ ...by, dealId: deal.id, refundAccountId: "e00000000000000000000002", note: "Title evidence incomplete" }, ctx.db);
    expect(out).toMatchObject({ state: "FALLEN_THROUGH", depositOutcome: "REFUNDED", depositSettledAccountId: "e00000000000000000000002" });
    expect(await heldBalance(ctx)).toBe(0);
    expectBooksSound(ctx);
    expect(postings(ctx)[1]).toBe("SALES_DEPOSIT_REFUND: Dr Buyer Deposits Held 25000 / Cr Cash box 25000");
  });

  it("refuses a refund the account cannot pay, and leaves the deal and the books as they were", async () => {
    const ctx = setup();
    ctx.fake.seed("account", { id: "e00000000000000000000003", companyId: C, name: "Petty cash", balance: 10, isDeleted: false, isActive: true });
    const deal = await reserved(ctx);
    const entries = ctx.fake.all("journalEntry").length;
    await expect(withdraw({ ...by, dealId: deal.id, refundAccountId: "e00000000000000000000003" }, ctx.db)).rejects.toThrow(/Insufficient balance/);
    expect((await getDeal({ companyId: C, dealId: deal.id }, ctx.db))).toMatchObject({ state: "RESERVATION", depositOutcome: null });
    expect(ctx.fake.all("journalEntry")).toHaveLength(entries);
    expect(ctx.fake.all("dealEvent")).toHaveLength(2);
    expect(await heldBalance(ctx)).toBe(25000);
  });
});

describe("a forfeited deposit", () => {
  it("moves out of the held liability only by forfeiture, explicitly, to what is owed to the seller (not income)", async () => {
    const ctx = setup();
    const deal = await reserved(ctx, 1_234_567);
    const out = await forfeit({ ...by, dealId: deal.id, occurredAt: day("2026-11-04"), note: "Buyer missed the completion date" }, ctx.db);
    expect(out).toMatchObject({ state: "FORFEITED", depositOutcome: "FORFEITED" });
    expect(await heldBalance(ctx)).toBe(0);
    expect(await owedToSellers(ctx)).toBe(12345.67);
    expect(bankBalance(ctx)).toBe(r2(1000 + 12345.67));
    expectBooksSound(ctx);
    expect(postings(ctx)).toEqual([
      "SALES_DEPOSIT_RECEIVED: Dr Salaam Bank 12345.67 / Cr Buyer Deposits Held 12345.67",
      "SALES_DEPOSIT_FORFEIT: Dr Buyer Deposits Held 12345.67 / Cr Owed to Sellers 12345.67",
    ]);
    // Nothing anywhere in the books is income.
    const revenue = new Set(ctx.fake.all("ledgerAccount").filter((a) => a.kind === "REVENUE").map((a) => a.id));
    expect(ctx.fake.all("journalLine").filter((l) => revenue.has(l.ledgerAccountId))).toEqual([]);
    const [entry] = ctx.fake.all("journalEntry").filter((e) => e.sourceType === "SALES_DEPOSIT_FORFEIT");
    expect(entry).toMatchObject({ sourceId: deal.id, createdById: STAFF });
  });

  it("forfeiture is possible at closing too, and only once", async () => {
    const ctx = setup();
    const deal = await reserved(ctx);
    await startClosing({ ...by, dealId: deal.id }, ctx.db);
    await forfeit({ ...by, dealId: deal.id }, ctx.db);
    await expect(forfeit({ ...by, dealId: deal.id }, ctx.db)).rejects.toBeInstanceOf(IllegalDealTransition);
    expect(ctx.fake.all("journalEntry").filter((e) => e.sourceType === "SALES_DEPOSIT_FORFEIT")).toHaveLength(1);
  });
});

describe("illegal transitions are refused", () => {
  const cases: Array<[string, (ctx: Ctx, id: string) => Promise<unknown>]> = [
    ["close", (ctx, id) => close({ ...by, dealId: id }, ctx.db)],
    ["forfeit", (ctx, id) => forfeit({ ...by, dealId: id }, ctx.db)],
    ["fall through", (ctx, id) => fallThrough({ ...by, dealId: id }, ctx.db)],
    ["start closing", (ctx, id) => startClosing({ ...by, dealId: id }, ctx.db)],
  ];
  for (const [what, act] of cases) {
    it(`OFFER cannot ${what}`, async () => {
      const ctx = setup();
      const deal = await offer(ctx);
      await expect(act(ctx, deal.id)).rejects.toBeInstanceOf(IllegalDealTransition);
      expect((await getDeal({ companyId: C, dealId: deal.id }, ctx.db)).events).toHaveLength(1);
      expect(ctx.fake.all("journalEntry")).toHaveLength(0);
    });
  }

  it("a reservation cannot be taken twice, a closed deal cannot change, and an exit is final", async () => {
    const ctx = setup();
    const deal = await reserved(ctx);
    await expect(reserve({ ...by, dealId: deal.id, depositMinor: 100, moneyAccountId: BANK }, ctx.db)).rejects.toBeInstanceOf(IllegalDealTransition);
    await expect(close({ ...by, dealId: deal.id }, ctx.db)).rejects.toThrow(/reservation cannot move to closed/);
    await startClosing({ ...by, dealId: deal.id }, ctx.db);
    await expect(withdraw({ ...by, dealId: deal.id }, ctx.db)).rejects.toThrow(/closing cannot move to withdrawn/);
    await close({ ...by, dealId: deal.id }, ctx.db);
    for (const act of [withdraw, fallThrough, forfeit, startClosing]) {
      await expect(act({ ...by, dealId: deal.id }, ctx.db)).rejects.toThrow(/closed and can no longer change/);
    }
    expect(ctx.fake.all("dealEvent")).toHaveLength(4);
    expect(postings(ctx)).toHaveLength(2);
    expectBooksSound(ctx);
  });

  it("two people moving the same deal at once: exactly one wins, and the deposit moves once", async () => {
    const ctx = setup();
    const deal = await reserved(ctx);
    const results = await Promise.allSettled([withdraw({ ...by, dealId: deal.id }, ctx.db), forfeit({ ...by, dealId: deal.id }, ctx.db)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason instanceof DealStateChanged || lost.reason instanceof IllegalDealTransition).toBe(true);
    expect(ctx.fake.all("dealEvent")).toHaveLength(3);
    expect(postings(ctx)).toHaveLength(2);
    expect(await heldBalance(ctx)).toBe(0);
    expectBooksSound(ctx);
  });

  it("refuses bad money, dates and parties before anything is written", async () => {
    const ctx = setup();
    await expect(offer(ctx, { offerPriceMinor: 99.5 })).rejects.toThrow(/whole, positive amount/);
    await expect(offer(ctx, { buyerPersonId: SELLER })).rejects.toThrow(/same person/);
    await expect(offer(ctx, { buyerPersonId: "d00000000000000000000099" })).rejects.toThrow(/buyer was not found/);
    await expect(offer(ctx, { occurredAt: "2027-01-01" })).rejects.toThrow(/future/);
    const deal = await offer(ctx);
    await expect(reserve({ ...by, dealId: deal.id, depositMinor: 20_000_000, moneyAccountId: BANK }, ctx.db)).rejects.toThrow(/more than the agreed price/);
    await expect(reserve({ ...by, dealId: deal.id, depositMinor: 0, moneyAccountId: BANK }, ctx.db)).rejects.toThrow(/whole, positive/);
    await expect(reserve({ ...by, dealId: deal.id, depositMinor: 100, moneyAccountId: BANK, occurredAt: day("2026-10-15") }, ctx.db)).rejects.toThrow(/before the deal's previous change/);
    await expect(reserve({ ...by, dealId: deal.id, depositMinor: 100, moneyAccountId: "e00000000000000000000009" }, ctx.db)).rejects.toThrow(/not found or inactive/);
    expect((await getDeal({ companyId: C, dealId: deal.id }, ctx.db)).state).toBe("OFFER");
    expect(ctx.fake.all("journalEntry")).toHaveLength(0);
    expect(ctx.fake.all("accountTransaction")).toHaveLength(0);
    expect(ctx.fake.all("dealEvent")).toHaveLength(1);
  });

  it("needs the seller named when the unit has joint owners", async () => {
    const ctx = setup({ owners: 2 });
    await expect(offer(ctx)).rejects.toThrow(/Name the seller/);
    await expect(offer(ctx, { sellerPersonId: SELLER })).resolves.toMatchObject({ sellerPersonId: SELLER });
  });

  it("refuses a deposit before the Books Start Date is set, so a deposit never moves without its liability entry", async () => {
    const ctx = setup({ started: false });
    const deal = await offer(ctx);
    await expect(reserve({ ...by, dealId: deal.id, depositMinor: 100, moneyAccountId: BANK }, ctx.db)).rejects.toThrow(/Books Start Date/);
    expect(bankBalance(ctx)).toBe(1000);
    expect(ctx.fake.all("accountTransaction")).toHaveLength(0);
    expect((await getDeal({ companyId: C, dealId: deal.id }, ctx.db)).state).toBe("OFFER");
  });

  it("another Company's deal is not found", async () => {
    const ctx = setup();
    const deal = await offer(ctx);
    await expect(withdraw({ ...by, companyId: "c0000000000000000000000d", dealId: deal.id }, ctx.db)).rejects.toThrow(/Deal not found/);
  });
});

describe("a double sale blocks the closing", () => {
  it("keeps the deal in closing, records the refusal and returns the hold record; it closes once cleared", async () => {
    const ctx = setup();
    const deal = await reserved(ctx);
    await startClosing({ ...by, dealId: deal.id }, ctx.db);
    block.hold = { id: "hold-1", matchedDealId: "other-deal" };

    const blocked = await close({ ...by, dealId: deal.id }, ctx.db);
    expect(blocked).toMatchObject({ closed: false, hold: { id: "hold-1", matchedDealId: "other-deal" }, reason: expect.stringMatching(/possible double sale/) });
    expect(blocked.deal).toMatchObject({ state: "CLOSING", depositOutcome: null });
    expect(await heldBalance(ctx)).toBe(25000);
    expect(postings(ctx)).toHaveLength(1);
    const events = (await getDeal({ companyId: C, dealId: deal.id }, ctx.db)).events;
    expect(events.at(-1)).toMatchObject({ kind: "CLOSE_BLOCKED", fromState: "CLOSING", toState: "CLOSING", byUserId: STAFF, facts: { holdId: "hold-1" } });

    block.hold = null;
    const done = await close({ ...by, dealId: deal.id }, ctx.db);
    expect(done.closed).toBe(true);
    expect(await heldBalance(ctx)).toBe(0);
    expectBooksSound(ctx);
  });

  it("a refusal from the Listing rolls the whole transition back: no deposit, no event", async () => {
    const ctx = setup();
    const deal = await offer(ctx);
    vi.mocked(transitionListing).mockRejectedValueOnce(new Error("Listing is not LISTED"));
    await expect(reserve({ ...by, dealId: deal.id, depositMinor: 100, moneyAccountId: BANK }, ctx.db)).rejects.toThrow("Listing is not LISTED");
    expect((await getDeal({ companyId: C, dealId: deal.id }, ctx.db)).state).toBe("OFFER");
    expect(ctx.fake.all("journalEntry")).toHaveLength(0);
    expect(ctx.fake.all("accountTransaction")).toHaveLength(0);
    expect(bankBalance(ctx)).toBe(1000);
  });

  it("an error from the check that is not a block is not swallowed", async () => {
    const ctx = setup();
    const deal = await reserved(ctx);
    await startClosing({ ...by, dealId: deal.id }, ctx.db);
    vi.mocked(assertNoDoubleSale).mockRejectedValueOnce(new Error("title store down"));
    await expect(close({ ...by, dealId: deal.id }, ctx.db)).rejects.toThrow("title store down");
    expect((await getDeal({ companyId: C, dealId: deal.id }, ctx.db)).state).toBe("CLOSING");
  });
});
