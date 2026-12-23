import type { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { attachAssocBuilding, closeAssocBuildingAttachment, openAssocBuildingAttachment } from "./building-attachment.service";

/**
 * Brief 16 review fix F1, assoc: one open attachment per Building, in ANY Association, is held by the
 * unique index on (companyId, buildingId, openSlot). The in-memory client enforces `@@unique` (P2002)
 * in schema mode. The tick writes the period row FIRST, before the Association and the memberships,
 * so a tick the index refuses has created no second Association.
 */

const C = "aaaaaaaaaaaaaaaaaaaaaaaa";
/** The head owner every period row is opened with (the owner's ruling of 23 November 2026, 17:00 section 2). */
const HEAD_OWNER = "d0000000000000000000000a";
const HEAD = { ownerPersonId: HEAD_OWNER, actor: { userId: "u1", role: "ADMIN", companyId: C } };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const on = { isModuleOn: async () => true };

let db: FakePrisma;
let building: string;
let units: string[];
let first: string;
let second: string;
const tx = <T>(work: (t: Prisma.TransactionClient) => Promise<T>) => db.runner.$transaction(work);

beforeEach(() => {
  db = new FakePrisma({ schema: true });
  h.db = db;
  const property = db.seed("property", { companyId: C, name: "Hodan Plot", isDeleted: false }).id as string;
  building = db.seed("building", { companyId: C, name: "Hodan Tower", propertyId: property, isDeleted: false }).id as string;
  units = ["101", "102"].map((unitNumber) => db.seed("unit", { companyId: C, propertyId: property, buildingId: building, unitNumber, isDeleted: false }).id as string);
  first = db.seed("association", { companyId: C, name: "Hodan Tower Owners", isDeleted: false }).id as string;
  second = db.seed("association", { companyId: C, name: "Hodan Tower Residents", isDeleted: false }).id as string;
  db.seed("person", { id: HEAD_OWNER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
});

/** The client as the SECOND of two ticks sees it: its read of the period rows finds nothing. No transaction, so nothing is rolled back. */
function staleReadOf(client: Prisma.TransactionClient, delegate: string): Prisma.TransactionClient {
  const real = client as unknown as Record<string, Record<string, unknown>>;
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

describe("assoc building attachment: the open-slot guard (Brief 16 review F1)", () => {
  it("an open row holds the slot OPEN; ending it gives the slot the row's own id, in the write that sets effectiveTo", async () => {
    const a = await tx((t) => openAssocBuildingAttachment(t, { ...HEAD, companyId: C, buildingId: building, associationId: first, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" }));
    expect(a).toMatchObject({ openSlot: "OPEN", effectiveTo: null });
    const closed = await tx((t) => closeAssocBuildingAttachment(t, { companyId: C, buildingId: building, effectiveTo: d("2026-04-01") }));
    expect(closed).toMatchObject({ id: a.id, openSlot: a.id, effectiveTo: d("2026-04-01") });
    await tx((t) => openAssocBuildingAttachment(t, { ...HEAD, companyId: C, buildingId: building, associationId: second, effectiveFrom: d("2026-04-01"), votingRule: "BY_QUOTA" }));
    expect(db.all("assocBuildingAttachment").map((r) => r.openSlot)).toEqual([a.id, "OPEN"]);
  });

  it("the index is across ALL Associations: a second Association's open row on the Building is refused past the service", async () => {
    await tx((t) => openAssocBuildingAttachment(t, { ...HEAD, companyId: C, buildingId: building, associationId: first, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" }));
    const other = db.direct.assocBuildingAttachment.create({ data: { companyId: C, buildingId: building, associationId: second, effectiveFrom: d("2026-02-01"), effectiveTo: null, votingRule: "BY_QUOTA", openSlot: "OPEN" } });
    expect(await refusal(other)).toBe("P2002");
    expect(db.all("assocBuildingAttachment")).toHaveLength(1);
  });

  it("a second tick whose read missed the first is refused ALREADY_ATTACHED before a second Association or any membership is written", async () => {
    await tx((t) => openAssocBuildingAttachment(t, { ...HEAD, companyId: C, buildingId: building, associationId: first, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" }));
    const quotas = [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 5000 }];
    const racing = attachAssocBuilding(
      staleReadOf(db.direct, "assocBuildingAttachment"),
      { ...HEAD, companyId: C, buildingId: building, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", sharedParts: [{ kind: "LIFT", name: "Lift A" }], quotas },
      on,
    );
    expect(await refusal(racing)).toBe("ALREADY_ATTACHED");
    expect(db.all("assocBuildingAttachment")).toHaveLength(1);
    // Not in a transaction, so this is the order of the writes: the period row comes first.
    expect(db.all("association").map((a) => a.id)).toEqual([first, second]);
    for (const model of ["assocUnit", "participationQuota", "assocSharedPart", "assocCommitteeMember", "unitEvent"]) expect(db.all(model), model).toEqual([]);
  });

  it("the new Association takes the id the period row was opened with", async () => {
    const quotas = [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 5000 }];
    const done = await tx((t) => attachAssocBuilding(t, { ...HEAD, companyId: C, buildingId: building, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quotas }, on));
    expect(done.createdAssociation).toBe(true);
    expect(done.associationId).toMatch(/^[0-9a-f]{24}$/);
    expect(db.all("association").filter((a) => a.id === done.associationId)).toHaveLength(1);
    expect(db.all("assocBuildingAttachment")).toEqual([expect.objectContaining({ id: done.attachmentId, associationId: done.associationId, openSlot: "OPEN" })]);
    expect(db.all("assocUnit").map((r) => r.associationId)).toEqual([done.associationId, done.associationId]);
  });
});
