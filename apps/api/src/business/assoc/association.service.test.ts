import { beforeEach, describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { openOwnership } from "@/business/core/ownership.service";
import {
  amendAssociationDetails,
  changeMembership,
  createAssociation,
  listAssociations,
  periodOwnersForAssociation,
  readAssociation,
} from "./association.service";
import { quotaScheduleFailures, quotaSumOn } from "./quota-rules";

/**
 * Brief 8 B on the in-memory client (schema-aware FakePrisma). Owners come from the real core
 * Ownership service (`openOwnership`), the only writer of Ownership, so the Persons are the ones
 * step 5's `ensureOwnerPerson` creates. Nothing here writes Ownership or Person directly.
 */

const C = "aaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb";
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

let db: FakePrisma;
let property: string;
let units: string[];

function seedUnits(n: number, companyId = C, propertyId = property) {
  return Array.from({ length: n }, (_, i) => db.seed("unit", { companyId, propertyId, buildingId: "cccccccccccccccccccccccc", unitNumber: `${i + 1}`.padStart(2, "0"), floorNumber: Math.floor(i / 2) }).id as string);
}
function seedOwnerLogin(name: string, companyId = C) {
  return db.seed("user", { companyId, role: "PROPERTY_OWNER", name, email: `${name.toLowerCase()}@example.test`, phone: null, isDeleted: false }).id as string;
}
const tx = <T>(work: (t: FakePrisma["direct"]) => Promise<T>) => db.runner.$transaction(work);

beforeEach(() => {
  db = new FakePrisma({ schema: true });
  property = db.seed("property", { companyId: C, name: "Hodan Towers", isDeleted: false }).id as string;
  units = seedUnits(4);
});

describe("quotas sum to exactly 10000 (enforced in the service that writes them)", () => {
  it("one Unit holding 10000", async () => {
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Solo", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    const view = await readAssociation(db.direct, C, id, d("2026-01-01"));
    expect(view.quotaSum).toBe(10_000);
    expect(view.units.map((u) => [u.unitId, u.quotaBasisPoints])).toEqual([[units[0], 10_000]]);
  });

  it("many Units with uneven quotas", async () => {
    const quotas = [
      { unitId: units[0], basisPoints: 1234 },
      { unitId: units[1], basisPoints: 2345 },
      { unitId: units[2], basisPoints: 3456 },
      { unitId: units[3], basisPoints: 2965 },
    ];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Many", effectiveFrom: d("2026-01-01"), quotas }));
    expect((await readAssociation(db.direct, C, id, d("2026-06-01"))).quotaSum).toBe(10_000);
  });

  it("forty Units, as the brief's forty-owner case: 250 basis points each", async () => {
    const forty = seedUnits(40);
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Forty", effectiveFrom: d("2026-01-01"), quotas: forty.map((unitId) => ({ unitId, basisPoints: 250 })) }));
    const view = await readAssociation(db.direct, C, id, d("2026-01-01"));
    expect(view.units).toHaveLength(40);
    expect(view.quotaSum).toBe(10_000);
  });

  it("thirds: 3334 + 3333 + 3333 is accepted", async () => {
    const quotas = [
      { unitId: units[0], basisPoints: 3334 },
      { unitId: units[1], basisPoints: 3333 },
      { unitId: units[2], basisPoints: 3333 },
    ];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Thirds", effectiveFrom: d("2026-01-01"), quotas }));
    expect((await readAssociation(db.direct, C, id, d("2026-01-01"))).quotaSum).toBe(10_000);
  });

  it("thirds as 3333 x 3 (9999) is refused, and nothing is written", async () => {
    const quotas = units.slice(0, 3).map((unitId) => ({ unitId, basisPoints: 3333 }));
    await expect(tx((t) => createAssociation(t, { companyId: C, name: "Bad thirds", effectiveFrom: d("2026-01-01"), quotas }))).rejects.toThrow(/add up to 99.99%. They must add up to exactly 100%/);
    expect(db.all("association")).toEqual([]);
    expect(db.all("assocUnit")).toEqual([]);
    expect(db.all("participationQuota")).toEqual([]);
  });

  it("a 9999 schedule is refused; so is 10001, a zero quota, a fraction and a duplicate Unit", async () => {
    const at = d("2026-01-01");
    const make = (quotas: { unitId: string; basisPoints: number }[]) => tx((t) => createAssociation(t, { companyId: C, name: "X", effectiveFrom: at, quotas }));
    await expect(make([{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 4999 }])).rejects.toThrow(/add up to 99.99%/);
    await expect(make([{ unitId: units[0], basisPoints: 5001 }, { unitId: units[1], basisPoints: 5000 }])).rejects.toThrow(/add up to 100.01%/);
    await expect(make([{ unitId: units[0], basisPoints: 10_000 }, { unitId: units[1], basisPoints: 0 }])).rejects.toThrow(/more than 0% and no more than 100%/);
    await expect(make([{ unitId: units[0], basisPoints: 5000.5 }, { unitId: units[1], basisPoints: 4999.5 }])).rejects.toThrow(/at most two decimals/);
    await expect(make([{ unitId: units[0], basisPoints: 5000 }, { unitId: units[0], basisPoints: 5000 }])).rejects.toThrow(/has two quotas/);
    expect(db.all("participationQuota")).toEqual([]);
  });

  it("the pure rule names every failure", () => {
    expect(quotaScheduleFailures([{ unitId: "u1", basisPoints: 3333 }, { unitId: "u2", basisPoints: 3333 }, { unitId: "u3", basisPoints: 3333 }], ["u1", "u2", "u3"])).toEqual([
      "The quotas add up to 99.99%. They must add up to exactly 100%.",
    ]);
    expect(quotaScheduleFailures([{ unitId: "u1", basisPoints: 10_000 }], ["u1", "u2"])).toEqual(["Unit u2 is in the Association but has no quota."]);
    // Round 10 H4: percent, and a Unit named by its number when the caller can name it.
    const byNumber = (id: string) => ({ u1: "A-101", u2: "A-102" })[id] ?? id;
    expect(quotaScheduleFailures([{ unitId: "u1", basisPoints: 7000 }], ["u1"], byNumber)).toEqual(["The quotas add up to 70%. They must add up to exactly 100%."]);
    expect(quotaScheduleFailures([{ unitId: "u1", basisPoints: 0 }, { unitId: "u2", basisPoints: 10_000 }], ["u1", "u2"], byNumber)).toEqual([
      "Unit A-101's quota must be more than 0% and no more than 100%.",
    ]);
    expect(quotaScheduleFailures([{ unitId: "u1", basisPoints: 5000 }, { unitId: "u1", basisPoints: 5000 }], ["u1"], byNumber)).toEqual(["Unit A-101 has two quotas. Give it one."]);
    expect(quotaScheduleFailures([{ unitId: "u1", basisPoints: 3333.5 }, { unitId: "u2", basisPoints: 6666.5 }], ["u1", "u2"], byNumber)).toEqual([
      "Unit A-101's quota must be a percentage with at most two decimals.",
      "Unit A-102's quota must be a percentage with at most two decimals.",
    ]);
    expect(quotaScheduleFailures([], [])).toEqual(["An Association's quota schedule needs at least one Unit."]);
  });
});

describe("a quota change is a new effective-dated row, never an edit", () => {
  it("re-quoting writes schedule 2 from its day; schedule 1's rows keep their basis points and are closed that day", async () => {
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Requote", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 5000 }] }));
    const v1 = db.all("participationQuota").map((r) => ({ ...r }));
    const { version } = await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-07-01"), quotas: [{ unitId: units[0], basisPoints: 6000 }, { unitId: units[1], basisPoints: 4000 }] }));
    expect(version).toBe(2);
    const rows = db.all("participationQuota");
    expect(rows).toHaveLength(4);
    for (const old of v1) {
      const now = rows.find((r) => r.id === old.id)!;
      expect(now.basisPoints).toBe(old.basisPoints);
      expect(now.effectiveFrom).toEqual(old.effectiveFrom);
      expect(now.effectiveTo).toEqual(d("2026-07-01"));
    }
    const typed = rows as unknown as { basisPoints: number; effectiveFrom: Date; effectiveTo: Date | null }[];
    expect(quotaSumOn(typed, d("2026-06-30"))).toBe(10_000);
    expect(quotaSumOn(typed, d("2026-07-01"))).toBe(10_000);
    const before = await readAssociation(db.direct, C, id, d("2026-06-30"));
    const after = await readAssociation(db.direct, C, id, d("2026-07-01"));
    expect(before.units.map((u) => u.quotaBasisPoints)).toEqual([5000, 5000]);
    expect(after.units.map((u) => u.quotaBasisPoints)).toEqual([6000, 4000]);
    expect(after.history.quotaSchedules.map((s) => [s.version, s.sum])).toEqual([
      [1, 10_000],
      [2, 10_000],
    ]);
  });

  it("refuses a schedule starting before the one in force (changes only move forward)", async () => {
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Fwd", effectiveFrom: d("2026-03-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    await expect(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }))).rejects.toThrow(/only move forward/);
  });
});

describe("AssocUnit: the role table on core Unit", () => {
  it("attach and detach keep the Unit's identity and delete nothing; the whole history stays readable", async () => {
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Roles", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 5000 }] }));
    await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-04-01"), attach: [units[2]], quotas: [{ unitId: units[0], basisPoints: 4000 }, { unitId: units[1], basisPoints: 3000 }, { unitId: units[2], basisPoints: 3000 }] }));
    await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-08-01"), detach: [units[1]], quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[2], basisPoints: 5000 }] }));
    // Re-attach the detached Unit later: a NEW role row; the old one stays closed.
    await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-10-01"), attach: [units[1]], quotas: [{ unitId: units[0], basisPoints: 4000 }, { unitId: units[1], basisPoints: 2000 }, { unitId: units[2], basisPoints: 4000 }] }));

    const roles = db.all("assocUnit");
    expect(roles).toHaveLength(4);
    expect(roles.filter((r) => r.unitId === units[1]).map((r) => [r.effectiveFrom, r.effectiveTo])).toEqual([
      [d("2026-01-01"), d("2026-08-01")],
      [d("2026-10-01"), null],
    ]);
    // Unit records untouched.
    expect(db.all("unit").map((u) => u.id)).toEqual(expect.arrayContaining(units));
    // Every attach and detach wrote its Unit Event through core (section F's role rules).
    const roleEvents = db.all("unitEvent").filter((e) => e.sourceKind === "ASSOC_UNIT" && e.unitId === units[1]);
    expect(roleEvents.map((e) => [e.type, e.module, e.occurredOn])).toEqual([
      ["ROLE_ATTACHED", "assoc", d("2026-01-01")],
      ["ROLE_DETACHED", "assoc", d("2026-08-01")],
      ["ROLE_ATTACHED", "assoc", d("2026-10-01")],
    ]);
    const at = async (day: string) => (await readAssociation(db.direct, C, id, d(day))).units.map((u) => u.unitId).sort();
    expect(await at("2026-03-31")).toEqual([units[0], units[1]].sort());
    expect(await at("2026-05-01")).toEqual([units[0], units[1], units[2]].sort());
    expect(await at("2026-09-01")).toEqual([units[0], units[2]].sort());
    expect(await at("2026-10-01")).toEqual([units[0], units[1], units[2]].sort());
    for (const day of ["2026-01-01", "2026-04-01", "2026-08-01", "2026-10-01", "2026-12-31"]) {
      expect((await readAssociation(db.direct, C, id, d(day))).quotaSum).toBe(10_000);
    }
  });

  it("attaching a Unit without giving it a quota is refused (the schedule must cover the attached Units)", async () => {
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Gap", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    await expect(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), attach: [units[1]], quotas: [{ unitId: units[0], basisPoints: 10_000 }] }))).rejects.toThrow(/is in the Association but has no quota/);
    await expect(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), detach: [units[0]], quotas: [{ unitId: units[0], basisPoints: 10_000 }] }))).rejects.toThrow(/not in the Association on that date/);
    expect(db.all("assocUnit")).toHaveLength(1);
  });

  it("a Unit is in one Association at a time, must be the Company's, and must be on the Association's Property", async () => {
    await tx((t) => createAssociation(t, { companyId: C, name: "First", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    await expect(tx((t) => createAssociation(t, { companyId: C, name: "Second", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }))).rejects.toThrow(/already holds an active association unit role/);
    // Leaving the first does not let the Unit join a second back-dated into the first's period.
    const [first] = await listAssociations(db.direct, C, d("2026-01-01"));
    await tx((t) => changeMembership(t, { companyId: C, associationId: first.id, effectiveFrom: d("2026-05-01"), attach: [units[1]], detach: [units[0]], quotas: [{ unitId: units[1], basisPoints: 10_000 }] }));
    await expect(tx((t) => createAssociation(t, { companyId: C, name: "Backdated", effectiveFrom: d("2026-04-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }))).rejects.toThrow(/ATTACH_INSIDE_PAST_PERIOD/);
    await tx((t) => createAssociation(t, { companyId: C, name: "After", effectiveFrom: d("2026-05-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    const foreign = seedUnits(1, OTHER)[0];
    await expect(tx((t) => createAssociation(t, { companyId: C, name: "Foreign", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: foreign, basisPoints: 10_000 }] }))).rejects.toThrow(/not found in your company/);
    const otherProperty = db.seed("property", { companyId: C, name: "Bakara", isDeleted: false }).id as string;
    const offSite = seedUnits(1, C, otherProperty)[0];
    await expect(tx((t) => createAssociation(t, { companyId: C, name: "Site", propertyId: property, effectiveFrom: d("2026-01-01"), quotas: [{ unitId: offSite, basisPoints: 10_000 }] }))).rejects.toThrow(/not on the Association's Property/);
  });
});

describe("owners are core Persons through core Ownership (no owner table)", () => {
  it("read shows each Unit's current Owner as a Person, after a sale", async () => {
    const amina = seedOwnerLogin("Amina");
    const omar = seedOwnerLogin("Omar");
    await openOwnership(db.direct, { unitId: units[0], companyId: C, ownerId: amina, startDate: d("2020-01-01") });
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Owners", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    await openOwnership(db.direct, { unitId: units[0], companyId: C, ownerId: omar, startDate: d("2026-03-11") });
    const before = await readAssociation(db.direct, C, id, d("2026-03-10"));
    const after = await readAssociation(db.direct, C, id, d("2026-03-11"));
    expect(before.units[0].owners.map((o) => o.name)).toEqual(["Amina"]);
    expect(after.units[0].owners.map((o) => o.name)).toEqual(["Omar"]);
    // The Persons are core's, made by the core Ownership service; assoc wrote none.
    expect(db.all("person").map((p) => p.name).sort()).toEqual(["Amina", "Omar"]);
  });
});

describe("the hard part: a Unit whose ownership changes mid-period", () => {
  const MARCH = { start: d("2026-03-01"), end: d("2026-03-31") };

  async function building(mode: "WHOLE_PERIOD" | "PRO_RATA") {
    const seller = seedOwnerLogin("Seller");
    const buyer = seedOwnerLogin("Buyer");
    const other = seedOwnerLogin("Other");
    await openOwnership(db.direct, { unitId: units[0], companyId: C, ownerId: seller, startDate: d("2019-01-01") });
    await openOwnership(db.direct, { unitId: units[1], companyId: C, ownerId: other, startDate: d("2019-01-01") });
    const { id } = await tx((t) =>
      createAssociation(t, { companyId: C, name: `Sale ${mode}`, periodApportionment: mode, effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 6000 }, { unitId: units[1], basisPoints: 4000 }] }),
    );
    // The sale: the core service closes the seller's Ownership on the buyer's start day.
    await openOwnership(db.direct, { unitId: units[0], companyId: C, ownerId: buyer, startDate: d("2026-03-11") });
    const personOf = (name: string) => db.all("person").find((p) => p.name === name)!.id as string;
    return { id, seller: personOf("Seller"), buyer: personOf("Buyer"), other: personOf("Other") };
  }

  it("the quota belongs to the Unit, so it still sums to 10000 through the sale", async () => {
    const { id } = await building("PRO_RATA");
    for (const day of ["2026-03-01", "2026-03-10", "2026-03-11", "2026-03-31"]) expect((await readAssociation(db.direct, C, id, d(day))).quotaSum).toBe(10_000);
  });

  it("WHOLE_PERIOD: the seller, holding the Unit on 1 March, owes all of the Unit's March share", async () => {
    const { id, seller, other } = await building("WHOLE_PERIOD");
    const out = await periodOwnersForAssociation(db.direct, C, id, MARCH);
    expect(out.map((u) => [u.unitId, u.quotaBasisPoints, u.result.owners.map((o) => [o.personId, o.weight]), u.result.issues.length])).toEqual([
      [units[0], 6000, [[seller, 310_000]], 0],
      [units[1], 4000, [[other, 310_000]], 0],
    ]);
  });

  it("PRO_RATA: the seller owes 10/31 and the buyer 21/31 of the Unit's share, exactly", async () => {
    const { id, seller, buyer } = await building("PRO_RATA");
    const [sold] = await periodOwnersForAssociation(db.direct, C, id, MARCH);
    const byPerson = new Map(sold.result.owners.map((o) => [o.personId, o]));
    expect(byPerson.get(seller)).toMatchObject({ weight: 100_000, days: 10 });
    expect(byPerson.get(buyer)).toMatchObject({ weight: 210_000, days: 21 });
    expect(sold.result.denominator).toBe(310_000);
    expect(sold.result.unassignedWeight).toBe(0);
  });

  it("changing the setting on the Association changes the answer, with no migration (ADR-046)", async () => {
    const { id, seller } = await building("WHOLE_PERIOD");
    await tx((t) => amendAssociationDetails(t, C, id, { periodApportionment: "PRO_RATA" }));
    const [sold] = await periodOwnersForAssociation(db.direct, C, id, MARCH);
    expect(sold.result.mode).toBe("PRO_RATA");
    expect(sold.result.owners.find((o) => o.personId === seller)?.days).toBe(10);
  });
});

describe("list and amend", () => {
  it("lists the Company's Associations with unit count and quota sum, and amends details without touching quotas", async () => {
    await tx((t) => createAssociation(t, { companyId: C, name: "Beta", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Alpha", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[1], basisPoints: 7000 }, { unitId: units[2], basisPoints: 3000 }] }));
    // Brief 16 P3-B: the money account is checked when it is given, so it has to be an account of this Company (it was not, before).
    db.seed("account", { id: "dddddddddddddddddddddddd", companyId: C, name: "Alpha Court bank", balance: 0, isDeleted: false, isActive: true });
    await tx((t) => amendAssociationDetails(t, C, id, { name: "Alpha Court", moneyAccountId: "dddddddddddddddddddddddd" }));
    const list = await listAssociations(db.direct, C, d("2026-02-01"));
    expect(list.map((a) => [a.name, a.unitCount, a.quotaSum, a.periodApportionment])).toEqual([
      ["Alpha Court", 2, 10_000, "WHOLE_PERIOD"],
      ["Beta", 1, 10_000, "WHOLE_PERIOD"],
    ]);
    expect(list[0].moneyAccountId).toBe("dddddddddddddddddddddddd");
    expect(await listAssociations(db.direct, OTHER, d("2026-02-01"))).toEqual([]);
    await expect(readAssociation(db.direct, OTHER, id, d("2026-02-01"))).rejects.toThrow(/not found/);
  });
});

// ----- brief 16 P3-B -----
/**
 * Brief 16 defect 4. The Association's Cash & Bank Account (`moneyAccountId`) was stored unchecked, and
 * the books rule ran only at the first levy posting. Now it is checked, and the account taken into the
 * Association's Book, in the transaction that gives it; a refusal is a 400 (ValidationError) with the
 * rule's own words, and nothing is saved.
 */
describe("brief 16 P3-B: giving an Association its Cash & Bank Account", () => {
  const BANK = "dddddddddddddddddddddd01";
  const USED = "dddddddddddddddddddddd02";
  const ELSEWHERE = "dddddddddddddddddddddd03";
  const account = (id: string) => db.all("account").find((a) => a.id === id)!;
  const stored = (id: string) => db.all("association").find((a) => a.id === id)!.moneyAccountId ?? null;
  const newAssociation = async (name: string, unit: number) =>
    (await tx((t) => createAssociation(t, { companyId: C, name, effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[unit], basisPoints: 10_000 }] }))).id;

  beforeEach(() => {
    // Made on the Cash & Bank screen with Opening Balance 0: the account row and its one line of 0.
    db.seed("account", { id: BANK, companyId: C, name: "Owners bank", balance: 0, openingBalance: 0, openingDate: d("2026-01-01"), isDeleted: false, isActive: true });
    db.seed("accountTransaction", { companyId: C, accountId: BANK, amount: 0, type: "CREDIT", balanceAfter: 0, description: "Opening Balance", referenceType: "OPENING_BALANCE", referenceId: BANK });
    // The Company's own bank, with rent in it.
    db.seed("account", { id: USED, companyId: C, name: "Company bank", balance: 750, isDeleted: false, isActive: true });
    db.seed("accountTransaction", { companyId: C, accountId: USED, amount: 750, type: "CREDIT", balanceAfter: 750, referenceType: "PAYMENT", referenceId: "eeeeeeeeeeeeeeeeeeeeeeee" });
    // Another Company's empty account.
    db.seed("account", { id: ELSEWHERE, companyId: OTHER, name: "Not ours", balance: 0, isDeleted: false, isActive: true });
  });

  it("an empty account is taken into the Association's Book in the same transaction", async () => {
    const id = await newAssociation("Alpha", 0);
    await tx((t) => amendAssociationDetails(t, C, id, { moneyAccountId: BANK }));
    expect(stored(id)).toBe(BANK);
    expect(account(BANK).bookRef).toBe(`assoc:${id}`);
    expect(db.all("ledgerAccount").filter((l) => l.cashAndBankAccountId === BANK)).toMatchObject([{ companyId: C, bookRef: `assoc:${id}` }]);
    // Giving the same account again is not an error and changes nothing.
    await tx((t) => amendAssociationDetails(t, C, id, { moneyAccountId: BANK }));
    expect(db.all("ledgerAccount").filter((l) => l.cashAndBankAccountId === BANK)).toHaveLength(1);
  });

  it("an account that holds Company money is refused with the rule's words (400), and nothing is saved", async () => {
    const id = await newAssociation("Alpha", 0);
    const refused = tx((t) => amendAssociationDetails(t, C, id, { name: "Renamed", moneyAccountId: USED }));
    await expect(refused).rejects.toMatchObject({
      statusCode: 400,
      message: "This Cash & Bank Account already holds Company money; an association banks into an account of its own",
    });
    expect(stored(id)).toBeNull();
    expect(db.all("association").find((a) => a.id === id)!.name).toBe("Alpha"); // the whole change is rolled back
    expect(account(USED).bookRef ?? null).toBeNull();
    expect(db.all("ledgerAccount").filter((l) => l.cashAndBankAccountId === USED)).toHaveLength(0);
  });

  it("an unknown account, and another Company's account, are refused (400): the id is no longer stored unchecked", async () => {
    const id = await newAssociation("Alpha", 0);
    for (const moneyAccountId of ["ffffffffffffffffffffffff", ELSEWHERE]) {
      await expect(tx((t) => amendAssociationDetails(t, C, id, { moneyAccountId }))).rejects.toMatchObject({
        statusCode: 400,
        message: "The association's Cash & Bank Account was not found",
      });
    }
    expect(stored(id)).toBeNull();
    expect(account(ELSEWHERE).bookRef ?? null).toBeNull();
  });

  it("an account another Association has taken is refused, and stays with the first", async () => {
    const first = await newAssociation("Alpha", 0);
    const second = await newAssociation("Beta", 1);
    await tx((t) => amendAssociationDetails(t, C, first, { moneyAccountId: BANK }));
    await expect(tx((t) => amendAssociationDetails(t, C, second, { moneyAccountId: BANK }))).rejects.toMatchObject({
      statusCode: 400,
      message: "This Cash & Bank Account already belongs to another association's Book",
    });
    expect(stored(second)).toBeNull();
    expect(account(BANK).bookRef).toBe(`assoc:${first}`);
  });

  it("clearing the field is still allowed, and the account stays the Association's (it never goes back to the Company)", async () => {
    const id = await newAssociation("Alpha", 0);
    await tx((t) => amendAssociationDetails(t, C, id, { moneyAccountId: BANK }));
    await tx((t) => amendAssociationDetails(t, C, id, { moneyAccountId: null }));
    expect(stored(id)).toBeNull();
    expect(account(BANK).bookRef).toBe(`assoc:${id}`);
  });

  it("an amendment that does not name the account touches no account and makes no Ledger Account", async () => {
    const id = await newAssociation("Alpha", 0);
    await tx((t) => amendAssociationDetails(t, C, id, { name: "Alpha Court" }));
    expect(db.all("ledgerAccount")).toHaveLength(0);
    expect(account(BANK).bookRef ?? null).toBeNull();
  });

  it("createAssociation with a money account applies the same rule: taken when empty, refused whole when not", async () => {
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Gamma", moneyAccountId: BANK, effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[2], basisPoints: 10_000 }] }));
    expect(account(BANK).bookRef).toBe(`assoc:${id}`);
    await expect(
      tx((t) => createAssociation(t, { companyId: C, name: "Delta", moneyAccountId: USED, effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[3], basisPoints: 10_000 }] })),
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/already holds Company money/) });
    expect(db.all("association").map((a) => a.name)).toEqual(["Gamma"]);
    expect(account(USED).bookRef ?? null).toBeNull();
  });
});
// ----- end brief 16 P3-B -----
