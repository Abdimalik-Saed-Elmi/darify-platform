import { describe, expect, it } from "vitest";
import { GetPerson, SearchPersons, type PersonReader } from "./read-persons";
import { PersonDirectoryRuleError, type PersonRow } from "../domain/person";

/**
 * Issue #106: the Persons reads check permission in the APPLICATION SERVICE as well as the route - an export, a
 * scheduled report or a job reads through these without the HTTP guard chain. A read needs the Company's
 * administrator; it does NOT need a writable Company (requireWritableCompany passes every GET), and it only ever
 * reads the actor's own Company.
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const row: PersonRow = { id: "p-1", kind: "INDIVIDUAL", name: "Sahra Cali", phone: "+252615550001", email: null, idType: null, nationalId: null, passportNumber: null, hasLogin: true };

function harness(found: PersonRow | null = row) {
  const calls: unknown[] = [];
  const reader: PersonReader = {
    async search(q) {
      calls.push({ search: q });
      return [row];
    },
    async findPickable(companyId, personId) {
      calls.push({ findPickable: [companyId, personId] });
      return found;
    },
  };
  return { search: new SearchPersons(reader), get: new GetPerson(reader), calls };
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof PersonDirectoryRuleError) return { code: e.code, status: e.statusCode };
    throw e;
  }
  throw new Error("expected a refusal");
};

const OTHERS = [
  { ...admin, role: "MANAGER" },
  { ...admin, role: "TENANT" },
  { ...admin, role: "PROPERTY_OWNER" },
  { ...admin, role: "GLOBAL_ADMIN", companyId: null },
  { ...admin, role: "UTILITY_ADMIN" },
  { ...admin, companyId: "company-2" },
];

describe("#106 SearchPersons", () => {
  it("searches as the Express handler did: the text trimmed, 20 by default, the limit kept within 1 to 50", async () => {
    const h = harness();
    expect(await h.search.execute({ actor: admin, companyId: C })).toEqual([row]);
    await h.search.execute({ actor: admin, companyId: C, q: "  sahra ", kind: "ORGANISATION", limit: 5 });
    await h.search.execute({ actor: admin, companyId: C, limit: 500 });
    await h.search.execute({ actor: admin, companyId: C, limit: 0 });
    expect(h.calls).toEqual([
      { search: { companyId: C, q: "", kind: undefined, take: 20 } },
      { search: { companyId: C, q: "sahra", kind: "ORGANISATION", take: 5 } },
      { search: { companyId: C, q: "", kind: undefined, take: 50 } },
      { search: { companyId: C, q: "", kind: undefined, take: 1 } },
    ]);
  });

  it("refuses anyone but the Company's administrator, before reading anything", async () => {
    for (const actor of OTHERS) {
      const h = harness();
      expect(await refusal(h.search.execute({ actor, companyId: C })), `${actor.role} ${actor.companyId}`).toEqual({ code: "NOT_COMPANY_ADMIN", status: 403 });
      expect(h.calls).toEqual([]);
    }
  });
});

describe("#106 GetPerson", () => {
  it("answers the Company's pickable Person", async () => {
    const h = harness();
    expect(await h.get.execute({ actor: admin, companyId: C, personId: "p-1" })).toEqual(row);
    expect(h.calls).toEqual([{ findPickable: [C, "p-1"] }]);
  });

  it("404 PERSON_NOT_FOUND for an id that is not a pickable Person of the Company", async () => {
    expect(await refusal(harness(null).get.execute({ actor: admin, companyId: C, personId: "p-x" }))).toEqual({ code: "PERSON_NOT_FOUND", status: 404 });
  });

  it("refuses anyone but the Company's administrator, before reading anything", async () => {
    for (const actor of OTHERS) {
      const h = harness();
      expect(await refusal(h.get.execute({ actor, companyId: C, personId: "p-1" })), `${actor.role} ${actor.companyId}`).toEqual({ code: "NOT_COMPANY_ADMIN", status: 403 });
      expect(h.calls).toEqual([]);
    }
  });
});
