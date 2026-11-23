import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { BSON, MongoClient, type Db as MongoDb } from "mongodb";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { ensureOwnerPerson } from "@/areas/core/person.service";
import { linkTenantToOwnerPerson, syncTenantPerson } from "@/areas/pm/person-links";
import { reconcilePersonCounts } from "@/areas/pm/person-backfill-rules";
import { deriveOccupancy } from "@/utils/occupancy";
import { gatherReconcileFacts } from "../../scripts/phase0-step5-person-up";
import { ensureOwnerTenantProfile } from "./owner-tenant-profile.service";
import { runCreateLeaseTransaction, type LeaseCreateInput } from "./lease.service";

/**
 * THE OWNER LIVING IN HIS OWN UNIT, RECORDED - the case one occupancy path exists to serve (the
 * owner, 23 November 2026, 17:00 section 1), against a real local mongod. Synthetic data only.
 *
 * Why this is a mongod test and not a unit test: the Owner-to-Person link is written with
 * `$runCommandRaw` (so the link does not bump `Tenant.updatedAt`), and the invariant worth proving is
 * that ONE Person ends up holding both roles. A fake client can be made to agree with whatever the
 * code does; the shared Person either exists in the database or it does not.
 *
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27144/?replicaSet=rs0&directConnection=true npx vitest run src/services/owner-tenant-profile
 */
const MONGO_URL = process.env.TIER2_INDEX_TEST_URL;
/*
 * ITS OWN DATABASE, derived from this file. Three assoc suites shared one database and each dropped
 * it in `beforeEach`; two landed in the same shard, vitest ran them in parallel, and the failures
 * read like product bugs. A verdict must not depend on which files happen to share a shard.
 *
 * And the name is MONGO_URL, not URL: `const URL = process.env...` SHADOWS the global URL
 * constructor in a module, which cost time in three assoc suites this week.
 */
const DB = "b24_owner_tenant_profile_test";
const local = !!MONGO_URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(MONGO_URL);

// `runCreateLeaseTransaction` reads the app client; here it is this file's own.
const app = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, prop) => {
        const v = app.db[prop];
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(app.db) : v;
      },
    },
  ),
}));

type Tx = Prisma.TransactionClient;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe.skipIf(!local)("the owner's own tenant profile, on a real mongod", () => {
  let mc: MongoClient;
  let raw: MongoDb;
  let db: PrismaClient;
  vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });
  const COLLECTIONS = [
    "Company", "User", "Building", "Unit", "Ownership", "Tenant", "Lease", "LeaseTenant",
    "RentSchedule", "Invoice", "FinancialPayment", "UnitFeeSettings", "OwnerLedgerTransaction",
    "AuditLog", "core_persons", "core_unit_events", "pm_rental_units", "pm_mandates",
  ];

  beforeAll(async () => {
    mc = new MongoClient(MONGO_URL!);
    await mc.connect();
    raw = mc.db(DB);
    await raw.dropDatabase();
    for (const c of COLLECTIONS) await raw.createCollection(c);
    // The partial unique index scripts/phase0-step5-person-up.ts builds: a login has at most one Person.
    await raw.collection("core_persons").createIndex(
      { userId: 1 },
      { name: "core_persons_userId_unique", unique: true, partialFilterExpression: { userId: { $type: "objectId" } } },
    );
    db = new PrismaClient({
      ...sharedPrismaClientOptions,
      datasourceUrl: MONGO_URL!.replace(/\/(\?|$)/, `/${DB}$1`),
    });
    app.db = db as unknown as Record<string | symbol, unknown>;
  });
  afterAll(async () => {
    await db?.$disconnect();
    await raw?.dropDatabase();
    await mc?.close();
  });
  beforeEach(async () => {
    for (const c of COLLECTIONS) await raw.collection(c).deleteMany({});
  });

  async function company(name = "Hamar Homes") {
    const c = await db.company.create({
      data: {
        name,
        phone: "000",
        email: `co-${new BSON.ObjectId().toHexString()}@example.test`,
        country: "SO",
        city: "Mogadishu",
        currency: "USD",
        timezone: "Africa/Mogadishu",
      } as Prisma.CompanyUncheckedCreateInput,
      select: { id: true },
    });
    /*
     * AND ITS SELF PERSON, because a bare Company row is not a state the system can be in. Step 5
     * gives every Company exactly one organisation Person and holds that as an invariant - the
     * reconcile at the end of this file asserts it globally. Seeding the Company alone made the
     * reconcile report "Companies without exactly one self Person: 1 != 0", which read as a fault in
     * the owner-profile work and was the FIXTURE: it built a company the real path cannot produce.
     */
    await db.person.create({
      data: {
        kind: "ORGANISATION",
        origin: "BACKFILL_COMPANY",
        isCompanySelf: true,
        name,
        companyId: c.id,
      } as Prisma.PersonUncheckedCreateInput,
      select: { id: true },
    });
    return c.id;
  }
  async function owner(companyId: string, name: string, email?: string) {
    return db.user.create({
      data: {
        email: email ?? `${name.toLowerCase()}-${new BSON.ObjectId().toHexString()}@example.test`,
        password: "x",
        name,
        role: "PROPERTY_OWNER",
        phone: "0611",
        companyId,
      },
      select: { id: true, email: true, name: true },
    });
  }
  async function unit(companyId: string, unitNumber = "A-1") {
    const u = await db.unit.create({
      data: { unitNumber, floorNumber: 1, unitType: "APARTMENT", companyId } as Prisma.UnitUncheckedCreateInput,
      select: { id: true },
    });
    return u.id;
  }
  const ensure = (ownerId: string, companyId: string) =>
    db.$transaction((tx) => ensureOwnerTenantProfile(ownerId, companyId, tx), { maxWait: 10_000, timeout: 30_000 });

  // ------------------------------------------------------------------ the link
  it("ONE PERSON HOLDS BOTH ROLES: the profile it creates shares the owner's Person", async () => {
    const C = await company();
    const o = await owner(C, "Cabdi");
    const ownerPersonId = (await ensureOwnerPerson(db as unknown as Tx, o.id))!;

    const profile = await ensure(o.id, C);

    expect(profile.created).toBe(true);
    expect(profile.personId).toBe(ownerPersonId);
    const t = await db.tenant.findUniqueOrThrow({
      where: { id: profile.tenantId },
      select: { personId: true, companyId: true, displayName: true, contactEmail: true, isActive: true, userId: true },
    });
    expect(t.personId).toBe(ownerPersonId);
    expect(t.companyId).toBe(C);
    expect(t.displayName).toBe("Cabdi");
    expect(t.contactEmail).toBe(o.email);
    expect(t.isActive).toBe(true);
    // No login on the profile: PROPERTY_OWNER is never linked as a tenant user (ADR-024).
    expect(t.userId).toBeNull();
    // And exactly ONE Person for this owner, not two.
    expect(await db.person.count({ where: { userId: o.id } })).toBe(1);
  });

  it("IDEMPOTENT: asking twice returns the first profile and creates nothing", async () => {
    const C = await company();
    const o = await owner(C, "Cabdi");

    const first = await ensure(o.id, C);
    const second = await ensure(o.id, C);

    expect(second.tenantId).toBe(first.tenantId);
    expect(second.created).toBe(false);
    expect(second.personId).toBe(first.personId);
    expect(await db.tenant.count({ where: { companyId: C } })).toBe(1);
  });

  /*
   * THE CORRECTION OVER THE FLOW THIS REPLACES, and the reason the file exists at all.
   * `ensureTenantProfileForOwner` matched an existing profile by `contactEmail === owner.email` and
   * returned whatever it found. A different human on the same address therefore became the owner's
   * tenant, and the ADR-024 link step - seeing a row it had not created - gave that row its own
   * Person and said nothing. The lease then named a stranger.
   */
  it("A PROFILE THAT MERELY SHARES THE OWNER'S EMAIL IS NOT THE OWNER", async () => {
    const C = await company();
    const shared = `shared-${new BSON.ObjectId().toHexString()}@example.test`;
    const o = await owner(C, "Cabdi", shared);
    const ownerPersonId = (await ensureOwnerPerson(db as unknown as Tx, o.id))!;

    // A real, separate tenant who happens to use the same address, with an identity of her own.
    const stranger = await db.tenant.create({
      data: { companyId: C, displayName: "Asha", contactEmail: shared, isActive: true },
      select: { id: true },
    });
    const strangerPersonId = await syncTenantPerson(db as unknown as Tx, stranger.id);
    expect(strangerPersonId).not.toBe(ownerPersonId);

    const profile = await ensure(o.id, C);

    expect(profile.tenantId).not.toBe(stranger.id);
    expect(profile.personId).toBe(ownerPersonId);
    expect(profile.created).toBe(true);
    // Asha keeps her own identity, untouched.
    expect(
      (await db.tenant.findUniqueOrThrow({ where: { id: stranger.id }, select: { personId: true } })).personId,
    ).toBe(strangerPersonId);
  });

  it("refuses a login that is not a live property owner of THIS company", async () => {
    const C = await company();
    const other = await company("Other Homes");
    const o = await owner(C, "Cabdi");
    const staff = await db.user.create({
      data: {
        email: `staff-${new BSON.ObjectId().toHexString()}@example.test`,
        password: "x",
        name: "Ahmed",
        role: "ADMIN",
        companyId: C,
      },
      select: { id: true },
    });

    await expect(ensure(o.id, other)).rejects.toThrow("Owner not found");
    await expect(ensure(staff.id, C)).rejects.toThrow("Owner not found");
    await db.user.update({ where: { id: o.id }, data: { isDeleted: true } });
    await expect(ensure(o.id, C)).rejects.toThrow("Owner not found");
    expect(await db.tenant.count({ where: { companyId: C } })).toBe(0);
  });

  it("ADR-003, no merging: the link refuses a profile that already belongs to a different Person", async () => {
    const C = await company();
    const o = await owner(C, "Cabdi");
    const asha = await db.tenant.create({
      data: {
        companyId: C,
        displayName: "Asha",
        contactEmail: `asha-${new BSON.ObjectId().toHexString()}@example.test`,
        isActive: true,
      },
      select: { id: true },
    });
    const ashaPersonId = await syncTenantPerson(db as unknown as Tx, asha.id);

    await expect(linkTenantToOwnerPerson(db as unknown as Tx, asha.id, o.id, C)).rejects.toThrow(
      "already belongs to a different Person",
    );
    expect(
      (await db.tenant.findUniqueOrThrow({ where: { id: asha.id }, select: { personId: true } })).personId,
    ).toBe(ashaPersonId);
  });

  // ------------------------------------------------------------------ the case the ruling serves
  it("THE OWNER'S LEASE IS AN ORDINARY LEASE: named in tenants, rent zero, the unit reads OCCUPIED", async () => {
    const C = await company();
    const o = await owner(C, "Cabdi");
    const U = await unit(C);

    const profile = await ensure(o.id, C);
    const data = {
      startDate: day("2026-01-01"),
      endDate: day("2026-12-31"),
      // "A lease at market rent, a lease at a reduced rent, a lease at zero - all three are the same
      // record with a different number on it." Zero is a figure, and it is accepted.
      rentAmount: 0,
      status: "ACTIVE",
      ownerId: o.id,
      tenants: [{ tenantId: profile.tenantId }],
    } as unknown as LeaseCreateInput;

    const lease = await runCreateLeaseTransaction({ companyId: C, unitId: U, data });

    expect(lease.rentAmount).toBe(0);
    expect(lease.tenants.map((t) => t.tenantId)).toEqual([profile.tenantId]);
    // One occupancy path: a running lease is occupied, whoever the tenant is.
    expect(deriveOccupancy(lease)).toBe("OCCUPIED");
    const u = await db.unit.findUniqueOrThrow({ where: { id: U }, select: { status: true } });
    expect(u.status).toBe("OCCUPIED");
    // And he is the owner of it as well, through the Ownership the create opened.
    const ownership = await db.ownership.findFirstOrThrow({
      where: { unitId: U, isDeleted: false, isActive: true },
      select: { ownerId: true, occupancyType: true },
    });
    expect(ownership.ownerId).toBe(o.id);
    // OWNER_OCCUPIED is retired: the derived cache says RENTAL for every occupied unit now.
    expect(ownership.occupancyType).toBe("RENTAL");
  });

  // ------------------------------------------------------------------ the counts still reconcile
  it("the step 5 reconcile still reconciles with an owner holding both roles", async () => {
    const C = await company();
    const o = await owner(C, "Cabdi");
    const asha = await db.tenant.create({
      data: {
        companyId: C,
        displayName: "Asha",
        contactEmail: `asha-${new BSON.ObjectId().toHexString()}@example.test`,
        isActive: true,
      },
      select: { id: true },
    });
    await syncTenantPerson(db as unknown as Tx, asha.id);
    await ensure(o.id, C);

    /*
     * The reconcile derives "owner-linked" from the DATA (`tenant.personId` is an owner's Person),
     * never from the notes label or from which flow wrote the row - so a profile this service makes
     * is counted exactly as the old flow's rows were. That is what this case pins: the equality
     * "tenant Persons = Tenants - owner-linked Tenants" still holds when one Tenant IS an owner.
     */
    const facts = await gatherReconcileFacts(db as unknown as Tx);
    expect(facts.tenantsLinkedToOwner).toBe(1);
    expect(facts.tenantsWithoutPerson).toBe(0);
    expect(reconcilePersonCounts(facts)).toEqual([]);
  });
});
