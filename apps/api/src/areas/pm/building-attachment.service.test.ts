import { describe, expect, it, vi } from "vitest";

// Brief 16 PA: the service now also holds the bulk actions, whose reads of PM's own records import
// services that import the global client. Every call here passes its own client.
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { closePmBuildingAttachment, listPmBuildingAttachmentPeriods, openPmBuildingAttachment } from "./building-attachment.service";

const C = "c0000000000000000000000a";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function setup() {
  const fake = new FakePrisma({ schema: true });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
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

describe("pm building attachment: the period row (Brief 16 item 4)", () => {
  it("opens, closes and opens again: every period is kept, and Property Management's own records do not move", async () => {
    const env = setup();
    const { fake, buildingId, run } = env;
    const before = JSON.stringify([fake.all("building"), fake.all("unit")]);
    const a = await run((tx) => openPmBuildingAttachment(tx, { companyId: C, buildingId, effectiveFrom: d("2026-01-01"), byUserId: "u1" }));
    expect(a).toMatchObject({ companyId: C, buildingId, attachedByUserId: "u1", detachedByUserId: null, effectiveTo: null });
    const closed = await run((tx) => closePmBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-04-01"), byUserId: "u2" }));
    expect(closed).toMatchObject({ id: a.id, detachedByUserId: "u2" });
    const b = await run((tx) => openPmBuildingAttachment(tx, { companyId: C, buildingId, effectiveFrom: d("2026-05-01") }));
    const periods = await listPmBuildingAttachmentPeriods(env.db, C, buildingId);
    expect(periods.map((p) => [p.id, p.effectiveFrom.toISOString().slice(0, 10), p.effectiveTo?.toISOString().slice(0, 10) ?? null])).toEqual([
      [a.id, "2026-01-01", "2026-04-01"],
      [b.id, "2026-05-01", null],
    ]);
    // The period row only: no rental unit row, no mandate, no staff assignment, no Unit Event.
    for (const model of ["rentalUnit", "managementMandate", "staffAssignment", "unitEvent"]) expect(fake.all(model), model).toEqual([]);
    expect(JSON.stringify([fake.all("building"), fake.all("unit")])).toBe(before);
  });

  it("refuses with the core codes: a second open period, an end with none, a Building of another Company", async () => {
    const { fake, buildingId, run } = setup();
    expect(await rejects(run((tx) => closePmBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-01-01") })))).toBe("NOT_ATTACHED");
    await run((tx) => openPmBuildingAttachment(tx, { companyId: C, buildingId, effectiveFrom: d("2026-01-01") }));
    expect(await rejects(run((tx) => openPmBuildingAttachment(tx, { companyId: C, buildingId, effectiveFrom: d("2026-02-01") })))).toBe("ALREADY_ATTACHED");
    expect(await rejects(run((tx) => openPmBuildingAttachment(tx, { companyId: "c000000000000000000000bb", buildingId, effectiveFrom: d("2026-01-01") })))).toBe("BuildingNotFoundError");
    expect(fake.all("pmBuildingAttachment")).toHaveLength(1);
  });
});
