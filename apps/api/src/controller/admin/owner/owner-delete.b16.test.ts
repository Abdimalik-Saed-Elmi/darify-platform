import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 16, item 2 ("the delete cascade"; round 10 R10-B4, default (a), and the owner's rule):
 * "A Person is never deleted by a login deletion."
 *
 * DELETE /admin/owners/:ownerId soft-deletes the owner's LOGIN (the User row is kept). Before this
 * brief the sync after it carried the login's deleted flag to the Person behind it, and that Person
 * may be a buyer or a seller in a sale, a title-chain party, or the Person of a tenant profile: the
 * other lines then lost them without a word (deal.service findPerson, title-chain resolvePerson, the
 * handover and the Persons endpoint all read `isDeleted: false`).
 *
 * Written to FAIL on the parent (phase-0/boundaries @ a7a1a5f) and PASS after. FakePrisma with the
 * schema, through the real handler, the real pm sync and the real core Person service; only the
 * global client is the fake. Every name and number is invented.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import type { Prisma } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { readPerson, searchPersons } from "@/business/core/person-directory.service";
import { syncOwnerPerson, syncTenantPerson } from "@/business/pm/person-links";
import { deleteOwner } from "./OwnerController";

type Db = Prisma.TransactionClient;
const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const ADMIN = hex(0xad);
const OWNER = hex(0x0a1);
const PERSON = hex(0x9e1);
const BUYER_OF = hex(0x9e2);
const TENANT = hex(0x7e1);
const DEAL_AS_BUYER = hex(0xd1);
const DEAL_AS_SELLER = hex(0xd2);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const admin = { userId: ADMIN, role: "ADMIN", companyId: C };

function call(handler: (req: Request, res: Response) => unknown, params: object) {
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
    params,
    query: {},
    body: {},
    ip: "127.0.0.1",
    user: { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
}

const db = () => h.db.asGlobalClient as unknown as Db;
const person = (id = PERSON) => h.db.all("person").find((p) => p.id === id)!;
const user = (id = OWNER) => h.db.all("user").find((u) => u.id === id)!;

/** The read sales makes before it accepts a Person as a party (deal.service findPerson, title-chain resolvePerson). */
const salesFindsPerson = (id: string) => db().person.findFirst({ where: { id, companyId: C, isDeleted: false }, select: { id: true } });

/**
 * Cabdi: an owner login and the Person made from it. He sold his plot (his Ownership rows are deleted,
 * so the delete is allowed), and the same Person is still the seller of one sale, the buyer of another,
 * and the Person of his owner-occupier tenant profile (ADR-024).
 */
function world() {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Invented Homes", currency: "USD", country: "SO" });
  h.db.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", isDeleted: false });
  h.db.seed("user", {
    id: OWNER, companyId: C, role: "PROPERTY_OWNER", name: "Cabdi Invented", email: "cabdi@example.test", phone: "+252610000001",
    password: "x", isActive: true, isDeleted: false, createdAt: D("2025-01-10"),
  });
  h.db.seed("person", {
    id: PERSON, companyId: C, origin: "RECORDED", kind: "INDIVIDUAL", name: "Cabdi Invented", phone: "+252610000001",
    email: "cabdi@example.test", isDeleted: false, isCompanySelf: false, userId: OWNER, createdAt: D("2025-01-10"),
  });
  h.db.seed("person", { id: BUYER_OF, companyId: C, origin: "RECORDED", kind: "INDIVIDUAL", name: "Sahra Invented", phone: "+252610000002", isDeleted: false, isCompanySelf: false });
  // His only Ownership was deleted first, as the screen asks ("Remove or delete ownerships first").
  h.db.seed("ownership", { companyId: C, unitId: hex(0x41), ownerId: OWNER, personId: PERSON, startDate: D("2018-03-10"), isActive: false, isDeleted: true });
  h.db.seed("tenant", { id: TENANT, companyId: C, personId: PERSON, displayName: "Cabdi Invented", contactEmail: "profile-only@example.test", contactPhone: "+252610000001", isDeleted: false, isActive: true });
  h.db.seed("deal", { id: DEAL_AS_SELLER, companyId: C, listingId: hex(0x11), unitId: hex(0x41), buyerPersonId: BUYER_OF, sellerPersonId: PERSON, state: "CLOSED", offerPriceMinor: 5_500_000, depositMinor: 500_000, currency: "USD" });
  h.db.seed("deal", { id: DEAL_AS_BUYER, companyId: C, listingId: hex(0x12), unitId: hex(0x42), buyerPersonId: PERSON, sellerPersonId: null, state: "RESERVED", offerPriceMinor: 3_000_000, depositMinor: 300_000, currency: "USD" });
}

beforeEach(world);

describe("brief 16: deleting an owner's login never deletes the Person behind it", () => {
  it("the login goes (the row is kept, soft-deleted); the Person stays live and as it was, and its sale and tenant roles stay readable", async () => {
    const dealsBefore = JSON.stringify(h.db.all("deal"));
    const tenantBefore = JSON.stringify(h.db.all("tenant"));
    const personBefore = JSON.stringify(person());

    const out = await call(deleteOwner as never, { ownerId: OWNER });

    // The frozen response (ADR-018), exactly as before.
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ success: true, message: "Owner deleted successfully" });
    // The login: soft-deleted, never removed.
    expect(user()).toMatchObject({ id: OWNER, isDeleted: true });
    // The Person: live and untouched. It still names the soft-deleted login, exactly as after a delete on
    // the company users screen (ledger review F1: the link is what keeps an owner-occupier's shared Person
    // an owner's Person; R5-P-8's clearing is a hard-delete ruling and is not on the line).
    expect(JSON.stringify(person())).toBe(personBefore);
    expect(person()).toMatchObject({ id: PERSON, isDeleted: false, userId: OWNER, name: "Cabdi Invented", phone: "+252610000001", email: "cabdi@example.test" });

    // Sales still accepts and reads the Person as a party.
    expect(await salesFindsPerson(PERSON)).toMatchObject({ id: PERSON });
    expect(JSON.stringify(h.db.all("deal"))).toBe(dealsBefore);
    // The tenant profile is untouched and still points at a live Person.
    expect(JSON.stringify(h.db.all("tenant"))).toBe(tenantBefore);
    expect(person(h.db.all("tenant")[0].personId as string).isDeleted).toBe(false);
    // The Persons endpoint (core) still lists and reads the Person.
    expect(await readPerson(db(), { companyId: C, actor: admin, personId: PERSON })).toMatchObject({ id: PERSON, name: "Cabdi Invented" });
    expect((await searchPersons(db(), { companyId: C, actor: admin, q: "cabdi" })).map((p) => p.id)).toEqual([PERSON]);
  });

  it("the deletion is audited exactly as before: the stored audit data gains no key", async () => {
    await call(deleteOwner as never, { ownerId: OWNER });
    const logs = h.db.all("auditLog");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: "DELETE", entityType: "USER", entityId: OWNER, companyId: C, description: "Deleted property owner cabdi@example.test" });
    expect(logs[0].metadata).toEqual({ module: "admin-owners", deletedUserName: "Cabdi Invented", deletedUserRole: "PROPERTY_OWNER" });
  });

  it("a login given to a Person recorded before it (brief 15 B) is deleted too, and that Person stays: the refusal is no longer needed", async () => {
    // Sahra was recorded as a buyer first; her owner login came later ("give this Person an owner login").
    const GIVEN = hex(0x0a2);
    h.db.seed("user", { id: GIVEN, companyId: C, role: "PROPERTY_OWNER", name: "Sahra Invented", email: "sahra@example.test", password: "x", isActive: true, isDeleted: false, createdAt: D("2025-06-01") });
    Object.assign(person(BUYER_OF), { userId: GIVEN, createdAt: D("2025-02-01") });

    const out = await call(deleteOwner as never, { ownerId: GIVEN });

    expect(out.status).toBe(200);
    expect(out.body).toEqual({ success: true, message: "Owner deleted successfully" });
    expect(user(GIVEN).isDeleted).toBe(true);
    expect(person(BUYER_OF)).toMatchObject({ isDeleted: false, userId: GIVEN });
    expect(await salesFindsPerson(BUYER_OF)).toMatchObject({ id: BUYER_OF });
  });

  it("ledger review F1: the Ownership deleted, then the owner, then his own tenant profile: the Person, also a buyer and a seller, stays live", async () => {
    // The Ownership is already deleted in this world (the first step of the sequence).
    expect((await call(deleteOwner as never, { ownerId: OWNER })).status).toBe(200);

    // What TenantController.deleteTenant writes (no active lease): the profile soft-deleted, then the pm sync.
    await db().tenant.update({ where: { id: TENANT }, data: { isDeleted: true, isActive: false } });
    await syncTenantPerson(db(), TENANT);

    expect(h.db.all("tenant")[0]).toMatchObject({ id: TENANT, isDeleted: true, isActive: false });
    // The Person is still the owner's Person (the link to the deleted login stands), so the profile's
    // delete does not reach it and the profile's email is not written over the Person's (ADR-026).
    expect(person()).toMatchObject({ id: PERSON, isDeleted: false, userId: OWNER, email: "cabdi@example.test" });
    expect(await salesFindsPerson(PERSON)).toMatchObject({ id: PERSON });
    expect(h.db.all("deal").map((d) => [d.id, d.buyerPersonId, d.sellerPersonId])).toEqual([[DEAL_AS_SELLER, BUYER_OF, PERSON], [DEAL_AS_BUYER, PERSON, null]]);
  });

  it("a login deleted on another screen (company users) is not carried to the Person by a later owner sync", async () => {
    // CompanyUsers.deleteCompanyUser soft-deletes the login and touches no Person; the flag used to
    // arrive with the next ensureOwnerPerson (an owner edit, an Ownership, an owner-occupier lease).
    Object.assign(user(), { isDeleted: true });
    await syncOwnerPerson(db(), OWNER);
    expect(person().isDeleted).toBe(false);
    expect(await salesFindsPerson(PERSON)).toMatchObject({ id: PERSON });
  });

  it("the owner sync still carries the name and the phone of a live login, and still never the email (ADR-026)", async () => {
    Object.assign(user(), { name: "Cabdi Renamed", phone: "+252610000009", email: "new-signin@example.test" });
    await syncOwnerPerson(db(), OWNER);
    expect(person()).toMatchObject({ name: "Cabdi Renamed", phone: "+252610000009", email: "cabdi@example.test", isDeleted: false, userId: OWNER });
  });

  it("the refusals before the delete are as they were: live Ownerships, an unknown owner, another Company's owner", async () => {
    Object.assign(h.db.all("ownership")[0], { isDeleted: false });
    const held = await call(deleteOwner as never, { ownerId: OWNER });
    expect(held.status).toBe(400);
    expect(held.body).toEqual({
      success: false,
      error: "Cannot delete owner while ownership records exist. Remove or delete ownerships first.",
      data: { activeOwnershipCount: 1 },
    });
    expect(user().isDeleted).toBe(false);
    expect(person()).toMatchObject({ isDeleted: false, userId: OWNER });

    const unknown = await call(deleteOwner as never, { ownerId: hex(0xdead) });
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ success: false, error: "Owner not found" });

    Object.assign(h.db.all("ownership")[0], { isDeleted: true });
    Object.assign(user(), { companyId: hex(0xc9) });
    const foreign = await call(deleteOwner as never, { ownerId: OWNER });
    expect(foreign.status).toBe(404);
    expect(person()).toMatchObject({ isDeleted: false, userId: OWNER });
  });
});
