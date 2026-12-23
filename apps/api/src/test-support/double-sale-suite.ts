/**
 * The double-sale and title-chain cases (Brief 8 H), written once and run twice: on the in-memory
 * FakePrisma (src/business/sales/double-sale.test.ts, always) and on a real local mongod
 * (src/business/sales/double-sale.mongo.test.ts, when TITLE_TEST_URL is set). Test-only; every name,
 * number and place in it is invented.
 */
import { describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";
import { assertNoDoubleSale, DoubleSaleBlocked, findDoubleSaleHits, renderHoldText, resolveDoubleSaleHold, type DoubleSaleMatch } from "@/business/sales/double-sale";
import { addTitleEvidence, addTitleLink, createTitleChain, loadTitleChainView, titleChainCompleteness } from "@/business/sales/title/title-chain.service";

type Db = Prisma.TransactionClient & { $transaction: (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) => Promise<unknown> };

const hex = (n: number) => n.toString(16).padStart(24, "0");
const COMPANY = hex(0xc0);
const USER = hex(0xa5e);
/** Brief 9 SA (R6-H-5): a second user, who never worked on the deals, clears holds. */
const CLEARER = hex(0xc1ea);
const LISTING = hex(0x1157);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-11-07T09:00:00.000Z");

/** Metres to degrees of latitude (north) at the equator-ish latitudes of Mogadishu. */
const north = (m: number) => m / 111_320;
const MOG = { latitude: 2.0469, longitude: 45.3182 };

let seq = 0;
/** brief 9 SA (re-check N-3): a hold is cleared only by a login linked to a Person, so the clearer gets one. */
async function clearer(db: Db) {
  return db.person.create({ data: { companyId: COMPANY, origin: "RECORDED", name: "Second Admin Invented", userId: CLEARER }, select: { id: true } });
}

async function unit(db: Db, unitNumber: string, buildingId: string | null = null) {
  seq++;
  return db.unit.create({ data: { companyId: COMPANY, unitNumber: `${unitNumber}-${seq}`, floorNumber: 0, unitType: "PLOT", buildingId }, select: { id: true } });
}
async function person(db: Db, name: string, ids: { nationalId?: string; passportNumber?: string } = {}) {
  return db.person.create({ data: { companyId: COMPANY, origin: "RECORDED", name, ...ids }, select: { id: true } });
}
/**
 * A deal as G writes it. Brief 9 SA (review A3 H-14): the helper wrote H's stub fields only, so on
 * a real mongod 20 of the 23 cases failed on G's required fields. The seller is named, as G's offer
 * names it.
 */
async function deal(db: Db, unitId: string, buyerPersonId: string, state: string, sellerPersonId: string | null = null) {
  return db.deal.create({
    data: {
      companyId: COMPANY,
      listingId: LISTING,
      unitId,
      buyerPersonId,
      sellerPersonId,
      state: state as never,
      offerPriceMinor: 10_000_000,
      currency: "USD",
      depositMinor: 0,
      agreedPriceMinor: null,
      depositAccountId: null,
      depositPaymentMethodId: null,
      depositReceivedAt: null,
      depositOutcome: null,
      depositSettledAt: null,
      depositSettledAccountId: null,
      stateChangedAt: D("2026-11-01"),
      version: 0,
      createdById: USER,
    },
  });
}
async function chain(db: Db, unitId: string, extra: Record<string, unknown> = {}) {
  return createTitleChain(db, { companyId: COMPANY, unitId, byUserId: USER, ...extra });
}
async function link(db: Db, titleChainId: string, personId: string, acquiredOn: Date | null, relinquishedOn: Date | null = null, extra: Record<string, unknown> = {}) {
  return addTitleLink(db, { companyId: COMPANY, titleChainId, owner: { personId }, acquiredOn, relinquishedOn, byUserId: USER, ...extra });
}
async function doc(db: Db, unitId: string, name: string) {
  return db.document.create({
    data: { companyId: COMPANY, uploadedById: USER, name, fileName: `${name}.pdf`, type: "TITLE_EVIDENCE", url: `fallback://${name}`, fileSize: 1, fileType: "application/pdf", unitId },
    select: { id: true },
  });
}

/** Runs assertNoDoubleSale and returns the DoubleSaleBlocked it throws (fails the test if it does not). */
async function blocked(db: Db, dealId: string): Promise<DoubleSaleBlocked> {
  try {
    await assertNoDoubleSale(db, { companyId: COMPANY, dealId }, { now: NOW, byUserId: USER });
  } catch (e) {
    if (e instanceof DoubleSaleBlocked) return e;
    throw e;
  }
  throw new Error(`expected deal ${dealId} to be blocked`);
}
const kinds = (e: DoubleSaleBlocked) => (e.hold.matches as unknown as DoubleSaleMatch[]).map((m) => m.kind).sort();

/**
 * A unit with a minimal chain (seller recorded as the current owner), and a deal on it naming that
 * seller. Brief 9 SA (review A3 H-2): a chain that places the plot nowhere is now "no title chain",
 * so a sale given neither coordinates nor a plot identifier gets its own coordinates, 1.1 km from
 * every other sale's (far outside any radius). `priorOwners` are recorded before the seller.
 */
async function sale(
  db: Db,
  label: string,
  opts: { coords?: { latitude: number; longitude: number; accuracyM?: number }; chainExtra?: Record<string, unknown>; state?: string; buildingId?: string | null; priorOwners?: Array<{ personId: string; from: Date; to: Date }> } = {},
) {
  const u = await unit(db, label, opts.buildingId ?? null);
  const seller = await person(db, `Seller ${label}`);
  const buyer = await person(db, `Buyer ${label}`);
  const extra = opts.chainExtra ?? {};
  const placed = opts.coords || ["plotNumber", "parcelNumber", "plotDescription", "address", "addressId", "latitude"].some((k) => k in extra);
  const coords = opts.coords ?? (placed ? null : { latitude: MOG.latitude + 0.01 * seq, longitude: MOG.longitude + 0.01 });
  const c = await chain(db, u.id, {
    ...(coords ? { latitude: coords.latitude, longitude: coords.longitude, coordinateAccuracyM: (coords as { accuracyM?: number }).accuracyM ?? null } : {}),
    ...extra,
  });
  for (const p of opts.priorOwners ?? []) await link(db, c.id, p.personId, p.from, p.to);
  await link(db, c.id, seller.id, D("2019-01-01"));
  const d = await deal(db, u.id, buyer.id, opts.state ?? "RESERVATION", seller.id);
  return { unitId: u.id, chainId: c.id, dealId: d.id, sellerId: seller.id, buyerId: buyer.id };
}

export function defineDoubleSaleSuite(label: string, getDb: () => Db, reset: () => Promise<void>, timeoutMs = 5_000) {
  describe(`double-sale detection (${label})`, { timeout: timeoutMs }, () => {
    const db = () => getDb();

    it("refuses a second sale of the same Unit, with a hold that names the first deal", async () => {
      await reset();
      const first = await sale(db(), "A");
      const other = await person(db(), "Buyer Two");
      const second = await deal(db(), first.unitId, other.id, "CLOSING", first.sellerId);
      const e = await blocked(db(), second.id);
      const m = (e.hold.matches as unknown as DoubleSaleMatch[]).find((x) => x.kind === "SAME_UNIT")!;
      expect(m.key).toBe(`SAME_UNIT:${first.dealId}:LIVE`);
      expect(m.summary).toContain(first.dealId);
      expect(m.counterpart.deals[0].dealId).toBe(first.dealId);
      expect(m.counterpart.deals[0].buyer.name).toBe("Buyer A");
      expect(e.hold.status).toBe("OPEN");
      expect(e.message).toContain(first.dealId);
      // the first sale is blocked by the second as well: neither closes until a person decides
      expect(kinds(await blocked(db(), first.dealId))).toEqual(["SAME_UNIT"]);
      // the printable record names both parties and both deals
      const text = renderHoldText(e.hold);
      expect(text).toContain("Buyer A");
      expect(text).toContain("Buyer Two");
      expect(text).toContain(first.dealId);
    });

    it("refuses a sale of a Unit already sold to someone the chain never shows receiving title", async () => {
      await reset();
      const first = await sale(db(), "B", { state: "CLOSED" });
      const other = await person(db(), "Buyer Late");
      const second = await deal(db(), first.unitId, other.id, "CLOSING", first.sellerId);
      const e = await blocked(db(), second.id);
      expect(kinds(e)).toEqual(["SAME_UNIT"]);
      expect((e.hold.matches as unknown as DoubleSaleMatch[])[0].summary).toMatch(/already sold/);
    });

    it("allows a resale: the earlier closed deal's buyer is on the chain as the current owner", async () => {
      await reset();
      const first = await sale(db(), "C", { state: "CLOSED" });
      await link(db(), first.chainId, first.buyerId, D("2024-03-01"));
      const next = await person(db(), "Buyer Resale");
      const resale = await deal(db(), first.unitId, next.id, "CLOSING", first.buyerId);
      const ok = await assertNoDoubleSale(db(), { companyId: COMPANY, dealId: resale.id }, { now: NOW });
      expect(ok.matches).toEqual([]);
    });

    it("ignores withdrawn deals on the same Unit", async () => {
      await reset();
      const first = await sale(db(), "W", { state: "WITHDRAWN" });
      const other = await person(db(), "Buyer After");
      const second = await deal(db(), first.unitId, other.id, "CLOSING", first.sellerId);
      expect((await assertNoDoubleSale(db(), { companyId: COMPANY, dealId: second.id }, { now: NOW })).matches).toEqual([]);
    });

    it("catches coordinates 3 m apart and not 500 m apart", async () => {
      await reset();
      const a = await sale(db(), "G1", { coords: MOG });
      const near = await sale(db(), "G2", { coords: { latitude: MOG.latitude + north(3), longitude: MOG.longitude } });
      const far = await sale(db(), "G3", { coords: { latitude: MOG.latitude + north(500), longitude: MOG.longitude } });
      const e = await blocked(db(), near.dealId);
      const m = (e.hold.matches as unknown as DoubleSaleMatch[]).filter((x) => x.kind === "SAME_COORDINATES");
      expect(m.map((x) => x.counterpart.titleChainId)).toEqual([a.chainId]);
      expect(m[0].detail.distanceM).toBeCloseTo(3, 0);
      expect(m[0].summary).toContain(a.dealId);
      const farCheck = await findDoubleSaleHits(db(), { companyId: COMPANY, dealId: far.dealId });
      expect(farCheck.matches.filter((x) => x.kind === "SAME_COORDINATES")).toEqual([]);
    });

    it("never widens the radius (round 7 N-1): two 20 m fixes 3 m apart are no location evidence and are not held; two 10 m fixes are, within 15 m", async () => {
      await reset();
      await sale(db(), "R1", { coords: { ...MOG, accuracyM: 20 }, chainExtra: { plotNumber: "Invented R1" } });
      const b = await sale(db(), "R2", { coords: { latitude: MOG.latitude + north(3), longitude: MOG.longitude, accuracyM: 20 }, chainExtra: { plotNumber: "Invented R2" } });
      expect((await findDoubleSaleHits(db(), { companyId: COMPANY, dealId: b.dealId })).matches.filter((x) => x.kind === "SAME_COORDINATES")).toEqual([]);
      await sale(db(), "R3", { coords: { latitude: MOG.latitude + north(200), longitude: MOG.longitude, accuracyM: 10 } });
      const d = await sale(db(), "R4", { coords: { latitude: MOG.latitude + north(210), longitude: MOG.longitude, accuracyM: 10 } });
      const m = (await blocked(db(), d.dealId)).hold.matches as unknown as DoubleSaleMatch[];
      expect(m.map((x) => x.kind)).toEqual(["SAME_COORDINATES"]);
      expect(m[0].detail.radiusM).toBe(15);
    });

    it("catches the same plot under two descriptions, and not plot 12 in another district", async () => {
      await reset();
      const a = await sale(db(), "P1", { chainExtra: { plotNumber: "Plot No. 012", plotDescription: "Plot 12, Block C, Hodan district", address: { locality: "Hodan", city: "Mogadishu" } } });
      const b = await sale(db(), "P2", { chainExtra: { plotDescription: "Hodan - block 'C', plot no. 12" } });
      const c = await sale(db(), "P3", { chainExtra: { plotNumber: "12", plotDescription: "Plot 12, Wadajir", address: { locality: "Wadajir", city: "Mogadishu" } } });
      const e = await blocked(db(), b.dealId);
      const m = (e.hold.matches as unknown as DoubleSaleMatch[]).filter((x) => x.kind === "SAME_PLOT");
      expect(m.map((x) => x.counterpart.titleChainId)).toEqual([a.chainId]);
      const cCheck = await findDoubleSaleHits(db(), { companyId: COMPANY, dealId: c.dealId });
      expect(cCheck.matches.filter((x) => x.kind === "SAME_PLOT")).toEqual([]);
    });

    it("catches the same parcel number written two ways", async () => {
      await reset();
      const a = await sale(db(), "Q1", { chainExtra: { parcelNumber: "BN/0457-K" } });
      const b = await sale(db(), "Q2", { chainExtra: { parcelNumber: "bn 457 k" } });
      const m = (await blocked(db(), b.dealId)).hold.matches as unknown as DoubleSaleMatch[];
      expect(m.find((x) => x.kind === "SAME_PLOT")?.counterpart.titleChainId).toBe(a.chainId);
    });

    it("catches the same prior owner on two Person rows sharing a national ID, with close dates", async () => {
      await reset();
      const ownerA = await person(db(), "Faarax Invented", { nationalId: "SO-0012 3456" });
      const ownerB = await person(db(), "Farah Invented", { nationalId: "so00123456" });
      // brief 11 S11 (R7-SA-8): the two chains are placed, but by nothing that tells them apart (a numbered description, no coordinates and no plot number), so the shared owner is the only signal and the rule still fires.
      const a = await sale(db(), "O1", { chainExtra: { plotDescription: "Invented road 5, house 1" } });
      const b = await sale(db(), "O2", { chainExtra: { plotDescription: "Invented road 5, house 2" } });
      // the same human gave up two plots twelve days apart (prior owner, before each seller)
      await db().titleLink.updateMany({ where: { titleChainId: { in: [a.chainId, b.chainId] } }, data: { sequence: 2 } });
      await db().titleLink.create({ data: { companyId: COMPANY, titleChainId: a.chainId, sequence: 1, ownerPersonId: ownerA.id, acquiredOn: D("2010-05-01"), relinquishedOn: D("2019-01-01") } });
      await db().titleLink.create({ data: { companyId: COMPANY, titleChainId: b.chainId, sequence: 1, ownerPersonId: ownerB.id, acquiredOn: D("2004-02-01"), relinquishedOn: D("2019-01-13") } });
      const e = await blocked(db(), b.dealId);
      const m = (e.hold.matches as unknown as DoubleSaleMatch[]).filter((x) => x.kind === "SHARED_PRIOR_OWNER");
      expect(m).toHaveLength(1);
      expect(m[0].counterpart.titleChainId).toBe(a.chainId);
      expect(m[0].summary).toContain("SO00123456");
      expect(m[0].summary).toMatch(/gave up on 2019-01-13 and 2019-01-01/);
    });

    // Brief 9 SA (R6-H-1, R7-H-1(a)): this case used to assert NO match. Round 6 reversed it: a
    // shared prior owner matches whatever the dates (2001-2005 and 2012-2016 here).
    it("matches a shared prior owner whose dates are years apart (R6-H-1: whatever the dates)", async () => {
      await reset();
      const owner = await person(db(), "Cali Invented", { passportNumber: "P7654321" });
      // brief 11 S11 (R7-SA-8): the two chains are placed, but by nothing that tells them apart (a numbered description, no coordinates and no plot number), so the shared owner is the only signal and the rule still fires.
      await sale(db(), "Y1", { chainExtra: { plotDescription: "Invented road 5, house 3" }, priorOwners: [{ personId: owner.id, from: D("2001-01-01"), to: D("2005-01-01") }] });
      const b = await sale(db(), "Y2", { chainExtra: { plotDescription: "Invented road 5, house 4" }, priorOwners: [{ personId: owner.id, from: D("2012-01-01"), to: D("2016-01-01") }] });
      const m = (await blocked(db(), b.dealId)).hold.matches as unknown as DoubleSaleMatch[];
      expect(m.map((x) => x.kind)).toEqual(["SHARED_PRIOR_OWNER"]);
      expect(m[0].summary).toMatch(/whatever the dates/);
    });

    it("matches a shared prior owner with no dates on one side", async () => {
      await reset();
      const owner = await person(db(), "Xaliimo Invented");
      // brief 11 S11 (R7-SA-8): the two chains are placed, but by nothing that tells them apart (a numbered description, no coordinates and no plot number), so the shared owner is the only signal and the rule still fires.
      const a = await sale(db(), "U1", { chainExtra: { plotDescription: "Invented road 5, house 6" } });
      await db().titleLink.updateMany({ where: { titleChainId: a.chainId }, data: { sequence: 2 } });
      await db().titleLink.create({ data: { companyId: COMPANY, titleChainId: a.chainId, sequence: 1, ownerPersonId: owner.id, acquiredOn: null, relinquishedOn: null } });
      const b = await sale(db(), "U2", { chainExtra: { plotDescription: "Invented road 5, house 7" }, priorOwners: [{ personId: owner.id, from: D("2012-01-01"), to: D("2018-12-31") }] });
      const m = (await blocked(db(), b.dealId)).hold.matches as unknown as DoubleSaleMatch[];
      expect(m.find((x) => x.kind === "SHARED_PRIOR_OWNER")?.summary).toMatch(/whatever the dates/);
    });

    it("does not match flats in one Building on coordinates, description or the developer (the first owner on both)", async () => {
      await reset();
      const building = hex(0xb1d);
      const dev = await person(db(), "Developer Invented");
      await sale(db(), "F1", { coords: MOG, buildingId: building, chainExtra: { plotNumber: "77" }, priorOwners: [{ personId: dev.id, from: D("2016-01-01"), to: D("2019-01-01") }] });
      const b = await sale(db(), "F2", { coords: MOG, buildingId: building, chainExtra: { plotNumber: "77" }, priorOwners: [{ personId: dev.id, from: D("2016-01-01"), to: D("2019-01-01") }] });
      expect((await assertNoDoubleSale(db(), { companyId: COMPANY, dealId: b.dealId }, { now: NOW })).matches).toEqual([]);
    });

    it("refuses a Unit with no title chain at all", async () => {
      await reset();
      const u = await unit(db(), "N");
      const buyer = await person(db(), "Buyer N");
      const d = await deal(db(), u.id, buyer.id, "CLOSING");
      expect(kinds(await blocked(db(), d.id))).toEqual(["NO_TITLE_CHAIN"]);
    });

    it("a retried close is still blocked, by the same hold, even after the other deal is withdrawn", async () => {
      await reset();
      const first = await sale(db(), "T");
      const other = await person(db(), "Buyer Retry");
      const second = await deal(db(), first.unitId, other.id, "CLOSING", first.sellerId);
      const e1 = await blocked(db(), second.id);
      const e2 = await blocked(db(), second.id);
      expect(e2.hold.id).toBe(e1.hold.id);
      expect(await db().doubleSaleHold.count({ where: { dealId: second.id } })).toBe(1);
      await db().deal.update({ where: { id: first.dealId }, data: { state: "WITHDRAWN" } });
      const e3 = await blocked(db(), second.id);
      expect(e3.hold.id).toBe(e1.hold.id);
      expect(e3.hold.status).toBe("OPEN");
    });

    it("a CLEARED resolution lets the sale close; an UPHELD one keeps it blocked; neither can be redone", async () => {
      await reset();
      const first = await sale(db(), "S");
      const other = await person(db(), "Buyer Resolve");
      await clearer(db());
      const second = await deal(db(), first.unitId, other.id, "CLOSING", first.sellerId);
      const e = await blocked(db(), second.id);
      await expect(
        resolveDoubleSaleHold(db(), { companyId: COMPANY, holdId: e.hold.id, outcome: "CLEARED", note: "short", resolvedOn: NOW, resolvedByUserId: CLEARER, now: NOW }),
      ).rejects.toThrow(/at least/);
      const resolved = await resolveDoubleSaleHold(db(), {
        companyId: COMPANY,
        holdId: e.hold.id,
        outcome: "CLEARED",
        note: "Both buyers met at the office; the first buyer has withdrawn in writing.",
        resolvedOn: D("2026-11-07"),
        resolvedByUserId: CLEARER,
        now: NOW,
      });
      expect(resolved.status).toBe("RESOLVED");
      expect(resolved.resolvedByUserId).toBe(CLEARER);
      expect(resolved.resolvedOn?.toISOString()).toBe("2026-11-07T00:00:00.000Z");
      const ok = await assertNoDoubleSale(db(), { companyId: COMPANY, dealId: second.id }, { now: NOW });
      expect(ok.matches.map((m) => m.kind)).toEqual(["SAME_UNIT"]);
      expect(ok.clearedBy.map((h) => h.id)).toEqual([e.hold.id]);
      await expect(
        resolveDoubleSaleHold(db(), { companyId: COMPANY, holdId: e.hold.id, outcome: "UPHELD", note: "Changing my mind about this hold now.", resolvedOn: NOW, resolvedByUserId: USER, now: NOW }),
      ).rejects.toThrow(/already resolved/);

      // UPHELD, on the first deal (which is blocked by the second)
      const e1 = await blocked(db(), first.dealId);
      await resolveDoubleSaleHold(db(), { companyId: COMPANY, holdId: e1.hold.id, outcome: "UPHELD", note: "The seller confirmed selling the plot twice.", resolvedOn: NOW, resolvedByUserId: USER, now: NOW });
      const again = await blocked(db(), first.dealId);
      expect(again.hold.id).toBe(e1.hold.id);
      expect(again.hold.resolution).toBe("UPHELD");
    });

    it("a new hit after a CLEARED resolution raises a new hold", async () => {
      await reset();
      const first = await sale(db(), "K");
      const b2 = await person(db(), "Buyer K2");
      await clearer(db());
      const second = await deal(db(), first.unitId, b2.id, "CLOSING", first.sellerId);
      const e = await blocked(db(), second.id);
      await resolveDoubleSaleHold(db(), { companyId: COMPANY, holdId: e.hold.id, outcome: "CLEARED", note: "First buyer confirmed the deal is dead, letter on file.", resolvedOn: NOW, resolvedByUserId: CLEARER, now: NOW });
      const b3 = await person(db(), "Buyer K3");
      const third = await deal(db(), first.unitId, b3.id, "OFFER", first.sellerId);
      const e2 = await blocked(db(), second.id);
      expect(e2.hold.id).not.toBe(e.hold.id);
      expect((e2.hold.matches as unknown as DoubleSaleMatch[]).map((m) => m.key)).toEqual([`SAME_UNIT:${third.id}:LIVE`]);
    });

    it("keeps the hold when the caller's transaction rolls back", async () => {
      await reset();
      const first = await sale(db(), "X");
      const other = await person(db(), "Buyer Tx");
      const second = await deal(db(), first.unitId, other.id, "CLOSING", first.sellerId);
      await expect(
        db().$transaction(async (tx) => {
          await tx.deal.update({ where: { id: second.id }, data: { state: "CLOSED" } });
          await assertNoDoubleSale(tx, { companyId: COMPANY, dealId: second.id }, { now: NOW });
        }),
      ).rejects.toBeInstanceOf(DoubleSaleBlocked);
      expect((await db().deal.findFirst({ where: { id: second.id } }))?.state).toBe("CLOSING");
      expect(await db().doubleSaleHold.count({ where: { dealId: second.id, status: "OPEN" } })).toBe(1);
    });

    it("writes the hold to both Units' history", async () => {
      await reset();
      const a = await sale(db(), "H1", { coords: MOG });
      const b = await sale(db(), "H2", { coords: MOG });
      const e = await blocked(db(), b.dealId);
      const events = await db().unitEvent.findMany({ where: { sourceKind: "DOUBLE_SALE_HOLD", sourceRef: e.hold.id } });
      expect(events.map((x) => x.unitId).sort()).toEqual([a.unitId, b.unitId].sort());
      expect(events.every((x) => x.type === "DOUBLE_SALE_HOLD_RAISED" && x.module === "sales")).toBe(true);
    });

    it("scores a chain through the service: empty, partial, full", async () => {
      await reset();
      expect(titleChainCompleteness(null).score).toBe(0);
      const u = await unit(db(), "Z");
      const c = await chain(db(), u.id);
      const empty = await loadTitleChainView(db(), { companyId: COMPANY, titleChainId: c.id });
      expect(titleChainCompleteness(empty).score).toBe(0);
      const prior = await person(db(), "Prior Invented", { nationalId: "SO11112222" });
      const seller = await person(db(), "Seller Invented", { nationalId: "SO33334444" });
      await link(db(), c.id, prior.id, D("2001-01-01"), D("2015-06-01"));
      const l2 = await link(db(), c.id, seller.id, D("2015-06-01"));
      const partial = titleChainCompleteness(await loadTitleChainView(db(), { companyId: COMPANY, titleChainId: c.id }));
      expect(partial.score).toBe(45);
      expect(partial.missing).toContain("No elders' approval with a document.");
      for (const w of ["Witness One", "Witness Two"]) {
        const p = await person(db(), w, { nationalId: `SO${w.length}9${w.charCodeAt(8)}00` });
        await addTitleEvidence(db(), { companyId: COMPANY, titleChainId: c.id, titleLinkId: l2.id, kind: "WITNESS", person: { personId: p.id }, documentId: (await doc(db(), u.id, w)).id });
      }
      await addTitleEvidence(db(), { companyId: COMPANY, titleChainId: c.id, titleLinkId: l2.id, kind: "SALE_DEED", documentId: (await doc(db(), u.id, "deed")).id, issuedOn: D("2015-06-01") });
      await addTitleEvidence(db(), { companyId: COMPANY, titleChainId: c.id, kind: "ELDERS_APPROVAL", documentId: (await doc(db(), u.id, "elders")).id, issuer: "Invented elders' council" });
      await addTitleEvidence(db(), { companyId: COMPANY, titleChainId: c.id, kind: "MUNICIPAL_APPROVAL", documentId: (await doc(db(), u.id, "municipal")).id, reference: "MUN-0001" });
      await addTitleEvidence(db(), { companyId: COMPANY, titleChainId: c.id, kind: "TAX_RECEIPT", documentId: (await doc(db(), u.id, "tax")).id, issuedOn: D("2025-01-10"), reference: "TAX-77" });
      await db().titleChain.update({ where: { id: c.id }, data: { latitude: MOG.latitude, longitude: MOG.longitude, coordinateAccuracyM: 5, coordinateDecimals: 4, plotNumber: "9" } });
      const full = titleChainCompleteness(await loadTitleChainView(db(), { companyId: COMPANY, titleChainId: c.id }));
      expect(full.missing).toEqual([]);
      expect(full.score).toBe(100);
      expect(full.grade).toBe("WELL_EVIDENCED");
    });

    // ----- brief 9 SA: G's real close with H's real check (review A3 H-14), and Brief 9 B -----
    it("closing writes the buyer onto the chain: the buyer's resale closes with no hold; the previous owner cannot sell again", async () => {
      await reset();
      // Imported here, not at the top: deal.service loads the global client, and the mongo runner
      // sets DATABASE_URL only after the imports are evaluated.
      const { close } = await import("@/business/sales/deal.service");
      const first = await sale(db(), "RS", { state: "CLOSING" });
      const by = { companyId: COMPANY, byUserId: USER, now: NOW };
      const r1 = await close({ ...by, dealId: first.dealId, occurredAt: D("2026-11-02") }, db() as never);
      expect(r1.closed).toBe(true);
      const view = await loadTitleChainView(db(), { companyId: COMPANY, titleChainId: first.chainId });
      expect(view!.links.map((l) => [l.ownerPersonId, l.relinquishedOn?.toISOString().slice(0, 10) ?? null])).toEqual([
        [first.sellerId, "2026-11-02"],
        [first.buyerId, null],
      ]);
      // The buyer resells: no hold at all.
      const q = await person(db(), "Buyer Resale Two");
      const resale = await deal(db(), first.unitId, q.id, "CLOSING", first.buyerId);
      const r2 = await close({ ...by, dealId: resale.id, occurredAt: D("2026-11-03") }, db() as never);
      expect(r2.closed).toBe(true);
      expect(await db().doubleSaleHold.count({ where: { dealId: resale.id } })).toBe(0);
      // The previous owner sells the same unit again: refused, with an attributed hold (H-1, H-13).
      const z = await person(db(), "Buyer Defrauded");
      const again = await deal(db(), first.unitId, z.id, "CLOSING", first.sellerId);
      const r3 = await close({ ...by, dealId: again.id }, db() as never);
      expect(r3.closed).toBe(false);
      if (r3.closed) return;
      expect(r3.hold.matchKinds).toEqual(["SELLER_NOT_TITLE_HOLDER"]);
      expect(r3.hold.raisedByUserId).toBe(USER);
      expect((await db().deal.findFirst({ where: { id: again.id } }))?.state).toBe("CLOSING");
    });
    // ----- end brief 9 SA -----

    it("refuses a second chain for one Unit, and a witness without a transfer", async () => {
      await reset();
      const u = await unit(db(), "V");
      const c = await chain(db(), u.id);
      await expect(chain(db(), u.id)).rejects.toThrow(/already has a title chain/);
      const w = await person(db(), "Witness V");
      await expect(addTitleEvidence(db(), { companyId: COMPANY, titleChainId: c.id, kind: "WITNESS", person: { personId: w.id } })).rejects.toThrow(/give the title link/);
    });
  });
}
