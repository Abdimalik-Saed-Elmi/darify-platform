import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "net";
import http from "http";
import express from "express";

/**
 * Brief 8 B "done when": an Association with its Units, Owners and quotas is created, read,
 * amended and listed THROUGH THE API: the real NestJS controllers behind the guards their
 * binder binds (src/routes/nest/binders/associations.ts), the real module gate, validation, controller and service, on the in-memory client standing in for the
 * global prisma. Authentication is replaced by a stub that sets req.user, as `authenticate` does.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
let base = "";
let server: http.Server;
let asCompany = C;

beforeAll(async () => {
  const { boundRouter } = await import("@/test-support/bound-chain");
  const { associationsBinder } = await import("@/routes/nest/binders/associations");
  const { associationsHandlers } = await import("@/business/assoc/associations/associations.module");
  const { AssociationsController } = await import("@/business/assoc/associations/presentation/associations.controller");
  const { leviesHandlers } = await import("@/business/assoc/levies/levies.module");
  const { LeviesController } = await import("@/business/assoc/levies/presentation/levies.controller");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: unknown }).user = { id: "665f0000000000000000a001", email: "admin@example.test", role: "ADMIN", name: "Admin", companyId: asCompany };
    next();
  });
  app.use("/api/v1/admin", boundRouter(associationsBinder, [new AssociationsController(associationsHandlers), new LeviesController(leviesHandlers)], "api/v1/admin"));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin/associations`;
}, 120_000);
afterAll(() => server?.close());

let units: string[];
beforeEach(async () => {
  const { FakePrisma } = await import("@/test-support/fake-prisma");
  h.db = new FakePrisma({ schema: true });
  asCompany = C;
  process.env.ENABLED_MODULES = "assoc";
  // ----- brief 9 SW ----- the gate now reads the Company's Entitlement on every request
  for (const companyId of [C, OTHER]) h.db.seed("entitlement", { companyId, capability: "assoc", status: "active", source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
  // ----- end brief 9 SW -----
  units =[1, 2, 3].map((i) => h.db.seed("unit", { companyId: C, unitNumber: `0${i}`, floorNumber: i, buildingId: "665f0000000000000000b001" }).id as string);
  // FakePrisma ids are not ObjectIds; give the seeded rows ObjectId-shaped ids the validator accepts.
  units = units.map((id, i) => {
    const oid = `665f00000000000000000${String(i + 1).padStart(3, "0")}`;
    const row = h.db.all("unit").find((u) => u.id === id)!;
    row.id = oid;
    return oid;
  });
}, 60_000);

const api = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: (await res.json()) as { success: boolean; data?: any; error?: any; code?: string } };
};

describe("Association API", () => {
  it("create -> read -> amend details -> change units and quotas -> list", async () => {
    const created = await api("POST", "/", {
      name: "Hodan Towers Owners",
      effectiveFrom: "2026-01-01",
      quotas: [
        { unitId: units[0], basisPoints: 3334 },
        { unitId: units[1], basisPoints: 3333 },
        { unitId: units[2], basisPoints: 3333 },
      ],
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ name: "Hodan Towers Owners", periodApportionment: "WHOLE_PERIOD", quotaSum: 10_000 });
    const id = created.body.data.id as string;

    const read = await api("GET", `/${id}?asOf=2026-02-01`);
    expect(read.status).toBe(200);
    expect(read.body.data.units.map((u: { quotaBasisPoints: number }) => u.quotaBasisPoints)).toEqual([3334, 3333, 3333]);

    const amended = await api("PATCH", `/${id}`, { periodApportionment: "PRO_RATA", name: "Hodan Towers OA" });
    expect(amended.status).toBe(200);
    expect(amended.body.data).toMatchObject({ name: "Hodan Towers OA", periodApportionment: "PRO_RATA", quotaSum: 10_000 });

    const changed = await api("POST", `/${id}/membership`, { effectiveFrom: "2026-07-01", detach: [units[2]], quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 5000 }] });
    expect(changed.status).toBe(200);
    expect(changed.body.data.units).toHaveLength(2);
    expect(changed.body.data.history.quotaSchedules.map((s: { version: number; sum: number }) => [s.version, s.sum])).toEqual([
      [1, 10_000],
      [2, 10_000],
    ]);

    const list = await api("GET", "/?asOf=2026-08-01");
    expect(list.body.data).toEqual([expect.objectContaining({ id, name: "Hodan Towers OA", unitCount: 2, quotaSum: 10_000 })]);

    const owners = await api("GET", `/${id}/period-owners?periodStart=2026-03-01&periodEnd=2026-03-31`);
    expect(owners.status).toBe(200);
    expect(owners.body.data.map((u: { quotaBasisPoints: number }) => u.quotaBasisPoints)).toEqual([3334, 3333, 3333]);
    // No Ownerships seeded: every Unit is reported UNOWNED, never silently charged to nobody.
    expect(owners.body.data.every((u: { result: { issues: { kind: string }[] } }) => u.result.issues[0]?.kind === "UNOWNED")).toBe(true);
    expect(h.db.all("auditLog").map((a) => a.entityType)).toEqual(["ASSOCIATION", "ASSOCIATION", "ASSOCIATION"]);
  });

  it("refuses 3333 x 3 with 400 and the reason, and writes nothing", async () => {
    const res = await api("POST", "/", { name: "Bad", effectiveFrom: "2026-01-01", quotas: units.map((unitId) => ({ unitId, basisPoints: 3333 })) });
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toMatch(/add up to 99.99%/);
    expect(h.db.all("association")).toEqual([]);
  });

  // ----- the quota tool, stage one (the owner, 18 November 2026) -----
  it("POST /quota-preview computes by basis, names every Unit that takes a leftover point and the rule with its tie-break, and saves nothing", async () => {
    const res = await api("POST", "/quota-preview", { quotaBasis: { basis: "EQUAL", units: units.map((unitId) => ({ unitId })) } });
    expect(res.status).toBe(200);
    expect(res.body.data.quotas.map((q: { unitNumber: string; basisPoints: number; tookRemainder: boolean }) => [q.unitNumber, q.basisPoints, q.tookRemainder])).toEqual([
      ["01", 3334, true],
      ["02", 3333, false],
      ["03", 3333, false],
    ]);
    expect(res.body.data).toMatchObject({ basis: "EQUAL", sum: 10_000, balanced: true, failures: [], remainder: { points: 1, percent: "0.01%", rule: "LARGEST_REMAINDER_TIES_BY_UNIT_NUMBER_ASCENDING", units: [{ unitId: units[0], unitNumber: "01", label: "01" }] } });
    expect(res.body.data.remainder.sentence).toBe("Rounding left 0.01% over, and one Unit takes it: Unit 01. The leftover goes to the Unit with the largest fractional part; where fractional parts tie, to the first in order of unit number, ascending.");
    // The single holder the response once named is gone, not left beside the list to be read by mistake.
    expect(res.body.data.remainder).not.toHaveProperty("unitId");
    expect(res.body.data.remainder).not.toHaveProperty("unitNumber");
    expect(h.db.all("association")).toEqual([]);
    expect(h.db.all("participationQuota")).toEqual([]);
    expect(h.db.all("auditLog")).toEqual([]);
  });

  it("POST /quota-preview: AREA with a Unit that has no size is 400, naming the Unit", async () => {
    const res = await api("POST", "/quota-preview", { quotaBasis: { basis: "AREA", units: units.map((unitId) => ({ unitId })) } });
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toMatch(/Unit 01 has no size recorded/);
  });

  it("POST / with a basis saves the whole schedule in one go: VALUE, snapshotted, the one leftover point on the largest fractional part", async () => {
    const values = [250_000, 175_000, 90_000];
    const res = await api("POST", "/", { name: "By value", effectiveFrom: "2026-01-01", quotaBasis: { basis: "VALUE", units: units.map((unitId, i) => ({ unitId, value: values[i] })) } });
    expect(res.status).toBe(201);
    expect(res.body.data.quotaSum).toBe(10_000);
    expect(res.body.data.units.map((u: { quotaBasisPoints: number; quotaBasis: string; quotaBasisInputThousandths: number; tookRemainder: boolean }) => [u.quotaBasisPoints, u.quotaBasis, u.quotaBasisInputThousandths, u.tookRemainder])).toEqual([
      [4854, "VALUE", 250_000_000, false],
      [3398, "VALUE", 175_000_000, false],
      [1748, "VALUE", 90_000_000, true],
    ]);
    expect(h.db.all("participationQuota").filter((q) => q.tookRemainder === true)).toHaveLength(1);
  });

  it("THROUGH THE WIRE: a value of 57,000,000 saves and comes back as a number in the JSON of create, read and list (a BigInt reaching the response would be a 500)", async () => {
    const values = [57_000_000, 85_500_000, 42_750_000];
    const created = await api("POST", "/", { name: "Shillings", effectiveFrom: "2026-01-01", quotaBasis: { basis: "VALUE", units: units.map((unitId, i) => ({ unitId, value: values[i] })) } });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const kept = [57_000_000_000, 85_500_000_000, 42_750_000_000];
    expect(created.body.data.units.map((u: { quotaBasisInputThousandths: number }) => u.quotaBasisInputThousandths)).toEqual(kept);
    expect(created.body.data.history.quotaSchedules[0].quotas.map((q: { basisInputThousandths: number }) => q.basisInputThousandths)).toEqual(kept);
    const id = created.body.data.id as string;
    const read = await api("GET", `/${id}?asOf=2026-02-01`);
    expect(read.status).toBe(200);
    expect(read.body.data.units.map((u: { quotaBasisPoints: number }) => u.quotaBasisPoints)).toEqual([3077, 4615, 2308]);
    // Two points were left and two Units took one each: both are marked, through the wire.
    expect(read.body.data.units.map((u: { tookRemainder: boolean }) => u.tookRemainder)).toEqual([true, false, true]);
    expect(read.body.data.units.map((u: { quotaBasisInputThousandths: number }) => u.quotaBasisInputThousandths)).toEqual(kept);
    expect((await api("GET", "/?asOf=2026-02-01")).status).toBe(200);
    expect((await api("GET", `/${id}/period-owners?periodStart=2026-03-01&periodEnd=2026-03-31`)).status).toBe(200);
    // The stored figure is the BigInt; what crossed the wire above is its number.
    expect(h.db.all("participationQuota").map((q) => q.basisInputThousandths)).toEqual([57_000_000_000n, 85_500_000_000n, 42_750_000_000n]);
    const preview = await api("POST", "/quota-preview", { quotaBasis: { basis: "VALUE", units: units.map((unitId, i) => ({ unitId, value: values[i] })) } });
    expect(preview.status).toBe(200);
    expect(preview.body.data.quotas.map((q: { basisInputThousandths: number }) => q.basisInputThousandths)).toEqual(kept);
  });

  it("POST /:id/membership with a basis re-bases the building as a new schedule; a percentage typed beside it is 400", async () => {
    const created = await api("POST", "/", { name: "Rebase", effectiveFrom: "2026-01-01", quotas: [{ unitId: units[0], basisPoints: 6000 }, { unitId: units[1], basisPoints: 4000 }] });
    const id = created.body.data.id as string;
    const both = await api("POST", `/${id}/membership`, { effectiveFrom: "2026-07-01", quotas: [{ unitId: units[0], basisPoints: 5000 }, { unitId: units[1], basisPoints: 5000 }], quotaBasis: { basis: "EQUAL", units: units.slice(0, 2).map((unitId) => ({ unitId })) } });
    expect(both.status).toBe(400);
    const changed = await api("POST", `/${id}/membership`, { effectiveFrom: "2026-07-01", attach: [units[2]], quotaBasis: { basis: "EQUAL", units: units.map((unitId) => ({ unitId })) } });
    expect(changed.status).toBe(200);
    expect(changed.body.data.history.quotaSchedules.map((s: { version: number; basis: string | null; sum: number }) => [s.version, s.basis, s.sum])).toEqual([
      [1, null, 10_000],
      [2, "EQUAL", 10_000],
    ]);
    expect(changed.body.data.units.filter((u: { tookRemainder: boolean }) => u.tookRemainder).map((u: { unitNumber: string }) => u.unitNumber)).toEqual(["01"]);
  });
  // ----- end the quota tool, stage one -----

  it("validates input (bad id, fractional quota, unknown setting, empty update)", async () => {
    expect((await api("POST", "/", { name: "X", effectiveFrom: "2026-01-01", quotas: [{ unitId: "nope", basisPoints: 10_000 }] })).status).toBe(400);
    expect((await api("POST", "/", { name: "X", effectiveFrom: "2026-01-01", quotas: [{ unitId: units[0], basisPoints: 9999.5 }] })).status).toBe(400);
    expect((await api("POST", "/", { name: "X", periodApportionment: "HALF", effectiveFrom: "2026-01-01", quotas: [{ unitId: units[0], basisPoints: 10_000 }] })).status).toBe(400);
    const created = await api("POST", "/", { name: "X", effectiveFrom: "2026-01-01", quotas: [{ unitId: units[0], basisPoints: 10_000 }] });
    expect((await api("PATCH", `/${created.body.data.id}`, {})).status).toBe(400);
  });

  // ----- brief 16 P3-B ----- the one field the web adds: PATCH { moneyAccountId } (docs/briefs/b16/p3b-contract.md)
  it("PATCH { moneyAccountId }: an empty account is taken (200); one holding Company money is refused (400) with the reason, and nothing is saved", async () => {
    const EMPTY = "665f0000000000000000d001";
    const USED = "665f0000000000000000d002";
    // Made on the Cash & Bank screen with Opening Balance 0: the row and its one line of 0.
    h.db.seed("account", { id: EMPTY, companyId: C, name: "Owners bank", balance: 0, openingBalance: 0, openingDate: new Date("2026-01-01T00:00:00Z"), isDeleted: false, isActive: true });
    h.db.seed("accountTransaction", { companyId: C, accountId: EMPTY, amount: 0, type: "CREDIT", balanceAfter: 0, description: "Opening Balance", referenceType: "OPENING_BALANCE", referenceId: EMPTY });
    h.db.seed("account", { id: USED, companyId: C, name: "Company bank", balance: 750, isDeleted: false, isActive: true });
    h.db.seed("accountTransaction", { companyId: C, accountId: USED, amount: 750, type: "CREDIT", balanceAfter: 750, referenceType: "PAYMENT", referenceId: "665f0000000000000000e001" });
    const created = await api("POST", "/", { name: "Hodan Towers", effectiveFrom: "2026-01-01", quotas: [{ unitId: units[0], basisPoints: 10_000 }] });
    const id = created.body.data.id as string;
    const audits = () => h.db.all("auditLog").length;
    const auditsBefore = audits();

    const refused = await api("PATCH", `/${id}`, { moneyAccountId: USED });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ success: false, error: "This Cash & Bank Account already holds Company money; an association banks into an account of its own" });
    expect((await api("GET", `/${id}`)).body.data.moneyAccountId ?? null).toBeNull();
    expect(h.db.all("account").find((a) => a.id === USED)!.bookRef ?? null).toBeNull();

    const unknown = await api("PATCH", `/${id}`, { moneyAccountId: "665f0000000000000000dfff" });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toMatchObject({ success: false, error: "The association's Cash & Bank Account was not found" });
    expect(audits()).toBe(auditsBefore); // a refused change is not audited as made

    const malformed = await api("PATCH", `/${id}`, { moneyAccountId: "not-an-id" });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.fieldErrors.moneyAccountId).toEqual(["Money account must be a valid id"]);

    const taken = await api("PATCH", `/${id}`, { moneyAccountId: EMPTY });
    expect(taken.status).toBe(200);
    expect(taken.body.data).toMatchObject({ id, moneyAccountId: EMPTY });
    expect(h.db.all("account").find((a) => a.id === EMPTY)!.bookRef).toBe(`assoc:${id}`);
    expect(audits()).toBe(auditsBefore + 1);
  });
  // ----- end brief 16 P3-B -----

  it("is scoped to the caller's Company: another Company sees nothing and gets 404", async () => {
    const created = await api("POST", "/", { name: "Mine", effectiveFrom: "2026-01-01", quotas: [{ unitId: units[0], basisPoints: 10_000 }] });
    asCompany = OTHER;
    expect((await api("GET", "/")).body.data).toEqual([]);
    expect((await api("GET", `/${created.body.data.id}`)).status).toBe(404);
    // ...and cannot attach this Company's Units.
    const res = await api("POST", "/", { name: "Theirs", effectiveFrom: "2026-01-01", quotas: [{ unitId: units[1], basisPoints: 10_000 }] });
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toMatch(/not found in your company/);
  });

  it("is gated behind the Module switch (section F's requireModule): with assoc off every call is 403", async () => {
    process.env.ENABLED_MODULES = "sales";
    for (const [m, body] of [["GET", undefined], ["POST", { name: "X", effectiveFrom: "2026-01-01", quotas: [{ unitId: units[0], basisPoints: 10_000 }] }]] as const) {
      const res = await api(m, "/", body);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("MODULE_DISABLED");
    }
    expect(h.db.all("association")).toEqual([]);
  });
});
