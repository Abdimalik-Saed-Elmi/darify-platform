import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { closeSalesBuildingAttachment, listSalesBuildingAttachmentPeriods, openSalesBuildingAttachment } from "./building-attachment.service";

const C = "c0000000000000000000000a";
/**
 * The SELLER, required with the period row since the owner's ruling of 18 November 2026, 21:10
 * (BUILDINGS-AND-OWNERS section 10.2: one owner record, and the kind is the attachment). Seeded in
 * the fixture because the write checks the Person is this company's and live.
 */
const SELLER = "d0000000000000000000000a";
const SELLER_ACTOR = { userId: "u1", role: "ADMIN", companyId: C };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function setup() {
  const fake = new FakePrisma({ schema: true });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  fake.seed("person", { id: SELLER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  fake.seed("unit", { companyId: C, buildingId: building.id, unitNumber: "101", floorNumber: 1, isDeleted: false });
  return {
    fake,
    get db() {
      return fake.direct;
    },
    buildingId: building.id as string,
    run: fake.runner.$transaction,
  };
}

const rejects = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string; name: string }).code ?? (e as Error).name;
  }
  return "OK";
};

describe("sales building attachment: the period row (Brief 16 item 4)", () => {
  it("opens, closes and opens again: every period is kept with its facts, and nothing else is written", async () => {
    const env = setup();
    const { fake, buildingId, run } = env;
    const before = JSON.stringify([fake.all("building"), fake.all("unit")]);
    const a = await run((tx) =>
      openSalesBuildingAttachment(tx, { ownerPersonId: SELLER, actor: SELLER_ACTOR, companyId: C, buildingId, effectiveFrom: d("2026-01-01"), sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", costMinor: 250_000_00, currency: "USD", description: "Ten flats", byUserId: "u1" }),
    );
    expect(a).toMatchObject({ companyId: C, buildingId, sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", costMinor: 250_000_00, askingPriceMinor: null, currency: "USD", description: "Ten flats", offerTerms: null, viewingArrangements: null, attachedByUserId: "u1", effectiveTo: null });
    const closed = await run((tx) => closeSalesBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-04-01"), byUserId: "u2" }));
    expect(closed).toMatchObject({ id: a.id, detachedByUserId: "u2", costMinor: 250_000_00 });
    const b = await run((tx) => openSalesBuildingAttachment(tx, { ownerPersonId: SELLER, actor: SELLER_ACTOR, companyId: C, buildingId, effectiveFrom: d("2026-04-01"), sellMode: "WHOLE", capacity: "AGENT", currency: "USD" }));
    const periods = await listSalesBuildingAttachmentPeriods(env.db, C, buildingId);
    expect(periods.map((p) => [p.id, p.sellMode, p.effectiveFrom.toISOString().slice(0, 10), p.effectiveTo?.toISOString().slice(0, 10) ?? null])).toEqual([
      [a.id, "UNIT_BY_UNIT", "2026-01-01", "2026-04-01"],
      [b.id, "WHOLE", "2026-04-01", null],
    ]);
    // The period row only: no inventory item, no Unit Event, and the Building and its Units untouched.
    expect(fake.all("salesInventoryItem")).toEqual([]);
    expect(fake.all("unitEvent")).toEqual([]);
    expect(JSON.stringify([fake.all("building"), fake.all("unit")])).toBe(before);
  });

  /**
   * The SERVICE is the gate, not only the handler: a job or an import never passes a request schema,
   * and the column is optional only so the field could be added to rows that already exist.
   */
  it("refuses a tick with no seller, from the service itself, and writes nothing", async () => {
    const { fake, buildingId, run } = setup();
    const base = { actor: SELLER_ACTOR, companyId: C, buildingId, sellMode: "UNIT_BY_UNIT" as const, capacity: "PRINCIPAL" as const, currency: "USD", effectiveFrom: d("2026-01-01") };
    for (const ownerPersonId of ["", "   ", undefined]) {
      expect(await rejects(run((tx) => openSalesBuildingAttachment(tx, { ...base, ownerPersonId: ownerPersonId as never })))).toBe("OWNER_REQUIRED");
    }
    expect(fake.all("salesBuildingAttachment")).toEqual([]);
  });

  it("refuses with the core codes: a second open period, an end with none, a Building of another Company", async () => {
    const { fake, buildingId, run } = setup();
    const open = { ownerPersonId: SELLER, actor: SELLER_ACTOR, companyId: C, buildingId, sellMode: "UNIT_BY_UNIT" as const, capacity: "PRINCIPAL" as const, currency: "USD" };
    expect(await rejects(run((tx) => closeSalesBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-01-01") })))).toBe("NOT_ATTACHED");
    await run((tx) => openSalesBuildingAttachment(tx, { ...open, effectiveFrom: d("2026-01-01") }));
    expect(await rejects(run((tx) => openSalesBuildingAttachment(tx, { ...open, effectiveFrom: d("2026-02-01") })))).toBe("ALREADY_ATTACHED");
    expect(await rejects(run((tx) => openSalesBuildingAttachment(tx, { ...open, companyId: "c000000000000000000000bb", effectiveFrom: d("2026-01-01") })))).toBe("BuildingNotFoundError");
    expect(fake.all("salesBuildingAttachment")).toHaveLength(1);
  });
});
