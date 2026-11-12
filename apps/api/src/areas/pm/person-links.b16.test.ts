import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 16, item 2, ledger review F3: deleting a TENANT PROFILE does not delete the Person behind it.
 *
 * TenantController.deleteTenant soft-deletes the profile and then runs the pm sync, which wrote the
 * profile's deleted flag onto its Person (unless that Person held an owner login). A Person is known
 * once in a Company whatever roles they hold (ADR-003), so the same Person may be a buyer, a seller, a
 * title-chain party, an association owner or the Person of another tenant profile, and sales reads
 * Persons with `isDeleted: false`: they lost them without a word. Round 10 R10-B4 (a): "A Person is
 * deleted on its own." ADR-030 (the flag is carried) is about what a backfill CREATES, and the create
 * path still does that.
 *
 * The cases marked FAILS fail on the parent (aae114b) and pass after. FakePrisma with the schema,
 * through the real pm sync and the real core Person service. Every name and number is invented.
 */

vi.mock("@/lib/prisma", () => ({ default: {} }));

import type { Prisma } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { syncTenantPerson } from "./person-links";
import { isDeletedFlagMismatch } from "./person-backfill-rules";

type Db = Prisma.TransactionClient;
const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const PERSON = hex(0x9e1);
const PROFILE = hex(0x7e1);
const SECOND_PROFILE = hex(0x7e2);
const DEAL = hex(0xd1);

let fake: FakePrisma;
const db = () => fake.asGlobalClient as unknown as Db;
const person = () => fake.all("person").find((p) => p.id === PERSON)!;
/** The read sales makes before it accepts a Person as a party (deal.service findPerson, title-chain resolvePerson). */
const salesFindsPerson = () => db().person.findFirst({ where: { id: PERSON, companyId: C, isDeleted: false }, select: { id: true } });
/** What TenantController.deleteTenant writes once it has found no active lease: the profile soft-deleted, then the pm sync. */
async function deleteTenantProfile(tenantId: string) {
  await db().tenant.update({ where: { id: tenantId }, data: { isDeleted: true, isActive: false } });
  await syncTenantPerson(db(), tenantId);
}

const profile = (id: string, extra: Record<string, unknown> = {}) => ({
  id, companyId: C, personId: PERSON, displayName: "Hodan Invented", contactEmail: "hodan@example.test", contactPhone: "+252610000003",
  isDeleted: false, isActive: true, ...extra,
});

beforeEach(() => {
  fake = new FakePrisma({ schema: true });
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", country: "SO" });
  // Hodan: a tenant with no login, whose Person is also the buyer in a sale with a deposit held.
  fake.seed("person", {
    id: PERSON, companyId: C, origin: "RECORDED", kind: "INDIVIDUAL", name: "Hodan Invented", email: "hodan@example.test", phone: "+252610000003",
    isDeleted: false, isCompanySelf: false,
  });
  fake.seed("tenant", profile(PROFILE));
  fake.seed("deal", { id: DEAL, companyId: C, listingId: hex(0x11), unitId: hex(0x41), buyerPersonId: PERSON, sellerPersonId: null, state: "RESERVED", offerPriceMinor: 3_000_000, depositMinor: 300_000, currency: "USD" });
});

describe("brief 16 F3: deleting a tenant profile never deletes the Person behind it", () => {
  it("FAILS on the parent: the profile goes (kept, soft-deleted); the Person, also a buyer, stays live and sales still reads it", async () => {
    const dealBefore = JSON.stringify(fake.all("deal"));
    await deleteTenantProfile(PROFILE);
    expect(fake.all("tenant")[0]).toMatchObject({ id: PROFILE, isDeleted: true, isActive: false });
    expect(person()).toMatchObject({ id: PERSON, isDeleted: false, name: "Hodan Invented" });
    expect(await salesFindsPerson()).toMatchObject({ id: PERSON });
    expect(JSON.stringify(fake.all("deal"))).toBe(dealBefore);
  });

  it("FAILS on the parent: a Person with two tenant profiles keeps the other one's Person live when one is deleted", async () => {
    fake.seed("tenant", profile(SECOND_PROFILE));
    await deleteTenantProfile(PROFILE);
    expect(person().isDeleted).toBe(false);
    expect(fake.all("tenant").map((t) => [t.id, t.isDeleted])).toEqual([[PROFILE, true], [SECOND_PROFILE, false]]);
  });

  it("FAILS on the parent: a later write to an already-deleted profile (an edit, a document) does not reach the Person either", async () => {
    await deleteTenantProfile(PROFILE);
    await syncTenantPerson(db(), PROFILE);
    expect(person().isDeleted).toBe(false);
  });

  it("RR1, FAILS on 73bc72c: deleting a sparse profile writes none of its blanks onto the Person: the ID number, ID type and email survive", async () => {
    // The Person carries what sales recorded; the tenant profile never had an ID number or an email.
    Object.assign(person(), { idType: "NATIONAL_ID", nationalId: "INV-ID-7720-3841", passportNumber: "P0099", email: "hodan@example.test" });
    Object.assign(fake.all("tenant")[0], { displayName: "Hodan (flat 4)", contactEmail: null, contactPhone: null, idType: null, nationalId: null, passportNumber: null });
    const before = JSON.stringify(person());

    await deleteTenantProfile(PROFILE);

    expect(person()).toMatchObject({
      isDeleted: false, name: "Hodan Invented", phone: "+252610000003", email: "hodan@example.test",
      idType: "NATIONAL_ID", nationalId: "INV-ID-7720-3841", passportNumber: "P0099",
    });
    // Nothing at all is written to an existing Person by a deleted profile.
    expect(JSON.stringify(person())).toBe(before);
    await syncTenantPerson(db(), PROFILE);
    expect(JSON.stringify(person())).toBe(before);
  });

  it("RR1, FAILS on 73bc72c: the same for an owner-occupier's shared Person: the deleted profile's blanks do not reach the owner's Person", async () => {
    const OWNER = hex(0x0a1);
    fake.seed("user", { id: OWNER, companyId: C, role: "PROPERTY_OWNER", name: "Hodan Invented", email: "hodan.signin@example.test", password: "x", isDeleted: false });
    Object.assign(person(), { userId: OWNER, idType: "NATIONAL_ID", nationalId: "INV-ID-7720-3841" });
    Object.assign(fake.all("tenant")[0], { displayName: "Hodan (owner-occupier)", contactPhone: null, idType: null, nationalId: null });
    const before = JSON.stringify(person());

    await deleteTenantProfile(PROFILE);

    expect(person()).toMatchObject({ isDeleted: false, name: "Hodan Invented", phone: "+252610000003", idType: "NATIONAL_ID", nationalId: "INV-ID-7720-3841", userId: OWNER });
    expect(JSON.stringify(person())).toBe(before);
  });

  it("as before: a live profile's sync still writes its identity to the Person and leaves the Person live", async () => {
    await db().tenant.update({ where: { id: PROFILE }, data: { displayName: "Hodan Renamed", contactPhone: "+252610000009" } });
    await syncTenantPerson(db(), PROFILE);
    expect(person()).toMatchObject({ name: "Hodan Renamed", phone: "+252610000009", isDeleted: false });
  });

  it("as before: a live profile's sync brings back a Person that was marked deleted (a live role's Person is live)", async () => {
    Object.assign(person(), { isDeleted: true });
    await syncTenantPerson(db(), PROFILE);
    expect(person().isDeleted).toBe(false);
  });
});

describe("brief 16 F3: the step 5 reconcile's deleted-flag check", () => {
  it("a deleted Tenant with a live Person is no longer a mismatch (a profile deleted at runtime leaves its Person)", () => {
    expect(isDeletedFlagMismatch({ tenantDeleted: true, personDeleted: false })).toBe(false);
  });
  it("a live Tenant whose Person is deleted is still a mismatch, and so is a Tenant whose Person is missing", () => {
    expect(isDeletedFlagMismatch({ tenantDeleted: false, personDeleted: true })).toBe(true);
    expect(isDeletedFlagMismatch({ tenantDeleted: false, personDeleted: undefined })).toBe(true);
    expect(isDeletedFlagMismatch({ tenantDeleted: true, personDeleted: undefined })).toBe(true);
  });
  it("matching flags are never a mismatch", () => {
    expect(isDeletedFlagMismatch({ tenantDeleted: false, personDeleted: false })).toBe(false);
    expect(isDeletedFlagMismatch({ tenantDeleted: true, personDeleted: true })).toBe(false);
  });
});
