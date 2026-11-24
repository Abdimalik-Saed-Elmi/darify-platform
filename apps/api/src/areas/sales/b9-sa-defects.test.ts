import { describe, expect, it, vi } from "vitest";

/**
 * Brief 9 SA: one test per defect closed (review A3 H-1 to H-16, Brief 9 B and D), each written to
 * FAIL on the parent (spike/three-lines-integration @ 9fad621) and PASS after. FakePrisma with the
 * schema, through the real services and H's real check (nothing here is mocked but the global
 * client, which is the same fake). Every name, number and place is invented.
 *
 * Anything that exists only after the fix is imported inside its test, so that on the parent each
 * test fails on its own rather than the file failing to load.
 */
vi.hoisted(() => {
  delete process.env.DO_SPACES_ACCESS_KEY_ID;
  delete process.env.DO_SPACES_SECRET_ACCESS_KEY;
});
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { assertNoDoubleSale, DoubleSaleBlocked, findDoubleSaleHits, resolveDoubleSaleHold, type DoubleSaleMatch } from "./double-sale";
import { addTitleEvidence, addTitleLink, createTitleChain, updateTitleChainLocation } from "./title/title-chain.service";
import { describePlot, matchDescription } from "./title/title-match-rules";
import { scoreTitleChain, type ChainForScore } from "./title/title-completeness";
import { close, forfeit, getDeal, openOffer, reserve, startClosing, type SalesDb } from "./deal.service";
import { holdResolveSchema } from "@/validation/admin/sales/TitleValidation";
import { getLedgerTotals } from "@/services/books/books.service";
import { SALES_DEPOSIT_ACCOUNTS } from "@/services/books/sales-deposit-accounts";

type Db = SalesDb;
const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const STAFF = hex(0x5af);
const CLEARER = hex(0xc1ea);
const BANK = hex(0xba7c);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-11-07T09:00:00.000Z");
const MOG = { latitude: 2.0469, longitude: 45.3182 };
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
  // explicit 24-hex ids: G's offer refuses any other shape of Person id
  const person = async (name: string, extra: Record<string, unknown> = {}) => db.person.create({ data: { id: hex(0xd0000 + ++pn), companyId: C, origin: "RECORDED", name, ...extra }, select: { id: true } });
  const chain = async (unitId: string, extra: Record<string, unknown> = {}) => createTitleChain(db, { companyId: C, unitId, byUserId: STAFF, ...extra });
  const link = async (chainId: string, personId: string, from: Date | null, to: Date | null = null) =>
    addTitleLink(db, { companyId: C, titleChainId: chainId, owner: { personId }, acquiredOn: from, relinquishedOn: to, byUserId: STAFF });
  const deal = async (unitId: string, buyerPersonId: string, state: string, sellerPersonId: string | null, createdById: string | null = STAFF) =>
    db.deal.create({
      data: {
        companyId: C, listingId: hex(0x1157), unitId, buyerPersonId, sellerPersonId, state: state as never, offerPriceMinor: 10_000_000, currency: "USD",
        depositMinor: 0, agreedPriceMinor: null, depositAccountId: null, depositPaymentMethodId: null, depositReceivedAt: null, depositOutcome: null,
        depositSettledAt: null, depositSettledAccountId: null, stateChangedAt: D("2026-11-01"), version: 0, createdById,
      },
    });
  /** A placed plot on its own unit, its seller the current owner, and a deal naming that seller. */
  const sale = async (label: string, opts: { chainExtra?: Record<string, unknown>; prior?: Array<[string, Date, Date]>; state?: string; buildingId?: string | null; unitNumber?: string } = {}) => {
    n++;
    const u = await unit(opts.unitNumber ?? `${label}-${n}`, opts.buildingId ?? null);
    const seller = await person(`Seller ${label}`);
    const buyer = await person(`Buyer ${label}`);
    const c = await chain(u.id, opts.chainExtra ?? { latitude: MOG.latitude + 0.01 * n, longitude: MOG.longitude + 0.01 });
    for (const [pid, from, to] of opts.prior ?? []) await link(c.id, pid, from, to);
    await link(c.id, seller.id, D("2019-01-01"));
    const d = await deal(u.id, buyer.id, opts.state ?? "CLOSING", seller.id);
    return { unitId: u.id, chainId: c.id, dealId: d.id, sellerId: seller.id, buyerId: buyer.id };
  };
  return { fake, db, unit, person, chain, link, deal, sale };
}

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

// ------------------------------------------------------------------ critical

describe("H-1 the seller is checked against the title", () => {
  it("H-1 (P6): X sold to P, P is on the chain; X selling the same unit again to Q is refused", async () => {
    const w = world();
    const u = await w.unit("P6");
    const x = await w.person("Xasan Invented One");
    const p = await w.person("Pamela Invented Two");
    const q = await w.person("Qamar Invented Three");
    const c = await w.chain(u.id, { latitude: MOG.latitude, longitude: MOG.longitude });
    await w.link(c.id, x.id, D("2010-01-01"), D("2026-10-01"));
    await w.deal(u.id, p.id, "CLOSED", x.id);
    await w.link(c.id, p.id, D("2026-10-01"));
    const second = await w.deal(u.id, q.id, "CLOSING", x.id);
    expect(kindsOf(await blocked(w.db, second.id))).toContain("SELLER_NOT_TITLE_HOLDER");
  });

  it("H-1 (P6b): a closed sale's buyer who is on the chain only from before that sale's seller does not count", async () => {
    const w = world();
    const u = await w.unit("P6b");
    const x = await w.person("Xasan Invented Four");
    const p = await w.person("Pamela Invented Five");
    const q = await w.person("Qamar Invented Six");
    const c = await w.chain(u.id, { latitude: MOG.latitude, longitude: MOG.longitude });
    await w.link(c.id, p.id, D("2001-01-01"), D("2005-01-01"));
    await w.link(c.id, x.id, D("2005-01-01"));
    const sold = await w.deal(u.id, p.id, "CLOSED", x.id);
    const second = await w.deal(u.id, q.id, "CLOSING", x.id);
    const e = await blocked(w.db, second.id);
    expect((e?.hold.matches as unknown as DoubleSaleMatch[] | undefined)?.some((m) => m.kind === "SAME_UNIT" && m.detail.otherDealId === sold.id)).toBe(true);
  });
});

describe("H-2 an empty chain is no chain", () => {
  it("H-2 (P7): a unit whose chain has no owner and no identifier cannot close", async () => {
    const w = world();
    const u = await w.unit("P7");
    const b = await w.person("Buyer Invented Seven");
    await w.chain(u.id);
    const d = await w.deal(u.id, b.id, "CLOSING", null);
    expect(kindsOf(await blocked(w.db, d.id))).toContain("NO_TITLE_CHAIN");
  });
});

// ------------------------------------------------------------------ high

describe("H-3 identifiers edited before the check do not evade it", () => {
  it("H-3 (P10): chain B's coordinates moved 10 km away before the close still match chain A's", async () => {
    const w = world();
    await w.sale("A", { chainExtra: { latitude: MOG.latitude, longitude: MOG.longitude } });
    const b = await w.sale("B", { chainExtra: { latitude: MOG.latitude, longitude: MOG.longitude } });
    await updateTitleChainLocation(w.db, { companyId: C, titleChainId: b.chainId, latitude: MOG.latitude + 0.09, longitude: MOG.longitude, byUserId: STAFF });
    expect(kindsOf(await blocked(w.db, b.dealId))).toContain("SAME_COORDINATES");
  });
});

describe("H-4 a blocked deal cannot be forfeited", () => {
  it("H-4 (G2): a deal held as a possible double sale is refused forfeiture, and the deposit stays held", async () => {
    const w = world();
    const u = await w.unit("G2");
    const buyer = await w.person("Buyer Invented Eight");
    const seller = await w.person("Seller Invented Nine");
    w.fake.seed("listing", { id: hex(0x1158), companyId: C, salesInventoryItemId: hex(0x1159), unitId: u.id, askingPriceMinor: 12_000_000, currency: "USD", state: "LISTED", stateChangedAt: D("2026-10-15") });
    const by = { companyId: C, byUserId: STAFF, now: NOW };
    const d = await openOffer({ ...by, listingId: hex(0x1158), buyerPersonId: buyer.id, sellerPersonId: seller.id, offerPriceMinor: 11_000_000, occurredAt: D("2026-11-01") }, w.db);
    await reserve({ ...by, dealId: d.id, depositMinor: 2_500_000, moneyAccountId: BANK, occurredAt: D("2026-11-02") }, w.db);
    await startClosing({ ...by, dealId: d.id, occurredAt: D("2026-11-03") }, w.db);
    const r = await close({ ...by, dealId: d.id }, w.db);
    expect(r.closed).toBe(false); // no title chain: an OPEN hold
    await expect(forfeit({ ...by, dealId: d.id }, w.db)).rejects.toBeInstanceOf(DoubleSaleBlocked);
    expect((await getDeal({ companyId: C, dealId: d.id }, w.db)).depositOutcome).toBeNull();
  });
});

describe("H-5 a shared owner matches whatever the dates (R6-H-1, R7-H-1(a))", () => {
  it("H-5 (P12): X gave up chain A in 2015 and is the current owner, and seller, on chain B", async () => {
    const w = world();
    const x = await w.person("Xasan Invented Ten", { nationalId: "SO77665544" });
    // brief 11 S11 (R7-SA-8): the two chains are placed, but by nothing that tells them apart (a numbered description, no coordinates and no plot number), so the shared owner is the only signal and the rule still fires.
    await w.sale("A12", { chainExtra: { plotDescription: "Invented road 8, house 1" }, prior: [[x.id, D("2010-01-01"), D("2015-01-01")]] });
    const u = await w.unit("B12");
    const c = await w.chain(u.id, { plotDescription: "Invented road 8, house 2" });
    await w.link(c.id, x.id, D("2023-01-01"));
    const buyer = await w.person("Buyer Invented Eleven");
    const d = await w.deal(u.id, buyer.id, "CLOSING", x.id);
    expect(kindsOf(await blocked(w.db, d.id))).toContain("SHARED_PRIOR_OWNER");
  });

  it("H-5 (P11): the same owner gave up title in 2015 on one chain and in 2023 on the other", async () => {
    const w = world();
    const x = await w.person("Xasan Invented Twelve", { nationalId: "SO11223344" });
    await w.sale("A11", { chainExtra: { plotDescription: "Invented road 8, house 3" }, prior: [[x.id, D("2010-01-01"), D("2015-01-01")]] });
    const b = await w.sale("B11", { chainExtra: { plotDescription: "Invented road 8, house 4" }, prior: [[x.id, D("2016-01-01"), D("2018-12-31")]] });
    expect(kindsOf(await blocked(w.db, b.dealId))).toContain("SHARED_PRIOR_OWNER");
  });
});

describe("H-6 and R6-H-5: who may clear a hold", () => {
  async function heldDeal(createdBy: string | null = STAFF) {
    const w = world();
    const u = await w.unit("H6");
    const b = await w.person("Buyer Invented Thirteen");
    const d = await w.deal(u.id, b.id, "CLOSING", null, createdBy);
    // re-check N-3: a hold is cleared only by a login linked to a Person, so the raiser and the clearer get one
    await w.person("Staff Invented Person", { userId: STAFF });
    await w.person("Clearer Invented Person", { userId: CLEARER });
    const e = await blocked(w.db, d.id);
    return { w, d, hold: e!.hold };
  }
  const resolution = { outcome: "CLEARED" as const, note: "The parties met and the unit has one owner.", resolvedOn: D("2026-11-07"), now: NOW };

  it("H-6 (P14): the resolver's Person is never taken from the request", async () => {
    const { w, hold } = await heldDeal(null);
    const manager = await w.person("Manager Invented Fourteen");
    const done = await resolveDoubleSaleHold(w.db, { companyId: C, holdId: hold.id, ...resolution, resolvedByUserId: CLEARER, resolvedByPersonId: manager.id } as never);
    expect(done.resolvedByPersonId).not.toBe(manager.id);
  });

  it("H-6: the resolve endpoint's body may not name a resolver Person", () => {
    expect(holdResolveSchema.safeParse({ outcome: "CLEARED", note: "x".repeat(30), resolvedOn: "2026-11-07", resolvedByPersonId: hex(0x99) }).success).toBe(false);
  });

  it("R6-H-5 (P14): the user who opened the deal cannot clear its hold", async () => {
    const { w, hold } = await heldDeal(CLEARER);
    await expect(resolveDoubleSaleHold(w.db, { companyId: C, holdId: hold.id, ...resolution, resolvedByUserId: CLEARER })).rejects.toThrow(/cannot be cleared/);
  });

  it("R6-H-5: the user who raised the hold cannot clear it; another user can", async () => {
    const { w, hold } = await heldDeal(null);
    await expect(resolveDoubleSaleHold(w.db, { companyId: C, holdId: hold.id, ...resolution, resolvedByUserId: STAFF })).rejects.toThrow(/cannot be cleared/);
    const done = await resolveDoubleSaleHold(w.db, { companyId: C, holdId: hold.id, ...resolution, resolvedByUserId: CLEARER });
    expect(done.resolution).toBe("CLEARED");
  });
});

describe("H-7 the same owner by name or phone", () => {
  it("H-7 (P4): Maxamed Cabdi Xasan and Mohamed Abdi Hassan, no ID, are one owner that cannot be ruled out", async () => {
    const w = world();
    const a = await w.person("Maxamed Cabdi Xasan");
    const b = await w.person("Mohamed Abdi Hassan");
    // brief 11 S11 (R7-SA-8): the two chains are placed, but by nothing that tells them apart (a numbered description, no coordinates and no plot number), so the shared owner is the only signal and the rule still fires.
    await w.sale("A4", { chainExtra: { plotDescription: "Invented road 9, house 1" }, prior: [[a.id, D("2004-01-01"), D("2010-01-01")]] });
    const s = await w.sale("B4", { chainExtra: { plotDescription: "Invented road 9, house 2" }, prior: [[b.id, D("2004-01-01"), D("2010-01-01")]] });
    expect(kindsOf(await blocked(w.db, s.dealId))).toContain("SHARED_PRIOR_OWNER");
  });

  it("H-7 (P4b): the identical name on two Person rows; and the same phone", async () => {
    const w = world();
    const a = await w.person("Faadumo Invented Cali");
    const b = await w.person("Faadumo Invented Cali");
    const c = await w.person("Hodan Invented", { phone: "+252 61 555 0101" });
    const d = await w.person("H. Invented", { phone: "0615550101" });
    await w.sale("A4b", { chainExtra: { plotDescription: "Invented road 9, house 3" }, prior: [[a.id, D("2004-01-01"), D("2010-01-01")], [c.id, D("2010-01-01"), D("2012-01-01")]] });
    const s = await w.sale("B4b", { chainExtra: { plotDescription: "Invented road 9, house 4" }, prior: [[b.id, D("2004-01-01"), D("2010-01-01")], [d.id, D("2010-01-01"), D("2012-01-01")]] });
    const e = await blocked(w.db, s.dealId);
    expect((e?.hold.matches as unknown as DoubleSaleMatch[] | undefined)?.filter((m) => m.kind === "SHARED_PRIOR_OWNER")).toHaveLength(2);
  });

  it("H-7: the same name with two different identity numbers is two people (no match)", async () => {
    const w = world();
    const a = await w.person("Faadumo Invented Cali", { nationalId: "SO10101010" });
    const b = await w.person("Faadumo Invented Cali", { nationalId: "SO20202020" });
    await w.sale("A4c", { prior: [[a.id, D("2004-01-01"), D("2010-01-01")]] });
    const s = await w.sale("B4c", { prior: [[b.id, D("2004-01-01"), D("2010-01-01")]] });
    expect((await findDoubleSaleHits(w.db, { companyId: C, dealId: s.dealId })).matches.filter((m) => m.kind === "SHARED_PRIOR_OWNER")).toEqual([]);
  });
});

describe("H-8 a clearance does not outlive the other deal's standing", () => {
  it("H-8 (P13): cleared while the other deal was an OFFER; that deal then CLOSES; the retry is held again", async () => {
    const w = world();
    const first = await w.sale("P13");
    const other = await w.person("Buyer Invented Fifteen");
    const offer = await w.deal(first.unitId, other.id, "OFFER", first.sellerId);
    const e = await blocked(w.db, first.dealId);
    await w.person("Clearer Invented Person", { userId: CLEARER }); // re-check N-3: a clearer needs a Person
    await resolveDoubleSaleHold(w.db, { companyId: C, holdId: e!.hold.id, outcome: "CLEARED", note: "The other buyer phoned to say he is withdrawing.", resolvedOn: D("2026-11-07"), resolvedByUserId: CLEARER, now: NOW });
    await w.db.deal.update({ where: { id: offer.id }, data: { state: "CLOSED" } });
    expect(await blocked(w.db, first.dealId)).not.toBeNull();
  });
});

// ------------------------------------------------------------------ medium and low

describe("H-9 coordinates as commonly mis-entered", () => {
  it("H-9: a swapped latitude and longitude is refused at entry in a Somali Company", async () => {
    const w = world();
    const u = await w.unit("P1e");
    await expect(w.chain(u.id, { latitude: MOG.longitude, longitude: MOG.latitude })).rejects.toThrow(/outside/);
  });

  it("H-9 (P1, P2, P3b): swapped and degrees-minutes typed as decimal match; a 3-dp rounding is no location evidence (round 7 N-1)", async () => {
    const w = world();
    await w.sale("A9", { chainExtra: { latitude: 2.04694, longitude: 45.31836 } });
    // Written straight to the row, past entry validation (a swapped pair is refused there), with the precision the row would carry.
    const raw = async (label: string, lat: number, lng: number, decimals: number) => {
      const s = await w.sale(label, { chainExtra: { plotNumber: `Invented ${label}` } });
      await w.db.titleChain.updateMany({ where: { id: s.chainId }, data: { latitude: lat, longitude: lng, coordinateDecimals: decimals } });
      return s;
    };
    const swapped = await raw("S9", 45.31836, 2.04694, 5);
    const dm = await raw("M9", 2.02817, 45.19101, 5);
    const rounded = await raw("R9", 2.047, 45.318, 3);
    for (const s of [swapped, dm]) expect(kindsOf(await blocked(w.db, s.dealId))).toContain("SAME_COORDINATES");
    expect(kindsOf(await blocked(w.db, rounded.dealId))).not.toContain("SAME_COORDINATES");
  });
});

describe("H-10 plot numbers in their ordinary variants", () => {
  const m = (a: Parameters<typeof describePlot>[0], b: Parameters<typeof describePlot>[0]) => matchDescription(describePlot(a), describePlot(b));
  it("H-10 (P8): plot number 12 and parcel number 12 are compared as one set", () => {
    expect(m({ plotNumber: "12", description: "Plot 12, Block 3, Hodan" }, { parcelNumber: "12" })).not.toBeNull();
  });
  it("H-10 (P8b): 12/B and B-12 are one key", () => {
    expect(m({ plotNumber: "12/B", description: "12/B, block 4" }, { plotNumber: "B-12" })).not.toBeNull();
  });
  it("H-10 (P9): Wardhiigley and Wardigley are one district", () => {
    expect(m({ plotNumber: "12", address: { locality: "Wardhiigley" } }, { plotNumber: "12", address: { locality: "Wardigley" } })).not.toBeNull();
  });
  it("H-10 (P16): Arabic-Indic digits are digits", () => {
    expect(m({ plotNumber: "Plot 12", description: "plot 12, block 3" }, { plotNumber: "١٢" })).not.toBeNull();
  });
  it("H-10: plot 12 in two genuinely different districts still does not match (kept as built, R6-H-1)", () => {
    expect(m({ plotNumber: "12", address: { locality: "Hodan" } }, { plotNumber: "12", address: { locality: "Wadajir" } })).toBeNull();
  });
});

describe("H-11 and R6-H-1: one Building", () => {
  it("R6-H-1: 3A, 3-A, 3 a and 3a are one unit number", async () => {
    const { unitNumberKey } = await import("./title/title-match-rules");
    expect(new Set(["3A", "3-A", "3 a", "3a", "Flat 03A"].map(unitNumberKey))).toEqual(new Set(["3A"]));
    expect(unitNumberKey("3B")).not.toBe(unitNumberKey("3A"));
  });

  it("H-11 (P17): one flat as 3A and 3-A in one Building, with the same (non-developer) owner, is held", async () => {
    const w = world();
    const building = hex(0xb1d);
    const dev = await w.person("Developer Invented Sixteen");
    const owner = await w.person("Owner Invented Seventeen", { nationalId: "SO44556677" });
    const prior: Array<[string, Date, Date]> = [[dev.id, D("2015-01-01"), D("2016-01-01")], [owner.id, D("2016-01-01"), D("2019-01-01")]];
    await w.sale("F3a", { buildingId: building, unitNumber: "3A", chainExtra: { latitude: MOG.latitude, longitude: MOG.longitude }, prior, state: "CLOSED" });
    const b = await w.sale("F3b", { buildingId: building, unitNumber: "3-A", chainExtra: { latitude: MOG.latitude, longitude: MOG.longitude }, prior });
    const k = kindsOf(await blocked(w.db, b.dealId));
    expect(k).toContain("SAME_UNIT_NUMBER");
    expect(k).toContain("SHARED_PRIOR_OWNER");
  });
});

describe("H-12 the completeness score cannot be gamed", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const id = (k: string) => ({ nationalId: `SO${k}0000` });
  const base = (): ChainForScore => ({
    latitude: 2.05, longitude: 45.32, coordinateAccuracyM: 5, coordinateDecimals: 5, plotNumber: "12",
    links: [
      { id: "l1", sequence: 1, ownerName: "First", owner: { id: "p1", ...id("1") }, acquiredOn: d("1998-01-01"), relinquishedOn: d("2010-03-01") },
      { id: "l2", sequence: 2, ownerName: "Second", owner: { id: "p2", ...id("2") }, acquiredOn: d("2010-03-10"), relinquishedOn: null },
    ],
    evidence: [],
  });
  it("H-12 (P15): one photo behind every row and a witness entered twice do not score 100", () => {
    const c = base();
    c.evidence = [
      { kind: "SALE_DEED", linkId: "l2", documentId: "photo" },
      { kind: "WITNESS", linkId: "l2", documentId: "photo", person: { id: "w1", ...id("3") } },
      { kind: "WITNESS", linkId: "l2", documentId: "photo", person: { id: "w1", ...id("3") } },
      { kind: "ELDERS_APPROVAL", documentId: "photo" },
      { kind: "MUNICIPAL_APPROVAL", documentId: "photo" },
      { kind: "TAX_RECEIPT", documentId: "photo", issuedOn: d("2024-02-01") },
    ];
    // 55 is every check that needs no document; all five document-backed checks fail.
    expect(scoreTitleChain(c).score).toBe(55);
  });
  it("H-12: a witness who is a party to the transfer is no witness; an OTHER document is no sale deed", () => {
    const c = base();
    c.evidence = [
      { kind: "OTHER", linkId: "l2", documentId: "d1" },
      { kind: "WITNESS", linkId: "l2", documentId: "d2", person: { id: "p1", ...id("1") } },
      { kind: "WITNESS", linkId: "l2", documentId: "d3", person: { id: "w2", ...id("4") } },
    ];
    const unmet = scoreTitleChain(c).checks.filter((x) => !x.met).map((x) => x.key);
    expect(unmet).toContain("TRANSFER_DOCUMENTS");
    expect(unmet).toContain("WITNESSES");
  });
  it("H-12: a tax receipt dated 2099 is refused at entry", async () => {
    const w = world();
    const s = await w.sale("T12");
    await expect(addTitleEvidence(w.db, { companyId: C, titleChainId: s.chainId, kind: "TAX_RECEIPT", issuedOn: D("2099-01-01") })).rejects.toThrow(/future/);
  });
});

describe("H-13 holds raised at closing are attributed", () => {
  it("H-13 (G1): the hold from a refused close names the user who tried to close", async () => {
    const w = world();
    const u = await w.unit("G1");
    const b = await w.person("Buyer Invented Eighteen");
    const d = await w.deal(u.id, b.id, "CLOSING", null);
    const r = await close({ companyId: C, dealId: d.id, byUserId: STAFF, now: NOW }, w.db);
    expect(r.closed).toBe(false);
    if (!r.closed) expect(r.hold.raisedByUserId).toBe(STAFF);
  });
});

describe("H-15 a hold's history entries are never lost", () => {
  it("H-15: entries missing after the hold was written are written when the hold is found again", async () => {
    const w = world();
    const u = await w.unit("H15");
    const b = await w.person("Buyer Invented Nineteen");
    const d = await w.deal(u.id, b.id, "CLOSING", null);
    const e = await blocked(w.db, d.id);
    // simulate the failure between the hold and its entries
    await w.db.unitEvent.deleteMany({ where: { sourceKind: "DOUBLE_SALE_HOLD", sourceRef: e!.hold.id } });
    await blocked(w.db, d.id);
    expect(await w.db.unitEvent.count({ where: { sourceKind: "DOUBLE_SALE_HOLD", sourceRef: e!.hold.id, type: "DOUBLE_SALE_HOLD_RAISED" } })).toBe(1);
  });
});

describe("H-16 identity numbers with leading zeros in a group", () => {
  it("H-16 (P5b): SO-0012-3456 and SO 12 3456 cannot be ruled out as one owner", async () => {
    const w = world();
    const a = await w.person("Owner Invented Twenty", { nationalId: "SO-0012-3456" });
    const b = await w.person("Other Invented Twentyone", { nationalId: "SO 12 3456" });
    // brief 11 S11 (R7-SA-8): the two chains are placed, but by nothing that tells them apart (a numbered description, no coordinates and no plot number), so the shared owner is the only signal and the rule still fires.
    await w.sale("A16", { chainExtra: { plotDescription: "Invented road 9, house 6" }, prior: [[a.id, D("2004-01-01"), D("2010-01-01")]] });
    const s = await w.sale("B16", { chainExtra: { plotDescription: "Invented road 9, house 7" }, prior: [[b.id, D("2004-01-01"), D("2010-01-01")]] });
    expect(kindsOf(await blocked(w.db, s.dealId))).toContain("SHARED_PRIOR_OWNER");
  });
});

// ------------------------------------------------------------------ Brief 9 B

describe("B: closing appends the buyer to the title chain (R6-H-3)", () => {
  it("B: a resale of a unit sold through the system closes without a hold; the previous owner selling again is refused", async () => {
    const w = world();
    const first = await w.sale("RS");
    const by = { companyId: C, byUserId: STAFF, now: NOW };
    expect((await close({ ...by, dealId: first.dealId, occurredAt: D("2026-11-02") }, w.db)).closed).toBe(true);
    const q = await w.person("Buyer Invented Resale");
    const resale = await w.deal(first.unitId, q.id, "CLOSING", first.buyerId);
    expect((await close({ ...by, dealId: resale.id, occurredAt: D("2026-11-03") }, w.db)).closed).toBe(true);
    expect(await w.db.doubleSaleHold.count({ where: { dealId: resale.id } })).toBe(0);
    const z = await w.person("Buyer Invented Defrauded");
    const again = await w.deal(first.unitId, z.id, "CLOSING", first.sellerId);
    const r = await close({ ...by, dealId: again.id }, w.db);
    expect(r.closed).toBe(false);
  });
});

describe("B: G's deposit correction", () => {
  async function reserved(depositMinor = 2_500_000) {
    const w = world();
    const u = await w.unit("DC");
    const buyer = await w.person("Buyer Invented Deposit");
    const seller = await w.person("Seller Invented Deposit");
    const c = await w.chain(u.id, { latitude: MOG.latitude, longitude: MOG.longitude });
    await w.link(c.id, seller.id, D("2015-01-01"));
    w.fake.seed("listing", { id: hex(0x2158), companyId: C, salesInventoryItemId: hex(0x2159), unitId: u.id, askingPriceMinor: 12_000_000, currency: "USD", state: "LISTED", stateChangedAt: D("2026-10-15") });
    const by = { companyId: C, byUserId: STAFF, now: NOW };
    const d = await openOffer({ ...by, listingId: hex(0x2158), buyerPersonId: buyer.id, sellerPersonId: seller.id, offerPriceMinor: 11_000_000, occurredAt: D("2026-11-01") }, w.db);
    await reserve({ ...by, dealId: d.id, depositMinor, moneyAccountId: BANK, occurredAt: D("2026-11-02") }, w.db);
    return { w, d, by };
  }
  const totals = async (w: ReturnType<typeof world>) => {
    const t = await getLedgerTotals(w.fake.direct, C);
    const acc = (custom: string) => w.fake.all("ledgerAccount").find((a) => a.uniqueKey === `${C}:custom:${custom}`)?.id as string;
    const held = t.get(acc(SALES_DEPOSIT_ACCOUNTS.BUYER_DEPOSITS_HELD.customId));
    const bankId = w.fake.all("ledgerAccount").find((a) => a.cashAndBankAccountId === BANK)?.id as string;
    const bank = t.get(bankId);
    return { held: held ? r2(held.credit - held.debit) : 0, bankLedger: bank ? r2(bank.debit - bank.credit) : 0, bankBalance: w.fake.all("account").find((a) => a.id === BANK)!.balance as number };
  };

  it("B: corrected down and then up, attributed and dated, the deposit stays a liability and the cash follows", async () => {
    const { correctDeposit } = await import("./deal.service");
    const { w, d, by } = await reserved(2_500_000);
    await correctDeposit({ ...by, dealId: d.id, depositMinor: 250_000, note: "Typed 25000 for 2500 at reservation", occurredAt: D("2026-11-03") }, w.db);
    expect(await totals(w)).toEqual({ held: 2500, bankLedger: 2500, bankBalance: 3500 });
    const up = await correctDeposit({ ...by, dealId: d.id, depositMinor: 300_000, note: "Receipt shows 3000, not 2500", occurredAt: D("2026-11-04") }, w.db);
    expect(up).toMatchObject({ state: "RESERVATION", depositMinor: 300_000 });
    expect(await totals(w)).toEqual({ held: 3000, bankLedger: 3000, bankBalance: 4000 });
    const events = (await getDeal({ companyId: C, dealId: d.id }, w.db)).events.filter((e) => e.kind === "DEPOSIT_CORRECTED");
    expect(events.map((e) => [e.byUserId, e.occurredAt.toISOString().slice(0, 10), (e.facts as Record<string, unknown>).fromMinor, (e.facts as Record<string, unknown>).toMinor])).toEqual([
      [STAFF, "2026-11-03", 2_500_000, 250_000],
      [STAFF, "2026-11-04", 250_000, 300_000],
    ]);
    const revenue = new Set(w.fake.all("ledgerAccount").filter((a) => a.kind === "REVENUE").map((a) => a.id));
    expect(w.fake.all("journalLine").filter((l) => revenue.has(l.ledgerAccountId))).toEqual([]);
    // The postings, for the ledger review: every entry balances; only the cash and the held liability move.
    const names = new Map(w.fake.all("ledgerAccount").map((a) => [a.id as string, (a.cashAndBankAccountId ? "Bank" : a.name) as string]));
    const posted = w.fake.all("journalEntry").map((e) => {
      const ls = w.fake.all("journalLine").filter((l) => l.journalEntryId === e.id);
      const side = (s: "debit" | "credit") => ls.filter((l) => (l[s] as number) > 0).map((l) => `${names.get(l.ledgerAccountId as string)} ${l[s]}`).join(" + ");
      expect(r2(ls.reduce((s, l) => s + (l.debit as number) - (l.credit as number), 0))).toBe(0);
      return `${e.sourceType} [${e.sourceId}]: Dr ${side("debit")} / Cr ${side("credit")}`;
    });
    expect(posted).toEqual([
      `SALES_DEPOSIT_RECEIVED [${d.id}]: Dr Bank 25000 / Cr Buyer Deposits Held 25000`,
      `SALES_DEPOSIT_CORRECTION [${d.id}:correction:2]: Dr Buyer Deposits Held 22500 / Cr Bank 22500`,
      `SALES_DEPOSIT_CORRECTION [${d.id}:correction:3]: Dr Bank 500 / Cr Buyer Deposits Held 500`,
    ]);
    expect(w.fake.all("accountTransaction").map((t) => [t.type, t.amount, t.referenceType])).toEqual([
      ["CREDIT", 25000, "SALES_DEPOSIT"],
      ["DEBIT", 22500, "SALES_DEPOSIT_CORRECTION"],
      ["CREDIT", 500, "SALES_DEPOSIT_CORRECTION"],
    ]);
  });

  it("B: a correction down that the account cannot pay is refused, and nothing moves", async () => {
    const { correctDeposit } = await import("./deal.service");
    const { w, d, by } = await reserved(2_500_000);
    w.fake.all("account").find((a) => a.id === BANK)!.balance = 100; // the cash was spent since
    await expect(correctDeposit({ ...by, dealId: d.id, depositMinor: 250_000, note: "Typed 25000 for 2500 at reservation" }, w.db)).rejects.toThrow(/Insufficient/);
    expect((await getDeal({ companyId: C, dealId: d.id }, w.db)).depositMinor).toBe(2_500_000);
    expect(w.fake.all("journalEntry")).toHaveLength(1);
  });

  it("B: refused once the deal is CLOSED", async () => {
    const { correctDeposit } = await import("./deal.service");
    const { w, d, by } = await reserved();
    await startClosing({ ...by, dealId: d.id, occurredAt: D("2026-11-03") }, w.db);
    expect((await close({ ...by, dealId: d.id, occurredAt: D("2026-11-04") }, w.db)).closed).toBe(true);
    await expect(correctDeposit({ ...by, dealId: d.id, depositMinor: 100_000, note: "Too late to correct this" }, w.db)).rejects.toThrow(/closed/);
  });

  it("B: refused while a double-sale hold blocks the deal", async () => {
    const { correctDeposit } = await import("./deal.service");
    const { w, d, by } = await reserved();
    w.fake.seed("doubleSaleHold", { companyId: C, dealId: d.id, unitId: hex(1), status: "OPEN", fingerprint: "f", matchKinds: [], matches: [], record: {}, raisedAt: NOW });
    await expect(correctDeposit({ ...by, dealId: d.id, depositMinor: 100_000, note: "Typed the wrong amount" }, w.db)).rejects.toThrow(/double sale/);
  });
});

// ------------------------------------------------------------------ layer 4

describe("Layer 4: the record scope of sales", () => {
  it("Layer 4: a user scoped to one Building is refused a deal in another, like a deal that does not exist (SW's 404 RECORD_NOT_IN_SCOPE)", async () => {
    // brief 9 integration: SA's stub answered 403 ACCESS_RECORD_SCOPE; SW's layer 4 answers 404, and says nothing about the record.
    const { RecordNotInScope } = await import("@/areas/platform/access/access-refusal");
    const w = world();
    const u = await w.unit("L4", hex(0xb2));
    const b = await w.person("Buyer Invented Scope");
    const d = await w.deal(u.id, b.id, "OFFER", null);
    const err = await getDeal({ companyId: C, dealId: d.id, scope: { companyId: C, buildingIds: [hex(0xb1)] } } as never, w.db).catch((e) => e);
    expect(err).toBeInstanceOf(RecordNotInScope);
    expect([err?.statusCode, err?.code, err?.layer, err?.module, err?.message]).toEqual([404, "RECORD_NOT_IN_SCOPE", 4, "sales", "Not found."]);
    expect(String(err?.message)).not.toMatch(/deal|building/i);
    await expect(getDeal({ companyId: C, dealId: d.id, scope: { companyId: C, buildingIds: [hex(0xb2)] } } as never, w.db)).resolves.toBeTruthy();
    await expect(getDeal({ companyId: C, dealId: d.id, scope: { companyId: C, buildingIds: null } } as never, w.db)).resolves.toBeTruthy();
  });
});
