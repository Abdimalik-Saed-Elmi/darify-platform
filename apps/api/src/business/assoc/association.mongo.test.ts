import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { openOwnership } from "@/business/core/ownership.service";
import { changeMembership, createAssociation, periodOwnersForAssociation, readAssociation } from "./association.service";

/**
 * Brief 8 B against a REAL local mongod (synthetic data only), through Prisma, so the refusals are
 * proved to roll back in a real MongoDB transaction, not only in the in-memory client.
 * Runs only when ASSOC_MONGO_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   ASSOC_MONGO_TEST_URL=mongodb://127.0.0.1:27141/assoc_b8b_test?replicaSet=rs0&directConnection=true npx vitest run src/business/assoc/association.mongo.test.ts
 * It drops its own database before each case and at the end. The database name must end in _test.
 */
const URL = process.env.ASSOC_MONGO_TEST_URL;
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\/[a-z0-9_]+_test\?/.test(URL);
/*
 * ITS OWN DATABASE, not the one named in the URL (23 November 2026). All three
 * ASSOC_MONGO_TEST_URL suites used to share the URL's database AND drop it in `beforeEach`, so two
 * of them landing in one shard - where vitest runs files in parallel - meant one wiped the other's
 * rows mid-test. The failures read like product bugs ("Building not found", "Unit(s) not found",
 * a transaction aborted) and were nothing of the kind: run sequentially the same code passed.
 * Proved both ways before this was changed. Pattern copied from the TIER2 suites, which have always
 * each used their own database.
 */
const DB = "b_assoc_association_test";
const dbUrl = () => {
  // `URL` is shadowed in this module by the env constant above, so the global is named explicitly.
  const u = new globalThis.URL(URL!);
  u.pathname = "/" + DB;
  return u.toString();
};

const C = "665f0000000000000000c001";
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe.skipIf(!local)("Association service on a real mongod", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  let units: string[];

  beforeAll(async () => {
    // The app client's own options (frozen-response omits), with a longer transaction window than
    // the app's 20 s so a loaded test machine does not expire the transaction.
    prisma = new PrismaClient({ ...sharedPrismaClientOptions, transactionOptions: { maxWait: 60_000, timeout: 120_000 }, datasourceUrl: dbUrl() });
    await prisma.$connect();
  }, 60_000);
  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);
  beforeEach(async () => {
    await prisma.$runCommandRaw({ dropDatabase: 1 });
    units = [];
    for (let i = 1; i <= 3; i++) {
      const u = await prisma.unit.create({ data: { companyId: C, unitNumber: `0${i}`, floorNumber: i }, select: { id: true } });
      units.push(u.id);
    }
  }, 60_000);

  const owner = (name: string) =>
    prisma.user.create({ data: { companyId: C, email: `${name.toLowerCase()}@example.test`, password: "x", name, role: "PROPERTY_OWNER" }, select: { id: true } }).then((u) => u.id);

  it("a 9999 schedule is refused and the transaction leaves no Association, role or quota behind", async () => {
    const quotas = units.map((unitId) => ({ unitId, basisPoints: 3333 }));
    await expect(prisma.$transaction((tx) => createAssociation(tx, { companyId: C, name: "Bad thirds", effectiveFrom: d("2026-01-01"), quotas }))).rejects.toThrow(/add up to 99.99%/);
    expect(await prisma.association.count()).toBe(0);
    expect(await prisma.assocUnit.count()).toBe(0);
    expect(await prisma.participationQuota.count()).toBe(0);
  });

  it("rows stored with NO effectiveTo field (never written, as a plain Prisma create leaves it) are still open", async () => {
    // The defect section I flagged: `where: { effectiveTo: null }` misses a field that was never written,
    // so the old schedule would never close and two schedules would sum to 20000. Strip the field from
    // every stored row, then change the schedule: it must close them and still sum to exactly 10000.
    const { id } = await prisma.$transaction((tx) =>
      createAssociation(tx, { companyId: C, name: "Unset", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 6000 }, { unitId: units[1], basisPoints: 4000 }] }),
    );
    for (const collection of ["assoc_units", "assoc_quotas"]) {
      await prisma.$runCommandRaw({ update: collection, updates: [{ q: {}, u: { $unset: { effectiveTo: "" } }, multi: true }] });
    }
    expect(await prisma.participationQuota.count({ where: { effectiveTo: null } })).toBe(0); // the trap, shown
    await prisma.$transaction((tx) => changeMembership(tx, { companyId: C, associationId: id, effectiveFrom: d("2026-04-01"), detach: [units[1]], quotas: [{ unitId: units[0], basisPoints: 10_000 }] }));
    const quotas = await prisma.participationQuota.findMany({ orderBy: [{ version: "asc" }, { unitId: "asc" }] });
    expect(quotas.map((q) => [q.version, q.basisPoints, q.effectiveTo?.toISOString().slice(0, 10) ?? null])).toEqual([
      [1, quotas[0].basisPoints, "2026-04-01"],
      [1, quotas[1].basisPoints, "2026-04-01"],
      [2, 10_000, null],
    ]);
    for (const day of ["2026-03-31", "2026-04-01"]) expect((await readAssociation(prisma, C, id, d(day))).quotaSum).toBe(10_000);
    const roles = await prisma.assocUnit.findMany({ orderBy: { unitId: "asc" } });
    expect(roles.find((r) => r.unitId === units[1])?.effectiveTo).toEqual(d("2026-04-01"));
  });

  it("thirds as 3334 + 3333 + 3333 are stored, re-quoted as a new version, and still sum to 10000 on every day", async () => {
    const { id } = await prisma.$transaction((tx) =>
      createAssociation(tx, { companyId: C, name: "Thirds", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 3334 }, { unitId: units[1], basisPoints: 3333 }, { unitId: units[2], basisPoints: 3333 }] }),
    );
    await prisma.$transaction((tx) => changeMembership(tx, { companyId: C, associationId: id, effectiveFrom: d("2026-06-01"), detach: [units[2]], quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 5000 }] }));
    // A refused change after that rolls back completely, too.
    await expect(prisma.$transaction((tx) => changeMembership(tx, { companyId: C, associationId: id, effectiveFrom: d("2026-07-01"), attach: [units[2]], quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 4999 }, { unitId: units[2], basisPoints: 2 }] }))).rejects.toThrow(/add up to 100.01%/);
    expect(await prisma.participationQuota.count()).toBe(5);
    expect(await prisma.assocUnit.count({ where: { effectiveTo: null } })).toBe(2);
    for (const day of ["2026-01-01", "2026-05-31", "2026-06-01", "2026-12-31"]) {
      expect((await readAssociation(prisma, C, id, d(day))).quotaSum).toBe(10_000);
    }
  });

  it("a mid-period sale through the core Ownership service: WHOLE_PERIOD vs PRO_RATA", async () => {
    const seller = await owner("Seller");
    const buyer = await owner("Buyer");
    await openOwnership(prisma, { unitId: units[0], companyId: C, ownerId: seller, startDate: d("2019-01-01") });
    const make = (name: string, periodApportionment: "WHOLE_PERIOD" | "PRO_RATA", unitId: string, from = "2026-01-01") =>
      prisma.$transaction((tx) => createAssociation(tx, { companyId: C, name, periodApportionment, effectiveFrom: d(from), quotas: [{ unitId, basisPoints: 10_000 }] }));
    const whole = await make("Whole", "WHOLE_PERIOD", units[0]);
    await openOwnership(prisma, { unitId: units[0], companyId: C, ownerId: buyer, startDate: d("2026-03-11") });
    const march = { start: d("2026-03-01"), end: d("2026-03-31") };
    const [w] = await periodOwnersForAssociation(prisma, C, whole.id, march);
    expect(w.result.owners.map((o) => [o.days, o.weight])).toEqual([[31, 310_000]]);

    // Move the Unit to a PRO_RATA association (a second Association, after detaching from the first).
    await prisma.$transaction((tx) => changeMembership(tx, { companyId: C, associationId: whole.id, effectiveFrom: d("2026-02-01"), attach: [units[1]], detach: [units[0]], quotas: [{ unitId: units[1], basisPoints: 10_000 }] }));
    await expect(make("Overlap", "PRO_RATA", units[0], "2026-01-15")).rejects.toThrow(/ATTACH_INSIDE_PAST_PERIOD/);
    const pro = await make("Pro", "PRO_RATA", units[0], "2026-02-01");
    const [p] = await periodOwnersForAssociation(prisma, C, pro.id, march);
    expect(p.result.owners.map((o) => o.days).sort((a, b) => a - b)).toEqual([10, 21]);
    expect(p.result.owners.reduce((s, o) => s + o.weight, 0)).toBe(p.result.denominator);
  });
});
