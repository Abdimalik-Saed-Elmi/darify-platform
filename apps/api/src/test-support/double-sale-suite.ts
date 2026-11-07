/**
 * The double-sale and title-chain cases (Brief 8 H), written once and run twice: on the in-memory
 * FakePrisma (src/areas/sales/double-sale.test.ts, always) and on a real local mongod
 * (src/areas/sales/double-sale.mongo.test.ts, when TITLE_TEST_URL is set). Test-only; every name,
 * number and place in it is invented.
 */
import { describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";
import { assertNoDoubleSale, DoubleSaleBlocked, findDoubleSaleHits, renderHoldText, resolveDoubleSaleHold, type DoubleSaleMatch } from "@/areas/sales/double-sale";
import { addTitleEvidence, addTitleLink, createTitleChain, loadTitleChainView, titleChainCompleteness } from "@/areas/sales/title/title-chain.service";

type Db = Prisma.TransactionClient & { $transaction: (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) => Promise<unknown> };

const hex = (n: number) => n.toString(16).padStart(24, "0");
const COMPANY = hex(0xc0);
const USER = hex(0xa5e);
const LISTING = hex(0x1157);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-11-07T09:00:00.000Z");

/** Metres to degrees of latitude (north) at the equator-ish latitudes of Mogadishu. */
const north = (m: number) => m / 111_320;
const MOG = { latitude: 2.0469, longitude: 45.3182 };

let seq = 0;
async function unit(db: Db, unitNumber: string, buildingId: string | null = null) {
  seq++;
  return db.unit.create({ data: { companyId: COMPANY, unitNumber: `${unitNumber}-${seq}`, floorNumber: 0, unitType: "PLOT", buildingId }, select: { id: true } });
}
async function person(db: Db, name: string, ids: { nationalId?: string; passportNumber?: string } = {}) {
  return db.person.create({ data: { companyId: COMPANY, origin: "RECORDED", name, ...ids }, select: { id: true } });
}
async function deal(db: Db, unitId: string, buyerPersonId: string, state: string) {
  return db.deal.create({ data: { companyId: COMPANY, listingId: LISTING, unitId, buyerPersonId, state } });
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

/** A unit with a minimal chain (seller recorded, coordinates optional), and a live deal on it. */
async function sale(db: Db, label: string, opts: { coords?: { latitude: number; longitude: number; accuracyM?: number }; chainExtra?: Record<string, unknown>; state?: string; buildingId?: string | null } = {}) {
  const u = await unit(db, label, opts.buildingId ?? null);
  const seller = await person(db, `Seller ${label}`);
  const buyer = await person(db, `Buyer ${label}`);
  const c = await chain(db, u.id, {
    ...(opts.coords ? { latitude: opts.coords.latitude, longitude: opts.coords.longitude, coordinateAccuracyM: opts.coords.accuracyM ?? null } : {}),
    ...(opts.chainExtra ?? {}),
  });
  await link(db, c.id, seller.id, D("2019-01-01"));
  const d = await deal(db, u.id, buyer.id, opts.state ?? "RESERVATION");
  return { unitId: u.id, chainId: c.id, dealId: d.id, sellerId: seller.id, buyerId: buyer.id };
}

export function defineDoubleSaleSuite(label: string, getDb: () => Db, reset: () => Promise<void>, timeoutMs = 5_000) {
  describe(`double-sale detection (${label})`, { timeout: timeoutMs }, () => {
    const db = () => getDb();

    it("refuses a second sale of the same Unit, with a hold that names the first deal", async () => {
      await reset();
      const first = await sale(db(), "A");
      const other = await person(db(), "Buyer Two");
      const second = await deal(db(), first.unitId, other.id, "CLOSING");
      const e = await blocked(db(), second.id);
      const m = (e.hold.matches as unknown as DoubleSaleMatch[]).find((x) => x.kind === "SAME_UNIT")!;
      expect(m.key).toBe(`SAME_UNIT:${first.dealId}`);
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
      const second = await deal(db(), first.unitId, other.id, "CLOSING");
      const e = await blocked(db(), second.id);
      expect(kinds(e)).toEqual(["SAME_UNIT"]);
      expect((e.hold.matches as unknown as DoubleSaleMatch[])[0].summary).toMatch(/already sold/);
    });

    it("allows a resale: the earlier closed deal's buyer is on the chain as the current owner", async () => {
      await reset();
      const first = await sale(db(), "C", { state: "CLOSED" });
      await link(db(), first.chainId, first.buyerId, D("2024-03-01"));
      const next = await person(db(), "Buyer Resale");
      const resale = await deal(db(), first.unitId, next.id, "CLOSING");
      const ok = await assertNoDoubleSale(db(), { companyId: COMPANY, dealId: resale.id }, { now: NOW });
      expect(ok.matches).toEqual([]);
    });

    it("ignores withdrawn deals on the same Unit", async () => {
      await reset();
      const first = await sale(db(), "W", { state: "WITHDRAWN" });
      const other = await person(db(), "Buyer After");
      const second = await deal(db(), first.unitId, other.id, "CLOSING");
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

    it("widens the radius by the readings' recorded accuracy (two 20 m fixes, 35 m apart)", async () => {
      await reset();
      await sale(db(), "R1", { coords: { ...MOG, accuracyM: 20 } });
      const b = await sale(db(), "R2", { coords: { latitude: MOG.latitude + north(35), longitude: MOG.longitude, accuracyM: 20 } });
      expect(kinds(await blocked(db(), b.dealId))).toEqual(["SAME_COORDINATES"]);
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
      const a = await sale(db(), "O1");
      const b = await sale(db(), "O2");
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

    it("does not match a shared prior owner whose dates are years apart", async () => {
      await reset();
      const owner = await person(db(), "Cali Invented", { passportNumber: "P7654321" });
      const a = await sale(db(), "Y1");
      const b = await sale(db(), "Y2");
      await link(db(), a.chainId, owner.id, D("2001-01-01"), D("2005-01-01"));
      await link(db(), b.chainId, owner.id, D("2012-01-01"), D("2016-01-01"));
      const check = await findDoubleSaleHits(db(), { companyId: COMPANY, dealId: b.dealId });
      expect(check.matches.filter((x) => x.kind === "SHARED_PRIOR_OWNER")).toEqual([]);
    });

    it("matches a shared prior owner with no dates on one side: it cannot be ruled out", async () => {
      await reset();
      const owner = await person(db(), "Xaliimo Invented");
      const a = await sale(db(), "U1");
      const b = await sale(db(), "U2");
      await link(db(), a.chainId, owner.id, null, null);
      await link(db(), b.chainId, owner.id, D("2012-01-01"), null);
      const m = (await blocked(db(), b.dealId)).hold.matches as unknown as DoubleSaleMatch[];
      expect(m.find((x) => x.kind === "SHARED_PRIOR_OWNER")?.summary).toMatch(/cannot be ruled out/);
    });

    it("does not match flats in one Building on coordinates, description or developer", async () => {
      await reset();
      const building = hex(0xb1d);
      const dev = await person(db(), "Developer Invented");
      const a = await sale(db(), "F1", { coords: MOG, buildingId: building, chainExtra: { plotNumber: "77" } });
      const b = await sale(db(), "F2", { coords: MOG, buildingId: building, chainExtra: { plotNumber: "77" } });
      await link(db(), a.chainId, dev.id, D("2020-01-01"), D("2024-01-01"));
      await link(db(), b.chainId, dev.id, D("2020-01-01"), D("2024-01-02"));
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
      const second = await deal(db(), first.unitId, other.id, "CLOSING");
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
      const second = await deal(db(), first.unitId, other.id, "CLOSING");
      const e = await blocked(db(), second.id);
      await expect(
        resolveDoubleSaleHold(db(), { companyId: COMPANY, holdId: e.hold.id, outcome: "CLEARED", note: "short", resolvedOn: NOW, resolvedByUserId: USER, now: NOW }),
      ).rejects.toThrow(/at least/);
      const resolved = await resolveDoubleSaleHold(db(), {
        companyId: COMPANY,
        holdId: e.hold.id,
        outcome: "CLEARED",
        note: "Both buyers met at the office; the first buyer has withdrawn in writing.",
        resolvedOn: D("2026-11-07"),
        resolvedByUserId: USER,
        now: NOW,
      });
      expect(resolved.status).toBe("RESOLVED");
      expect(resolved.resolvedByUserId).toBe(USER);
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
      const second = await deal(db(), first.unitId, b2.id, "CLOSING");
      const e = await blocked(db(), second.id);
      await resolveDoubleSaleHold(db(), { companyId: COMPANY, holdId: e.hold.id, outcome: "CLEARED", note: "First buyer confirmed the deal is dead, letter on file.", resolvedOn: NOW, resolvedByUserId: USER, now: NOW });
      const b3 = await person(db(), "Buyer K3");
      const third = await deal(db(), first.unitId, b3.id, "OFFER");
      const e2 = await blocked(db(), second.id);
      expect(e2.hold.id).not.toBe(e.hold.id);
      expect((e2.hold.matches as unknown as DoubleSaleMatch[]).map((m) => m.key)).toEqual([`SAME_UNIT:${third.id}`]);
    });

    it("keeps the hold when the caller's transaction rolls back", async () => {
      await reset();
      const first = await sale(db(), "X");
      const other = await person(db(), "Buyer Tx");
      const second = await deal(db(), first.unitId, other.id, "CLOSING");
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
      await db().titleChain.update({ where: { id: c.id }, data: { latitude: MOG.latitude, longitude: MOG.longitude, coordinateAccuracyM: 5, plotNumber: "9" } });
      const full = titleChainCompleteness(await loadTitleChainView(db(), { companyId: COMPANY, titleChainId: c.id }));
      expect(full.missing).toEqual([]);
      expect(full.score).toBe(100);
      expect(full.grade).toBe("WELL_EVIDENCED");
    });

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
