import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import express from "express";

/**
 * THE SHEET ROUTES, THROUGH THE REAL ROUTER (item Z, tickets 01 and 02).
 *
 * It drives src/routes/admin/index.ts with the real `authorize` and writable-Company checks; only
 * `authenticate` is stubbed to read the user from a header, and the in-memory client stands in for
 * prisma - the pattern module-switch-proof.test.ts established.
 *
 * Why not call the controller with a fake req and res: the thing most likely to be wrong here is not
 * the handler, it is the ROUTE. `/:key/template.xlsx` sits one segment deep for a reason, and a
 * template route added to the buildings router would have been swallowed whole by `/:buildingId`
 * and answered 200 with a JSON building. Only a real request through the real router can tell.
 *
 * Lives under src/routes/** - the composition root, the one place that may import every area.
 */

const h = vi.hoisted(() => {
  // src/lib/config.ts exits without a signing key; the stubbed authenticate verifies no token, so a
  // throwaway random value per run is enough and no secret is written anywhere.
  if (!process.env.JWT_SECRET_KEY) {
    process.env.JWT_SECRET_KEY = Array.from({ length: 48 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  }
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/middlewares/auth", async (importActual) => {
  const actual = await importActual<typeof import("@/middlewares/auth")>();
  return {
    ...actual,
    authenticate: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      const raw = req.header("x-test-user");
      if (raw) (req as unknown as { user: unknown }).user = JSON.parse(raw);
      next();
    },
  };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { BUILDING_SHEET } from "@/areas/core/excel/building.sheet";
import { exportHeaders, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { readSheet } from "@/kernel/excel/workbook";
import { XLSX_MEDIA_TYPE } from "@/areas/platform/excel/sheet-template.controller";

const C = "665f0000000000000000c001";
const ADMIN = { id: "665f0000000000000000a001", email: "a@x.test", name: "Ayan", role: "ADMIN", companyId: C };
const MANAGER = { id: "665f0000000000000000a002", email: "m@x.test", name: "Maryan", role: "BUILDING_MANAGER", companyId: C };

let server: http.Server | undefined;
let base = "";

beforeAll(async () => {
  const adminRoutes = (await import("@/routes/admin/index")).default;
  const app = express();
  app.use(express.json());
  app.use("/api/v1/admin", adminRoutes);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin`;
}, 180_000);
afterAll(() => server?.close());

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("user", { ...ADMIN, isDeleted: false, isActive: true });
  h.db.seed("user", { ...MANAGER, isDeleted: false, isActive: true });
});

interface Downloaded {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

/** A GET that keeps the bytes, because the answer here is a file and not JSON. */
function download(path: string, user: object = ADMIN): Promise<Downloaded> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      new URL(`${base}${path}`),
      { method: "GET", headers: { "x-test-user": JSON.stringify(user) } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("GET /sheets/:key/template.xlsx", () => {
  it("PLANTED: answers a real workbook whose columns are the declaration's", async () => {
    /*
     * THE JOIN between the engine and the endpoint. The headers are not written out here - they are
     * read from the declaration - so this case cannot drift from the buildings sheet, and it fails
     * if the endpoint ever starts rendering something other than what the declaration says.
     */
    const res = await download("/sheets/buildings/template.xlsx");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe(XLSX_MEDIA_TYPE);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="buildings-template.xlsx"');
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Number(res.headers["content-length"])).toBe(res.body.length);

    const sheet = await readSheet(res.body);
    expect(sheet.name).toBe("Buildings");
    expect(sheet.rows[0]).toEqual(templateHeaders(BUILDING_SHEET));
    expect(sheet.rows[0][0]).toBe("Building name");
  });

  it("carries the instructions tab, which is where the create-only rule is written down", async () => {
    const res = await download("/sheets/buildings/template.xlsx");
    const instructions = await readSheet(res.body, "Instructions");
    const text = instructions.rows.flat().filter((c): c is string => typeof c === "string").join("\n");
    expect(text).toMatch(/rejected, not updated/);
    expect(text).toMatch(/If any row is wrong, NOTHING is created/);
  });

  it("PLANTED: offers no id column, so nobody can address an existing building from a sheet", async () => {
    const res = await download("/sheets/buildings/template.xlsx");
    const headers = (await readSheet(res.body)).rows[0].map((c) => String(c ?? "").toLowerCase());
    expect(headers).not.toContain("id");
    expect(headers.filter((x) => x.endsWith(" id"))).toEqual([]);
  });

  it("an unknown sheet is a plain 404, naming no Module", async () => {
    const res = await download("/sheets/no-such-thing/template.xlsx");
    const body = JSON.parse(res.body.toString("utf8"));
    expect([res.status, body.code]).toEqual([404, "SHEET_NOT_FOUND"]);
    expect(JSON.stringify(body)).not.toMatch(/assoc|sales/);
  });

  it("the mount inherits the parent router's checks: a building manager is refused", async () => {
    /*
     * The router itself carries no authentication or role check - it relies on the admin router
     * above it. That is only safe if it is true, so it is measured here rather than assumed.
     */
    const res = await download("/sheets/buildings/template.xlsx", MANAGER);
    expect(res.status).toBe(403);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
  });
});

describe("GET /sheets/:key/export.xlsx", () => {
  const seedBuilding = (fields: Record<string, unknown>) =>
    h.db.seed("building", {
      companyId: C,
      isDeleted: false,
      isActive: true,
      isHeadOffice: false,
      amenities: [],
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      ...fields,
    });

  it("PLANTED: answers the company's buildings, with the declaration's columns", async () => {
    seedBuilding({ id: "b1", name: "Baraka Apartments", city: "Mogadishu", floors: 4 });
    seedBuilding({ id: "b2", name: "Hodan Towers", city: "Hargeisa", floors: 9 });

    const res = await download("/sheets/buildings/export.xlsx");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe(XLSX_MEDIA_TYPE);
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="buildings-\d{4}-\d{2}-\d{2}\.xlsx"$/);

    const sheet = await readSheet(res.body);
    expect(sheet.rows[0]).toEqual(exportHeaders(BUILDING_SHEET));
    const names = sheet.rows.slice(1).map((r) => r[0]);
    expect(names.sort()).toEqual(["Baraka Apartments", "Hodan Towers"]);
  });

  it("PLANTED: the export round-trips - its import columns are the template's, in the same order", async () => {
    /*
     * THE JOIN that makes ticket 03 possible: a company exports what it has, edits the file, and
     * feeds it back. If the export ever reordered or renamed a column, every row of that file would
     * be rejected and the person would have no idea why.
     */
    seedBuilding({ id: "b1", name: "Baraka Apartments" });
    const [template, exported] = await Promise.all([
      download("/sheets/buildings/template.xlsx"),
      download("/sheets/buildings/export.xlsx"),
    ]);
    const templateRow = (await readSheet(template.body)).rows[0];
    const exportRow = (await readSheet(exported.body)).rows[0];
    expect(exportRow.slice(0, templateRow.length)).toEqual(templateRow);
    expect(templateHeaders(BUILDING_SHEET)).toEqual(templateRow);
  });

  it("takes the list screen's filters", async () => {
    seedBuilding({ id: "b1", name: "Baraka Apartments", buildingKind: "RESIDENTIAL" });
    seedBuilding({ id: "b2", name: "Bakaaraha Shops", buildingKind: "COMMERCIAL" });

    const res = await download("/sheets/buildings/export.xlsx?buildingKind=COMMERCIAL");
    const names = (await readSheet(res.body)).rows.slice(1).map((r) => r[0]);
    expect(names).toEqual(["Bakaaraha Shops"]);
  });

  it("a filter the list would refuse is refused here, as JSON and not as an empty workbook", async () => {
    const res = await download("/sheets/buildings/export.xlsx?buildingKind=CASTLE");
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body.toString("utf8")).error).toHaveProperty("buildingKind");
  });

  it("a company with no buildings gets a workbook with its headers, not an error", async () => {
    const res = await download("/sheets/buildings/export.xlsx");
    expect(res.status).toBe(200);
    const sheet = await readSheet(res.body);
    expect(sheet.rows).toEqual([exportHeaders(BUILDING_SHEET)]);
  });

  it("an unknown sheet is a 404 here too", async () => {
    const res = await download("/sheets/no-such-thing/export.xlsx");
    expect([res.status, JSON.parse(res.body.toString("utf8")).code]).toEqual([404, "SHEET_NOT_FOUND"]);
  });
});
