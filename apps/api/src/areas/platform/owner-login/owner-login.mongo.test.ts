import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { BSON, MongoClient, type Db as MongoDb } from "mongodb";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { openOwnership } from "@/areas/core/ownership.service";
import { ensureOwnerPerson } from "@/areas/core/person.service";
import { handOverUnit, type HandoverInput } from "@/areas/core/unit-handover";
import { attachInventoryItem } from "@/areas/sales/inventory-item.service";
import { UNIT_HANDOVER_PORTS } from "@/routes/admin/unit/UnitHandover.Routes";
import { PersonDirectoryRuleError, recordPerson, searchPersons, readPerson } from "@/areas/core/person-directory.service";
import type { Request, Response } from "express";
import { deleteOwner } from "@/controller/admin/owner/OwnerController";
import { deleteTenant } from "@/controller/admin/tenant/TenantController";
import { giveOwnerLogin, OwnerLoginRuleError } from "./owner-login.service";

// The handover's pm listener and the books ports read the app client; here it is this file's own.
const app = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, {
    get: (_t, prop) => {
      const v = app.db[prop];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(app.db) : v;
    },
  }),
}));

/**
 * Brief 15 B (round 10 R10-B slice 1): the handover dead end, cleared, against a REAL local mongod
 * (synthetic data only). A buyer recorded as a Person with no login is refused at the handover with
 * BUYER_HAS_NO_OWNER_LOGIN; the Company admin gives that SAME Person an owner login; the handover
 * then completes and the Unit is owned by that Person through the new login.
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27252/?replicaSet=rs0&directConnection=true npx vitest run src/areas/platform/owner-login
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b15_person_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const NOW = day("2025-07-15");
type Tx = Prisma.TransactionClient;
const pause = () => new Promise((r) => setTimeout(r, 5));

// ---------------------------------------------------------------- the rules that need no database
describe("person directory and owner login: the caller and the least a Person needs (no database)", () => {
  const never = new Proxy({}, { get: () => { throw new Error("the database must not be reached"); } }) as unknown as Tx;
  const C = "0000000000000000000000c1";
  const admin = { userId: "0000000000000000000000a1", role: "ADMIN", companyId: C };

  it("refuses anyone but the Company's administrator, before reading anything", async () => {
    for (const actor of [{ ...admin, role: "MANAGER" }, { ...admin, role: "GLOBAL_ADMIN" }, { ...admin, companyId: "0000000000000000000000c2" }, { ...admin, companyId: null }]) {
      await expect(searchPersons(never, { companyId: C, actor })).rejects.toMatchObject({ code: "NOT_COMPANY_ADMIN", statusCode: 403 });
      await expect(recordPerson(never, { companyId: C, actor, identity: { name: "X", phone: "1" } })).rejects.toMatchObject({ code: "NOT_COMPANY_ADMIN" });
      await expect(giveOwnerLogin(never, { companyId: C, actor, personId: "0000000000000000000000p1", email: "x@example.test", passwordHash: "h" })).rejects.toMatchObject({ code: "NOT_COMPANY_ADMIN", statusCode: 403 });
    }
  });

  it("R10-B11 (a): a name, and at least one of phone or email", async () => {
    await expect(recordPerson(never, { companyId: C, actor: admin, identity: { name: "  ", phone: "1" } })).rejects.toMatchObject({ code: "PERSON_NEEDS_NAME" });
    await expect(recordPerson(never, { companyId: C, actor: admin, identity: { name: "Sucaad", phone: " ", email: "" } })).rejects.toMatchObject({ code: "PERSON_NEEDS_CONTACT" });
    await expect(recordPerson(never, { companyId: C, actor: admin, identity: { name: "Sucaad" } })).rejects.toBeInstanceOf(PersonDirectoryRuleError);
  });
});

describe.skipIf(!local)("brief 15 B on a real mongod: give the buyer an owner login, then hand over", () => {
  let mc: MongoClient;
  let raw: MongoDb;
  let db: PrismaClient;
  vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });
  const COLLECTIONS = [
    "Company", "User", "Unit", "Ownership", "Tenant", "Lease", "LeaseTenant", "Invoice", "OwnerLedgerTransaction", "UnitFeeSettings",
    "OwnerInvoice", "RentSchedule", "FinancialPayment", "core_persons", "core_unit_events", "pm_rental_units",
    "sales_inventory_items", "sales_deals", "assoc_associations", "assoc_units", "assoc_quotas", "AuditLog",
  ];

  beforeAll(async () => {
    mc = new MongoClient(URL!);
    await mc.connect();
    raw = mc.db(DB);
    await raw.dropDatabase();
    for (const c of COLLECTIONS) await raw.createCollection(c);
    // The partial unique index the step 5 script builds (scripts/phase0-step5-person-up.ts): a login has at most one Person.
    await raw.collection("core_persons").createIndex({ userId: 1 }, { name: "core_persons_userId_unique", unique: true, partialFilterExpression: { userId: { $type: "objectId" } } });
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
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
      data: { name, businessType: "PROPERTY_MANAGEMENT", phone: "000", email: `co-${new BSON.ObjectId().toHexString()}@example.test`, country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" } as Prisma.CompanyUncheckedCreateInput,
      select: { id: true },
    });
    const admin = await db.user.create({ data: { email: `admin-${c.id}@example.test`, password: "x", name: "Ahmed", role: "ADMIN", companyId: c.id }, select: { id: true } });
    return { C: c.id, admin: { userId: admin.id, role: "ADMIN", companyId: c.id } };
  }
  async function ownerLogin(companyId: string, name: string) {
    const u = await db.user.create({
      data: { email: `${name.toLowerCase()}-${new BSON.ObjectId().toHexString()}@example.test`, password: "x", name, role: "PROPERTY_OWNER", companyId },
      select: { id: true },
    });
    return { userId: u.id, personId: (await ensureOwnerPerson(db as unknown as Tx, u.id))! };
  }
  async function plot(companyId: string) {
    const u = await db.unit.create({ data: { unitNumber: "Plot 19", floorNumber: 0, unitType: "PLOT", companyId } as Prisma.UnitUncheckedCreateInput, select: { id: true } });
    return u.id;
  }
  async function closedDeal(companyId: string, unitId: string, buyerPersonId: string) {
    const d = await db.deal.create({
      data: { companyId, unitId, buyerPersonId, state: "CLOSED", listingId: new BSON.ObjectId().toHexString(), offerPriceMinor: 5_500_000, currency: "USD", stateChangedAt: day("2025-06-01") },
      select: { id: true },
    });
    return d.id;
  }
  /** The real handler, as the route calls it (ledger review F5): the Company admin's request, the status and body it answers. */
  function http(handler: unknown, actor: { userId: string; companyId: string }, params: Record<string, string>) {
    let status = 200;
    let body: unknown;
    const res = {
      status(c: number) {
        status = c;
        return res;
      },
      json(b: unknown) {
        body = b;
        return res;
      },
    };
    const req = {
      params, query: {}, body: {}, ip: "127.0.0.1", headers: {}, socket: { remoteAddress: "127.0.0.1" }, get: () => undefined,
      user: { id: actor.userId, email: "ahmed@example.test", companyId: actor.companyId, role: "ADMIN", name: "Ahmed" },
    };
    const run = handler as (req: Request, res: Response) => unknown;
    return Promise.resolve(run(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
  }
  const handover = (input: HandoverInput) => db.$transaction((tx) => handOverUnit(tx, UNIT_HANDOVER_PORTS, { now: NOW, ...input }), { maxWait: 10_000, timeout: 30_000 });
  const give = (input: Parameters<typeof giveOwnerLogin>[1]) => db.$transaction((tx) => giveOwnerLogin(tx, input), { maxWait: 10_000, timeout: 30_000 });

  /** Sucaad's Plot 19, as the demo has it but with the buyer recorded as a Person and no login. */
  async function plot19() {
    const { C, admin } = await company();
    const seller = await ownerLogin(C, "Cabdi");
    const U = await plot(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2018-03-10") });
    await attachInventoryItem(db as unknown as Tx, { companyId: C, unitId: U, effectiveFrom: day("2025-05-01") });
    const recorded = await recordPerson(db as unknown as Tx, {
      companyId: C, actor: admin,
      identity: { name: "Sucaad Maxamed Cabdullaahi", phone: "+252615550100", idType: "NATIONAL_ID", nationalId: "SOM-ID-7720-3841" },
    });
    const deal = await closedDeal(C, U, recorded.person.id);
    return { C, admin, seller, U, deal, buyerPersonId: recorded.person.id };
  }

  it("the refusal, the cure on the SAME Person, then the handover: Plot 19 is owned by Sucaad", async () => {
    const { C, admin, seller, U, deal, buyerPersonId } = await plot19();
    const transferDate = day("2025-07-01");

    // 1. Refused: the buyer is a Person with no login.
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate })).rejects.toMatchObject({ code: "BUYER_HAS_NO_OWNER_LOGIN", details: { personId: buyerPersonId } });

    // 2. The admin gives Sucaad an owner login. No Person is created; the existing one holds the login.
    const personsBefore = await db.person.count({ where: { companyId: C } });
    await pause();
    const out = await give({ companyId: C, personId: buyerPersonId, email: "sucaad.buyer@hamarhomes.test", passwordHash: "hash", actor: admin });
    expect(await db.person.count({ where: { companyId: C } })).toBe(personsBefore);
    expect(out).toMatchObject({ personId: buyerPersonId, personName: "Sucaad Maxamed Cabdullaahi", user: { email: "sucaad.buyer@hamarhomes.test", role: "PROPERTY_OWNER", name: "Sucaad Maxamed Cabdullaahi", phone: "+252615550100", isActive: true } });
    const person = await db.person.findUniqueOrThrow({ where: { id: buyerPersonId } });
    expect(person.userId).toBe(out.user.id);
    // ADR-026: the sign-in email is not the contact email; the Person's details are untouched.
    expect(person).toMatchObject({ email: null, phone: "+252615550100", nationalId: "SOM-ID-7720-3841", isDeleted: false, emailNeedsReview: false });
    expect(await db.user.findUniqueOrThrow({ where: { id: out.user.id }, select: { companyId: true } })).toEqual({ companyId: C });
    // The existing owner-edit sync finds the login and the Person equal: it changes nothing.
    const snap = await db.person.findUniqueOrThrow({ where: { id: buyerPersonId } });
    expect(await ensureOwnerPerson(db as unknown as Tx, out.user.id)).toBe(buyerPersonId);
    expect(await db.person.findUniqueOrThrow({ where: { id: buyerPersonId } })).toEqual(snap);

    // 3. The handover completes, and the Unit is Sucaad's, through her Person and her new login.
    const result = await handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate });
    expect(result.attached).toMatchObject({ module: "pm" });
    const owns = await db.ownership.findMany({ where: { unitId: U }, select: { ownerId: true, personId: true, isActive: true, startDate: true, endDate: true }, orderBy: { startDate: "asc" } });
    expect(owns).toEqual([
      { ownerId: seller.userId, personId: seller.personId, isActive: false, startDate: day("2018-03-10"), endDate: transferDate },
      { ownerId: out.user.id, personId: buyerPersonId, isActive: true, startDate: transferDate, endDate: null },
    ]);
  });

  it("refuses: a Person who already holds a login, a Person of another Company, the Company's own Person, an email already registered", async () => {
    const { C, admin, seller, buyerPersonId } = await plot19();
    // An owner's Person already holds its login (R10-B2: one login per Person while the link is Person.userId).
    await expect(give({ companyId: C, personId: seller.personId, email: "second@example.test", passwordHash: "h", actor: admin })).rejects.toMatchObject({ code: "PERSON_HAS_LOGIN", statusCode: 409 });
    // A tenant login on a Person is refused the same way, and is not detached.
    const tenantLogin = await db.user.create({ data: { email: `t-${C}@example.test`, password: "x", name: "Hodan", role: "TENANT", companyId: C }, select: { id: true } });
    const tenantPerson = await db.person.create({ data: { companyId: C, origin: "RECORDED", name: "Hodan", phone: "1", userId: tenantLogin.id }, select: { id: true } });
    await expect(give({ companyId: C, personId: tenantPerson.id, email: "hodan.owner@example.test", passwordHash: "h", actor: admin })).rejects.toMatchObject({ code: "PERSON_HAS_LOGIN" });
    expect((await db.person.findUniqueOrThrow({ where: { id: tenantPerson.id } })).userId).toBe(tenantLogin.id);

    const other = await company("Other Co");
    await expect(give({ companyId: other.C, personId: buyerPersonId, email: "x@example.test", passwordHash: "h", actor: other.admin })).rejects.toMatchObject({ code: "PERSON_NOT_FOUND", statusCode: 404 });
    // The admin of one Company cannot act for another.
    await expect(give({ companyId: C, personId: buyerPersonId, email: "x@example.test", passwordHash: "h", actor: other.admin })).rejects.toMatchObject({ code: "NOT_COMPANY_ADMIN" });

    const self = await db.person.create({ data: { companyId: C, origin: "BACKFILL_COMPANY", kind: "ORGANISATION", isCompanySelf: true, name: "Hamar Homes" }, select: { id: true } });
    await expect(give({ companyId: C, personId: self.id, email: "co@example.test", passwordHash: "h", actor: admin })).rejects.toMatchObject({ code: "PERSON_IS_COMPANY" });

    const sellerEmail = (await db.user.findUniqueOrThrow({ where: { id: seller.userId } })).email;
    const usersBefore = await db.user.count();
    await expect(give({ companyId: C, personId: buyerPersonId, email: sellerEmail, passwordHash: "h", actor: admin })).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
    expect(await db.user.count()).toBe(usersBefore);
    expect((await db.person.findUniqueOrThrow({ where: { id: buyerPersonId } })).userId ?? null).toBeNull();
    expect(OwnerLoginRuleError).toBeDefined();
  });

  it("a Person whose only login was deleted (on the company users screen) is given a new one; the deleted row is kept", async () => {
    const { C, admin, U, deal } = await plot19();
    // The seed's own Sucaad: an owner login, its Person made from it, the deal on that Person.
    const sucaad = await ownerLogin(C, "Sucaad");
    await db.deal.update({ where: { id: deal }, data: { buyerPersonId: sucaad.personId } });
    // Deleted where nothing syncs the Person (CompanyUsers): the Person still names the dead login.
    await db.user.update({ where: { id: sucaad.userId }, data: { isDeleted: true } });
    const transferDate = day("2025-07-01");
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate })).rejects.toMatchObject({ code: "BUYER_HAS_NO_OWNER_LOGIN" });
    await pause();
    const out = await give({ companyId: C, personId: sucaad.personId, email: "sucaad.again@hamarhomes.test", passwordHash: "h", actor: admin });
    expect(out.replacedDeletedLoginId).toBe(sucaad.userId);
    expect(await db.user.findUniqueOrThrow({ where: { id: sucaad.userId }, select: { isDeleted: true } })).toEqual({ isDeleted: true });
    expect((await db.person.findUniqueOrThrow({ where: { id: sucaad.personId } })).userId).toBe(out.user.id);
    await handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate });
    expect(await db.ownership.findFirst({ where: { unitId: U, isActive: true }, select: { ownerId: true, personId: true } })).toEqual({ ownerId: out.user.id, personId: sucaad.personId });
  });

  it("brief 16 (R10-B4 (a)): deleting an owner's login never deletes its Person; the buyer stays a buyer and can be given a login again", async () => {
    const { C, admin, seller, U, deal, buyerPersonId } = await plot19();
    const adminOf = { userId: admin.userId, companyId: C };
    await pause();
    const out = await give({ companyId: C, personId: buyerPersonId, email: "sucaad.buyer@hamarhomes.test", passwordHash: "h", actor: admin });
    const dealBefore = await db.deal.findUniqueOrThrow({ where: { id: deal } });
    const personBefore = await db.person.findUniqueOrThrow({ where: { id: buyerPersonId } });

    // The real DELETE /admin/owners/:ownerId handler. The login was given to a Person recorded before it:
    // brief 15 B refused this with 409; it is deleted now, because the Person no longer goes with it.
    expect(await http(deleteOwner, adminOf, { ownerId: out.user.id })).toEqual({ status: 200, body: { success: true, message: "Owner deleted successfully" } });

    // The login row is kept, deleted. The Person is live and exactly as it was: it still names the
    // deleted login, as after a delete on the company users screen (ledger review F1).
    expect(await db.user.findUniqueOrThrow({ where: { id: out.user.id }, select: { isDeleted: true } })).toEqual({ isDeleted: true });
    expect(await db.person.findUniqueOrThrow({ where: { id: buyerPersonId } })).toEqual(personBefore);
    expect(personBefore).toMatchObject({ isDeleted: false, userId: out.user.id, name: "Sucaad Maxamed Cabdullaahi" });
    expect(await readPerson(db as unknown as Tx, { companyId: C, actor: admin, personId: buyerPersonId })).toMatchObject({ id: buyerPersonId });
    // The sale is untouched and still names her; the handover finds her (a live Person) and asks only for a login.
    expect(await db.deal.findUniqueOrThrow({ where: { id: deal } })).toEqual(dealBefore);
    const transferDate = day("2025-07-01");
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate })).rejects.toMatchObject({ code: "BUYER_HAS_NO_OWNER_LOGIN" });
    // She is given a login again, on the SAME Person (the deleted one is replaced), and the handover completes.
    await pause();
    const again = await give({ companyId: C, personId: buyerPersonId, email: "sucaad.again@hamarhomes.test", passwordHash: "h", actor: admin });
    expect(again).toMatchObject({ personId: buyerPersonId, replacedDeletedLoginId: out.user.id });
    await handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate });
    expect(await db.ownership.findFirst({ where: { unitId: U, isActive: true }, select: { ownerId: true, personId: true } })).toEqual({ ownerId: again.user.id, personId: buyerPersonId });

    // The reviewer's sequence, on the seller (the sale's other party, with an owner-occupier tenant profile
    // on his Person, ADR-024): the Ownership deleted, then the owner, then his own tenant profile.
    const profile = await db.tenant.create({
      data: { companyId: C, displayName: "Cabdi", contactEmail: "profile-only@example.test", personId: seller.personId, notes: "Owner-occupied profile for Cabdi" },
      select: { id: true },
    });
    const sellerBefore = await db.person.findUniqueOrThrow({ where: { id: seller.personId }, select: { email: true } });
    // While an Ownership row stands the delete is refused, as before.
    expect((await http(deleteOwner, adminOf, { ownerId: seller.userId })).status).toBe(400);
    await db.ownership.updateMany({ where: { ownerId: seller.userId, companyId: C }, data: { isDeleted: true } });
    expect((await http(deleteOwner, adminOf, { ownerId: seller.userId })).status).toBe(200);
    // The real DELETE /admin/tenants/:tenantId handler.
    expect(await http(deleteTenant, adminOf, { tenantId: profile.id })).toEqual({ status: 200, body: { success: true, message: "Tenant deleted successfully" } });
    expect(await db.tenant.findUniqueOrThrow({ where: { id: profile.id }, select: { isDeleted: true } })).toEqual({ isDeleted: true });
    expect(await db.person.findUniqueOrThrow({ where: { id: seller.personId }, select: { isDeleted: true, userId: true, email: true } })).toEqual({ isDeleted: false, userId: seller.userId, email: sellerBefore.email });

    // A login deleted where nothing syncs the Person (company users) is not carried by a later owner sync either.
    const nimco = await ownerLogin(C, "Nimco");
    await db.user.update({ where: { id: nimco.userId }, data: { isDeleted: true } });
    expect(await ensureOwnerPerson(db as unknown as Tx, nimco.userId)).toBe(nimco.personId);
    expect(await db.person.findUniqueOrThrow({ where: { id: nimco.personId }, select: { isDeleted: true, userId: true } })).toEqual({ isDeleted: false, userId: nimco.userId });
  });

  it("brief 16 F3: deleting a tenant profile never deletes its Person; the buyer who also rents stays a buyer, and the handover completes", async () => {
    const { C, admin, U, deal, buyerPersonId } = await plot19();
    const adminOf = { userId: admin.userId, companyId: C };
    // Sucaad, the recorded buyer with no login, also has a tenant profile on the same Person.
    const profile = await db.tenant.create({
      data: { companyId: C, displayName: "Sucaad (flat 4)", contactEmail: "renter-only@example.test", personId: buyerPersonId },
      select: { id: true },
    });
    const dealBefore = await db.deal.findUniqueOrThrow({ where: { id: deal } });
    const personBefore = await db.person.findUniqueOrThrow({ where: { id: buyerPersonId } });

    // The real DELETE /admin/tenants/:tenantId handler (no active lease).
    expect(await http(deleteTenant, adminOf, { tenantId: profile.id })).toEqual({ status: 200, body: { success: true, message: "Tenant deleted successfully" } });

    expect(await db.tenant.findUniqueOrThrow({ where: { id: profile.id }, select: { isDeleted: true, isActive: true } })).toEqual({ isDeleted: true, isActive: false });
    // RR1: the sparse profile's blanks, name and email are not written onto her Person. The ID number the
    // double-sale and title checks match on is still there; the Person is exactly as it was.
    expect(await db.person.findUniqueOrThrow({ where: { id: buyerPersonId } })).toEqual(personBefore);
    expect(personBefore).toMatchObject({ isDeleted: false, name: "Sucaad Maxamed Cabdullaahi", phone: "+252615550100", idType: "NATIONAL_ID", nationalId: "SOM-ID-7720-3841", email: null });
    expect(await db.deal.findUniqueOrThrow({ where: { id: deal } })).toEqual(dealBefore);
    // The Persons endpoint still finds her, and the sale goes on: a login, then the handover, on the same Person.
    expect((await searchPersons(db as unknown as Tx, { companyId: C, actor: admin, q: "sucaad" })).map((r) => r.id)).toEqual([buyerPersonId]);
    await pause();
    const out = await give({ companyId: C, personId: buyerPersonId, email: "sucaad.buyer@hamarhomes.test", passwordHash: "h", actor: admin });
    await handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-07-01") });
    expect(await db.ownership.findFirst({ where: { unitId: U, isActive: true }, select: { ownerId: true, personId: true } })).toEqual({ ownerId: out.user.id, personId: buyerPersonId });
  });

  it("the Persons endpoint: search by name, phone and ID number inside the Company only; record an organisation; warn on a likely duplicate", async () => {
    const { C, admin, buyerPersonId, seller } = await plot19();
    const other = await company("Other Co");
    await recordPerson(db as unknown as Tx, { companyId: other.C, actor: other.admin, identity: { name: "Sucaad Other", phone: "+252615550100" } });

    for (const q of ["sucaad", "5550100", "7720-3841"]) {
      const rows = await searchPersons(db as unknown as Tx, { companyId: C, actor: admin, q });
      expect(rows.map((r) => r.id), q).toEqual([buyerPersonId]);
      expect(rows[0]).toMatchObject({ name: "Sucaad Maxamed Cabdullaahi", hasLogin: false, kind: "INDIVIDUAL" });
    }
    const sellerRow = (await searchPersons(db as unknown as Tx, { companyId: C, actor: admin, q: "cabdi" })).find((r) => r.id === seller.personId);
    expect(sellerRow?.hasLogin).toBe(true);
    await expect(readPerson(db as unknown as Tx, { companyId: other.C, actor: other.admin, personId: buyerPersonId })).rejects.toMatchObject({ code: "PERSON_NOT_FOUND" });

    const org = await recordPerson(db as unknown as Tx, { companyId: C, actor: admin, kind: "ORGANISATION", identity: { name: "Jazeera Holdings", email: "office@jazeera.example.test" } });
    expect(org.person).toMatchObject({ kind: "ORGANISATION", name: "Jazeera Holdings", email: "office@jazeera.example.test", hasLogin: false });
    expect(org.possibleDuplicates).toEqual([]);
    const stored = await db.person.findUniqueOrThrow({ where: { id: org.person.id } });
    expect(stored).toMatchObject({ origin: "RECORDED", isCompanySelf: false, isDeleted: false });
    expect(stored.userId ?? null).toBeNull();

    // R10-B10 (a): the same phone in the Company is reported, never blocked; another Company's is not.
    const dup = await recordPerson(db as unknown as Tx, { companyId: C, actor: admin, identity: { name: "S. Maxamed", phone: "+252615550100" } });
    expect(dup.possibleDuplicates.map((d) => d.id)).toEqual([buyerPersonId]);
  });
});
