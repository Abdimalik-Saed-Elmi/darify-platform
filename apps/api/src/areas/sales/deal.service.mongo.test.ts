import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { getLedgerTotals } from "@/services/books/books.service";
import { close, forfeit, getDeal, openOffer, reserve, startClosing, withdraw, type SalesDb } from "./deal.service";
import { IllegalDealTransition } from "./deal-rules";

/**
 * The Deal service against a REAL local mongod (synthetic data only): real MongoDB transactions,
 * the real unique postingKey index, real write conflicts. Runs only when TIER2_INDEX_TEST_URL is
 * set, and only against 127.0.0.1 (the same switch as the other *.mongo.test.ts files), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27146/?replicaSet=rs0&directConnection=true npx vitest run src/areas/sales/deal.service.mongo.test.ts
 * It uses its own database (b8_sales_deal_test): `prisma db push` once, then every collection is
 * emptied before each case.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b8_sales_deal_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);
const day = (d: string) => new Date(`${d}T09:00:00Z`);
const now = day("2026-11-07");
const r2 = (n: number) => Math.round(n * 100) / 100;

describe.skipIf(!local)("the sales Deal service on a real mongod", () => {
  let prisma: PrismaClient;
  let db: SalesDb;
  let C: string;
  let bank: string;
  let listing: string;
  let buyer: string;
  let seller: string;

  beforeAll(async () => {
    const root = path.resolve(__dirname, "..", "..", "..");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: root,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DATABASE_URL: dbUrl() },
      encoding: "utf8",
      timeout: 600_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl() } } });
    await prisma.$connect();
    db = prisma as unknown as SalesDb;
  }, 600_000);
  afterAll(async () => {
    if (prisma) {
      await prisma.$runCommandRaw({ dropDatabase: 1 });
      await prisma.$disconnect();
    }
  });
  beforeEach(async () => {
    const { cursor } = (await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true })) as { cursor: { firstBatch: { name: string }[] } };
    for (const { name } of cursor.firstBatch) await prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] });
    const company = await prisma.company.create({
      data: { name: "Hodan Realty", businessType: "REAL_ESTATE", phone: "+252610000000", email: "sales-test@example.invalid", country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" },
    });
    C = company.id;
    await prisma.booksSettings.create({ data: { companyId: C, booksStartDate: new Date("2026-10-01T00:00:00.000Z") } }); // a date label (Brief 15 A, R10-G3(a))
    bank = (await prisma.account.create({ data: { companyId: C, name: "Salaam Bank", balance: 1000 } })).id;
    const unit = await prisma.unit.create({ data: { companyId: C, unitNumber: "12A", floorNumber: 1 } });
    // brief 9 SA: F's Listing now requires its currency and date (the fixture predated them).
    listing = (await prisma.listing.create({ data: { companyId: C, salesInventoryItemId: unit.id, unitId: unit.id, askingPriceMinor: 12_000_000, currency: "USD", state: "LISTED", stateChangedAt: day("2026-10-15") } })).id;
    buyer = (await prisma.person.create({ data: { companyId: C, name: "Ayaan Buyer", origin: "BACKFILL_TENANT" } })).id;
    seller = (await prisma.person.create({ data: { companyId: C, name: "Faarax Seller", origin: "BACKFILL_OWNER_USER" } })).id;
    // brief 9 SA: no title chain, no close (R6-H-3); the seller holds the title, and closing appends the buyer.
    const chain = await prisma.titleChain.create({ data: { companyId: C, unitId: unit.id, latitude: 2.0469, longitude: 45.3182, plotNumber: "Invented 41" } });
    await prisma.titleLink.create({ data: { companyId: C, titleChainId: chain.id, sequence: 1, ownerPersonId: seller, acquiredOn: day("2015-01-01"), relinquishedOn: null } });
  }, 120_000);

  const by = () => ({ companyId: C, byUserId: null, now });
  const reserved = async (depositMinor = 2_500_000) => {
    const deal = await openOffer({ ...by(), listingId: listing, buyerPersonId: buyer, sellerPersonId: seller, offerPriceMinor: 11_500_000, occurredAt: day("2026-11-01") }, db);
    return reserve({ ...by(), dealId: deal.id, depositMinor, moneyAccountId: bank, occurredAt: day("2026-11-02") }, db);
  };
  const balances = async () => {
    const accounts = await prisma.ledgerAccount.findMany({ where: { companyId: C } });
    const totals = await getLedgerTotals(prisma, C);
    const out: Record<string, number> = {};
    for (const a of accounts) {
      const t = totals.get(a.id);
      if (t) out[a.name] = r2(a.kind === "ASSET" ? t.debit - t.credit : t.credit - t.debit);
    }
    return out;
  };
  const expectEveryEntryBalances = async () => {
    const entries = await prisma.journalEntry.findMany({ where: { companyId: C }, include: { lines: true } });
    for (const e of entries) {
      const net = r2(e.lines.reduce((s, l) => s + l.debit - l.credit, 0));
      expect({ entry: e.sourceType, net }).toEqual({ entry: e.sourceType, net: 0 });
      expect(r2(e.lines.reduce((s, l) => s + l.debit, 0))).toBe(e.totalAmount);
    }
    const revenue = await prisma.journalLine.count({ where: { companyId: C, ledgerAccount: { kind: "REVENUE" } } });
    expect(revenue).toBe(0);
    return entries.map((e) => e.sourceType);
  };

  it("a sale end to end: every posting balances, the deposit is held then owed to the seller", async () => {
    const deal = await reserved();
    expect(await balances()).toEqual({ "Cash & Bank": 25000, "Buyer Deposits Held": 25000 });
    await startClosing({ ...by(), dealId: deal.id }, db);
    const result = await close({ ...by(), dealId: deal.id }, db);
    expect(result).toMatchObject({ closed: true, deal: { state: "CLOSED", depositOutcome: "APPLIED_TO_PRICE", version: 3 } });
    expect(await balances()).toEqual({ "Cash & Bank": 25000, "Buyer Deposits Held": 0, "Owed to Sellers": 25000 });
    expect((await prisma.account.findUniqueOrThrow({ where: { id: bank } })).balance).toBe(26000);
    expect(await expectEveryEntryBalances()).toEqual(["SALES_DEPOSIT_RECEIVED", "SALES_DEPOSIT_APPLIED"]);
    const view = await getDeal({ companyId: C, dealId: deal.id }, db);
    expect(view.events.map((e) => `${e.fromState}->${e.toState}`)).toEqual(["LISTED->OFFER", "OFFER->RESERVATION", "RESERVATION->CLOSING", "CLOSING->CLOSED"]);
  });

  it("a withdrawn reservation returns the deposit", async () => {
    const deal = await reserved();
    await withdraw({ ...by(), dealId: deal.id, note: "Buyer withdrew" }, db);
    expect(await balances()).toEqual({ "Cash & Bank": 0, "Buyer Deposits Held": 0 });
    expect((await prisma.account.findUniqueOrThrow({ where: { id: bank } })).balance).toBe(1000);
    expect(await expectEveryEntryBalances()).toEqual(["SALES_DEPOSIT_RECEIVED", "SALES_DEPOSIT_REFUND"]);
  });

  it("a forfeited deposit posts out of the held liability to what is owed to the seller", async () => {
    const deal = await reserved(1_234_567);
    await forfeit({ ...by(), dealId: deal.id }, db);
    expect(await balances()).toEqual({ "Cash & Bank": 12345.67, "Buyer Deposits Held": 0, "Owed to Sellers": 12345.67 });
    expect(await expectEveryEntryBalances()).toEqual(["SALES_DEPOSIT_RECEIVED", "SALES_DEPOSIT_FORFEIT"]);
    await expect(withdraw({ ...by(), dealId: deal.id }, db)).rejects.toBeInstanceOf(IllegalDealTransition);
  });

  it("two concurrent exits from one reservation: one wins on real MongoDB, the deposit moves once", async () => {
    const deal = await reserved();
    const results = await Promise.allSettled([withdraw({ ...by(), dealId: deal.id }, db), forfeit({ ...by(), dealId: deal.id }, db)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.dealEvent.count({ where: { dealId: deal.id } })).toBe(3);
    const types = await expectEveryEntryBalances();
    expect(types).toHaveLength(2);
    expect((await balances())["Buyer Deposits Held"]).toBe(0);
  });
});
