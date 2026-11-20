import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import express from "express";

/**
 * THE SHEET ROUTES, THROUGH THE REAL ROUTER (item Z, tickets 01 to 03).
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

import { UserRole } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { listRoutes } from "@/test-support/express-routes";
import { BUILDING_SHEET } from "@/areas/core/excel/building.sheet";
import { UNIT_SHEET } from "@/areas/core/excel/unit.sheet";
import { TENANT_SHEET } from "@/areas/pm/excel/tenant.sheet";
import { UNIT_TYPE_SHEET } from "@/areas/core/excel/unit-type.sheet";
import { OWNERSHIP_SHEET } from "@/areas/pm/excel/ownership.sheet";
import { OWNER_SHEET } from "@/areas/pm/excel/owner.sheet";
import { exportHeaders, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { readSheet, writeWorkbook, type CellValue } from "@/kernel/excel/workbook";
import { XLSX_MEDIA_TYPE } from "@/areas/platform/excel/sheet-template.controller";
import { sheetAllowanceCheckerIsRegistered } from "@/areas/platform/excel/sheet-allowance-port";

const C = "665f0000000000000000c001";
/**
 * The caller these cases act as. A review found `role: "BUILDING_MANAGER"` here: not a role this
 * system has (the enum is GLOBAL_ADMIN, ADMIN, MANAGER, PROPERTY_OWNER, TENANT, UTILITY_ADMIN). The
 * manager cases passed because `authorize` refuses anything that is not ADMIN, so they pinned "an
 * unknown role is refused" while reading as "a manager is refused" - and I cited them as the latter
 * when closing a finding in ticket 06. The conclusion held on the real enum; the pin did not say so.
 *
 * Annotating the constant does not make typecheck the guard, and I wrote that it did before
 * checking: `tsconfig.json` excludes every `.test.ts` under `src`, so no test file here is typechecked and
 * vitest strips types without checking them. The guard is the PLANTED case below.
 */
interface Caller {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  companyId?: string | undefined;
}
const ADMIN: Caller = { id: "665f0000000000000000a001", email: "a@x.test", name: "Ayan", role: UserRole.ADMIN, companyId: C };
const MANAGER: Caller = { id: "665f0000000000000000a002", email: "m@x.test", name: "Maryan", role: UserRole.MANAGER, companyId: C };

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

describe("the roles these cases act as", () => {
  it("PLANTED: every role a caller here acts as is a role this system actually has", () => {
    /*
     * `role: "BUILDING_MANAGER"` sat in this file: not a role this system has. `authorize` refuses
     * every string that is not ADMIN, so the manager cases went green while pinning something weaker
     * than they read as - and I cited them as proof that a manager is refused when closing a finding
     * in ticket 06. The conclusion held on the real enum; this file did not say so. Test files are
     * excluded from tsc, so nothing else here would ever notice.
     */
    for (const caller of [ADMIN, MANAGER]) {
      expect(Object.values(UserRole), `${caller.name} acts as a role this system does not have`).toContain(caller.role);
    }
  });
});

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

/* ----------------------------------------------------------------- uploading a file (ticket 03) -- */

/** A multipart body by hand: this suite has no supertest, and one field is not much to build. */
function multipart(fileName: string, file: Buffer): { body: Buffer; contentType: string } {
  const boundary = `----sukaanSheets${Math.random().toString(36).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
      `Content-Type: ${XLSX_MEDIA_TYPE}\r\n\r\n`,
    "utf8",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return { body: Buffer.concat([head, file, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

function post(
  path: string,
  upload: { fileName: string; file: Buffer } | null,
  user: object = ADMIN,
): Promise<Downloaded> {
  const part = upload ? multipart(upload.fileName, upload.file) : null;
  return new Promise((resolve, reject) => {
    const req = http.request(
      new URL(`${base}${path}`),
      {
        method: "POST",
        headers: {
          "x-test-user": JSON.stringify(user),
          ...(part ? { "content-type": part.contentType, "content-length": String(part.body.length) } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on("error", reject);
    if (part) req.write(part.body);
    req.end();
  });
}

const json = (res: Downloaded) => JSON.parse(res.body.toString("utf8"));

describe("the import endpoints", () => {
  let HEADERS: string[];

  const row = (values: Record<string, CellValue>): CellValue[] => {
    const cells: CellValue[] = HEADERS.map(() => null);
    for (const [header, value] of Object.entries(values)) {
      const at = HEADERS.indexOf(header);
      if (at < 0) throw new Error(`no "${header}" column`);
      cells[at] = value;
    }
    return cells;
  };

  const fileOf = async (rows: CellValue[][]) =>
    writeWorkbook([{ name: BUILDING_SHEET.title, rows: [HEADERS, ...rows] }]);

  const countBuildings = () => h.db.asGlobalClient.building.count({ where: { companyId: C, isDeleted: false } });

  beforeAll(() => {
    HEADERS = templateHeaders(BUILDING_SHEET);
  });

  it("the composition root wired the plan allowance check, so the engine fails open nowhere", () => {
    /*
     * The port refuses when unregistered - a spreadsheet must not be the one way into this system
     * that ignores a paid limit. That makes "is it wired?" worth asserting against the REAL router,
     * which is what this test's app is built from.
     */
    expect(sheetAllowanceCheckerIsRegistered()).toBe(true);
  });

  it("a dry run says what would happen and writes nothing", async () => {
    const file = await fileOf([
      row({ "Building name": "Baraka Apartments", City: "Mogadishu", Floors: 4 }),
      row({ "Building name": "Hodan Towers", City: "Hargeisa" }),
    ]);
    const res = await post("/sheets/buildings/dry-run", { fileName: "my-buildings.xlsx", file });

    expect(res.status).toBe(200);
    const data = json(res).data;
    expect(data.willCreate).toBe(2);
    expect(data.rejected).toBe(0);
    expect(data.wouldCreate).toBe(true);
    expect(data.verdict).toMatch(/2 new buildings would be created/);
    expect(await countBuildings(), "a dry run creates nothing").toBe(0);
  });

  it("an import creates the buildings and says how many", async () => {
    const file = await fileOf([
      row({ "Building name": "Baraka Apartments", City: "Mogadishu", Floors: 4 }),
      row({ "Building name": "Hodan Towers" }),
    ]);
    const res = await post("/sheets/buildings/import", { fileName: "my-buildings.xlsx", file });

    expect(res.status).toBe(201);
    expect(json(res).data.created).toBe(2);
    expect(await countBuildings()).toBe(2);
  });

  it("PLANTED: one bad row and NOTHING is created", async () => {
    /*
     * The owner's ruling of 19 November, and the behaviour that replaces the tenant import's. Ten
     * good rows and two bad ones create nothing, so nobody ever works out which half landed.
     */
    const file = await fileOf([
      row({ "Building name": "Baraka Apartments" }),
      row({ "Building name": "Hodan Towers", "Year built": 1700 }),
      row({ "Building name": "Third Block" }),
    ]);
    const res = await post("/sheets/buildings/import", { fileName: "my-buildings.xlsx", file });

    expect(res.status).toBe(422);
    expect(json(res).code).toBe("ROWS_REJECTED");
    expect(json(res).error).toMatch(/Nothing was created/);
    expect(json(res).data.rows[0].row, "it names the row the person must fix").toBe(3);
    expect(await countBuildings(), "not even the two good rows").toBe(0);
  });

  it("PLANTED: create-only - the same file again rejects every row and changes nothing", async () => {
    const file = await fileOf([row({ "Building name": "Baraka Apartments", City: "Mogadishu" })]);
    expect((await post("/sheets/buildings/import", { fileName: "b.xlsx", file })).status).toBe(201);

    const again = await post("/sheets/buildings/import", { fileName: "b.xlsx", file });
    expect(again.status).toBe(422);
    expect(json(again).data.rows[0].reasons[0]).toMatch(/already a building called "Baraka Apartments"/);
    expect(await countBuildings(), "still one: an import cannot overwrite what is there").toBe(1);
  });

  it("the reject file is their whole file back, with a Reason column", async () => {
    const file = await fileOf([
      row({ "Building name": "Baraka Apartments" }),
      row({ "Building name": "Hodan Towers", "Year built": 1700 }),
    ]);
    const res = await post("/sheets/buildings/rejects.xlsx", { fileName: "my-buildings.xlsx", file });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe(XLSX_MEDIA_TYPE);
    expect(res.headers["content-disposition"]).toMatch(/filename="rejects-buildings-\d{4}-\d{2}-\d{2}\.xlsx"/);

    const sheet = await readSheet(res.body);
    // The Reason column is read BY INDEX, not with at(-1): a row whose later cells are blank is
    // trimmed on the way out, so at(-1) on the good row answers its building name. The file is
    // right either way; the assertion was not, and said so on the first run.
    const reasonAt = sheet.rows[0].length - 1;
    expect(sheet.rows[0][reasonAt]).toBe("Reason");
    expect(sheet.rows[1][0], "their rows, in their order").toBe("Baraka Apartments");
    expect(sheet.rows[1][reasonAt] ?? null, "the good row has no reason").toBeNull();
    expect(String(sheet.rows[2][reasonAt])).toMatch(/Year built/);

    const what = await readSheet(res.body, "What happened");
    expect(what.rows.flat().join(" ")).toMatch(/NOTHING WAS CREATED/);
  });

  it("a file-level refusal explains itself and validates no rows", async () => {
    const noName = await writeWorkbook([{ name: "Buildings", rows: [["City", "Floors"], ["Mogadishu", 4]] }]);
    const res = await post("/sheets/buildings/import", { fileName: "wrong.xlsx", file: noName });
    expect(res.status).toBe(422);
    expect(json(res).code).toBe("MISSING_COLUMN");
    expect(json(res).error).toMatch(/no "Building name" column/);
  });

  it("no file, a file that is not .xlsx, and bytes that are not a workbook, each said plainly", async () => {
    const none = await post("/sheets/buildings/dry-run", null);
    expect([none.status, json(none).code]).toEqual([400, "NO_FILE"]);

    const csv = await post("/sheets/buildings/dry-run", { fileName: "list.csv", file: Buffer.from("name\nBaraka") });
    expect([csv.status, json(csv).code]).toEqual([400, "NOT_XLSX"]);

    const renamed = await post("/sheets/buildings/dry-run", { fileName: "list.xlsx", file: Buffer.from("not a workbook") });
    expect([renamed.status, json(renamed).code]).toEqual([422, "NOT_A_SPREADSHEET"]);
  });

  it("an unknown sheet is a 404 on every one of them", async () => {
    const file = await fileOf([row({ "Building name": "Baraka Apartments" })]);
    for (const path of ["dry-run", "import", "rejects.xlsx"]) {
      const res = await post(`/sheets/nope/${path}`, { fileName: "b.xlsx", file });
      expect([path, res.status, json(res).code]).toEqual([path, 404, "SHEET_NOT_FOUND"]);
    }
  });

  it("PLANTED: a commit records WHO imported WHAT, and a dry run records nothing", async () => {
    /*
     * The ImportRun row had no test at all, and `byUserId` was written as `?? ""` - not a valid
     * ObjectId, so the write would have thrown and been swallowed by its own catch, leaving an
     * attribution row that silently never existed. A review found both. This is the case that would
     * have caught it.
     */
    const file = await fileOf([
      row({ "Building name": "Baraka Apartments" }),
      row({ "Building name": "Hodan Towers" }),
    ]);

    await post("/sheets/buildings/dry-run", { fileName: "my-buildings.xlsx", file });
    expect(await h.db.asGlobalClient.importRun.count({ where: { companyId: C } }), "a dry run changed nothing, so it records nothing").toBe(0);

    expect((await post("/sheets/buildings/import", { fileName: "my-buildings.xlsx", file })).status).toBe(201);

    const runs = await h.db.asGlobalClient.importRun.findMany({ where: { companyId: C } });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      sheetKey: "buildings",
      fileName: "my-buildings.xlsx",
      rowsInFile: 2,
      rowsCreated: 2,
      outcome: "CREATED",
      refusalCode: null,
      byUserId: ADMIN.id,
      byUserName: ADMIN.name,
    });
  });

  it("a refused file is recorded too, because somebody needs to find the attempt", async () => {
    const file = await fileOf([row({ "Building name": "Baraka Apartments", "Year built": 1700 })]);
    expect((await post("/sheets/buildings/import", { fileName: "bad.xlsx", file })).status).toBe(422);

    const runs = await h.db.asGlobalClient.importRun.findMany({ where: { companyId: C } });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ outcome: "REJECTED", rowsCreated: 0, refusalCode: "ROWS_REJECTED" });
  });

  it("each created building gets the audit entry its own importer wrote, not the controller's", async () => {
    /*
     * The controller used to write `entityType: "BUILDING"` itself, in a file whose own comment
     * promises one handler for every entity. The entry now comes from the importer, and this reads
     * it back from the trail.
     */
    const file = await fileOf([row({ "Building name": "Baraka Apartments" })]);
    await post("/sheets/buildings/import", { fileName: "my-buildings.xlsx", file });

    const logs = await h.db.asGlobalClient.auditLog.findMany({ where: { companyId: C, entityType: "BUILDING" } });
    expect(logs).toHaveLength(1);
    expect(logs[0].description).toMatch(/Created building: Baraka Apartments \(imported from a spreadsheet\)/);
    const metadata = logs[0].metadata as Record<string, unknown>;
    expect(metadata.importedFromRow, "which row of their file it came from").toBe(2);
    expect(metadata.fileName).toBe("my-buildings.xlsx");
    expect(metadata.importRunId, "and which import run made it").toBeTruthy();
  });

  it("the export route carries the scope middleware, so a manager's counts are the screen's", async () => {
    /*
     * Asserted on the REAL router rather than trusted: the units a manager's screen leaves out are
     * computed in the composition root and handed in, and that only happens if this middleware is
     * mounted. Tagged for exactly this, the way module-switch.ts tags its gates.
     */
    const sheetsRouter = (await import("@/routes/admin/sheets/Sheets.Routes")).default;
    const routes = listRoutes(sheetsRouter as never);
    const exportRoute = routes.find((r) => r.path.endsWith("export.xlsx"));
    expect(exportRoute, "the export route should exist").toBeDefined();
    expect(exportRoute!.chain.some((fn) => (fn as { sheetScope?: boolean }).sheetScope === true)).toBe(true);

    const templateRoute = routes.find((r) => r.path.endsWith("template.xlsx"));
    expect(
      templateRoute!.chain.some((fn) => (fn as { sheetScope?: boolean }).sheetScope === true),
      "the template needs no scope: it holds no records",
    ).toBe(false);
  });

  it("a building manager cannot import, because the parent router refuses them first", async () => {
    const file = await fileOf([row({ "Building name": "Baraka Apartments" })]);
    const res = await post("/sheets/buildings/import", { fileName: "b.xlsx", file }, MANAGER);
    expect(res.status).toBe(403);
    expect(await countBuildings()).toBe(0);
  });
});

describe("the units sheet, on the very same router", () => {
  /*
   * THE POINT OF THE ENGINE, measured. Units added a declaration, a source and an importer and NOT
   * ONE ROUTE: every case below drives the same five paths the buildings sheet drives, with a
   * different key in the URL.
   */
  let UNIT_HEADERS: string[];

  const unitRow = (values: Record<string, CellValue>): CellValue[] => {
    const cells: CellValue[] = UNIT_HEADERS.map(() => null);
    for (const [header, value] of Object.entries(values)) {
      const i = UNIT_HEADERS.indexOf(header);
      if (i < 0) throw new Error(`no "${header}" column`);
      cells[i] = value;
    }
    return cells;
  };

  const unitFileOf = async (rows: CellValue[][]) =>
    writeWorkbook([{ name: UNIT_SHEET.title, rows: [UNIT_HEADERS, ...rows] }]);

  const countUnits = () => h.db.asGlobalClient.unit.count({ where: { companyId: C, isDeleted: false } });

  beforeAll(() => {
    UNIT_HEADERS = templateHeaders(UNIT_SHEET);
  });

  beforeEach(() => {
    h.db.seed("building", {
      id: "b1",
      companyId: C,
      name: "Baraka Apartments",
      floors: 4,
      isDeleted: false,
      isActive: true,
      amenities: [],
    });
  });

  it("has its own template, from its own declaration", async () => {
    const res = await download("/sheets/units/template.xlsx");
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="units-template.xlsx"');

    const sheet = await readSheet(res.body);
    expect(sheet.name).toBe("Units");
    expect(sheet.rows[0]).toEqual(templateHeaders(UNIT_SHEET));
    expect(sheet.rows[0][0], "the building comes first, because a unit cannot be placed without it").toBe("Building");
  });

  it("PLANTED: no money column reaches the units template, however the form is shaped", async () => {
    /*
     * The form accepts five rents and a service-charge override on a unit. None of them may arrive
     * by spreadsheet in v1, and this reads the file a person would actually open.
     */
    const res = await download("/sheets/units/template.xlsx");
    const headers = (await readSheet(res.body)).rows[0].map((c) => String(c ?? "").toLowerCase());
    expect(headers.filter((x) => /rent|charge|fee|deposit|price|amount/.test(x))).toEqual([]);
  });

  it("exports the register, with the building as a name", async () => {
    h.db.seed("unit", {
      id: "u1",
      companyId: C,
      buildingId: "b1",
      unitNumber: "A-101",
      floorNumber: 1,
      isDeleted: false,
    });

    const res = await download("/sheets/units/export.xlsx");
    expect(res.status).toBe(200);
    const sheet = await readSheet(res.body);
    expect(sheet.rows[1][0]).toBe("Baraka Apartments");
    expect(sheet.rows[1][1]).toBe("A-101");
  });

  it("imports units that name their building, and says how many", async () => {
    const file = await unitFileOf([
      unitRow({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1 }),
      unitRow({ Building: "baraka apartments", "Unit number": "A-102", Floor: 2 }),
    ]);
    const res = await post("/sheets/units/import", { fileName: "units.xlsx", file });

    expect(res.status).toBe(201);
    expect(json(res).data.created).toBe(2);
    expect(await countUnits()).toBe(2);
  });

  it("PLANTED: a building nobody has stops the whole file, and nothing is created", async () => {
    const file = await unitFileOf([
      unitRow({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1 }),
      unitRow({ Building: "Barakah Apartments", "Unit number": "A-102", Floor: 2 }),
    ]);
    const res = await post("/sheets/units/import", { fileName: "units.xlsx", file });

    expect(res.status).toBe(422);
    expect(json(res).code).toBe("ROWS_REJECTED");
    expect(json(res).data.rows[0].reasons[0]).toMatch(/no building called "Barakah Apartments"/);
    expect(json(res).data.rows[0].reasons[0], "and the near match, which is the fix").toMatch(/Did you mean/);
    expect(await countUnits(), "not even the row that resolved").toBe(0);
  });

  it("records the run and the audit entry under UNIT, not under BUILDING", async () => {
    const file = await unitFileOf([unitRow({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1 })]);
    await post("/sheets/units/import", { fileName: "units.xlsx", file });

    const runs = await h.db.asGlobalClient.importRun.findMany({ where: { companyId: C } });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ sheetKey: "units", rowsCreated: 1, outcome: "CREATED" });

    const logs = await h.db.asGlobalClient.auditLog.findMany({ where: { companyId: C, entityType: "UNIT" } });
    expect(logs).toHaveLength(1);
    expect(logs[0].description).toMatch(/Created unit A-101 \(imported from a spreadsheet\)/);
    expect((logs[0].metadata as Record<string, unknown>).unitNumber).toBe("A-101");
  });

  it("units are never counted against a plan, so a file of them asks no allowance", async () => {
    /*
     * The owner's un-record ruling of 16 November: units are free and never counted. The importer
     * says so by naming no allowance resource, and this is the case that notices if one appears.
     */
    const registered = (await import("@/areas/platform/excel/sheet-registry")).sheet("units");
    expect(registered?.importer.allowanceResource).toBeNull();
  });
});

describe("the tenants sheet: a Module's sheet on the same router", () => {
  /*
   * The first sheet platform cannot import. It reaches the engine because the composition root hands
   * it in, and these cases prove the handing works through the real router rather than only in the
   * registry's own test.
   */
  let TENANT_HEADERS: string[];

  const tenantRow = (values: Record<string, CellValue>): CellValue[] => {
    const cells: CellValue[] = TENANT_HEADERS.map(() => null);
    for (const [header, value] of Object.entries(values)) {
      const i = TENANT_HEADERS.indexOf(header);
      if (i < 0) throw new Error(`no "${header}" column`);
      cells[i] = value;
    }
    return cells;
  };

  const tenantFileOf = async (rows: CellValue[][]) =>
    writeWorkbook([{ name: TENANT_SHEET.title, rows: [TENANT_HEADERS, ...rows] }]);

  const countTenants = () => h.db.asGlobalClient.tenant.count({ where: { companyId: C, isDeleted: false } });

  beforeAll(() => {
    TENANT_HEADERS = templateHeaders(TENANT_SHEET);
  });

  it("has its own template, which came from pm", async () => {
    const res = await download("/sheets/tenants/template.xlsx");
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="tenants-template.xlsx"');

    const sheet = await readSheet(res.body);
    expect(sheet.name).toBe("Tenants");
    expect(sheet.rows[0]).toEqual(templateHeaders(TENANT_SHEET));
    expect(sheet.rows[0][0]).toBe("Full name");
  });

  it("the instructions say what a duplicate is matched on, including the phoneless case", async () => {
    const res = await download("/sheets/tenants/template.xlsx");
    const text = (await readSheet(res.body, "Instructions")).rows
      .flat()
      .filter((c): c is string => typeof c === "string")
      .join("\n");
    expect(text).toMatch(/a phone number you already have/);
    expect(text).toMatch(/for a row with no phone, a name with no phone/);
  });

  it("imports them, and creates the Person each one must have", async () => {
    const file = await tenantFileOf([
      tenantRow({ "Full name": "Ahmed Yusuf", Phone: "+252615000000" }),
      tenantRow({ "Full name": "Fadumo Ali" }),
    ]);
    const res = await post("/sheets/tenants/import", { fileName: "tenants.xlsx", file });

    expect(res.status).toBe(201);
    expect(json(res).data.created).toBe(2);
    expect(await countTenants()).toBe(2);
    expect(await h.db.asGlobalClient.person.count({ where: { companyId: C } })).toBe(2);
  });

  it("PLANTED: a phone somebody already has stops the whole file", async () => {
    h.db.seed("tenant", {
      id: "t1",
      companyId: C,
      displayName: "Ahmed Yusuf",
      contactPhone: "+252615000000",
      isDeleted: false,
      isActive: true,
    });

    const file = await tenantFileOf([
      tenantRow({ "Full name": "Fadumo Ali", Phone: "+252615000001" }),
      tenantRow({ "Full name": "Ahmed Y", Phone: "252 615 000 000" }),
    ]);
    const res = await post("/sheets/tenants/import", { fileName: "tenants.xlsx", file });

    expect(res.status).toBe(422);
    expect(json(res).data.rows[0].reasons[0]).toMatch(/Ahmed Yusuf already has the phone number/);
    expect(await countTenants(), "the one that resolved is not created either").toBe(1);
  });

  it("exports the people back, and refuses a filter it cannot honour", async () => {
    h.db.seed("tenant", {
      id: "t1",
      companyId: C,
      displayName: "Ahmed Yusuf",
      contactPhone: "+252615000000",
      isDeleted: false,
      isActive: true,
    });

    const res = await download("/sheets/tenants/export.xlsx");
    expect(res.status).toBe(200);
    expect((await readSheet(res.body)).rows[1][0]).toBe("Ahmed Yusuf");

    const refused = await download("/sheets/tenants/export.xlsx?buildingId=b1");
    expect(refused.status).toBe(400);
    expect(JSON.parse(refused.body.toString("utf8")).error).toHaveProperty("buildingId");
  });

  it("records the run under tenants and the audit entry under TENANT", async () => {
    const file = await tenantFileOf([tenantRow({ "Full name": "Ahmed Yusuf", Phone: "+252615000000" })]);
    await post("/sheets/tenants/import", { fileName: "tenants.xlsx", file });

    const runs = await h.db.asGlobalClient.importRun.findMany({ where: { companyId: C } });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ sheetKey: "tenants", rowsCreated: 1, outcome: "CREATED" });

    const logs = await h.db.asGlobalClient.auditLog.findMany({ where: { companyId: C, entityType: "TENANT" } });
    expect(logs).toHaveLength(1);
    expect(logs[0].description).toMatch(/Created tenant Ahmed Yusuf \(imported from a spreadsheet\)/);
  });
});

describe("the unit types sheet: the fourth key on one router", () => {
  let TYPE_HEADERS: string[];

  const typeRow = (values: Record<string, CellValue>): CellValue[] => {
    const cells: CellValue[] = TYPE_HEADERS.map(() => null);
    for (const [header, value] of Object.entries(values)) {
      const i = TYPE_HEADERS.indexOf(header);
      if (i < 0) throw new Error(`no "${header}" column`);
      cells[i] = value;
    }
    return cells;
  };

  const typeFileOf = async (rows: CellValue[][]) =>
    writeWorkbook([{ name: UNIT_TYPE_SHEET.title, rows: [TYPE_HEADERS, ...rows] }]);

  beforeAll(() => {
    TYPE_HEADERS = templateHeaders(UNIT_TYPE_SHEET);
  });

  it("PLANTED: its template carries no service charge rate, which is the money on this record", async () => {
    const res = await download("/sheets/unit-types/template.xlsx");
    expect(res.status).toBe(200);
    const headers = (await readSheet(res.body)).rows[0].map((c) => String(c ?? "").toLowerCase());
    expect(headers.filter((x) => /charge|rate|rent|fee/.test(x))).toEqual([]);
  });

  it("imports the catalogue the units sheet will match against", async () => {
    const file = await typeFileOf([typeRow({ Name: "2 Bed Deluxe", Rooms: 2 }), typeRow({ Name: "Studio" })]);
    const res = await post("/sheets/unit-types/import", { fileName: "types.xlsx", file });

    expect(res.status).toBe(201);
    expect(json(res).data.created).toBe(2);
    expect(await h.db.asGlobalClient.unitType.count({ where: { companyId: C, isDeleted: false } })).toBe(2);
  });

  it("a name the catalogue already has stops the whole file", async () => {
    h.db.seed("unitType", { id: "t1", companyId: C, name: "Studio", isDeleted: false, isActive: true });
    const file = await typeFileOf([typeRow({ Name: "2 Bed Deluxe" }), typeRow({ Name: "studio" })]);
    const res = await post("/sheets/unit-types/import", { fileName: "types.xlsx", file });

    expect(res.status).toBe(422);
    expect(await h.db.asGlobalClient.unitType.count({ where: { companyId: C, isDeleted: false } })).toBe(1);
  });

  it("and a units file can then name one of them", async () => {
    /*
     * The two sheets meeting, which is the whole reason this half of ticket 07 was worth building:
     * the catalogue goes in by spreadsheet, and the units sheet resolves against what it created.
     */
    h.db.seed("building", {
      id: "b1",
      companyId: C,
      name: "Baraka Apartments",
      floors: 4,
      isDeleted: false,
      isActive: true,
      amenities: [],
    });
    const types = await typeFileOf([typeRow({ Name: "2 Bed Deluxe", Rooms: 2 })]);
    expect((await post("/sheets/unit-types/import", { fileName: "types.xlsx", file: types })).status).toBe(201);

    const unitHeaders = templateHeaders(UNIT_SHEET);
    const cells: CellValue[] = unitHeaders.map(() => null);
    cells[unitHeaders.indexOf("Building")] = "Baraka Apartments";
    cells[unitHeaders.indexOf("Unit number")] = "A-101";
    cells[unitHeaders.indexOf("Floor")] = 1;
    cells[unitHeaders.indexOf("Unit type")] = "2 bed deluxe";
    const units = await writeWorkbook([{ name: UNIT_SHEET.title, rows: [unitHeaders, cells] }]);

    const res = await post("/sheets/units/import", { fileName: "units.xlsx", file: units });
    expect(res.status).toBe(201);
    const [unit] = await h.db.asGlobalClient.unit.findMany({ where: { companyId: C } });
    expect(unit.unitType, "the catalogue's spelling, from the type the sheet created").toBe("2 Bed Deluxe");
  });
});

describe("the unit owners sheet: the round trip, end to end", () => {
  const seedUnits = () => {
    h.db.seed("building", { id: "b1", companyId: C, name: "Baraka Apartments", floors: 4, isDeleted: false, isActive: true, amenities: [] });
    h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "A-101", floorNumber: 1, isDeleted: false });
    h.db.seed("unit", { id: "u2", companyId: C, buildingId: "b1", unitNumber: "A-102", floorNumber: 1, isDeleted: false });
    h.db.seed("user", {
      id: "o1",
      companyId: C,
      name: "Amina Yusuf",
      email: "amina@example.test",
      phone: "+252615000111",
      role: "PROPERTY_OWNER",
      isDeleted: false,
      isActive: true,
    });
  };

  const ownerships = () => h.db.asGlobalClient.ownership.findMany({ where: { companyId: C } });

  it("PLANTED: its template offers four columns and not one of them is money", async () => {
    const res = await download("/sheets/unit-owners/template.xlsx");
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="unit-owners-template.xlsx"');

    const headers = (await readSheet(res.body)).rows[0].map((c) => String(c ?? ""));
    expect(headers).toEqual(templateHeaders(OWNERSHIP_SHEET));
    expect(headers.filter((x) => /rent|fee|charge|balance|amount|deposit/i.test(x))).toEqual([]);
  });

  it("PLANTED: the export lists a unit with nobody against it, which is the file a person fills in", async () => {
    seedUnits();
    const res = await download("/sheets/unit-owners/export.xlsx?unassignedOnly=true");

    expect(res.status).toBe(200);
    const sheet = await readSheet(res.body);
    expect(sheet.rows[0].map((c) => String(c ?? ""))).toEqual(exportHeaders(OWNERSHIP_SHEET));
    expect(sheet.rows.slice(1).map((r) => r[1])).toEqual(["A-101", "A-102"]);
  });

  it("PLANTED: the exported file, with two cells typed in, is the file that imports", async () => {
    /*
     * THE WHOLE POINT OF TICKET 06, driven through the real routes: download every unit with no
     * owner, type an email and a date beside ONE of them, upload the same file back. The row nobody
     * touched is left alone - it is not a rejection - so the file does not have to be cut down first,
     * and under the whole-file ruling that is the difference between this working and not.
     */
    seedUnits();
    const exported = await download("/sheets/unit-owners/export.xlsx?unassignedOnly=true");
    const rows = (await readSheet(exported.body)).rows.map((r) => [...r]);

    const emailAt = exportHeaders(OWNERSHIP_SHEET).indexOf("Owner email");
    const sinceAt = exportHeaders(OWNERSHIP_SHEET).indexOf("Owned since");
    const a101 = rows.findIndex((r) => r[1] === "A-101");
    rows[a101][emailAt] = "amina@example.test";
    rows[a101][sinceAt] = new Date("2019-04-03T00:00:00.000Z");

    const filled = await writeWorkbook([{ name: OWNERSHIP_SHEET.title, rows }]);

    const dry = await post("/sheets/unit-owners/dry-run", { fileName: "unit-owners.xlsx", file: filled });
    expect(dry.status).toBe(200);
    expect(json(dry).data.willCreate).toBe(1);
    expect(json(dry).data.rejected, "the untouched row is not a rejection").toBe(0);
    expect(json(dry).data.rowsInFile).toBe(2);
    /*
     * The export's own extra columns come back as ignored, and that is worth pinning rather than
     * tidying away: it is how somebody who edited the Share column learns that their edit did
     * nothing. The engine promises "extra columns are ignored" on the Instructions tab, and this is
     * that promise met by the one file people will upload most.
     */
    expect(json(dry).data.ignoredHeaders).toEqual(["Owner name", "Owner phone", "Owned until", "Share"]);

    const res = await post("/sheets/unit-owners/import", { fileName: "unit-owners.xlsx", file: filled });
    expect(res.status).toBe(201);
    expect(json(res).data.created).toBe(1);

    const [own] = await ownerships();
    expect(own.unitId).toBe("u1");
    expect(own.ownerId).toBe("o1");
    expect(own.ownerShare).toBe(10_000);
    expect(own.isActive).toBe(true);
  });

  it("PLANTED: a unit that already has an owner stops the whole file, and that ownership is untouched", async () => {
    /*
     * The money case through the route. openOwnership would have ended Amina's ownership on the
     * row's date, closed its Management Mandate and frozen the fee terms on it (ADR-025).
     */
    seedUnits();
    h.db.seed("user", { id: "o2", companyId: C, name: "Faisal Omar", email: "faisal@example.test", role: "PROPERTY_OWNER", isDeleted: false, isActive: true });
    h.db.seed("ownership", {
      id: "own1",
      companyId: C,
      unitId: "u1",
      ownerId: "o1",
      ownerShare: 10_000,
      startDate: new Date("2018-01-01T00:00:00.000Z"),
      endDate: null,
      isActive: true,
      isDeleted: false,
    });

    const headers = templateHeaders(OWNERSHIP_SHEET);
    const cells: CellValue[] = headers.map(() => null);
    cells[headers.indexOf("Building")] = "Baraka Apartments";
    cells[headers.indexOf("Unit number")] = "A-101";
    cells[headers.indexOf("Owner email")] = "faisal@example.test";
    cells[headers.indexOf("Owned since")] = new Date("2020-01-01T00:00:00.000Z");
    const file = await writeWorkbook([{ name: OWNERSHIP_SHEET.title, rows: [headers, cells] }]);

    const res = await post("/sheets/unit-owners/import", { fileName: "unit-owners.xlsx", file });
    expect(res.status).toBe(422);
    expect(json(res).data.rows[0].reasons.join(" ")).toContain("Amina Yusuf");

    const all = await ownerships();
    expect(all).toHaveLength(1);
    expect(all[0].ownerId, "nobody's ownership was ended by a spreadsheet").toBe("o1");
    expect(all[0].isActive).toBe(true);
  });

  it("an owner who is not on the system is refused, and the file says a login cannot be created here", async () => {
    seedUnits();
    const headers = templateHeaders(OWNERSHIP_SHEET);
    const cells: CellValue[] = headers.map(() => null);
    cells[headers.indexOf("Building")] = "Baraka Apartments";
    cells[headers.indexOf("Unit number")] = "A-102";
    cells[headers.indexOf("Owner email")] = "stranger@example.test";
    cells[headers.indexOf("Owned since")] = new Date("2020-01-01T00:00:00.000Z");
    const file = await writeWorkbook([{ name: OWNERSHIP_SHEET.title, rows: [headers, cells] }]);

    const res = await post("/sheets/unit-owners/import", { fileName: "unit-owners.xlsx", file });
    expect(res.status).toBe(422);
    expect(json(res).data.rows[0].reasons.join(" ")).toContain("cannot create a login");
    expect(await ownerships()).toEqual([]);
  });

  it("a file where every row was left alone creates nothing and says so, rather than failing", async () => {
    /*
     * Worth pinning because it is the one answer that reads oddly: the upload succeeded, nothing was
     * wrong, and nothing happened. "0 new unit owners created" is the honest report of that.
     */
    seedUnits();
    const exported = await download("/sheets/unit-owners/export.xlsx?unassignedOnly=true");
    const rows = (await readSheet(exported.body)).rows.map((r) => [...r]);
    const untouched = await writeWorkbook([{ name: OWNERSHIP_SHEET.title, rows }]);

    const res = await post("/sheets/unit-owners/import", { fileName: "unit-owners.xlsx", file: untouched });
    expect(res.status).toBe(201);
    expect(json(res).data.created).toBe(0);
    expect(json(res).data.verdict).toBe("0 new unit owners created.");
    expect(await ownerships()).toEqual([]);
  });
});

describe("the owners sheet: the people the unit owners sheet refuses rows for", () => {
  const ownerHeaders = () => templateHeaders(OWNER_SHEET);

  const ownerRow = (values: Record<string, CellValue>): CellValue[] => {
    const headers = ownerHeaders();
    const cells: CellValue[] = headers.map(() => null);
    for (const [header, value] of Object.entries(values)) {
      const i = headers.indexOf(header);
      if (i < 0) throw new Error(`no "${header}" column`);
      cells[i] = value;
    }
    return cells;
  };

  it("PLANTED: its template has no password column, and its instructions state its own smaller limit", async () => {
    /*
     * The limit is the sheet's, not the engine's: hashing one password costs about a sixth of a
     * second, so 2000 rows would hold the request for five minutes. The number a person reads before
     * they paste has to be the number enforced when they upload, which is why `maxRows` is declared
     * on the sheet and read by both.
     */
    const res = await download("/sheets/owners/template.xlsx");
    expect(res.status).toBe(200);

    const sheets = await readSheet(res.body, "Instructions");
    const said = sheets.rows.map((r) => r.map((c) => String(c ?? "")).join(" ")).join("\n");
    expect(said).toContain("up to 250 rows");

    const data = await readSheet(res.body);
    expect(data.rows[0].map((c) => String(c ?? ""))).toEqual(["Full name", "Email", "Phone"]);
    /*
     * No COLUMN is a password - which is not the same as the word never appearing: the Email
     * column's help says that is where the invitation to set a password is sent, and a person
     * filling the sheet in needs to be told that.
     */
    expect(sheets.rows.map((r) => String(r[0] ?? "").toLowerCase())).not.toContain("password");
  });

  it("PLANTED: owners go in, and then a unit owners file can name one of them", async () => {
    /*
     * THE TWO SHEETS MEETING, which is the whole reason the second half of ticket 06 was worth
     * building: the unit owners sheet refuses a row naming somebody who is not on the system, and
     * this is the sheet that puts them there. Both through the real routes, in the order a person
     * would use them.
     */
    h.db.seed("building", { id: "b1", companyId: C, name: "Baraka Apartments", floors: 4, isDeleted: false, isActive: true, amenities: [] });
    h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "A-101", floorNumber: 1, isDeleted: false });

    const owners = await writeWorkbook([
      { name: OWNER_SHEET.title, rows: [ownerHeaders(), ownerRow({ "Full name": "Amina Yusuf", Email: "amina@example.test" })] },
    ]);
    const made = await post("/sheets/owners/import", { fileName: "owners.xlsx", file: owners });
    expect(made.status).toBe(201);
    expect(json(made).data.created).toBe(1);

    const linkHeaders = templateHeaders(OWNERSHIP_SHEET);
    const cells: CellValue[] = linkHeaders.map(() => null);
    cells[linkHeaders.indexOf("Building")] = "Baraka Apartments";
    cells[linkHeaders.indexOf("Unit number")] = "A-101";
    cells[linkHeaders.indexOf("Owner email")] = "AMINA@example.test";
    cells[linkHeaders.indexOf("Owned since")] = new Date("2019-04-03T00:00:00.000Z");
    const links = await writeWorkbook([{ name: OWNERSHIP_SHEET.title, rows: [linkHeaders, cells] }]);

    const linked = await post("/sheets/unit-owners/import", { fileName: "unit-owners.xlsx", file: links });
    expect(linked.status, "the owner the first file created, named by email in the second").toBe(201);

    const [own] = await h.db.asGlobalClient.ownership.findMany({ where: { companyId: C } });
    const [owner] = await h.db.asGlobalClient.user.findMany({ where: { companyId: C, role: "PROPERTY_OWNER" } });
    expect(own.ownerId).toBe(owner.id);
    expect(own.ownerShare).toBe(10_000);
  });

  it("PLANTED: a file with more rows than this sheet takes is refused, and says the sheet's number", async () => {
    const rows = Array.from({ length: 251 }, (_, i) =>
      ownerRow({ "Full name": `Owner ${i}`, Email: `owner${i}@example.test` }),
    );
    const file = await writeWorkbook([{ name: OWNER_SHEET.title, rows: [ownerHeaders(), ...rows] }]);

    const res = await post("/sheets/owners/dry-run", { fileName: "owners.xlsx", file });
    expect(res.status).toBe(422);
    expect(json(res).code).toBe("TOO_MANY_ROWS");
    expect(json(res).error).toContain("250 is the most");
    expect(await h.db.asGlobalClient.user.count({ where: { companyId: C, role: "PROPERTY_OWNER" } })).toBe(0);
  });

  it("the other sheets keep the engine's limit, so one sheet asking for less does not lower them all", async () => {
    const res = await download("/sheets/buildings/template.xlsx");
    const said = (await readSheet(res.body, "Instructions")).rows.map((r) => r.map((c) => String(c ?? "")).join(" ")).join("\n");
    expect(said).toContain("up to 2000 rows");
  });
});
