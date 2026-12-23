import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

// As deal.service.test.ts: no test can ever reach real Spaces, and the app's client is the fake.
vi.hoisted(() => {
  delete process.env.DO_SPACES_ACCESS_KEY_ID;
  delete process.env.DO_SPACES_SECRET_ACCESS_KEY;
});
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureCompanySelfPerson } from "@/business/core/person.service";
import { addTitleLink, createTitleChain, recordSaleOnTitleChain } from "@/business/sales/title/title-chain.service";
import { findDoubleSaleHits } from "@/business/sales/double-sale";
import { openOffer, type SalesDb } from "./deal.service";

/**
 * Brief 16 P3-A (A3): the Company sells flats it owns itself (the Dayax story: ten flats of one
 * building, title chain "prior owner, then the Company"). Before this, no offer could name the
 * Company (it has no owner login, so no Ownership row), and every close was held as a possible
 * double sale against each sibling flat, because the Company was an ordinary typed Person on all ten
 * chains. On the FakePrisma; the fake returns the WHOLE row whatever `select` says (toMatchObject).
 * `close` itself is not driven here (it posts money, which this change does not touch): the offer is
 * opened through the service and the close's check is asked directly, as the close asks it.
 */

type Db = Prisma.TransactionClient;
const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const STAFF = hex(0xa5e);
const BUILDING = hex(0xb1);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const now = new Date("2026-11-13T09:00:00.000Z");
const by = { companyId: C, byUserId: STAFF, now };

let seq = 0;
const db = () => h.db.asGlobalClient as unknown as Db;
const sales = () => h.db.asGlobalClient as unknown as SalesDb;

/** A Person under an ObjectId, as the database gives one: the offer's lookups refuse any other id shape. */
async function person(name: string, extra: Record<string, unknown> = {}) {
  seq++;
  return (await db().person.create({ data: { id: hex(0x4000 + seq), companyId: C, origin: "RECORDED", name, ...extra }, select: { id: true } })).id;
}

/** A flat of the one building with its chain: the prior owner (sold on 10 Jan 2026), then `holder`. */
async function flat(unitNumber: string, priorId: string, holderId: string, holderGaveUp: Date | null = null) {
  seq++;
  const unitId = hex(0x1000 + seq);
  const listingId = hex(0x2000 + seq);
  h.db.seed("unit", { id: unitId, companyId: C, unitNumber, floorNumber: 1, buildingId: BUILDING, isDeleted: false });
  h.db.seed("listing", { id: listingId, companyId: C, salesInventoryItemId: hex(0x3000 + seq), unitId, askingPriceMinor: 5_500_000, state: "LISTED" });
  const chain = await createTitleChain(db(), { companyId: C, unitId, plotNumber: "HW-0412", parcelNumber: "PCL-7741", byUserId: STAFF });
  await addTitleLink(db(), { companyId: C, titleChainId: chain.id, owner: { personId: priorId }, acquiredOn: D("2015-05-04"), relinquishedOn: D("2026-01-10"), byUserId: STAFF });
  await addTitleLink(db(), { companyId: C, titleChainId: chain.id, owner: { personId: holderId }, acquiredOn: D("2026-01-10"), relinquishedOn: holderGaveUp, byUserId: STAFF });
  return { unitId, listingId, chainId: chain.id };
}

const offer = (listingId: string, buyerPersonId: string, sellerPersonId?: string) =>
  openOffer({ ...by, listingId, buyerPersonId, offerPriceMinor: 5_500_000, ...(sellerPersonId ? { sellerPersonId } : {}) }, sales());

/** What the close writes when it succeeds, without the money: the deal CLOSED and the buyer on the chain. */
async function closed(dealId: string, unitId: string, buyerPersonId: string, on: Date) {
  await db().deal.update({ where: { id: dealId }, data: { state: "CLOSED", stateChangedAt: on } });
  await recordSaleOnTitleChain(db(), { companyId: C, unitId, dealId, buyerPersonId, closedOn: on, byUserId: STAFF });
}

const kindsOf = async (dealId: string) => (await findDoubleSaleHits(db(), { companyId: C, dealId, now })).matches.map((m) => m.kind);

let prior: string;
let self: string;
let hodan: string;
let cali: string;

beforeEach(async () => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", country: "Somalia" });
  h.db.seed("building", { id: BUILDING, companyId: C, name: "Dayax Apartments", isDeleted: false });
  prior = await person("Maxamed Cabdi Jaamac", { nationalId: "SO11112222" });
  self = await ensureCompanySelfPerson(db(), { companyId: C, name: "Hamar Homes" });
  hodan = await person("Hodan Cumar", { nationalId: "SO55550001" });
  cali = await person("Cali Nuur", { nationalId: "SO55550002" });
});

describe("an offer on a flat the Company holds the title of (brief 16 P3-A)", () => {
  it("names no seller and needs no Ownership row: the seller is the Company's own Person", async () => {
    const f = await flat("UNIT 1", prior, self);
    expect(h.db.all("ownership")).toHaveLength(0);
    const deal = await offer(f.listingId, hodan);
    expect(deal).toMatchObject({ state: "OFFER", unitId: f.unitId, buyerPersonId: hodan, sellerPersonId: self });
  });

  it("the Company's own Person may also be named outright, with the same result", async () => {
    const f = await flat("UNIT 1", prior, self);
    expect(await offer(f.listingId, hodan, self)).toMatchObject({ sellerPersonId: self });
  });

  it("ledger review F2: a flat with an owner on record keeps the owner rule, even when the chain says the Company; the close then says the seller is not the title holder", async () => {
    const f = await flat("UNIT 1", prior, self);
    const standIn = await person("Hamar Homes (owner record)");
    h.db.seed("ownership", { companyId: C, unitId: f.unitId, ownerId: hex(0x0f1), personId: standIn, isActive: true, isDeleted: false, startDate: D("2026-01-10") });
    const deal = await offer(f.listingId, hodan);
    expect(deal).toMatchObject({ sellerPersonId: standIn });
    expect(await kindsOf(deal.id)).toEqual(["SELLER_NOT_TITLE_HOLDER"]);
  });

  it("ledger review F2, the reviewer's scenario: Faarax owns the flat (active Ownership, chain 'Faarax, from 2019'); a 'company itself' link is appended; the offer still names Faarax, and the close is held", async () => {
    const faarax = await person("Faarax Yuusuf", { nationalId: "SO55550004" });
    seq++;
    const unitId = hex(0x1000 + seq);
    const listingId = hex(0x2000 + seq);
    h.db.seed("unit", { id: unitId, companyId: C, unitNumber: "UNIT 7", floorNumber: 4, buildingId: BUILDING, isDeleted: false });
    h.db.seed("listing", { id: listingId, companyId: C, salesInventoryItemId: hex(0x3000 + seq), unitId, askingPriceMinor: 5_500_000, state: "LISTED" });
    h.db.seed("ownership", { companyId: C, unitId, ownerId: hex(0x0f7), personId: faarax, isActive: true, isDeleted: false, startDate: D("2019-03-01") });
    const chain = await createTitleChain(db(), { companyId: C, unitId, plotNumber: "HW-0907", byUserId: STAFF });
    await addTitleLink(db(), { companyId: C, titleChainId: chain.id, owner: { personId: faarax }, acquiredOn: D("2019-03-01"), byUserId: STAFF });
    // The takeover attempt: a sales user appends the Company itself; nothing says Faarax gave title up.
    await addTitleLink(db(), { companyId: C, titleChainId: chain.id, owner: { companySelf: true }, acquiredOn: D("2026-01-10"), byUserId: STAFF });

    const deal = await offer(listingId, hodan);
    expect(deal.sellerPersonId).toBe(faarax);
    expect(deal.sellerPersonId).not.toBe(self);
    expect(await kindsOf(deal.id)).toEqual(["SELLER_NOT_TITLE_HOLDER"]);
  });

  it("ledger review F11: NAMING the Company itself as the seller of a flat that has an owner on record is refused at the offer, in plain words, and no deal is written", async () => {
    const faarax = await person("Faarax Yuusuf", { nationalId: "SO55550004" });
    // Both shapes: the chain ends in the Company (the takeover attempt), and the chain ends in Faarax.
    const taken = await flat("UNIT 7", faarax, self);
    const plain = await flat("UNIT 8", prior, faarax);
    for (const f of [taken, plain]) {
      h.db.seed("ownership", { companyId: C, unitId: f.unitId, ownerId: hex(0x0f7), personId: faarax, isActive: true, isDeleted: false, startDate: D("2019-03-01") });
      await expect(offer(f.listingId, hodan, self)).rejects.toThrow(
        "The company itself cannot be the seller: this unit has an owner on record. Name that owner as the seller, or correct the owner on record first.",
      );
    }
    expect(h.db.all("deal")).toHaveLength(0);
    expect(h.db.all("dealEvent")).toHaveLength(0);
    // Naming the recorded owner is unchanged, and so is naming the Company on a flat with NO owner on record.
    expect(await offer(plain.listingId, hodan, faarax)).toMatchObject({ sellerPersonId: faarax });
    const own = await flat("UNIT 9", prior, self);
    expect(await offer(own.listingId, hodan, self)).toMatchObject({ sellerPersonId: self });
    // An ended Ownership (not active) is not "an owner on record".
    const sold = await flat("UNIT 10", prior, self);
    h.db.seed("ownership", { companyId: C, unitId: sold.unitId, ownerId: hex(0x0f7), personId: faarax, isActive: false, isDeleted: false, startDate: D("2019-03-01"), endDate: D("2025-12-31") });
    expect(await offer(sold.listingId, cali, self)).toMatchObject({ sellerPersonId: self });
  });

  it("ledger review F3: the Company itself cannot be the buyer, and no deal is written", async () => {
    const owner = await person("Faarax Yuusuf", { nationalId: "SO55550004" });
    const f = await flat("UNIT 1", prior, owner);
    h.db.seed("ownership", { companyId: C, unitId: f.unitId, ownerId: hex(0x0f2), personId: owner, isActive: true, isDeleted: false, startDate: D("2026-01-10") });
    await expect(offer(f.listingId, self)).rejects.toThrow("The company itself cannot be the buyer");
    expect(h.db.all("deal")).toHaveLength(0);
  });

  it("is still refused when the title holder is an ORDINARY Person of the same name and the flat has no owner on record (what the screens made before)", async () => {
    const typed = await person("Hamar Homes");
    const f = await flat("UNIT 1", prior, typed);
    await expect(offer(f.listingId, hodan)).rejects.toThrow("Name the seller: the unit does not have exactly one owner on record");
    expect(h.db.all("deal")).toHaveLength(0);
  });

  it("is refused once the Company has given the title up: it no longer holds it", async () => {
    const f = await flat("UNIT 1", prior, self, D("2026-03-20"));
    await expect(offer(f.listingId, hodan)).rejects.toThrow("Name the seller: the unit does not have exactly one owner on record");
  });

  it("a flat with one owner on record and an ordinary title holder is unchanged: the seller is that owner", async () => {
    const owner = await person("Faarax Yuusuf", { nationalId: "SO55550004" });
    const f = await flat("UNIT 1", prior, owner);
    h.db.seed("ownership", { companyId: C, unitId: f.unitId, ownerId: hex(0x0f2), personId: owner, isActive: true, isDeleted: false, startDate: D("2026-01-10") });
    expect(await offer(f.listingId, hodan)).toMatchObject({ sellerPersonId: owner });
  });
});

describe("the close's double-sale check, with the Company on every sibling chain (brief 16 P3-A)", () => {
  it("the first close: the seller holds the title, and no sibling flat is a match (both chains still held by the Company)", async () => {
    const one = await flat("UNIT 1", prior, self);
    const two = await flat("UNIT 2", prior, self);
    const d1 = await offer(one.listingId, hodan);
    await offer(two.listingId, cali);
    expect(await kindsOf(d1.id)).toEqual([]);
  });

  it("the second close, after the first flat is sold: still no match (the Company gave up title THERE and holds it HERE)", async () => {
    const one = await flat("UNIT 1", prior, self);
    const two = await flat("UNIT 2", prior, self);
    const three = await flat("UNIT 3", prior, self);
    const d1 = await offer(one.listingId, hodan);
    const d2 = await offer(two.listingId, hodan);
    const d3 = await offer(three.listingId, cali);
    await closed(d1.id, one.unitId, hodan, D("2026-03-20"));
    expect(await kindsOf(d2.id)).toEqual([]);
    // And the third, with two siblings sold to two different buyers.
    await closed(d2.id, two.unitId, hodan, D("2026-03-20"));
    expect(await kindsOf(d3.id)).toEqual([]);
  });

  it("the very same flats with an ORDINARY Person as the holder ARE held, before and after a sibling is sold: the skip is the Company's alone", async () => {
    const typed = await person("Hamar Homes");
    const one = await flat("UNIT 1", prior, typed);
    const two = await flat("UNIT 2", prior, typed);
    const d1 = await offer(one.listingId, hodan, typed);
    const d2 = await offer(two.listingId, cali, typed);
    expect(await kindsOf(d1.id)).toEqual(["SHARED_PRIOR_OWNER"]);
    await closed(d1.id, one.unitId, hodan, D("2026-03-20"));
    expect(await kindsOf(d2.id)).toEqual(["SHARED_PRIOR_OWNER"]);
  });

  it("a deal that names someone other than the Company on a Company-held flat is still SELLER_NOT_TITLE_HOLDER", async () => {
    const one = await flat("UNIT 1", prior, self);
    const impostor = await person("Not The Holder", { nationalId: "SO00000009" });
    const d = await offer(one.listingId, hodan, impostor);
    expect(await kindsOf(d.id)).toEqual(["SELLER_NOT_TITLE_HOLDER"]);
  });
});
