import { describe, expect, it, vi } from "vitest";

/**
 * Brief 9 SA, reopened after the reviews: one test per defect, each written to FAIL on
 * spike/b9-sa-sales @ d6ddbfb and PASS after.
 *
 * - SA-1 (ledger review): a move may not be dated before an earlier deposit correction.
 * - N-1 (A3 re-check, then round 7's ruling): a reading's precision is recorded at entry, never read
 *   off the stored Float. The owner (round 7, N-1): coarse coordinates are no location evidence at
 *   all. Below 4 decimal places, with no recorded precision, or with a stated accuracy worse than
 *   15 m, the location check is dropped for that chain in both directions and the other checks
 *   decide; two qualifying readings are compared within exactly 15 m, never widened, no cap. The
 *   N-1 tests below are written to FAIL on 7452248 (the 50 m cap) and PASS after.
 * - N-2: a shared owner matches whatever the dates only when they gave up title on one of the chains.
 * - N-3: the self-clearing rule compares Persons; a login with no Person may not clear a hold.
 * - N-4: a shared paper is known by its content key, not only its Document id; one transfer's deed
 *   and witnesses may share it.
 * - Ledger Q4: a write conflict that survives the retries answers "deal changed" (409).
 *
 * FakePrisma with the schema, through the real services and H's real check. Every name, number and
 * place is invented. Anything that exists only after the fix is imported inside its test.
 */
vi.hoisted(() => {
  delete process.env.DO_SPACES_ACCESS_KEY_ID;
  delete process.env.DO_SPACES_SECRET_ACCESS_KEY;
});
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { assertNoDoubleSale, DoubleSaleBlocked, findDoubleSaleHits, resolveDoubleSaleHold, type DoubleSaleMatch } from "./double-sale";
import { addTitleEvidence, addTitleLink, createTitleChain, titleChainCompleteness, loadTitleChainView, updateTitleChainLocation } from "./title/title-chain.service";
import { matchLocationLoose, MATCH_THRESHOLDS } from "./title/title-match-rules";
import { scoreTitleChain, type ChainForScore } from "./title/title-completeness";
import { correctDeposit, fallThrough, getDeal, openOffer, reserve, withdraw, type SalesDb } from "./deal.service";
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
const M_PER_DEG = 111_320;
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
  const deal = async (unitId: string, buyerPersonId: string, state: string, sellerPersonId: string | null, createdById: string | null = STAFF) =>
    db.deal.create({
      data: {
        companyId: C, listingId: hex(0x1157), unitId, buyerPersonId, sellerPersonId, state: state as never, offerPriceMinor: 10_000_000, currency: "USD",
        depositMinor: 0, agreedPriceMinor: null, depositAccountId: null, depositPaymentMethodId: null, depositReceivedAt: null, depositOutcome: null,
        depositSettledAt: null, depositSettledAccountId: null, stateChangedAt: D("2026-11-01"), version: 0, createdById,
      },
    });
  /** A placed plot on its own unit, its seller the current owner, and a CLOSING deal naming that seller. */
  const sale = async (label: string, opts: { chainExtra?: Record<string, unknown>; prior?: Array<[string, Date, Date | null]>; seller?: string } = {}) => {
    n++;
    const u = await unit(`${label}-${n}`);
    const seller = opts.seller ? { id: opts.seller } : await person(`Seller ${label}`);
    const buyer = await person(`Buyer ${label}`);
    const c = await chain(u.id, opts.chainExtra ?? { latitude: MOG.latitude + 0.01 * n, longitude: MOG.longitude + 0.01 });
    for (const [pid, from, to] of opts.prior ?? []) await link(c.id, pid, from, to);
    await link(c.id, seller.id, D("2019-01-01"));
    const d = await deal(u.id, buyer.id, "CLOSING", seller.id);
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
const hitKinds = async (db: Db, dealId: string) => [...new Set((await findDoubleSaleHits(db, { companyId: C, dealId, now: NOW })).matches.map((m) => m.kind))].sort();

// ------------------------------------------------------------------ SA-1

describe("SA-1: no move is dated before an earlier one, corrections included", () => {
  async function reserved(depositMinor: number, bankBalance = 50_000) {
    const w = world();
    w.fake.all("account").find((a) => a.id === BANK)!.balance = bankBalance;
    const u = await w.unit("SA1");
    const buyer = await w.person("Buyer Invented Dating");
    const seller = await w.person("Seller Invented Dating");
    const c = await w.chain(u.id, { latitude: MOG.latitude, longitude: MOG.longitude });
    await w.link(c.id, seller.id, D("2015-01-01"));
    w.fake.seed("listing", { id: hex(0x2158), companyId: C, salesInventoryItemId: hex(0x2159), unitId: u.id, askingPriceMinor: 12_000_000, currency: "USD", state: "LISTED", stateChangedAt: D("2026-10-15") });
    const by = { companyId: C, byUserId: STAFF, now: NOW };
    const d = await openOffer({ ...by, listingId: hex(0x2158), buyerPersonId: buyer.id, sellerPersonId: seller.id, offerPriceMinor: 11_000_000, occurredAt: D("2026-11-01") }, w.db);
    await reserve({ ...by, dealId: d.id, depositMinor, moneyAccountId: BANK, occurredAt: D("2026-11-02") }, w.db);
    return { w, d, by };
  }
  const heldAsOf = async (w: ReturnType<typeof world>, asOf: Date) => {
    const t = await getLedgerTotals(w.fake.direct, C, { asOf });
    const id = w.fake.all("ledgerAccount").find((a) => a.uniqueKey === `${C}:custom:${SALES_DEPOSIT_ACCOUNTS.BUYER_DEPOSITS_HELD.customId}`)?.id as string;
    const held = t.get(id);
    return held ? r2(held.credit - held.debit) : 0;
  };
  const note = "Typed the wrong amount at reservation";

  it("SA-1 (probe 1): a second correction dated before the first is refused, so the dated books never show a negative held deposit", async () => {
    const { w, d, by } = await reserved(100_000);
    await correctDeposit({ ...by, dealId: d.id, depositMinor: 3_000_000, note, occurredAt: D("2026-11-05") }, w.db);
    await expect(correctDeposit({ ...by, dealId: d.id, depositMinor: 200_000, note, occurredAt: D("2026-11-03") }, w.db)).rejects.toThrow(/before the deal's previous change/);
    expect(await heldAsOf(w, new Date("2026-11-03T23:59:59Z"))).toBe(1000);
    expect(await heldAsOf(w, new Date("2026-11-05T23:59:59Z"))).toBe(30000);
    // dated on the correction's own day, or after it, is fine
    await expect(correctDeposit({ ...by, dealId: d.id, depositMinor: 200_000, note, occurredAt: D("2026-11-05") }, w.db)).resolves.toMatchObject({ depositMinor: 200_000 });
  });

  it("SA-1 (probe 2): a withdraw dated before a correction is refused; dated after it, it goes through", async () => {
    const { w, d, by } = await reserved(2_500_000);
    await correctDeposit({ ...by, dealId: d.id, depositMinor: 300_000, note, occurredAt: D("2026-11-05") }, w.db);
    await expect(withdraw({ ...by, dealId: d.id, occurredAt: D("2026-11-03") }, w.db)).rejects.toThrow(/before the deal's previous change/);
    expect((await getDeal({ companyId: C, dealId: d.id }, w.db)).state).toBe("RESERVATION");
    expect(await heldAsOf(w, new Date("2026-11-04T23:59:59Z"))).toBe(25000);
    await expect(withdraw({ ...by, dealId: d.id, occurredAt: D("2026-11-06") }, w.db)).resolves.toMatchObject({ state: "WITHDRAWN" });
    expect(await heldAsOf(w, NOW)).toBe(0);
  });

  it("SA-1: a transition dated before the last transition is still refused, as before", async () => {
    const { w, d, by } = await reserved(2_500_000);
    await expect(fallThrough({ ...by, dealId: d.id, occurredAt: D("2026-11-01") }, w.db)).rejects.toThrow(/before the deal's previous change/);
  });
});

// ------------------------------------------------------------------ N-1

describe("N-1 (round 7, the owner's rule): coarse coordinates are no location evidence; the radius is 15 m, never widened", () => {
  const north = (c: { latitude: number; longitude: number }, m: number) => ({ ...c, latitude: c.latitude + m / M_PER_DEG });
  const r = (x: number, dp: number) => Math.round(x * 10 ** dp) / 10 ** dp;
  /** A fine reading, 6 decimal places. */
  const F = { latitude: 2.046912, longitude: 45.318234 };
  const sameCoords = async (db: Db, dealId: string) => (await findDoubleSaleHits(db, { companyId: C, dealId, now: NOW })).matches.find((x) => x.kind === "SAME_COORDINATES");

  it("N-1: a reading below 4 decimal places matches nothing by location, however near; two at 4 or more are compared within exactly 15 m", () => {
    const coarse = { latitude: 2.03, longitude: 45.3, decimals: 2 };
    expect(matchLocationLoose(coarse, { ...F, decimals: 6 })).toBeNull(); // 2.8 km away
    expect(matchLocationLoose(coarse, { ...coarse, decimals: 6 })).toBeNull(); // the very same point read finely: dropped, not matched
    expect(matchLocationLoose(coarse, { ...north(coarse, 45), decimals: 6 })).toBeNull(); // 45 m: inside the cap that is gone
    expect(matchLocationLoose({ ...F, decimals: 3 }, { ...north(F, 5), decimals: 6 })).toBeNull(); // 3 dp, 5 m
    expect(matchLocationLoose({ ...F, decimals: 4 }, { ...north(F, 10), decimals: 4 })).toMatchObject({ radiusM: 15 });
    expect(matchLocationLoose({ ...F, decimals: 4 }, { ...north(F, 14), decimals: 8 })).toMatchObject({ radiusM: 15 });
    expect(matchLocationLoose({ ...F, decimals: 4 }, { ...north(F, 16), decimals: 8 })).toBeNull();
    expect(MATCH_THRESHOLDS).not.toHaveProperty("maxLocationRadiusM");
    expect(MATCH_THRESHOLDS).toMatchObject({ sameLocationRadiusM: 15, minCoordinateDecimals: 4 });
  });

  it("N-1: a stated accuracy worse than 15 m makes a reading no location evidence; 15 m or better keeps it", () => {
    expect(matchLocationLoose({ ...F, decimals: 6, accuracyM: 20 }, { ...north(F, 3), decimals: 6, accuracyM: 20 })).toBeNull();
    expect(matchLocationLoose({ ...F, decimals: 6, accuracyM: 20 }, { ...north(F, 3), decimals: 6 })).toBeNull();
    expect(matchLocationLoose({ ...F, decimals: 6, accuracyM: 15 }, { ...north(F, 3), decimals: 6, accuracyM: 5 })).toMatchObject({ radiusM: 15, distanceM: 3 });
  });

  it("N-1: a reading with no recorded precision is no location evidence (SA-RD-22: the rule says 'a stated precision')", () => {
    expect(matchLocationLoose({ ...F }, { ...F, decimals: 6 })).toBeNull();
    expect(matchLocationLoose({ ...F, decimals: null }, { ...F, decimals: 6 })).toBeNull();
    expect(matchLocationLoose({ ...F, decimals: 6 }, { ...north(F, 3), decimals: undefined })).toBeNull();
  });

  it("N-1: the precision is recorded at entry (typed, or given), kept on an edit, and read by the check from the row, not the Float", async () => {
    const { typedDecimals } = await import("./title/title-match-rules");
    expect(typedDecimals("2.0300", "45.30")).toBe(4);
    expect(typedDecimals(2.03, 45.3)).toBe(2);
    expect(typedDecimals(2.046912, 45.3)).toBe(6);
    const w = world();
    const u = await w.unit("N1");
    const c = await w.chain(u.id, { latitude: 2.03, longitude: 45.3 });
    expect(c.coordinateDecimals).toBe(2);
    const u2 = await w.unit("N1b");
    const c2 = await w.chain(u2.id, { latitude: 2.03, longitude: 45.3, coordinateDecimals: 5 });
    expect(c2.coordinateDecimals).toBe(5);
    const edited = await updateTitleChainLocation(w.db, { companyId: C, titleChainId: c2.id, latitude: 2.0469, longitude: 45.3182, byUserId: STAFF });
    expect(edited.coordinateDecimals).toBe(4);
    const history = (await w.db.unitEvent.findMany({ where: { sourceRef: c2.id } })).map((e) => (e.summary as { facts?: Record<string, unknown> }).facts);
    expect(history.find((f) => f?.kind === "CHAIN_LOCATION_CHANGED")).toMatchObject({ before: { coordinateDecimals: 5 }, after: { coordinateDecimals: 4 } });
    await expect(w.chain((await w.unit("N1c")).id, { latitude: 2.03, longitude: 45.3, coordinateDecimals: 9 })).rejects.toThrow(/decimals/);
  });

  it("N-1 (the reviewer's probe): the 2.03, 45.3 chain matches nothing by location, near or far, and alone it places nothing", async () => {
    const w = world();
    const coarse = await w.sale("CO", { chainExtra: { latitude: 2.03, longitude: 45.3 } });
    const far = await w.sale("FAR", { chainExtra: { latitude: F.latitude, longitude: F.longitude } }); // 2.8 km away
    const near = await w.sale("NEAR", { chainExtra: { latitude: r(2.03 + 10 / M_PER_DEG, 6), longitude: 45.3 } }); // 10 m away
    expect(await hitKinds(w.db, far.dealId)).not.toContain("SAME_COORDINATES");
    expect(await hitKinds(w.db, near.dealId)).not.toContain("SAME_COORDINATES");
    // Its own close: the chain has nothing that places the plot once its coordinates do not count (H-2), so it is held for that, not for a location.
    expect(await hitKinds(w.db, coarse.dealId)).toEqual(["NO_TITLE_CHAIN"]);
    const hold = (await findDoubleSaleHits(w.db, { companyId: C, dealId: coarse.dealId, now: NOW })).matches[0];
    expect(hold.summary).toContain("no coordinates precise enough to count");
  });

  it("N-1 (the reviewer's probe): plots 25 m apart at 4 decimal places are not held on their coordinates; one edited onto its neighbour's point, at 4 dp, is", async () => {
    const w = world();
    const plots = [];
    for (let i = 0; i < 9; i++) {
      const lat = r(2.031234 + (Math.floor(i / 3) * 25) / M_PER_DEG, 4);
      const lng = r(45.301234 + ((i % 3) * 25) / M_PER_DEG, 4);
      plots.push(await w.sale(`G${i}`, { chainExtra: { latitude: lat, longitude: lng, coordinateDecimals: 4, plotNumber: `Invented ${100 + i}` } }));
    }
    for (const p of plots) expect(await hitKinds(w.db, p.dealId)).not.toContain("SAME_COORDINATES");
    const nb = await w.db.titleChain.findFirstOrThrow({ where: { id: plots[1].chainId } });
    await updateTitleChainLocation(w.db, { companyId: C, titleChainId: plots[0].chainId, latitude: nb.latitude, longitude: nb.longitude, coordinateDecimals: 4, byUserId: STAFF });
    expect(await hitKinds(w.db, plots[0].dealId)).toContain("SAME_COORDINATES");
    expect((await sameCoords(w.db, plots[0].dealId))?.detail).toMatchObject({ radiusM: 15 });
  });

  it("N-1: two qualifying chains 10 m apart are still held, within exactly 15 m; so are two 4-dp readings one step (11 m) apart", async () => {
    const w = world();
    const a = { latitude: 2.0469, longitude: 45.3182 }; // 4 dp as typed
    await w.sale("Q1", { chainExtra: { ...a, plotNumber: "Invented 21" } });
    const b = await w.sale("Q2", { chainExtra: { ...north(a, 10), plotNumber: "Invented 22" } });
    expect(await hitKinds(w.db, b.dealId)).toEqual(["SAME_COORDINATES"]);
    const m = await sameCoords(w.db, b.dealId);
    expect(m?.detail).toMatchObject({ radiusM: 15 });
    expect(m?.detail.distanceM).toBeCloseTo(10, 0);
    // one step of the last digit at 4 dp: 2.0470 is 11.1 m north of 2.0469 (the form sends the 4, since 2.047 reads as 3)
    const c = await w.sale("Q3", { chainExtra: { latitude: 2.047, longitude: 45.3182, coordinateDecimals: 4, plotNumber: "Invented 23" } });
    const mc = await sameCoords(w.db, c.dealId);
    expect(mc?.detail).toMatchObject({ radiusM: 15 });
    expect(mc?.detail.distanceM).toBeCloseTo(11.1, 0);
  });

  it("N-1: a coarse chain on the same plot number is still held, by SAME_PLOT alone", async () => {
    const w = world();
    await w.sale("CP1", { chainExtra: { latitude: 2.0469, longitude: 45.3182, plotNumber: "Invented 31" } });
    const coarse = await w.sale("CP2", { chainExtra: { latitude: 2.047, longitude: 45.318, plotNumber: "Invented 31" } }); // 3 dp, about 25 m away
    expect(await hitKinds(w.db, coarse.dealId)).toEqual(["SAME_PLOT"]);
  });

  it("N-1: P12 and P11 are still caught when every chain's coordinates are coarse: a shared owner who gave up title", async () => {
    const w = world();
    const x = await w.person("Xasan Invented P12c", { nationalId: "SO77665545" });
    // brief 11 S11 (R7-SA-8): coarse coordinates distinguish nothing, and the chains carry no plot number (a
    // plot number of its own would tell them apart, and then a shared owner proves nothing: the subdivider).
    await w.sale("A12c", { chainExtra: { latitude: 2.03, longitude: 45.3, plotDescription: "Invented road 6, house 1" }, prior: [[x.id, D("2010-01-01"), D("2015-01-01")]] });
    const u = await w.unit("B12c");
    const c = await w.chain(u.id, { latitude: 1.85, longitude: 45.3, plotDescription: "Invented road 6, house 2" });
    await w.link(c.id, x.id, D("2023-01-01"));
    const buyer = await w.person("Buyer Invented P12c");
    const d = await w.deal(u.id, buyer.id, "CLOSING", x.id);
    expect(kindsOf(await blocked(w.db, d.id))).toEqual(["SHARED_PRIOR_OWNER"]);
    const y = await w.person("Xasan Invented P11c", { nationalId: "SO11223345" });
    await w.sale("A11c", { chainExtra: { latitude: 2.03, longitude: 45.3, plotDescription: "Invented road 6, house 3" }, prior: [[y.id, D("2010-01-01"), D("2015-01-01")]] });
    const b = await w.sale("B11c", { chainExtra: { latitude: 2.03, longitude: 45.3, plotDescription: "Invented road 6, house 4" }, prior: [[y.id, D("2016-01-01"), D("2018-12-31")]] });
    expect(kindsOf(await blocked(w.db, b.dealId))).toEqual(["SHARED_PRIOR_OWNER"]);
  });

  it("N-1: a chain recorded before precision was kept (null) is no location evidence: it neither matches nor blocks, and the other checks decide", async () => {
    const w = world();
    const a = await w.sale("OLD", { chainExtra: { latitude: 2.0469, longitude: 45.3182, plotNumber: "Invented 41" } });
    await w.db.titleChain.updateMany({ where: { id: a.chainId }, data: { coordinateDecimals: null } });
    const b = await w.sale("NEW", { chainExtra: { latitude: 2.0469, longitude: 45.3182, plotNumber: "Invented 42" } }); // the very same point
    expect(await hitKinds(w.db, b.dealId)).toEqual([]);
    expect(await hitKinds(w.db, a.dealId)).toEqual([]);
    const c = await w.sale("NEW2", { chainExtra: { ...north({ latitude: 2.0469, longitude: 45.3182 }, 100), plotNumber: "Invented 41" } });
    expect(await hitKinds(w.db, c.dealId)).toEqual(["SAME_PLOT"]);
  });

  it("N-1: coordinates that do not count as location evidence earn nothing in the completeness score, and the gap is named", async () => {
    const w = world();
    const u = await w.unit("N1s");
    const c = await w.chain(u.id, { latitude: 2.03, longitude: 45.3, plotNumber: "Invented 51" });
    const score = async () => titleChainCompleteness(await loadTitleChainView(w.db, { companyId: C, unitId: u.id }));
    expect((await score()).checks.find((x) => x.key === "COORDINATES")).toMatchObject({ met: false, earned: 0 });
    expect((await score()).missing).toContain("The coordinates do not count as location evidence: coordinate precision too coarse (2 decimal places; at least 4 are needed).");
    await w.db.titleChain.updateMany({ where: { id: c.id }, data: { coordinateDecimals: null } });
    expect((await score()).missing).toContain("The coordinates do not count as location evidence: coordinate precision not recorded.");
    await updateTitleChainLocation(w.db, { companyId: C, titleChainId: c.id, latitude: 2.0469, longitude: 45.3182, byUserId: STAFF });
    expect((await score()).checks.find((x) => x.key === "COORDINATES")).toMatchObject({ met: true, earned: 5 });
    const pure = scoreTitleChain({ latitude: 2.0469, longitude: 45.3182, coordinateAccuracyM: 20, coordinateDecimals: 6, links: [], evidence: [] });
    expect(pure.missing).toContain("The coordinates do not count as location evidence: coordinate accuracy (20 m) worse than 15 m.");
  });
});

// ------------------------------------------------------------------ N-2

describe("N-2: a shared owner matches whatever the dates only when they gave up title on one chain", () => {
  it("N-2: an owner who is current on both chains, with acquisition dates years apart, is a person with two plots, not a double sale", async () => {
    const w = world();
    const x = await w.person("Xasan Invented TwoPlots", { nationalId: "SO55667788" });
    // 4 dp: the plots are placed (round 7 N-1: a 2-dp reading alone would place nothing)
    await w.sale("A2", { seller: x.id, chainExtra: { latitude: 2.0512, longitude: 45.3212 } });
    const b = await w.sale("B2", { seller: x.id, chainExtra: { latitude: 2.0612, longitude: 45.3312 } });
    await w.db.titleLink.updateMany({ where: { titleChainId: b.chainId }, data: { acquiredOn: D("2023-06-01") } });
    expect(await hitKinds(w.db, b.dealId)).not.toContain("SHARED_PRIOR_OWNER");
    expect(await blocked(w.db, b.dealId)).toBeNull();
  });

  it("N-2: an owner current on both chains who acquired both on the same day (one deed recorded twice) is still held", async () => {
    const w = world();
    const x = await w.person("Xasan Invented SameDay", { nationalId: "SO55667799" });
    await w.sale("A3", { seller: x.id, chainExtra: { latitude: 2.05, longitude: 45.32 } });
    const b = await w.sale("B3", { seller: x.id, chainExtra: { latitude: 2.06, longitude: 45.33 } });
    expect(await hitKinds(w.db, b.dealId)).toContain("SHARED_PRIOR_OWNER");
  });

  it("N-2: P12 and P11 are still caught: an owner who gave up title on one chain matches whatever the dates", async () => {
    const w = world();
    const x = await w.person("Xasan Invented P12", { nationalId: "SO77665544" });
    // brief 11 S11 (R7-SA-8): the two chains are placed, but by nothing that tells them apart (a numbered description, no coordinates and no plot number), so the shared owner is the only signal and the rule still fires.
    await w.sale("A12", { chainExtra: { plotDescription: "Invented road 7, house 1" }, prior: [[x.id, D("2010-01-01"), D("2015-01-01")]] });
    const u = await w.unit("B12");
    const c = await w.chain(u.id, { plotDescription: "Invented road 7, house 2" });
    await w.link(c.id, x.id, D("2023-01-01"));
    const buyer = await w.person("Buyer Invented P12");
    const d = await w.deal(u.id, buyer.id, "CLOSING", x.id);
    expect(kindsOf(await blocked(w.db, d.id))).toContain("SHARED_PRIOR_OWNER");

    const y = await w.person("Xasan Invented P11", { nationalId: "SO11223344" });
    await w.sale("A11", { chainExtra: { plotDescription: "Invented road 7, house 3" }, prior: [[y.id, D("2010-01-01"), D("2015-01-01")]] });
    const b = await w.sale("B11", { chainExtra: { plotDescription: "Invented road 7, house 4" }, prior: [[y.id, D("2016-01-01"), D("2018-12-31")]] });
    expect(kindsOf(await blocked(w.db, b.dealId))).toContain("SHARED_PRIOR_OWNER");
  });
});

// ------------------------------------------------------------------ N-3

describe("N-3: the self-clearing rule compares Persons, not logins", () => {
  const SECOND_LOGIN = hex(0xa60);
  const resolution = { outcome: "CLEARED" as const, note: "The parties met and the unit has one owner.", resolvedOn: D("2026-11-07"), now: NOW };
  async function heldDeal() {
    const w = world();
    const u = await w.unit("N3");
    const b = await w.person("Buyer Invented Hold");
    const d = await w.deal(u.id, b.id, "CLOSING", null, STAFF);
    const e = await blocked(w.db, d.id);
    return { w, d, hold: e!.hold };
  }
  const clear = (w: ReturnType<typeof world>, holdId: string, by: string) => resolveDoubleSaleHold(w.db, { companyId: C, holdId, ...resolution, resolvedByUserId: by });
  const code = (p: Promise<unknown>) => p.then(() => "CLEARED", (e: { code?: string }) => e.code ?? "ERROR");

  it("N-3 (P14b): a login with no Person may not clear a hold at all", async () => {
    const { w, hold } = await heldDeal();
    expect(await code(clear(w, hold.id, SECOND_LOGIN))).toBe("HOLD_SELF_CLEARANCE_REFUSED");
    expect((await w.db.doubleSaleHold.findFirstOrThrow({ where: { id: hold.id } })).status).toBe("OPEN");
  });

  it("N-3: a second login of the human who opened the deal is refused; a login of another human clears", async () => {
    const { w, hold } = await heldDeal();
    await w.person("Staff Invented Person", { nationalId: "SO99001122", userId: STAFF });
    await w.person("Staff Invented Person", { nationalId: "SO99001122", userId: SECOND_LOGIN }); // the same human, a second Person row and login
    expect(await code(clear(w, hold.id, SECOND_LOGIN))).toBe("HOLD_SELF_CLEARANCE_REFUSED");
    await w.person("Second Admin Invented", { nationalId: "SO33445566", userId: CLEARER });
    expect(await code(clear(w, hold.id, CLEARER))).toBe("CLEARED");
  });

  it("N-3: the buyer under a second Person row sharing their identity number is refused", async () => {
    const w = world();
    const u = await w.unit("N3b");
    const buyer = await w.person("Buyer Invented Party", { nationalId: "SO12121212" });
    const d = await w.deal(u.id, buyer.id, "CLOSING", null, STAFF);
    const hold = (await blocked(w.db, d.id))!.hold;
    await w.person("Buyer Invented Party", { nationalId: "SO12121212", userId: SECOND_LOGIN });
    expect(await code(clear(w, hold.id, SECOND_LOGIN))).toBe("HOLD_SELF_CLEARANCE_REFUSED");
  });

  it("N-3: UPHELD stays open to any login", async () => {
    const { w, hold } = await heldDeal();
    const done = await resolveDoubleSaleHold(w.db, { companyId: C, holdId: hold.id, ...resolution, outcome: "UPHELD", resolvedByUserId: SECOND_LOGIN });
    expect(done.resolution).toBe("UPHELD");
  });
});

// ------------------------------------------------------------------ N-4

describe("N-4: a shared paper is known by its content, and one transfer's deed and witnesses may share it", () => {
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
  const unmet = (c: ChainForScore) => scoreTitleChain(c).checks.filter((x) => !x.met).map((x) => x.key);

  it("N-4: one deed carrying the witnesses' signatures backs the transfer and both witnesses", () => {
    const c = base();
    c.evidence = [
      { kind: "SALE_DEED", linkId: "l2", documentId: "deed" },
      { kind: "WITNESS", linkId: "l2", documentId: "deed", person: { id: "w1", ...id("3") } },
      { kind: "WITNESS", linkId: "l2", documentId: "deed", person: { id: "w2", ...id("4") } },
    ];
    expect(unmet(c)).not.toContain("TRANSFER_DOCUMENTS");
    expect(unmet(c)).not.toContain("WITNESSES");
  });

  it("N-4: the same paper uploaded twice (two Document rows, one content key) behind two approvals backs neither", () => {
    const c = base();
    c.evidence = [
      { kind: "ELDERS_APPROVAL", documentId: "doc-a", documentKey: "sha256:same-paper" },
      { kind: "MUNICIPAL_APPROVAL", documentId: "doc-b", documentKey: "sha256:same-paper" },
    ];
    expect(unmet(c)).toContain("ELDERS_APPROVAL");
    expect(unmet(c)).toContain("MUNICIPAL_APPROVAL");
    c.evidence[1].documentKey = "sha256:another-paper";
    expect(unmet(c)).not.toContain("ELDERS_APPROVAL");
    expect(unmet(c)).not.toContain("MUNICIPAL_APPROVAL");
  });

  it("N-4: a deed reused across two transfers, or a photo behind every row (P15), still backs nothing", () => {
    const c = base();
    c.links.push({ id: "l3", sequence: 3, ownerName: "Third", owner: { id: "p3", ...id("5") }, acquiredOn: d("2020-03-10"), relinquishedOn: null });
    c.links[1].relinquishedOn = d("2020-03-01");
    c.evidence = [
      { kind: "SALE_DEED", linkId: "l2", documentId: "deed" },
      { kind: "SALE_DEED", linkId: "l3", documentId: "deed" },
    ];
    expect(unmet(c)).toContain("TRANSFER_DOCUMENTS");
    const p15 = base();
    p15.evidence = [
      { kind: "SALE_DEED", linkId: "l2", documentId: "photo" },
      { kind: "WITNESS", linkId: "l2", documentId: "photo", person: { id: "w1", ...id("3") } },
      { kind: "WITNESS", linkId: "l2", documentId: "photo", person: { id: "w1", ...id("3") } },
      { kind: "ELDERS_APPROVAL", documentId: "photo" },
      { kind: "MUNICIPAL_APPROVAL", documentId: "photo" },
      { kind: "TAX_RECEIPT", documentId: "photo", issuedOn: d("2024-02-01") },
    ];
    expect(scoreTitleChain(p15).score).toBe(55);
  });

  it("N-4 (through the service): two Document rows on one stored object are one paper", async () => {
    const w = world();
    const u = await w.unit("N4");
    const c = await w.chain(u.id, { latitude: MOG.latitude, longitude: MOG.longitude, plotNumber: "7" });
    const seller = await w.person("Seller Invented Paper", { nationalId: "SO33334444" });
    await w.link(c.id, seller.id, D("2015-01-01"));
    const doc = (name: string, url: string) =>
      w.db.document.create({ data: { companyId: C, uploadedById: STAFF, name, fileName: `${name}.pdf`, type: "OTHER", url, fileSize: 1, fileType: "application/pdf", unitId: u.id }, select: { id: true } });
    const a = await doc("elders", "fallback://objects/one-paper");
    const b = await doc("elders again", "fallback://objects/one-paper");
    await addTitleEvidence(w.db, { companyId: C, titleChainId: c.id, kind: "ELDERS_APPROVAL", documentId: a.id });
    await addTitleEvidence(w.db, { companyId: C, titleChainId: c.id, kind: "MUNICIPAL_APPROVAL", documentId: b.id });
    const s = titleChainCompleteness(await loadTitleChainView(w.db, { companyId: C, unitId: u.id }));
    expect(s.checks.filter((x) => !x.met).map((x) => x.key)).toEqual(expect.arrayContaining(["ELDERS_APPROVAL", "MUNICIPAL_APPROVAL"]));
  });
});

// ------------------------------------------------------------------ ledger Q4

describe("ledger Q4: the loser of a correction-vs-exit race answers 'deal changed', not a raw database error", () => {
  it("Q4: a write conflict that survives the retries is DealStateChanged (409) for a correction and for an exit", async () => {
    const w = world();
    const u = await w.unit("Q4");
    const buyer = await w.person("Buyer Invented Race");
    const seller = await w.person("Seller Invented Race");
    const c = await w.chain(u.id, { latitude: MOG.latitude, longitude: MOG.longitude });
    await w.link(c.id, seller.id, D("2015-01-01"));
    w.fake.seed("listing", { id: hex(0x2158), companyId: C, salesInventoryItemId: hex(0x2159), unitId: u.id, askingPriceMinor: 12_000_000, currency: "USD", state: "LISTED", stateChangedAt: D("2026-10-15") });
    const by = { companyId: C, byUserId: STAFF, now: NOW };
    const d = await openOffer({ ...by, listingId: hex(0x2158), buyerPersonId: buyer.id, sellerPersonId: seller.id, offerPriceMinor: 11_000_000, occurredAt: D("2026-11-01") }, w.db);
    await reserve({ ...by, dealId: d.id, depositMinor: 2_500_000, moneyAccountId: BANK, occurredAt: D("2026-11-02") }, w.db);
    // a client whose every transaction is aborted by a concurrent write to the Deal document
    const conflicted = new Proxy(w.db as object, {
      get: (t, p) => (p === "$transaction" ? async () => { throw Object.assign(new Error("Transaction failed due to a write conflict or a deadlock. Please retry your transaction"), { code: "P2034" }); } : (t as Record<string | symbol, unknown>)[p]),
    }) as Db;
    const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e: Error & { statusCode?: number }) => `${e.name}:${e.statusCode ?? "-"}`);
    expect(await outcome(correctDeposit({ ...by, dealId: d.id, depositMinor: 300_000, note: "Typed the wrong amount at reservation", occurredAt: D("2026-11-03") }, conflicted))).toBe("DealStateChanged:409");
    expect(await outcome(withdraw({ ...by, dealId: d.id, occurredAt: D("2026-11-03") }, conflicted))).toBe("DealStateChanged:409");
    expect((await getDeal({ companyId: C, dealId: d.id }, w.db)).depositMinor).toBe(2_500_000);
  }, 20_000);
});
