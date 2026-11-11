import { describe, expect, it, vi } from "vitest";
import "@/utils/process-zone";
import {
  assertCompanyTimeZoneWritable,
  companyTimeZoneOptions,
  CompanyTimeZoneError,
  planCompanyTimeZoneWrite,
  TIMEZONE_LOCKED_MESSAGE,
} from "./company-time-zone";
import { fixCompanyTimeZones, type TimeZoneFixDb } from "./company-time-zone-fix";
import { companyTimeZoneList, isKnownTimeZone, isSupportedCompanyTimeZone, isWestOfUtc } from "@/utils/business-timezone";
import { companyCreateSchema, companySchema } from "@/validation/global/CompanyValidation";
import { FakePrisma } from "@/test-support/fake-prisma";

/** Brief 15 A: the Company's zone is one of a real list, and locked from the first posting (R10-R8 to R10). */
describe("the time zone list (R10-R10(a))", () => {
  it("is Intl.supportedValuesOf('timeZone') plus UTC, exact case, and the API serves it with Somalia's preset", () => {
    const list = companyTimeZoneList();
    expect(list).toContain("UTC");
    expect(list).toContain("Africa/Mogadishu");
    expect(new Set(list).size).toBe(list.length);
    for (const name of (Intl as unknown as { supportedValuesOf(k: "timeZone"): string[] }).supportedValuesOf("timeZone")) expect(isKnownTimeZone(name)).toBe(true);
    const options = companyTimeZoneOptions();
    expect(options.defaultZone).toBe("Africa/Mogadishu");
    expect(options.countryDefaults.Somalia).toBe("Africa/Mogadishu");
    expect(options.zones).toEqual(list.filter((z) => !isWestOfUtc(z)));
    expect(options.zones).toContain("UTC");
    expect(options.zones).toContain("Africa/Mogadishu");
    expect(options.zones).not.toContain("America/New_York");
  });
  it("refuses abbreviations, offsets, another case and aliases, although ICU accepts every one of them", () => {
    for (const bad of ["EAT", "+03:00", "africa/mogadishu", "AFRICA/MOGADISHU", "US/Eastern", "Mogadishu Time", "", " Africa/Mogadishu"]) {
      expect(isKnownTimeZone(bad), JSON.stringify(bad)).toBe(false);
    }
    // ICU itself accepts the alias and the abbreviation: the list, not ICU, is the rule.
    expect(() => new Intl.DateTimeFormat("en-US", { timeZone: "US/Eastern" })).not.toThrow();
    expect(() => new Intl.DateTimeFormat("en-US", { timeZone: "EAT" })).not.toThrow();
  });
  it("ledger review F3: a zone west of UTC is refused with its own sentence until dates are read by their UTC parts", () => {
    for (const west of ["America/New_York", "America/Sao_Paulo", "Pacific/Honolulu", "Atlantic/Azores"]) {
      expect(isKnownTimeZone(west), west).toBe(true);
      expect(isWestOfUtc(west), west).toBe(true);
      expect(isSupportedCompanyTimeZone(west), west).toBe(false);
    }
    for (const east of ["UTC", "Africa/Mogadishu", "Asia/Tokyo", "Asia/Kolkata", "Pacific/Auckland"]) {
      expect(isSupportedCompanyTimeZone(east), east).toBe(isKnownTimeZone(east));
    }
    const err = (() => {
      try {
        planCompanyTimeZoneWrite({ current: "Africa/Mogadishu", next: "America/New_York", locked: false });
      } catch (e) {
        return e as CompanyTimeZoneError;
      }
    })();
    expect(err?.code).toBe("TIMEZONE_UNSUPPORTED");
    expect(err?.message).toBe(
      '"America/New_York" is behind UTC. Time zones west of UTC are not supported yet: this version would record their dates a day early. Choose a zone at or east of UTC, for example Africa/Mogadishu.',
    );
  });
  it("registration defaults to Africa/Mogadishu and refuses a zone not on the list", () => {
    const base = {
      businessType: "PROPERTY_MANAGEMENT", name: "Hamar Homes", email: "a@x.test", phone: "0612345678", country: "Somalia", city: "Mogadishu",
      currency: "USD", superAdminName: "Ahmed", superAdminEmail: "s@x.test", password: "12345678",
    };
    expect(companyCreateSchema.parse(base).timezone).toBe("Africa/Mogadishu");
    expect(companyCreateSchema.parse({ ...base, timezone: "Africa/Nairobi" }).timezone).toBe("Africa/Nairobi");
    expect(companyCreateSchema.safeParse({ ...base, timezone: "EAT" }).success).toBe(false);
    expect(companyCreateSchema.safeParse({ ...base, timezone: "America/New_York" }).success).toBe(false);
    // Ledger review F1: an update that does not send the zone leaves it alone. Under zod 4 a default
    // survives .partial(), so the update schema carries none.
    expect(companySchema.partial().parse({ name: "X" }).timezone).toBeUndefined();
    expect("timezone" in companySchema.partial().parse({ name: "X" })).toBe(false);
    expect(companySchema.partial().safeParse({ timezone: "EAT" }).success).toBe(false);
  });
});

describe("the lock (R10-R9(a))", () => {
  it("before the first posting a real zone may be set; after it, a change is refused with the contact-support sentence", () => {
    expect(planCompanyTimeZoneWrite({ current: "Africa/Mogadishu", next: "Africa/Nairobi", locked: false })).toBe("Africa/Nairobi");
    expect(() => planCompanyTimeZoneWrite({ current: "Africa/Mogadishu", next: "Africa/Nairobi", locked: true })).toThrow(TIMEZONE_LOCKED_MESSAGE);
    expect(TIMEZONE_LOCKED_MESSAGE).toBe(
      "The time zone cannot be changed: this Company's books already have postings, and every posted date was decided in this zone. Contact support if it is wrong.",
    );
  });
  it("re-sending the zone the Company already has is not a change, locked or not; nothing sent is nothing changed", () => {
    expect(planCompanyTimeZoneWrite({ current: "Africa/Mogadishu", next: "Africa/Mogadishu", locked: true })).toBeUndefined();
    expect(planCompanyTimeZoneWrite({ current: "Africa/Mogadishu", next: undefined, locked: true })).toBeUndefined();
  });
  it("a zone not on the list is refused as invalid before the lock is even looked at", async () => {
    const hasPostings = vi.fn(async () => true);
    const err = await assertCompanyTimeZoneWritable({}, { hasPostings }, { companyId: "c", current: "Africa/Mogadishu", next: "EAT" }).catch((e) => e);
    expect(err).toBeInstanceOf(CompanyTimeZoneError);
    expect(err.code).toBe("TIMEZONE_INVALID");
    expect(hasPostings).not.toHaveBeenCalled();
  });
  it("the guard asks the postings port only for a real change, and refuses when it says the books have posted", async () => {
    const hasPostings = vi.fn(async () => true);
    await expect(assertCompanyTimeZoneWritable({}, { hasPostings }, { companyId: "c", current: "UTC", next: "UTC" })).resolves.toBeUndefined();
    expect(hasPostings).not.toHaveBeenCalled();
    await expect(assertCompanyTimeZoneWritable({}, { hasPostings }, { companyId: "c", current: "UTC", next: "Africa/Mogadishu" })).rejects.toMatchObject({ code: "TIMEZONE_LOCKED" });
    expect(hasPostings).toHaveBeenCalledWith({}, "c");
    const open = vi.fn(async () => false);
    await expect(assertCompanyTimeZoneWritable({}, { hasPostings: open }, { companyId: "c", current: "UTC", next: "Africa/Mogadishu" })).resolves.toBe("Africa/Mogadishu");
  });
});

describe("the one-time fix (R10-R8(a))", () => {
  const seed = () => {
    const db = new FakePrisma();
    db.seed("company", { id: "c1", name: "Good", timezone: "Africa/Mogadishu", isDeleted: false });
    db.seed("company", { id: "c2", name: "Blank", timezone: "", isDeleted: false });
    db.seed("company", { id: "c3", name: "Abbrev", timezone: "EAT", isDeleted: false });
    db.seed("company", { id: "c4", name: "Deleted, unset", isDeleted: true });
    db.seed("company", { id: "c5", name: "Nairobi", timezone: "Africa/Nairobi", isDeleted: false });
    return db;
  };
  const run = (db: FakePrisma, dryRun = false) =>
    fixCompanyTimeZones(db.asGlobalClient as unknown as TimeZoneFixDb, { dryRun, log: () => undefined });

  it("sets every missing or invalid zone to Africa/Mogadishu, soft-deleted Companies included, one AuditLog line each", async () => {
    const db = seed();
    const out = await run(db);
    expect(out.checked).toBe(5);
    expect(out.fixed.map((f) => [f.companyId, f.before])).toEqual([["c2", ""], ["c3", "EAT"], ["c4", null]]);
    const zones = Object.fromEntries(db.all("company").map((c) => [c.id, c.timezone]));
    expect(zones).toEqual({ c1: "Africa/Mogadishu", c2: "Africa/Mogadishu", c3: "Africa/Mogadishu", c4: "Africa/Mogadishu", c5: "Africa/Nairobi" });
    const audit = db.all("auditLog");
    expect(audit.map((a) => a.entityId)).toEqual(["c2", "c3", "c4"]);
    expect(audit[1]).toMatchObject({ action: "COMPANY_TIMEZONE_FIXED", entityType: "COMPANY", companyId: "c3", oldData: { timezone: "EAT" }, newData: { timezone: "Africa/Mogadishu" } });
  });
  it("is idempotent: a second run writes nothing; a dry run writes nothing", async () => {
    const dry = seed();
    expect((await run(dry, true)).fixed).toHaveLength(3);
    expect(dry.all("auditLog")).toHaveLength(0);
    expect(dry.all("company").find((c) => c.id === "c3")!.timezone).toBe("EAT");
    const db = seed();
    await run(db);
    const again = await run(db);
    expect(again.fixed).toEqual([]);
    expect(db.all("auditLog")).toHaveLength(3);
  });
});
