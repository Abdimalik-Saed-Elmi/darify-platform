import { describe, expect, it, vi } from "vitest";

/**
 * Brief 11 section 11: round 7's decided-but-unbuilt sales items, each with a test written to FAIL
 * on the parent (spike/b9-integration @ 4c4008d) and PASS after: R7-SA-8 (the shared-owner rule is
 * a secondary check), R7-SA-7 (forfeiture needs no title chain, only no open hold) and R7-SA-4 (a
 * downward deposit correction the Account cannot cover, with an acknowledged shortfall and an
 * alarm). FakePrisma with the schema, through the real services and the real double-sale check;
 * nothing mocked but the global client, which is the same fake. Every name and number is invented.
 *
 * Tests marked GUARD pass on the parent too: they pin what must NOT change.
 */
vi.hoisted(() => {
  delete process.env.DO_SPACES_ACCESS_KEY_ID;
  delete process.env.DO_SPACES_SECRET_ACCESS_KEY;
});
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { assertNoDoubleSale, DoubleSaleBlocked, type DoubleSaleMatch } from "./double-sale";
import { addTitleLink, createTitleChain, recordSaleOnTitleChain } from "./title/title-chain.service";
import { correctDeposit, forfeit, getDeal, openOffer, reserve, type SalesDb } from "./deal.service";
import { getLedgerTotals } from "@/services/books/books.service";
import { SALES_DEPOSIT_ACCOUNTS } from "@/services/books/sales-deposit-accounts";

type Db = SalesDb;
const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const STAFF = hex(0x5af);
const BANK = hex(0xba7c);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-11-08T09:00:00.000Z");
const MOG = { latitude: 2.0469, longitude: 45.3182 };
/** About 500 m north, at the 4 decimal places that count as location evidence (round 7 N-1). */
const MOG_500M_NORTH = { latitude: 2.0514, longitude: 45.3182 };
const r2 = (n: number) => Math.round(n * 100) / 100;

let n = 0;
function world() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  fake.seed("company", { id: C, currency: "USD", name: "Invented Realty", country: "SO" });
  fake.seed("booksSettings", { companyId: C, booksStartDate: D("2026-10-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("account", { id: BANK, companyId: C, name: "Invented Bank", balance: 1000, isDeleted: false, isActive: true });
  const db = fake.asGlobalClient as unknown as Db;
  const unit = async (unitNumber: string, buildingId: string | null = null) =>
    db.unit.create({ data: { companyId: C, unitNumber, floorNumber: 0, unitType: "PLOT", buildingId }, select: { id: true } });
  let pn = 0;
  const person = async (name: string, extra: Record<string, unknown> = {}) =>
    db.person.create({ data: { id: hex(0xe0000 + ++pn), companyId: C, origin: "RECORDED", name, ...extra }, select: { id: true } });
  const chain = async (unitId: string, extra: Record<string, unknown> = {}) => createTitleChain(db, { companyId: C, unitId, byUserId: STAFF, ...extra });
  const link = async (chainId: string, personId: string, from: Date | null, to: Date | null = null) =>
    addTitleLink(db, { companyId: C, titleChainId: chainId, owner: { personId }, acquiredOn: from, relinquishedOn: to, byUserId: STAFF });
  const deal = async (unitId: string, buyerPersonId: string, state: string, sellerPersonId: string | null) =>
    db.deal.create({
      data: {
        companyId: C, listingId: hex(0x3157 + ++n), unitId, buyerPersonId, sellerPersonId, state: state as never, offerPriceMinor: 10_000_000, currency: "USD",
        depositMinor: 0, agreedPriceMinor: null, depositAccountId: null, depositPaymentMethodId: null, depositReceivedAt: null, depositOutcome: null,
        depositSettledAt: null, depositSettledAccountId: null, stateChangedAt: D("2026-11-01"), version: 0, createdById: STAFF,
      },
    });
  /** A deal reserved with a deposit through G's real pipeline: OFFER -> RESERVATION, 25000 into the bank. */
  const reserved = async (opts: { withChain: boolean }, depositMinor = 2_500_000) => {
    n++;
    const u = await unit(`RS-${n}`);
    const buyer = await person(`Buyer Invented ${n}`);
    const seller = await person(`Seller Invented ${n}`);
    if (opts.withChain) {
      const c = await chain(u.id, { latitude: MOG.latitude, longitude: MOG.longitude });
      await link(c.id, seller.id, D("2015-01-01"));
    }
    const listingId = hex(0x4000 + n);
    fake.seed("listing", { id: listingId, companyId: C, salesInventoryItemId: hex(0x5000 + n), unitId: u.id, askingPriceMinor: 12_000_000, currency: "USD", state: "LISTED", stateChangedAt: D("2026-10-15") });
    const by = { companyId: C, byUserId: STAFF, now: NOW };
    const d = await openOffer({ ...by, listingId, buyerPersonId: buyer.id, sellerPersonId: seller.id, offerPriceMinor: 11_000_000, occurredAt: D("2026-11-01") }, db);
    await reserve({ ...by, dealId: d.id, depositMinor, moneyAccountId: BANK, occurredAt: D("2026-11-02") }, db);
    return { unitId: u.id, d, by, buyerId: buyer.id, sellerId: seller.id };
  };
  return { fake, db, unit, person, chain, link, deal, reserved };
}
type World = ReturnType<typeof world>;

async function blocked(db: Db, dealId: string): Promise<DoubleSaleBlocked | null> {
  try {
    await assertNoDoubleSale(db, { companyId: C, dealId }, { now: NOW, byUserId: STAFF });
    return null;
  } catch (e) {
    if (e instanceof DoubleSaleBlocked) return e;
    throw e;
  }
}
const kindsOf = (e: DoubleSaleBlocked | null) => (e ? [...new Set((e.hold.matches as unknown as DoubleSaleMatch[]).map((m) => m.kind))].sort() : []);

/** The books, for the ledger review: every Journal Entry as one line, balanced. */
function postings(w: World): string[] {
  const names = new Map(w.fake.all("ledgerAccount").map((a) => [a.id as string, (a.cashAndBankAccountId ? "Bank" : a.name) as string]));
  return w.fake.all("journalEntry").map((e) => {
    const ls = w.fake.all("journalLine").filter((l) => l.journalEntryId === e.id);
    const side = (s: "debit" | "credit") => ls.filter((l) => (l[s] as number) > 0).map((l) => `${names.get(l.ledgerAccountId as string)} ${l[s]}`).join(" + ");
    expect(r2(ls.reduce((s, l) => s + (l.debit as number) - (l.credit as number), 0))).toBe(0);
    return `${e.sourceType} [${e.sourceId}]: Dr ${side("debit")} / Cr ${side("credit")}`;
  });
}
const totals = async (w: World) => {
  const t = await getLedgerTotals(w.fake.direct, C);
  const acc = (custom: string) => w.fake.all("ledgerAccount").find((a) => a.uniqueKey === `${C}:custom:${custom}`)?.id as string;
  const held = t.get(acc(SALES_DEPOSIT_ACCOUNTS.BUYER_DEPOSITS_HELD.customId));
  const owed = t.get(acc(SALES_DEPOSIT_ACCOUNTS.OWED_TO_SELLERS.customId));
  const bankId = w.fake.all("ledgerAccount").find((a) => a.cashAndBankAccountId === BANK)?.id as string;
  const bank = t.get(bankId);
  return {
    held: held ? r2(held.credit - held.debit) : 0,
    owedToSellers: owed ? r2(owed.credit - owed.debit) : 0,
    bankLedger: bank ? r2(bank.debit - bank.credit) : 0,
    bankBalance: w.fake.all("account").find((a) => a.id === BANK)!.balance as number,
  };
};

// ------------------------------------------------------------------ R7-SA-8

describe("R7-SA-8: the shared-owner rule fires only when location or plot identity do not already tell the chains apart", () => {
  /** A subdivider S, first owner of two plots sold off one parcel, each now held by its own owner who is selling. */
  async function subdivided(w: World, plot1: Record<string, unknown>, plot2: Record<string, unknown>) {
    const s = await w.person("Subdivider Invented", { nationalId: "SO10203040" });
    const u1 = await w.unit("PL-1");
    const u2 = await w.unit("PL-2");
    const c1 = await w.chain(u1.id, plot1);
    const c2 = await w.chain(u2.id, plot2);
    const owner1 = await w.person("Owner Invented One");
    const owner2 = await w.person("Owner Invented Two");
    await w.link(c1.id, s.id, D("2005-03-01"), D("2013-06-01"));
    await w.link(c1.id, owner1.id, D("2013-06-01"));
    await w.link(c2.id, s.id, D("2006-03-01"), D("2014-06-01"));
    await w.link(c2.id, owner2.id, D("2014-06-01"));
    const buyer = await w.person("Buyer Invented Plot");
    const d = await w.deal(u2.id, buyer.id, "CLOSING", owner2.id);
    return { d, s, c1, c2 };
  }

  it("R7-SA-8: two plots 500 m apart, each with its own plot number, are different land: the shared first owner holds nothing", async () => {
    const w = world();
    const { d } = await subdivided(w, { ...MOG, plotNumber: "1" }, { ...MOG_500M_NORTH, plotNumber: "2" });
    expect(await blocked(w.db, d.id)).toBeNull();
  });

  it("R7-SA-8: coordinates alone (500 m apart, no plot numbers) distinguish the chains", async () => {
    const w = world();
    const { d } = await subdivided(w, { ...MOG }, { ...MOG_500M_NORTH });
    expect(await blocked(w.db, d.id)).toBeNull();
  });

  it("R7-SA-8: plot identity alone (plot 7 and plot 8 in one district, no coordinates) distinguishes the chains", async () => {
    const w = world();
    const { d } = await subdivided(w, { plotNumber: "7", plotDescription: "Plot 7, Hodan" }, { plotNumber: "8", plotDescription: "Plot 8, Hodan" });
    expect(await blocked(w.db, d.id)).toBeNull();
  });

  it("R7-SA-8: coarse coordinates (3 dp) are no location evidence, so they distinguish nothing: the shared owner still holds", async () => {
    // GUARD on the principle's edge: a chain that cannot be placed precisely gets no benefit of the doubt.
    const w = world();
    const { d } = await subdivided(w, { latitude: 2.047, longitude: 45.318 }, { latitude: 2.051, longitude: 45.318 });
    expect(kindsOf(await blocked(w.db, d.id))).toContain("SHARED_PRIOR_OWNER");
  });

  it("R7-SA-8: P11, no location and no plot identity on either chain: the same owner gave up title on both, still caught (GUARD)", async () => {
    const w = world();
    const x = await w.person("Xasan Invented P11", { nationalId: "SO99887766" });
    const u1 = await w.unit("P11-A");
    const u2 = await w.unit("P11-B");
    const c1 = await w.chain(u1.id);
    const c2 = await w.chain(u2.id);
    await w.link(c1.id, x.id, D("2009-01-01"), D("2015-04-01"));
    await w.link(c2.id, x.id, D("2012-06-01"), D("2023-08-01"));
    const y = await w.person("Yusuf Invented P11");
    await w.link(c2.id, y.id, D("2023-08-01"));
    const buyer = await w.person("Buyer Invented P11");
    const d = await w.deal(u2.id, buyer.id, "CLOSING", y.id);
    expect(kindsOf(await blocked(w.db, d.id))).toContain("SHARED_PRIOR_OWNER");
  });

  it("R7-SA-8: P12, X sold chain A in 2015 and is the current owner, and seller, on chain B: still caught (GUARD)", async () => {
    const w = world();
    const x = await w.person("Xasan Invented P12", { nationalId: "SO99887767" });
    const p = await w.person("Pamela Invented P12");
    const u1 = await w.unit("P12-A");
    const u2 = await w.unit("P12-B");
    const c1 = await w.chain(u1.id);
    const c2 = await w.chain(u2.id);
    await w.link(c1.id, x.id, D("2009-01-01"), D("2015-04-01"));
    await w.link(c1.id, p.id, D("2015-04-01"));
    await w.link(c2.id, x.id, D("2012-06-01"));
    const buyer = await w.person("Buyer Invented P12");
    const d = await w.deal(u2.id, buyer.id, "CLOSING", x.id);
    expect(kindsOf(await blocked(w.db, d.id))).toContain("SHARED_PRIOR_OWNER");
  });

  it("R7-SA-8: the SAME plot number on both chains is not a distinction: the shared owner fires beside SAME_PLOT (GUARD)", async () => {
    const w = world();
    const { d } = await subdivided(w, { plotNumber: "12" }, { plotNumber: "12" });
    expect(kindsOf(await blocked(w.db, d.id))).toEqual(expect.arrayContaining(["SAME_PLOT", "SHARED_PRIOR_OWNER"]));
  });

  it("R7-SA-8: one chain placed, the other not: nothing distinguishes them, so the shared owner still fires (GUARD)", async () => {
    const w = world();
    const { d } = await subdivided(w, { ...MOG, plotNumber: "1" }, { plotDescription: "Plot behind the invented market, Hodan" });
    expect(kindsOf(await blocked(w.db, d.id))).toContain("SHARED_PRIOR_OWNER");
  });

  it("R7-SA-8 (SA's option (d)): the shared owner's link on the other chain was written by a closed system sale, so no hold", async () => {
    const w = world();
    // Two chains placed only by a numbered description (no coordinates, no plot number): not distinguished.
    const x = await w.person("Xasan Invented D", { nationalId: "SO55443322" });
    const y = await w.person("Yusuf Invented D");
    const uA = await w.unit("D-A");
    const uB = await w.unit("D-B");
    const cA = await w.chain(uA.id, { plotDescription: "House 3 near the invented market, Hodan" });
    const cB = await w.chain(uB.id, { plotDescription: "House 5 behind the invented mosque, Hodan" });
    await w.link(cA.id, x.id, D("2020-06-01"));
    await w.link(cB.id, y.id, D("2010-01-01"));
    // X bought unit B through the system: the close wrote X's link on chain B (acquired 2020-06-15,
    // within 30 days of X's acquisition of A, so without (d) the two acquisitions are "close").
    const purchase = await w.deal(uB.id, x.id, "CLOSED", y.id);
    await recordSaleOnTitleChain(w.db, { companyId: C, unitId: uB.id, dealId: purchase.id, buyerPersonId: x.id, closedOn: D("2020-06-15"), byUserId: STAFF });
    const buyer = await w.person("Buyer Invented D");
    const d = await w.deal(uA.id, buyer.id, "CLOSING", x.id);
    expect(await blocked(w.db, d.id)).toBeNull();
  });

  it("R7-SA-8 (d) is only a filter: the same two chains with X's link on B recorded by hand are still held (GUARD)", async () => {
    const w = world();
    const x = await w.person("Xasan Invented D2", { nationalId: "SO55443323" });
    const y = await w.person("Yusuf Invented D2");
    const uA = await w.unit("D2-A");
    const uB = await w.unit("D2-B");
    const cA = await w.chain(uA.id, { plotDescription: "House 3 near the invented market, Hodan" });
    const cB = await w.chain(uB.id, { plotDescription: "House 5 behind the invented mosque, Hodan" });
    await w.link(cA.id, x.id, D("2020-06-01"));
    await w.link(cB.id, y.id, D("2010-01-01"), D("2020-06-15"));
    await w.link(cB.id, x.id, D("2020-06-15"));
    const buyer = await w.person("Buyer Invented D2");
    const d = await w.deal(uA.id, buyer.id, "CLOSING", x.id);
    expect(kindsOf(await blocked(w.db, d.id))).toContain("SHARED_PRIOR_OWNER");
  });
});

// ------------------------------------------------------------------ R7-SA-7

describe("R7-SA-7: forfeiture is refused under an open hold, and needs no title chain", () => {
  it("R7-SA-7: a defaulting buyer's deposit on a unit with NO title chain is forfeited: only money moves, to Owed to Sellers", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: false });
    const out = await forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db);
    expect(out).toMatchObject({ state: "FORFEITED", depositOutcome: "FORFEITED" });
    expect(await totals(w)).toEqual({ held: 0, owedToSellers: 25000, bankLedger: 25000, bankBalance: 26000 });
    expect(postings(w)).toEqual([
      `SALES_DEPOSIT_RECEIVED [${d.id}]: Dr Bank 25000 / Cr Buyer Deposits Held 25000`,
      `SALES_DEPOSIT_FORFEIT [${d.id}]: Dr Buyer Deposits Held 25000 / Cr Owed to Sellers 25000`,
    ]);
    // No title was transferred and no hold was raised: the unit still has no chain, and the missing
    // chain (NO_TITLE_CHAIN) is the one match the forfeiture check leaves out (ledger D1).
    expect(w.fake.all("titleChain")).toHaveLength(0);
    expect(w.fake.all("doubleSaleHold")).toHaveLength(0);
  });

  // ----- ledger review D1 (R7-SA-7): positive double-sale evidence still blocks a forfeiture -----
  it("D1: the chain names ANOTHER current owner: forfeiture is refused, a SELLER_NOT_TITLE_HOLDER hold is raised, the deposit stays held", async () => {
    const w = world();
    const { d, by, unitId, sellerId } = await w.reserved({ withChain: false });
    const realOwner = await w.person("Real Owner Invented");
    const c = await w.chain(unitId, { latitude: MOG.latitude, longitude: MOG.longitude });
    await w.link(c.id, realOwner.id, D("2015-01-01"));
    expect(sellerId).not.toBe(realOwner.id);
    await expect(forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db)).rejects.toBeInstanceOf(DoubleSaleBlocked);
    const holds = w.fake.all("doubleSaleHold");
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({ dealId: d.id, status: "OPEN", matchKinds: ["SELLER_NOT_TITLE_HOLDER"] });
    const view = await getDeal({ companyId: C, dealId: d.id }, w.db);
    expect(view.state).toBe("RESERVATION");
    expect(view.depositOutcome).toBeNull();
    expect(view.events.filter((e) => e.kind === "FORFEIT_BLOCKED").map((e) => (e.facts as { holdId: string }).holdId)).toEqual([holds[0].id]);
    // Nothing is owed to a "seller" who does not hold title: the deposit is still held, one entry only.
    expect(await totals(w)).toEqual({ held: 25000, owedToSellers: 0, bankLedger: 25000, bankBalance: 26000 });
    expect(postings(w)).toEqual([`SALES_DEPOSIT_RECEIVED [${d.id}]: Dr Bank 25000 / Cr Buyer Deposits Held 25000`]);
  });

  it("D1: the Unit was already sold to another buyer by a CLOSED deal: forfeiture is refused (SAME_UNIT), nothing owed to the seller", async () => {
    const w = world();
    const { d, by, unitId, sellerId } = await w.reserved({ withChain: false });
    const earlierBuyer = await w.person("Earlier Buyer Invented");
    await w.deal(unitId, earlierBuyer.id, "CLOSED", sellerId);
    await expect(forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db)).rejects.toBeInstanceOf(DoubleSaleBlocked);
    const holds = w.fake.all("doubleSaleHold");
    expect(holds).toHaveLength(1);
    expect(holds[0].matchKinds).toEqual(["SAME_UNIT"]);
    expect((holds[0].matches as Array<{ kind: string }>).map((m) => m.kind)).not.toContain("NO_TITLE_CHAIN");
    expect(await totals(w)).toMatchObject({ held: 25000, owedToSellers: 0 });
    expect((await getDeal({ companyId: C, dealId: d.id }, w.db)).state).toBe("RESERVATION");
  });

  it("D1: a chain with no owner and nothing placing the plot (EMPTY) is no block either: forfeited, no hold (GUARD)", async () => {
    const w = world();
    const { d, by, unitId } = await w.reserved({ withChain: false });
    await w.chain(unitId);
    const out = await forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db);
    expect(out).toMatchObject({ state: "FORFEITED", depositOutcome: "FORFEITED" });
    expect(w.fake.all("doubleSaleHold")).toHaveLength(0);
    expect(await totals(w)).toMatchObject({ held: 0, owedToSellers: 25000 });
  });

  it("D1: once the SELLER_NOT_TITLE_HOLDER hold is RESOLVED and CLEARED by the parties, the same forfeiture goes through", async () => {
    const w = world();
    const { d, by, unitId } = await w.reserved({ withChain: false });
    const realOwner = await w.person("Real Owner Invented");
    const c = await w.chain(unitId, { latitude: MOG.latitude, longitude: MOG.longitude });
    await w.link(c.id, realOwner.id, D("2015-01-01"));
    await expect(forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db)).rejects.toBeInstanceOf(DoubleSaleBlocked);
    const hold = w.fake.all("doubleSaleHold")[0];
    hold.status = "RESOLVED";
    hold.resolution = "CLEARED";
    expect(await forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db)).toMatchObject({ state: "FORFEITED" });
    expect(w.fake.all("doubleSaleHold")).toHaveLength(1);
  });

  it("R7-SA-7: an OPEN hold still refuses forfeiture, records FORFEIT_BLOCKED, and the deposit stays held (GUARD)", async () => {
    const w = world();
    const { d, by, unitId } = await w.reserved({ withChain: true });
    w.fake.seed("doubleSaleHold", { id: hex(0x401d), companyId: C, dealId: d.id, unitId, status: "OPEN", fingerprint: "f", matchKinds: ["SAME_PLOT"], matches: [], record: {}, raisedAt: NOW });
    await expect(forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db)).rejects.toBeInstanceOf(DoubleSaleBlocked);
    const view = await getDeal({ companyId: C, dealId: d.id }, w.db);
    expect(view.depositOutcome).toBeNull();
    expect(view.state).toBe("RESERVATION");
    expect(view.events.filter((e) => e.kind === "FORFEIT_BLOCKED").map((e) => (e.facts as { holdId: string }).holdId)).toEqual([hex(0x401d)]);
    expect(await totals(w)).toMatchObject({ held: 25000, owedToSellers: 0 });
  });

  it("R7-SA-7: an UPHELD hold refuses it too; a hold RESOLVED and CLEARED does not", async () => {
    const w = world();
    const { d, by, unitId } = await w.reserved({ withChain: true });
    w.fake.seed("doubleSaleHold", { id: hex(0x401e), companyId: C, dealId: d.id, unitId, status: "RESOLVED", resolution: "UPHELD", fingerprint: "f", matchKinds: [], matches: [], record: {}, raisedAt: NOW });
    await expect(forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db)).rejects.toBeInstanceOf(DoubleSaleBlocked);
    w.fake.all("doubleSaleHold").find((x) => x.id === hex(0x401e))!.resolution = "CLEARED";
    expect(await forfeit({ ...by, dealId: d.id, occurredAt: D("2026-11-05") }, w.db)).toMatchObject({ state: "FORFEITED" });
  });
});

// ------------------------------------------------------------------ R7-SA-4

describe("R7-SA-4: a downward deposit correction the Account cannot cover", () => {
  it("R7-SA-4: is refused by default, and nothing moves (GUARD)", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: true });
    w.fake.all("account").find((a) => a.id === BANK)!.balance = 100; // the cash was spent since
    await expect(correctDeposit({ ...by, dealId: d.id, depositMinor: 250_000, note: "Typed 25000 for 2500 at reservation" }, w.db)).rejects.toThrow(/Insufficient/);
    expect((await getDeal({ companyId: C, dealId: d.id }, w.db)).depositMinor).toBe(2_500_000);
    expect(w.fake.all("journalEntry")).toHaveLength(1);
    expect(w.fake.all("postingFailure")).toHaveLength(0);
  });

  it("R7-SA-4: with acknowledgeShortfall it is allowed, recorded on the DealEvent (who, when, how short) and alarmed", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: true });
    w.fake.all("account").find((a) => a.id === BANK)!.balance = 100;
    const out = await correctDeposit(
      { ...by, dealId: d.id, depositMinor: 250_000, note: "Typed 25000 for 2500 at reservation", occurredAt: D("2026-11-03"), acknowledgeShortfall: true },
      w.db,
    );
    expect(out).toMatchObject({ state: "RESERVATION", depositMinor: 250_000 });
    // The postings, for the ledger review: the same two lines as any correction down; the Account goes short.
    expect(postings(w)).toEqual([
      `SALES_DEPOSIT_RECEIVED [${d.id}]: Dr Bank 25000 / Cr Buyer Deposits Held 25000`,
      `SALES_DEPOSIT_CORRECTION [${d.id}:correction:2]: Dr Buyer Deposits Held 22500 / Cr Bank 22500`,
    ]);
    expect(await totals(w)).toEqual({ held: 2500, owedToSellers: 0, bankLedger: 2500, bankBalance: -22400 });
    expect(w.fake.all("accountTransaction").map((t) => [t.type, t.amount, t.referenceType, t.balanceAfter])).toEqual([
      ["CREDIT", 25000, "SALES_DEPOSIT", 26000],
      ["DEBIT", 22500, "SALES_DEPOSIT_CORRECTION", -22400],
    ]);
    const revenue = new Set(w.fake.all("ledgerAccount").filter((a) => a.kind === "REVENUE").map((a) => a.id));
    expect(w.fake.all("journalLine").filter((l) => revenue.has(l.ledgerAccountId))).toEqual([]);
    // The acknowledgement: attributed and dated, on the correction's own DealEvent.
    const events = (await getDeal({ companyId: C, dealId: d.id }, w.db)).events.filter((e) => e.kind === "DEPOSIT_CORRECTED");
    expect(events).toHaveLength(1);
    expect(events[0].byUserId).toBe(STAFF);
    expect((events[0].facts as Record<string, unknown>).acknowledgeShortfall).toEqual({
      byUserId: STAFF,
      at: "2026-11-03T00:00:00.000Z",
      accountId: BANK,
      balanceAfterMinor: -2_240_000,
      shortfallMinor: 2_240_000, // ledger D5: this correction's uncovered amount (22 500 removed, 100 covered)
      accountShortMinor: 2_240_000,
    });
    // The durable alarm row, in the PostingFailure pattern: the Account is short and must be reconciled.
    const alarms = w.fake.all("postingFailure");
    expect(alarms).toHaveLength(1);
    expect(alarms[0]).toMatchObject({
      companyId: C,
      operation: "SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED",
      sourceType: "SALES_DEPOSIT_CORRECTION",
      sourceId: d.id,
      errorName: "ACCOUNT_SHORT",
    });
    expect(String(alarms[0].errorMessage)).toMatch(/short by 22400/);
    expect(String(alarms[0].errorMessage)).toMatch(/Reconcile the Account/);
    expect(String(alarms[0].errorMessage)).toContain(STAFF);
  });

  it("R7-SA-4: acknowledged, but the Account can cover it: the acknowledgement is recorded with no shortfall, and no alarm", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: true });
    await correctDeposit({ ...by, dealId: d.id, depositMinor: 250_000, note: "Typed 25000 for 2500 at reservation", occurredAt: D("2026-11-03"), acknowledgeShortfall: true }, w.db);
    expect(await totals(w)).toMatchObject({ held: 2500, bankBalance: 3500 });
    const events = (await getDeal({ companyId: C, dealId: d.id }, w.db)).events.filter((e) => e.kind === "DEPOSIT_CORRECTED");
    expect((events[0].facts as Record<string, unknown>).acknowledgeShortfall).toMatchObject({ byUserId: STAFF, shortfallMinor: 0 });
    expect(w.fake.all("postingFailure")).toHaveLength(0);
  });

  it("R7-SA-4: acknowledgeShortfall on a correction UP changes nothing: it is not recorded", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: true });
    await correctDeposit({ ...by, dealId: d.id, depositMinor: 3_000_000, note: "Receipt shows 30000, not 25000", occurredAt: D("2026-11-03"), acknowledgeShortfall: true }, w.db);
    const events = (await getDeal({ companyId: C, dealId: d.id }, w.db)).events.filter((e) => e.kind === "DEPOSIT_CORRECTED");
    expect((events[0].facts as Record<string, unknown>).acknowledgeShortfall).toBeUndefined();
    expect(w.fake.all("postingFailure")).toHaveLength(0);
  });

  // ----- ledger review D5, D6 (R7-SA-4) -----
  const ackOf = async (w: World, dealId: string) => {
    const ev = (await getDeal({ companyId: C, dealId }, w.db)).events.find((e) => e.kind === "DEPOSIT_CORRECTED")!;
    return (ev.facts as Record<string, unknown>).acknowledgeShortfall as Record<string, unknown>;
  };

  it("D5: on an Account already short, shortfallMinor is THIS correction's uncovered amount; the Account's whole shortfall is accountShortMinor (the reviewer's P-SA4-1)", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: true });
    w.fake.all("account").find((a) => a.id === BANK)!.balance = -5000; // short already, from an earlier acknowledged correction
    await correctDeposit({ ...by, dealId: d.id, depositMinor: 2_400_000, note: "Typed 25000 for 24000 at reservation", occurredAt: D("2026-11-03"), acknowledgeShortfall: true }, w.db);
    expect(await ackOf(w, d.id)).toEqual({
      byUserId: STAFF,
      at: "2026-11-03T00:00:00.000Z",
      accountId: BANK,
      balanceAfterMinor: -600_000,
      shortfallMinor: 100_000, // this correction removed 1 000, none of it covered
      accountShortMinor: 600_000, // the Account is short 6 000 in all; 5 000 of it was already there
    });
    const alarms = w.fake.all("postingFailure");
    expect(alarms).toHaveLength(1);
    expect(String(alarms[0].errorMessage)).toMatch(/short by 6000 \(balance -6000\).*of the 1000 removed, 1000 was cash never received \(the Account was already short by 5000 before this correction\)/);
  });

  it("D5: a correction the Account covers in part: shortfallMinor is only the part past zero, less than the amount removed", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: true });
    w.fake.all("account").find((a) => a.id === BANK)!.balance = 10_000; // 10 000 covers part of the 22 500 removed
    await correctDeposit({ ...by, dealId: d.id, depositMinor: 250_000, note: "Typed 25000 for 2500 at reservation", occurredAt: D("2026-11-03"), acknowledgeShortfall: true }, w.db);
    expect(await ackOf(w, d.id)).toMatchObject({ balanceAfterMinor: -1_250_000, shortfallMinor: 1_250_000, accountShortMinor: 1_250_000 });
    expect(String(w.fake.all("postingFailure")[0].errorMessage)).toMatch(/of the 22500 removed, 12500 was cash never received, and the shortfall was acknowledged/);
  });

  it("D6: when the alarm row cannot be written, the correction does not commit either: nothing moves, no event, no alarm", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: true });
    w.fake.all("account").find((a) => a.id === BANK)!.balance = 100;
    const logger = (await import("@/utils/logger")).default;
    const logged = vi.spyOn(logger, "error").mockImplementation(() => logger as never);
    w.fake.failOn.add("postingFailure"); // the alarm row's write throws (a client-side failure, not a server abort)
    await expect(
      correctDeposit({ ...by, dealId: d.id, depositMinor: 250_000, note: "Typed 25000 for 2500 at reservation", occurredAt: D("2026-11-03"), acknowledgeShortfall: true }, w.db),
    ).rejects.toThrow();
    const view = await getDeal({ companyId: C, dealId: d.id }, w.db);
    expect(view.depositMinor).toBe(2_500_000);
    expect(view.events.filter((e) => e.kind === "DEPOSIT_CORRECTED")).toEqual([]);
    expect(w.fake.all("journalEntry")).toHaveLength(1);
    expect(w.fake.all("accountTransaction")).toHaveLength(1);
    expect(await totals(w)).toEqual({ held: 25000, owedToSellers: 0, bankLedger: 25000, bankBalance: 100 });
    expect(w.fake.all("postingFailure")).toHaveLength(0);
    // No tagged alarm line for an attempt that rolled back.
    expect(logged.mock.calls.filter((c) => String(c[0]).includes("[BOOKS_POSTING_FAILED]"))).toEqual([]);
    logged.mockRestore();
  });

  it("D6: the tagged alarm line is logged once, after the correction and its alarm row have committed together", async () => {
    const w = world();
    const { d, by } = await w.reserved({ withChain: true });
    w.fake.all("account").find((a) => a.id === BANK)!.balance = 100;
    const logger = (await import("@/utils/logger")).default;
    const logged = vi.spyOn(logger, "error").mockImplementation(() => logger as never);
    await correctDeposit({ ...by, dealId: d.id, depositMinor: 250_000, note: "Typed 25000 for 2500 at reservation", occurredAt: D("2026-11-03"), acknowledgeShortfall: true }, w.db);
    const lines = logged.mock.calls.map((c) => String(c[0])).filter((s) => s.includes("[BOOKS_POSTING_FAILED]"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/operation=SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED source=SALES_DEPOSIT_CORRECTION:/);
    expect(lines[0]).toMatch(/error=ACCOUNT_SHORT: .*short by 22400/);
    expect(w.fake.all("postingFailure")).toHaveLength(1);
    logged.mockRestore();
  });
});
