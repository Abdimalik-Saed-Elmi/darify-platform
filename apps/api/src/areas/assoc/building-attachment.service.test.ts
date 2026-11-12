import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { closeAssocBuildingAttachment, listAssocBuildingAttachmentPeriods, openAssocBuildingAttachment } from "./building-attachment.service";

const C = "c0000000000000000000000a";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function setup() {
  const fake = new FakePrisma({ schema: true });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  fake.seed("unit", { companyId: C, buildingId: building.id, unitNumber: "101", floorNumber: 1, isDeleted: false });
  const first = fake.seed("association", { companyId: C, name: "Hodan Tower Owners", isDeleted: false });
  const second = fake.seed("association", { companyId: C, name: "Hodan Tower Residents", isDeleted: false });
  return {
    fake,
    get db() {
      return fake.direct;
    },
    buildingId: building.id as string,
    firstId: first.id as string,
    secondId: second.id as string,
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

describe("assoc building attachment: the period row (Brief 16 item 4)", () => {
  it("opens, closes and opens again under another Association: every period is kept with its facts, and nothing else is written", async () => {
    const env = setup();
    const { fake, buildingId, firstId, secondId, run } = env;
    const before = JSON.stringify([fake.all("building"), fake.all("unit"), fake.all("association")]);
    const a = await run((tx) =>
      openAssocBuildingAttachment(tx, { companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), foundedOn: d("2019-06-15"), votingRule: "BY_QUOTA", quorumBasisPoints: 5000, byUserId: "u1" }),
    );
    expect(a).toMatchObject({ companyId: C, buildingId, associationId: firstId, foundedOn: d("2019-06-15"), bylawsDatedOn: null, bylawsDocumentId: null, votingRule: "BY_QUOTA", quorumBasisPoints: 5000, attachedById: "u1", detachedById: null, effectiveTo: null });
    const closed = await run((tx) => closeAssocBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-04-01"), byUserId: "u2" }));
    expect(closed).toMatchObject({ id: a.id, detachedById: "u2", votingRule: "BY_QUOTA" });
    const b = await run((tx) => openAssocBuildingAttachment(tx, { companyId: C, buildingId, associationId: secondId, effectiveFrom: d("2026-04-01"), votingRule: "ONE_PER_UNIT" }));
    const periods = await listAssocBuildingAttachmentPeriods(env.db, C, buildingId);
    expect(periods.map((p) => [p.id, p.associationId, p.effectiveFrom.toISOString().slice(0, 10), p.effectiveTo?.toISOString().slice(0, 10) ?? null])).toEqual([
      [a.id, firstId, "2026-01-01", "2026-04-01"],
      [b.id, secondId, "2026-04-01", null],
    ]);
    // The period row only: no membership, no quota, no child row, no Unit Event.
    for (const model of ["assocUnit", "participationQuota", "assocSharedPart", "assocCommitteeMember", "unitEvent"]) expect(fake.all(model), model).toEqual([]);
    expect(JSON.stringify([fake.all("building"), fake.all("unit"), fake.all("association")])).toBe(before);
  });

  it("one Association at a time per Building: a second Association is refused while the first is attached", async () => {
    const { fake, buildingId, firstId, secondId, run } = setup();
    expect(await rejects(run((tx) => closeAssocBuildingAttachment(tx, { companyId: C, buildingId, effectiveTo: d("2026-01-01") })))).toBe("NOT_ATTACHED");
    await run((tx) => openAssocBuildingAttachment(tx, { companyId: C, buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" }));
    expect(await rejects(run((tx) => openAssocBuildingAttachment(tx, { companyId: C, buildingId, associationId: secondId, effectiveFrom: d("2026-02-01"), votingRule: "BY_QUOTA" })))).toBe("ALREADY_ATTACHED");
    expect(await rejects(run((tx) => openAssocBuildingAttachment(tx, { companyId: "c000000000000000000000bb", buildingId, associationId: firstId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA" })))).toBe("BuildingNotFoundError");
    expect(fake.all("assocBuildingAttachment")).toHaveLength(1);
  });
});
