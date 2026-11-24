import { describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { CompanySelfPersonDeleted, companySelfPersonId, ensureCompanySelfPerson, isCompanySelfPerson } from "./person.service";
import { searchPersons } from "./person-directory.service";

/**
 * Brief 16 P3-A (A1): the Company's own Person. Nothing in src/ could make one, so the Company could
 * not be a title-chain owner or a seller (the Dayax walkthrough, defect 1). On the FakePrisma, which
 * returns the WHOLE row whatever `select` says (rows are checked with toMatchObject). The fake does
 * not hold `_id` unique, so the race itself is proved on a real mongod in
 * person-company-self.mongo.test.ts; here the loser's path is driven by hand.
 */

const C = "c0000000000000000000000a";
const OTHER = "c0000000000000000000000b";
type Db = Prisma.TransactionClient;

function setup() {
  const fake = new FakePrisma({ schema: true });
  return { fake, db: fake.direct };
}

describe("ensureCompanySelfPerson (brief 16 P3-A)", () => {
  it("records the Company's own Person on first need: an organisation, flagged, named after the Company", async () => {
    const { fake, db } = setup();
    const id = await ensureCompanySelfPerson(db, { companyId: C, name: "  Hamar Homes  " });
    expect(fake.all("person")).toHaveLength(1);
    expect(fake.all("person")[0]).toMatchObject({ id, companyId: C, kind: "ORGANISATION", origin: "RECORDED", isCompanySelf: true, name: "Hamar Homes", isDeleted: false });
  });

  it("asked again, it returns the same Person and records nothing; a changed name does not rename it", async () => {
    const { fake, db } = setup();
    const first = await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes" });
    const second = await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes Ltd" });
    expect(second).toBe(first);
    expect(fake.all("person")).toHaveLength(1);
    expect(fake.all("person")[0]).toMatchObject({ name: "Hamar Homes" });
  });

  it("is one per Company: another Company gets its own", async () => {
    const { fake, db } = setup();
    const a = await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes" });
    const b = await ensureCompanySelfPerson(db, { companyId: OTHER, name: "Kaah Estates" });
    expect(b).not.toBe(a);
    expect(fake.all("person").map((p) => p.companyId).sort()).toEqual([C, OTHER]);
  });

  it("uses the Person the backfill wrote for the Company, when there is one, rather than a second", async () => {
    const { fake, db } = setup();
    const old = fake.seed("person", { companyId: C, origin: "BACKFILL_COMPANY", kind: "ORGANISATION", isCompanySelf: true, name: "Hamar Homes (old)", isDeleted: false });
    expect(await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes" })).toBe(old.id);
    expect(fake.all("person")).toHaveLength(1);
  });

  it("is created under an id fixed by the Company's id: an ObjectId, not the Company's own, the same every time", async () => {
    const { db } = setup();
    const id = await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes" });
    expect(id).toBe(companySelfPersonId(C));
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    expect(id).not.toBe(C);
    expect(companySelfPersonId(C)).toBe(companySelfPersonId(C));
    expect(companySelfPersonId(OTHER)).not.toBe(companySelfPersonId(C));
  });

  it("the loser of a race (its insert refused as a duplicate key) returns the winner's Person", async () => {
    const { fake, db } = setup();
    let reads = 0;
    // The loser read "none" before the winner committed; its insert then meets the winner's `_id`.
    const loser = {
      person: {
        findFirst: async (args: unknown) => (reads++ === 0 ? null : (db.person.findFirst as (a: unknown) => Promise<unknown>)(args)),
        create: async () => {
          fake.seed("person", { id: companySelfPersonId(C), companyId: C, origin: "RECORDED", kind: "ORGANISATION", isCompanySelf: true, name: "Hamar Homes", isDeleted: false });
          throw Object.assign(new Error("Unique constraint failed on the constraint: `_id_`"), { code: "P2002" });
        },
      },
    } as unknown as Db;
    expect(await ensureCompanySelfPerson(loser, { companyId: C, name: "Hamar Homes" })).toBe(companySelfPersonId(C));
    expect(fake.all("person")).toHaveLength(1);
  });

  it("any other failure of the insert is not swallowed, and a Company with no name is refused", async () => {
    const { db } = setup();
    const broken = { person: { findFirst: async () => null, create: async () => Promise.reject(new Error("connection lost")) } } as unknown as Db;
    await expect(ensureCompanySelfPerson(broken, { companyId: C, name: "Hamar Homes" })).rejects.toThrow("connection lost");
    await expect(ensureCompanySelfPerson(db, { companyId: C, name: "   " })).rejects.toThrow(/no name/);
  });

  it("ledger review F8: when the Company's own Person has been deleted, the answer is a plain 409 with a code, never a raw duplicate key, and no second Person is made", async () => {
    const { fake, db } = setup();
    const id = await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes" });
    fake.all("person").find((p) => p.id === id)!.isDeleted = true;
    const err = await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes" }).catch((e) => e);
    expect(err).toBeInstanceOf(CompanySelfPersonDeleted);
    expect(err).toMatchObject({ code: "COMPANY_PERSON_DELETED", statusCode: 409 });
    expect(err.message).toBe("The company's own record has been deleted, so the company cannot be named here. Contact support to restore it.");
    expect(fake.all("person")).toHaveLength(1);
    // Another Company is not affected.
    expect(await ensureCompanySelfPerson(db, { companyId: OTHER, name: "Kaah Estates" })).toBe(companySelfPersonId(OTHER));
  });

  it("stays out of the Persons list, as before", async () => {
    const { fake, db } = setup();
    await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes" });
    fake.seed("person", { companyId: C, origin: "RECORDED", kind: "INDIVIDUAL", name: "Hodan Cumar", isDeleted: false, isCompanySelf: false });
    const rows = await searchPersons(db, { companyId: C, actor: { userId: "u1", role: "ADMIN", companyId: C } });
    expect(rows.map((r) => r.name)).toEqual(["Hodan Cumar"]);
  });
});

describe("isCompanySelfPerson (brief 16 P3-A)", () => {
  it("is true only for the Company's own live Person, in that Company", async () => {
    const { fake, db } = setup();
    const self = await ensureCompanySelfPerson(db, { companyId: C, name: "Hamar Homes" });
    const hodan = fake.seed("person", { companyId: C, origin: "RECORDED", kind: "INDIVIDUAL", name: "Hodan Cumar", isDeleted: false, isCompanySelf: false }).id as string;
    expect(await isCompanySelfPerson(db, C, self)).toBe(true);
    expect(await isCompanySelfPerson(db, C, hodan)).toBe(false);
    expect(await isCompanySelfPerson(db, OTHER, self)).toBe(false);
    expect(await isCompanySelfPerson(db, C, null)).toBe(false);
    expect(await isCompanySelfPerson(db, C, undefined)).toBe(false);
  });
});
