import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE TENANTS EXPORT (item Z, ticket 05).
 *
 * It claims less than the buildings and units exports do, and the cases say so: it is the tenant's
 * own record rather than the register's query, because the register's filters reach through leases
 * into units and buildings. What it does claim - an exact round trip, and a date that is a date - is
 * measured.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { parsePrismaSchema } from "@/architecture/prisma-schema";
import { exportHeaders, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { TENANT_SHEET } from "./tenant.sheet";
import {
  parseTenantExportQuery,
  readTenantExportRows,
  tenantColumnsWithoutAValue,
  TenantExportTooLargeError,
  TENANT_EXPORT_ROW_CAP,
} from "./tenant.rows";

const C = "665f0000000000000000c001";
const at = (header: string) => exportHeaders(TENANT_SHEET).indexOf(header);

const seedTenant = (fields: Record<string, unknown>) =>
  h.db.seed("tenant", { companyId: C, isDeleted: false, isActive: true, ...fields });

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
});

describe("every declared column can be read", () => {
  it("PLANTED: a column with no way to read it fails here, not as a blank column in the file", () => {
    const schema = parsePrismaSchema(
      fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "..", "prisma", "schema.prisma"), "utf8"),
    );
    const model = schema.models.get("Tenant");
    expect(model, "the Tenant model should be in the schema").toBeDefined();
    if (!model) return;

    expect(
      tenantColumnsWithoutAValue(model.fields.map((f) => f.name)),
      "declared columns that are not Tenant fields",
    ).toEqual([]);
  });

  it("the export and the template are the same columns, so the round trip is exact", () => {
    expect(exportHeaders(TENANT_SHEET)).toEqual(templateHeaders(TENANT_SHEET));
  });
});

describe("the rows", () => {
  it("one row per tenant, by name, with the columns the declaration names", async () => {
    seedTenant({ id: "t2", displayName: "Fadumo Ali", contactPhone: "+252615000001" });
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", contactPhone: "+252615000000", nationality: "Somali" });

    const rows = await readTenantExportRows(C);
    expect(rows[0]).toEqual(exportHeaders(TENANT_SHEET));
    expect(rows.slice(1).map((r) => r[at("Full name")])).toEqual(["Ahmed Yusuf", "Fadumo Ali"]);
    expect(rows[1][at("Phone")]).toBe("+252615000000");
    expect(rows[1][at("Nationality")]).toBe("Somali");
  });

  it("PLANTED: a date of birth comes out as a DATE, not as a stringified timestamp", async () => {
    /*
     * `String(new Date())` writes "Tue Apr 03 1990 00:00:00 GMT+0300" into a cell, which Excel will
     * not sort as a date and the importer will not read back. Tenants are the first sheet with a date
     * column, which is why `cellForKind` exists.
     */
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", dateOfBirth: new Date("1990-04-03T00:00:00.000Z") });

    const cell = (await readTenantExportRows(C))[1][at("Date of birth")];
    expect(cell).toBeInstanceOf(Date);
    expect((cell as Date).toISOString().slice(0, 10)).toBe("1990-04-03");
  });

  it("an empty cell stays empty rather than becoming the word null", async () => {
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", contactEmail: null, notes: "" });
    const rows = await readTenantExportRows(C);
    expect(rows[1][at("Email")]).toBeNull();
    expect(rows[1][at("Notes")]).toBeNull();
  });

  it("deleted tenants are not in it", async () => {
    seedTenant({ id: "t1", displayName: "Here" });
    seedTenant({ id: "t2", displayName: "Gone", isDeleted: true });
    const rows = await readTenantExportRows(C);
    expect(rows.slice(1).map((r) => r[at("Full name")])).toEqual(["Here"]);
  });
});

describe("the filters it offers, and the ones it refuses", () => {
  it("searches the name, the phone and the email", async () => {
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", contactPhone: "+252615000000", contactEmail: "a@x.test" });
    seedTenant({ id: "t2", displayName: "Fadumo Ali", contactPhone: "+252615000001", contactEmail: "f@y.test" });

    const names = async (search: string) =>
      (await readTenantExportRows(C, { search })).slice(1).map((r) => r[at("Full name")]);

    expect(await names("fadumo")).toEqual(["Fadumo Ali"]);
    expect(await names("5000000")).toEqual(["Ahmed Yusuf"]);
    expect(await names("y.test")).toEqual(["Fadumo Ali"]);
  });

  it("narrows on active, and leaves it alone when nothing is asked", async () => {
    seedTenant({ id: "t1", displayName: "Current" });
    seedTenant({ id: "t2", displayName: "Former", isActive: false });

    expect((await readTenantExportRows(C)).length - 1).toBe(2);
    expect((await readTenantExportRows(C, { isActive: true })).slice(1).map((r) => r[at("Full name")])).toEqual([
      "Current",
    ]);
  });

  it("PLANTED: a lease filter is REFUSED rather than silently ignored", async () => {
    /*
     * The register can filter tenants by building, unit and lease status. This export cannot - those
     * reach through leases - and the dishonest version of that is to accept the parameter and answer
     * every tenant anyway. Somebody would export "the tenants in Baraka Apartments", get all four
     * hundred, and not notice.
     */
    const parsed = parseTenantExportQuery({ buildingId: "b1" });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.buildingId?.[0]).toMatch(/does not filter on leases/);
  });

  it("accepts the two filters it can honour", () => {
    const parsed = parseTenantExportQuery({ search: "  ahmed ", isActive: "false" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters).toEqual({ search: "ahmed", isActive: false });
  });

  it("an isActive that is neither true nor false is refused", () => {
    const parsed = parseTenantExportQuery({ isActive: "maybe" });
    expect(parsed.ok).toBe(false);
  });
});

describe("the cap is refused out loud", () => {
  it("PLANTED: over the cap it throws rather than quietly stopping at the cap", async () => {
    for (let i = 0; i < 11; i += 1) seedTenant({ id: `t${i}`, displayName: `Tenant ${i}` });

    await expect(readTenantExportRows(C, {}, 10)).rejects.toThrow(TenantExportTooLargeError);
    await expect(readTenantExportRows(C, {}, 10)).rejects.toThrow(/would hold 11 rows, and the limit is 10/);
  });

  it("the cap it uses by default is the declared one", () => {
    expect(TENANT_EXPORT_ROW_CAP).toBe(20_000);
  });
});
