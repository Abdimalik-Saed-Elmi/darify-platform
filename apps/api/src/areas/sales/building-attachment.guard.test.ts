import type { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { attachSalesBuilding, closeSalesBuildingAttachment, openSalesBuildingAttachment } from "./building-attachment.service";

/**
 * Brief 16 review fix F1, sales: one open attachment per Building is held by the unique index on
 * (companyId, buildingId, openSlot). The in-memory client enforces `@@unique` (P2002) in schema
 * mode, so the index is exercised here; two real concurrent transactions are in
 * building-attachment.concurrent.mongo.test.ts.
 */

const C = "c0000000000000000000000a";
/**
 * The SELLER, required with the tick since the owner's ruling of 18 November 2026, 21:10
 * (BUILDINGS-AND-OWNERS section 10.2: one owner record, and the kind is the attachment). A core
 * Person, seeded below because the write checks it is this company's and live, and the administrator
 * who recorded it.
 */
const SELLER = "d0000000000000000000000a";
const SELLER_ACTOR = { userId: "u1", role: "ADMIN", companyId: C };

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const base = { companyId: C, ownerPersonId: SELLER, actor: SELLER_ACTOR, sellMode: "UNIT_BY_UNIT" as const, capacity: "PRINCIPAL" as const, currency: "USD" };

function setup() {
  const fake = new FakePrisma({ schema: true });
  fake.seed("person", { id: SELLER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  for (const unitNumber of ["101", "102"]) fake.seed("unit", { companyId: C, buildingId: building.id, unitNumber, floorNumber: 1, isDeleted: false });
  return { fake, buildingId: building.id as string, run: fake.runner.$transaction };
}

/**
 * The client as the SECOND of two ticks sees it: its read of the period rows finds nothing (the
 * first tick's row is not in its snapshot), while its writes meet the committed rows and the index.
 * No transaction, so nothing is rolled back: what it wrote before failing would still be there.
 */
function staleReadOf(db: Prisma.TransactionClient, delegate: string): Prisma.TransactionClient {
  const real = db as unknown as Record<string, Record<string, unknown>>;
  return new Proxy(real, {
    get: (t, p: string) => (p === delegate ? new Proxy(t[p], { get: (table, m: string) => (m === "findMany" ? async () => [] : table[m]) }) : t[p]),
  }) as unknown as Prisma.TransactionClient;
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string; name: string }).code ?? (e as Error).name;
  }
  return "OK";
};

describe("sales building attachment: the open-slot guard (Brief 16 review F1)", () => {
  it("an open row holds the slot OPEN; ending it gives the slot the row's own id, in the write that sets effectiveTo", async () => {
    const { fake, buildingId, run } = setup();
    const a = await run((tx) => openSalesBuildingAttachment(tx, { ...base, buildingId, effectiveFrom: d("2026-01-01") }));
    expect(a).toMatchObject({ openSlot: "OPEN", effectiveTo: null });
    const closed = await run((tx) => closeSalesBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-04-01") }));
    expect(closed).toMatchObject({ id: a.id, openSlot: a.id, effectiveTo: d("2026-04-01") });
    // Closed rows never collide with each other or with the next open one.
    const b = await run((tx) => openSalesBuildingAttachment(tx, { ...base, buildingId, effectiveFrom: d("2026-04-01") }));
    await run((tx) => closeSalesBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-05-01") }));
    await run((tx) => openSalesBuildingAttachment(tx, { ...base, buildingId, effectiveFrom: d("2026-06-01") }));
    expect(fake.all("salesBuildingAttachment").map((r) => r.openSlot)).toEqual([a.id, b.id, "OPEN"]);
  });

  it("the index is the last word: a second open row written past the service is refused", async () => {
    const { fake, buildingId, run } = setup();
    const a = await run((tx) => openSalesBuildingAttachment(tx, { ...base, buildingId, effectiveFrom: d("2026-01-01") }));
    const second = fake.direct.salesBuildingAttachment.create({ data: { ...base, buildingId, effectiveFrom: d("2026-02-01"), effectiveTo: null, openSlot: "OPEN" } });
    expect(await refusal(second)).toBe("P2002");
    expect(fake.all("salesBuildingAttachment").map((r) => r.id)).toEqual([a.id]);
  });

  it("a second tick whose read missed the first is refused ALREADY_ATTACHED by the index, before any per-unit write", async () => {
    const { fake, buildingId, run } = setup();
    await run((tx) => openSalesBuildingAttachment(tx, { ...base, buildingId, effectiveFrom: d("2026-01-01") }));
    const second = attachSalesBuilding(staleReadOf(fake.direct, "salesBuildingAttachment"), { ...base, buildingId, effectiveFrom: d("2026-01-01") });
    expect(await refusal(second)).toBe("ALREADY_ATTACHED");
    expect(fake.all("salesBuildingAttachment")).toHaveLength(1);
    // Not in a transaction, so this is the order of the writes: the period row comes first.
    expect(fake.all("salesInventoryItem")).toEqual([]);
    expect(fake.all("unitEvent")).toEqual([]);
  });
});
