import { describe, expect, it } from "vitest";
import { RecordPerson, type PersonAuditTrail, type PersonCompanyWritability, type PersonDirectory } from "./record-person";
import { PersonDirectoryRuleError, type PersonRow, type PossibleDuplicate } from "../domain/person";

/**
 * Issue #106: recording a Person checks its rules in the APPLICATION SERVICE as well as the route - a job, an
 * import or a webhook calls it with no guard chain in front. The order is the Express handler's: the Person is
 * created, read back, its duplicates found, THEN the audit row written, with no transaction.
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C, name: "Ayan", email: "ayan@x.test" };
const row: PersonRow = { id: "p-new", kind: "INDIVIDUAL", name: "Hodan Ali", phone: "+252615550010", email: null, idType: null, nationalId: null, passportNumber: null, hasLogin: false };
const dup: PossibleDuplicate = { id: "p-old", name: "Hodan A.", phone: "+252615550010", nationalId: null, passportNumber: null };

function harness(opts: { readOnly?: string | null; auditFails?: boolean; readBack?: PersonRow | null } = {}) {
  const calls: unknown[] = [];
  const persons: PersonDirectory = {
    async insert(input) {
      calls.push({ insert: input });
      return "p-new";
    },
    async findPickable(companyId, personId) {
      calls.push({ findPickable: [companyId, personId] });
      return opts.readBack === undefined ? row : opts.readBack;
    },
    async likelyDuplicates(companyId, identity, exceptId) {
      calls.push({ likelyDuplicates: [companyId, identity.phone, exceptId] });
      return [dup];
    },
  };
  const audit: PersonAuditTrail = {
    async personRecorded(person, dups, ctx) {
      calls.push({ audit: [person.id, dups.map((d) => d.id), ctx.companyId, ctx.actor.userId, ctx.ipAddress] });
      if (opts.auditFails) throw new Error("audit down");
    },
  };
  const companies: PersonCompanyWritability = {
    async readOnlyReason(companyId) {
      calls.push({ readOnlyReason: companyId });
      return opts.readOnly ?? null;
    },
  };
  return { svc: new RecordPerson(persons, audit, companies), calls };
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof PersonDirectoryRuleError) return { code: e.code, status: e.statusCode, reason: e.reason };
    throw e;
  }
  throw new Error("expected a refusal");
};

describe("#106 RecordPerson", () => {
  it("records with only the details given, trimmed; reads it back, finds its duplicates, THEN writes the audit row", async () => {
    const h = harness();
    const out = await h.svc.execute({ actor: admin, companyId: C, identity: { name: "  Hodan Ali ", phone: " +252615550010 ", email: "", title: "  " }, ipAddress: "203.0.113.7" });
    expect(out).toEqual({ person: row, possibleDuplicates: [dup] });
    expect(h.calls).toEqual([
      { readOnlyReason: C },
      { insert: { companyId: C, kind: "INDIVIDUAL", details: { name: "Hodan Ali", phone: "+252615550010" } } },
      { findPickable: [C, "p-new"] },
      { likelyDuplicates: [C, "+252615550010", "p-new"] },
      { audit: ["p-new", ["p-old"], C, "u-admin", "203.0.113.7"] },
    ]);
  });

  it("an organisation keeps its kind", async () => {
    const h = harness();
    await h.svc.execute({ actor: admin, companyId: C, kind: "ORGANISATION", identity: { name: "Jazeera", email: "office@jazeera.test" } });
    expect(h.calls[1]).toEqual({ insert: { companyId: C, kind: "ORGANISATION", details: { name: "Jazeera", email: "office@jazeera.test" } } });
  });

  it("refuses anyone but the Company's administrator, before reading or writing anything", async () => {
    for (const actor of [
      { ...admin, role: "MANAGER" },
      { ...admin, role: "TENANT" },
      { ...admin, role: "PROPERTY_OWNER" },
      { ...admin, role: "GLOBAL_ADMIN", companyId: null },
      { ...admin, companyId: "company-2" },
    ]) {
      const h = harness();
      expect(await refusal(h.svc.execute({ actor, companyId: C, identity: { name: "X", phone: "1" } })), actor.role).toEqual({ code: "NOT_COMPANY_ADMIN", status: 403, reason: undefined });
      expect(h.calls).toEqual([]);
    }
  });

  it("refuses a read-only Company (the route's requireWritableCompany, asked again) before writing anything", async () => {
    const h = harness({ readOnly: "MEMBERSHIP_EXPIRED" });
    expect(await refusal(h.svc.execute({ actor: admin, companyId: C, identity: { name: "X", phone: "1" } }))).toEqual({ code: "COMPANY_READ_ONLY", status: 403, reason: "MEMBERSHIP_EXPIRED" });
    expect(h.calls).toEqual([{ readOnlyReason: C }]);
  });

  it("a Person needs a name, and a phone or an email (R10-B11 (a)) - blanks count as nothing", async () => {
    for (const [identity, code] of [
      [{ name: "  ", phone: "1" }, "PERSON_NEEDS_NAME"],
      [{ name: "Sucaad" }, "PERSON_NEEDS_CONTACT"],
      [{ name: "Sucaad", phone: "  ", email: "" }, "PERSON_NEEDS_CONTACT"],
    ] as const) {
      const h = harness();
      expect(await refusal(h.svc.execute({ actor: admin, companyId: C, identity }))).toEqual({ code, status: 400, reason: undefined });
      expect(h.calls).toEqual([{ readOnlyReason: C }]);
    }
  });

  it("a failing audit write leaves the Person and fails the call (no transaction, as the Express handler)", async () => {
    const h = harness({ auditFails: true });
    await expect(h.svc.execute({ actor: admin, companyId: C, identity: { name: "X", phone: "1" } })).rejects.toThrow("audit down");
    expect(h.calls.map((c) => Object.keys(c as object)[0])).toEqual(["readOnlyReason", "insert", "findPickable", "likelyDuplicates", "audit"]);
  });
});
