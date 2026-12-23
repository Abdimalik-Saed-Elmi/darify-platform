import { beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { handOverUnit, type HandoverInput, type HandoverPorts, type RoleChange } from "@/business/core/unit-handover";
import { ensureCompanySelfPerson } from "@/business/core/person.service";
import { attachInventoryItem, listInventoryItemPeriods } from "@/business/sales/inventory-item.service";
import { salesHandoverSource } from "@/business/sales/unit-handover-source";
import { attachRentalUnit, listRentalUnitPeriods } from "@/business/pm/rental-unit.service";
import { unitHandoverSchema } from "@/validation/admin/unit/UnitHandoverValidation";

/**
 * Brief 16 P3-A (A4, A5, A6): the Dayax story's March. The Company itself sold the flat (it is the
 * deal's seller, through its own Person, and the flat has NO Ownership row because the Company has no
 * owner login); no association exists yet and Property Management is not wanted. So:
 *   - the handover is allowed with nothing to end on the seller's side (before: NO_RECORDED_SELLER);
 *   - the target may be "none": the sales role ends, the buyer's Ownership begins, nothing attaches;
 *   - a later Property Management tick still takes the flat (a Unit with an Owner and no role).
 * Lives at the composition root (src/routes/**), where sales, pm and core may meet. sales' REAL port
 * and core's REAL Ownership service run on the FakePrisma, inside a transaction as the controller
 * runs them; pm's target is a stub that records whether it was asked (its real listener reads the
 * books, which this change does not touch; the whole wiring runs in unit-handover.mongo.test.ts).
 * The fake returns the WHOLE row whatever `select` says, so rows are checked with toMatchObject.
 */

type Tx = Prisma.TransactionClient;
const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const OTHER_COMPANY = hex(0xc1);
const UNIT = hex(0x0101);
const DEAL = hex(0x0d01);
const BUYER_LOGIN = hex(0x0a01);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const NOW = new Date("2026-11-13T09:00:00.000Z");
const MARCH_20 = day("2026-03-20");

type Env = { fake: FakePrisma; self: string; buyer: string; asked: { check: number; attach: number } };
let env: Env;

function ports(asked: Env["asked"]): HandoverPorts {
  const attached: RoleChange = { module: "pm", roleKind: "PM_RENTAL_UNIT", ref: "stub", outcome: "ATTACHED" };
  return {
    source: salesHandoverSource,
    targets: {
      pm: {
        module: "pm",
        acceptsJointOwnership: false,
        check: async () => void asked.check++,
        attach: async () => (asked.attach++, attached),
      },
    },
    listeners: [],
  };
}

/** As the controller: one transaction; a refusal leaves nothing written. */
const handover = (over: Partial<HandoverInput> = {}) =>
  env.fake.runner.$transaction((tx) =>
    handOverUnit(tx, ports(env.asked), { companyId: C, unitId: UNIT, saleRef: DEAL, to: "none", transferDate: MARCH_20, now: NOW, timeZone: "Africa/Mogadishu", ...over }),
  );

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const x = e as { code?: string; message: string; details?: Record<string, unknown> };
    return { code: x.code, message: x.message, details: x.details };
  }
  return { code: "OK", message: "", details: undefined };
};

const ownerships = () => env.fake.all("ownership");
const person = (name: string, extra: Record<string, unknown> = {}) =>
  env.fake.seed("person", { companyId: C, origin: "RECORDED", kind: "INDIVIDUAL", name, isDeleted: false, isCompanySelf: false, ...extra }).id as string;

/** The closed sale of the flat, from `sellerPersonId` to the buyer; the flat is in sales since January. */
async function closedSale(sellerPersonId: string | null) {
  env.fake.seed("deal", { id: DEAL, companyId: C, listingId: hex(0x0e01), unitId: UNIT, buyerPersonId: env.buyer, sellerPersonId, state: "CLOSED", offerPriceMinor: 5_500_000, currency: "USD", stateChangedAt: MARCH_20 });
  await attachInventoryItem(env.fake.direct as Tx, { companyId: C, unitId: UNIT, effectiveFrom: day("2026-01-15") });
}

beforeEach(async () => {
  const fake = new FakePrisma({ schema: true });
  fake.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu" });
  fake.seed("unit", { id: UNIT, companyId: C, unitNumber: "UNIT 1", floorNumber: 1, isDeleted: false });
  fake.seed("user", { id: BUYER_LOGIN, companyId: C, role: "PROPERTY_OWNER", name: "Hodan Cumar", email: "hodan@example.test", isDeleted: false });
  const self = await ensureCompanySelfPerson(fake.direct as Tx, { companyId: C, name: "Hamar Homes" });
  env = { fake, self, buyer: "", asked: { check: 0, attach: 0 } };
  env.buyer = person("Hodan Cumar", { userId: BUYER_LOGIN });
});

describe("the Company itself is the seller and the flat has no Ownership row (brief 16 P3-A, A4)", () => {
  it("handed over into NO business: sales ends, the buyer's Ownership starts on the transfer date, nothing else attaches", async () => {
    await closedSale(env.self);
    expect(ownerships()).toHaveLength(0);
    const r = await handover();

    expect(r).toMatchObject({ unitId: UNIT, saleRef: DEAL, to: "none", transferDate: MARCH_20.toISOString(), attached: null });
    expect(r.detached).toMatchObject({ module: "sales", roleKind: "SALES_INVENTORY_ITEM", outcome: "DETACHED" });
    expect(r.ownership.ended).toEqual([]);
    expect(r.ownership.began).toHaveLength(1);
    expect(r.ownership.began[0]).toMatchObject({ personId: env.buyer, ownerId: BUYER_LOGIN, ownerShare: 10_000 });
    // The pm target was never asked: not its check, not its attach.
    expect(env.asked).toEqual({ check: 0, attach: 0 });

    expect(ownerships()).toHaveLength(1);
    expect(ownerships()[0]).toMatchObject({ companyId: C, unitId: UNIT, personId: env.buyer, ownerId: BUYER_LOGIN, ownerShare: 10_000, isActive: true, startDate: MARCH_20 });
    expect(ownerships()[0].endDate ?? null).toBeNull();
    // The sales role ended on the transfer date and is not deleted.
    const sales = await listInventoryItemPeriods(env.fake.direct as Tx, C, UNIT);
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ effectiveTo: MARCH_20 });
    // No role of any other business exists on the flat.
    expect(env.fake.all("rentalUnit")).toHaveLength(0);
    expect(env.fake.all("assocUnit")).toHaveLength(0);
    // The tenancy disclosure names the Company as the seller, and the buyer.
    expect(r.disclosure.disclosedTo).toEqual({ sellers: [env.self], buyers: [env.buyer] });
    // Unit History: the buyer's Ownership began, grouped under this handover, "to none".
    const began = env.fake.all("unitEvent").filter((e) => e.type === "OWNERSHIP_BEGAN");
    expect(began).toHaveLength(1);
    expect((began[0].summary as { context?: { handover?: unknown } }).context?.handover).toMatchObject({ saleRef: DEAL, from: "sales", to: "none" });
    expect(env.fake.all("unitEvent").filter((e) => e.type === "OWNERSHIP_ENDED")).toHaveLength(0);
  });

  it("a later Property Management tick takes that flat: a Unit with an Owner and no role is attached as any other (A5)", async () => {
    await closedSale(env.self);
    await handover();
    const row = await env.fake.runner.$transaction((tx) => attachRentalUnit(tx, { companyId: C, unitId: UNIT, effectiveFrom: day("2026-09-01") }));
    expect(row).toMatchObject({ unitId: UNIT, effectiveTo: null });
    expect(await listRentalUnitPeriods(env.fake.direct as Tx, C, UNIT)).toHaveLength(1);
    // The owner is still the buyer; the tick wrote no Ownership.
    expect(ownerships()).toHaveLength(1);
    expect(ownerships()[0]).toMatchObject({ personId: env.buyer, isActive: true });
  });

  it("handed over into Property Management instead: allowed the same way, and pm attaches", async () => {
    await closedSale(env.self);
    const r = await handover({ to: "pm" });
    expect(r).toMatchObject({ to: "pm", attached: { module: "pm", outcome: "ATTACHED" } });
    expect(r.ownership.ended).toEqual([]);
    expect(env.asked).toEqual({ check: 1, attach: 1 });
    expect(ownerships()).toHaveLength(1);
  });

  it("the buyer still needs an owner login: refused in plain words, with the same code and details, and nothing is written (A6)", async () => {
    await closedSale(env.self);
    env.fake.all("person").find((p) => p.id === env.buyer)!.userId = null;
    const out = await refusal(handover());
    expect(out.code).toBe("BUYER_HAS_NO_OWNER_LOGIN");
    expect(out.message).toBe("The buyer has no owner login yet. A unit can only belong to someone who has one.");
    expect(out.message).not.toMatch(/R6-I-2|Temporary gate|Ownership\.ownerId|User/);
    expect(out.details).toMatchObject({ personId: env.buyer, login: null, temporaryGate: "R6-I-2" });
    expect(ownerships()).toHaveLength(0);
    // The transaction rolled back: the flat is still in sales.
    expect((await listInventoryItemPeriods(env.fake.direct as Tx, C, UNIT))[0].effectiveTo ?? null).toBeNull();
  });

  it("an EARLIER owner's time on the flat must lie before the transfer date", async () => {
    await closedSale(env.self);
    const earlier = person("Earlier Owner");
    env.fake.seed("ownership", { companyId: C, unitId: UNIT, ownerId: hex(0x0a09), personId: earlier, ownerShare: 10_000, isActive: false, isDeleted: false, startDate: day("2020-01-01"), endDate: day("2026-04-01") });
    const out = await refusal(handover());
    expect(out.code).toBe("TRANSFER_INSIDE_EARLIER_OWNERSHIP");
    expect(out.details).toMatchObject({ earlierEnd: day("2026-04-01").toISOString() });
    expect(ownerships()).toHaveLength(1);
    // Ended on or before the transfer date: allowed ([start, end) periods may meet on a day).
    env.fake.all("ownership")[0].endDate = MARCH_20;
    const r = await handover();
    expect(r.ownership.began).toHaveLength(1);
    expect(ownerships()).toHaveLength(2);
  });
});

describe("the Company cannot sell a flat that has an owner on record (ledger review F2)", () => {
  it("Faarax owns the flat (active Ownership); a closed deal names the Company itself as the seller: refused for every target, and his Ownership is untouched", async () => {
    const faarax = person("Faarax Yuusuf", { userId: hex(0x0a07) });
    env.fake.seed("ownership", { companyId: C, unitId: UNIT, ownerId: hex(0x0a07), personId: faarax, ownerShare: 10_000, isActive: true, isDeleted: false, startDate: day("2019-03-01") });
    await closedSale(env.self);
    for (const to of ["none", "pm"] as const) {
      const out = await refusal(handover({ to }));
      expect(out.code).toBe("SELLER_NOT_RECORDED_OWNER");
      expect(out.message).toBe("This unit has an owner on record, and the sale names the company itself as the seller. The company cannot sell a unit that someone else owns. Correct the owner on record or the title chain first.");
      expect(out.details).toMatchObject({ sellerPersonId: env.self, recordedOwners: [faarax] });
    }
    expect(ownerships()).toHaveLength(1);
    expect(ownerships()[0]).toMatchObject({ personId: faarax, isActive: true });
    expect(ownerships()[0].endDate ?? null).toBeNull();
    // Nothing was written: the flat is still in sales.
    expect((await listInventoryItemPeriods(env.fake.direct as Tx, C, UNIT))[0].effectiveTo ?? null).toBeNull();
  });
});

describe("every other seller keeps the refusal (brief 16 P3-A, A4)", () => {
  it("an ordinary Person as the seller and no Ownership row: NO_RECORDED_SELLER, whatever the target, and nothing is written", async () => {
    await closedSale(person("Hamar Homes"));
    for (const to of ["none", "pm"] as const) {
      const out = await refusal(handover({ to }));
      expect(out).toMatchObject({ code: "NO_RECORDED_SELLER", message: "The Unit has no active Ownership to transfer. Record its current Owner first." });
    }
    expect(ownerships()).toHaveLength(0);
    expect((await listInventoryItemPeriods(env.fake.direct as Tx, C, UNIT))[0].effectiveTo ?? null).toBeNull();
  });

  it("a sale that names no seller, or ANOTHER Company's own Person: NO_RECORDED_SELLER", async () => {
    await closedSale(null);
    expect(await refusal(handover())).toMatchObject({ code: "NO_RECORDED_SELLER" });
    const theirs = await ensureCompanySelfPerson(env.fake.direct as Tx, { companyId: OTHER_COMPANY, name: "Kaah Estates" });
    env.fake.all("deal")[0].sellerPersonId = theirs;
    expect(await refusal(handover())).toMatchObject({ code: "NO_RECORDED_SELLER" });
    expect(ownerships()).toHaveLength(0);
  });

  it("a deleted Person flagged as the Company's own does not count", async () => {
    await closedSale(env.self);
    env.fake.all("person").find((p) => p.id === env.self)!.isDeleted = true;
    expect(await refusal(handover())).toMatchObject({ code: "NO_RECORDED_SELLER" });
  });
});

describe("the target \"none\" for an ordinary sale (brief 16 P3-A, A5)", () => {
  it("the seller's Ownership ends and the buyer's begins on the transfer date; nothing attaches", async () => {
    const seller = person("Faarax Seller", { userId: hex(0x0a02) });
    env.fake.seed("ownership", { companyId: C, unitId: UNIT, ownerId: hex(0x0a02), personId: seller, ownerShare: 10_000, isActive: true, isDeleted: false, startDate: day("2026-01-10") });
    await closedSale(seller);
    const r = await handover();
    expect(r.attached).toBeNull();
    expect(r.ownership.ended).toHaveLength(1);
    expect(r.ownership.ended[0]).toMatchObject({ personId: seller });
    expect(r.ownership.began[0]).toMatchObject({ personId: env.buyer });
    const rows = ownerships();
    expect(rows.find((o) => o.personId === seller)).toMatchObject({ isActive: false, endDate: MARCH_20 });
    expect(rows.find((o) => o.personId === env.buyer)).toMatchObject({ isActive: true, startDate: MARCH_20 });
    expect(r.disclosure.disclosedTo).toEqual({ sellers: [seller], buyers: [env.buyer] });
    expect(env.asked).toEqual({ check: 0, attach: 0 });
  });

  it("keeps the handover's own refusals: a future date, a sale that is not closed, a flat no longer in sales, the seller's start date", async () => {
    const seller = person("Faarax Seller", { userId: hex(0x0a02) });
    env.fake.seed("ownership", { companyId: C, unitId: UNIT, ownerId: hex(0x0a02), personId: seller, ownerShare: 10_000, isActive: true, isDeleted: false, startDate: day("2026-01-10") });
    await closedSale(seller);
    expect(await refusal(handover({ transferDate: day("2026-11-14") }))).toMatchObject({ code: "FUTURE_TRANSFER" });
    // The same order as for pm and assoc: the sales role is ended first (it began on 15 January), then
    // the Ownership changes. A date before the flat came into sales is refused by the role's own rule.
    expect(await refusal(handover({ transferDate: day("2026-01-10") }))).toMatchObject({ code: "DETACH_BEFORE_ATTACH" });
    // A date on which the flat was in sales but the seller's Ownership had not yet begun.
    env.fake.all("ownership")[0].startDate = day("2026-02-01");
    expect(await refusal(handover({ transferDate: day("2026-02-01") }))).toMatchObject({ code: "TRANSFER_BEFORE_SELLER" });
    env.fake.all("ownership")[0].startDate = day("2026-01-10");
    env.fake.all("deal")[0].state = "CLOSING";
    expect(await refusal(handover())).toMatchObject({ code: "SALE_NOT_CLOSED" });
    env.fake.all("deal")[0].state = "CLOSED";
    await handover();
    expect(await refusal(handover())).toMatchObject({ code: "NOT_IN_SALES" });
  });

  it("a target that is neither a wired Module nor \"none\" is refused, naming the three choices", async () => {
    await closedSale(env.self);
    const out = await refusal(handover({ to: "assoc" }));
    expect(out).toMatchObject({ code: "UNKNOWN_TARGET", message: 'A Unit can be handed over to pm, to assoc or to none, not "assoc".' });
    expect(ownerships()).toHaveLength(0);
  });
});

describe("POST /units/:unitId/handover body (brief 16 P3-A)", () => {
  const body = { saleRef: DEAL, transferDate: "2026-03-20" };
  it('takes to: "none" beside pm and assoc, and refuses anything else', () => {
    for (const to of ["pm", "assoc", "none"]) expect(unitHandoverSchema.safeParse({ ...body, to }).success).toBe(true);
    expect(unitHandoverSchema.safeParse({ ...body, to: "nowhere" }).success).toBe(false);
    expect(unitHandoverSchema.safeParse(body).success).toBe(false);
  });
});
