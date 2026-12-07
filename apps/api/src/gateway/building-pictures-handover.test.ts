import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #107 (P2-09, B2/B3): THE BUILDING PICTURE UPLOADS - POST /buildings/upload/:buildingId/image (the cover)
 * and .../gallery - ON THEIR THREE REGISTRATIONS, ANSWER EXACTLY WHAT EXPRESS ANSWERED - RAW BYTES. The admin
 * /buildings router, the manager /buildings router and the legacy admin /branches alias (Building.Routes.ts
 * buildCoreRoutes) all served uploadBuildingImage and uploadBuildingGallery behind the route's own multer and
 * content check; all six left Express in one change, so no twin stays live. The shape of
 * building-put-handover.test.ts, with multipart bodies built here.
 *
 * The reference is a RECORDING (ADR-057), not a live twin: `__recordings__/building-pictures.json` was written by
 * THIS file at the pinned ref - the last commit with the Express routes - from the legacy app served directly
 * (`http.createServer(app)`), after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_BUILDING_PICTURES=1 npx vitest run src/gateway/building-pictures-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status message,
 * every raw header IN WIRE ORDER (only `Date` masked), the body byte for byte, and the rows the request left (the
 * Building's imageUrl and the Documents, each picture a data URL: no object store is configured here). It also
 * holds what the write comparator cannot send - a picture over each size limit (built in memory), a file the
 * content check refuses, a type multer's filter refuses, a truncated form - and the manager twins.
 *
 * Every scenario starts from a freshly seeded in-memory database (src/test-support/fake-prisma.ts) and runs in a
 * fixed order on ONE app instance per arm, so the rate limiter's counts are the same at each step on the recording
 * and on the replay. A real JWT is minted per actor, so the REAL authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "building-pictures-handover-test-secret-32-ch";
  for (const k of ["DO_SPACES_ACCESS_KEY_ID", "DO_SPACES_SECRET_ACCESS_KEY", "DO_SPACES_BUCKET", "DO_SPACES_ENDPOINT"]) delete process.env[k];
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("nanoid", () => ({ nanoid: () => "fixed-nanoid" }));
vi.mock("whatsapp-web.js", () => {
  class Client {
    on() {
      return this;
    }
    async initialize() {
      throw new Error("no browser in the gateway test");
    }
    async destroy() {}
    async logout() {}
  }
  class LocalAuth {}
  class MessageMedia {}
  return { Client, LocalAuth, MessageMedia, default: { Client, LocalAuth, MessageMedia } };
});
vi.mock("child_process", async (importActual) => {
  const actual = await importActual<typeof import("child_process")>();
  const execSync = () => Buffer.alloc(0);
  return { ...actual, execSync, default: { ...actual, execSync } };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { comparable, send, startArms, type Arms, type RawAnswer, type RawRequest } from "@/test-support/gateway-arms";

const RECORDING = path.join(__dirname, "__recordings__", "building-pictures.json");
const RECORD = process.env.P2_RECORD_BUILDING_PICTURES === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B = "665f0000000000000000b001"; // the manager's
const B_GONE = "665f0000000000000000b002";
const B_OTHER = "665f0000000000000000b003"; // live, not the manager's
const B_ELSEWHERE = "665f0000000000000000b005"; // another Company's
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  adminOff: { id: "665f0000000000000000a003", email: "off@x.test", name: "Omar", role: "ADMIN", companyId: C_OFF },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  managerUnassigned: { id: "665f0000000000000000a005", email: "unassigned@x.test", name: "Hodan", role: "MANAGER", companyId: C },
  managerGone: { id: "665f0000000000000000a006", email: "gone@x.test", name: "Guled", role: "MANAGER", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
};
type Actor = keyof typeof users;

function fresh() {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B_GONE, companyId: C, name: "Demolished", isDeleted: true, isActive: false });
  h.db.seed("building", { id: B_OTHER, companyId: C, name: "Bakara Plaza", imageUrl: "https://example.invalid/old.png", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B_ELSEWHERE, companyId: C_OFF, name: "Elsewhere", isDeleted: false, isActive: true });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a02", companyId: C, userId: users.managerGone.id, buildingId: B_GONE, role: "MANAGER", isActive: true, isDeleted: false });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

// A 1x1 PNG, and two pictures over the limits: the PNG's bytes padded to just past 2 MB and 5 MB (built in memory).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
const PNG_2 = Buffer.concat([PNG, Buffer.from("second")]);
const padded = (bytes: number) => Buffer.concat([PNG, Buffer.alloc(bytes - PNG.length)]);
type Part = { name: string; value?: string; file?: Buffer; filename?: string; type?: string };
const pic = (name: string, filename = "front.png", file = PNG, type = "image/png"): Part => ({ name, file, filename, type });
const BOUNDARY = "----p2-107-pictures-boundary";
function multipart(parts: Part[]): Buffer {
  const chunks: Buffer[] = [];
  for (const p of parts) {
    const disposition = p.file ? `form-data; name="${p.name}"; filename="${p.filename}"` : `form-data; name="${p.name}"`;
    chunks.push(Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: ${disposition}\r\n${p.file ? `Content-Type: ${p.type}\r\n` : ""}\r\n`));
    chunks.push(p.file ?? Buffer.from(p.value ?? ""));
    chunks.push(Buffer.from("\r\n"));
  }
  chunks.push(Buffer.from(`--${BOUNDARY}--\r\n`));
  return Buffer.concat(chunks);
}

type Scenario = { name: string; actor?: Actor | null; token?: "valid" | "expired" | "bad-signature"; method?: string; path: string; headers?: Record<string, string>; parts?: Part[]; raw?: Buffer | string; contentType?: string; json?: unknown; faultOn?: string };
const up = (mount: "admin" | "branch" | "manager", kind: "image" | "gallery", id: string) =>
  `${{ admin: "/api/v1/admin/buildings", branch: "/api/v1/admin/branches", manager: "/api/v1/manager/buildings" }[mount]}/upload/${id}/${kind}`;
const CAPTION: Part = { name: "caption", value: "Front, from the road" };

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  { name: "cover 200, allowed Origin: a BUILDING_COVER Document and the Building's imageUrl, a data URL", actor: "admin", path: up("admin", "image", B), parts: [CAPTION, pic("image")], headers: { origin: ORIGIN } },
  { name: "cover 200 under the field name file, replacing an old cover", actor: "admin", path: up("admin", "image", B_OTHER), parts: [pic("file", "Front.png")] },
  { name: "cover 200: the first of logo and image is taken", actor: "admin", path: up("admin", "image", B), parts: [pic("logo", "logo.png", PNG_2), pic("image")] },
  { name: "cover 200: a PNG declared as JPEG is corrected by the content check before the handler", actor: "admin", path: up("admin", "image", B), parts: [pic("image", "front.jpg", PNG, "image/jpeg")] },
  { name: "cover 200 behind a proxy (no audit row is written)", actor: "admin", path: up("admin", "image", B), parts: [pic("image")], headers: { "x-forwarded-for": "203.0.113.7" } },
  { name: "cover 400 a form with no picture", actor: "admin", path: up("admin", "image", B), parts: [CAPTION] },
  { name: "cover 400 a gallery part only", actor: "admin", path: up("admin", "image", B), parts: [pic("gallery")] },
  { name: "cover 400 a JSON body: multer passes it by, no part", actor: "admin", path: up("admin", "image", B), json: { image: "x" } },
  { name: "cover 400 a cover over 5 MB", actor: "admin", path: up("admin", "image", B), parts: [pic("image", "huge.png", padded(5 * 1024 * 1024 + 1))] },
  { name: "cover 200 a cover of exactly 5 MB (kept as a fallback URL: over the data-URL limit)", actor: "admin", path: up("admin", "image", B), parts: [pic("image", "edge.png", padded(5 * 1024 * 1024))] },
  { name: "cover 400 INVALID_FILE_CONTENT: PNG bytes declared a PDF", actor: "admin", path: up("admin", "image", B), parts: [pic("image", "front.pdf", PNG, "application/pdf")] },
  { name: "cover 500 a GIF refused by multer's filter (the legacy global handler)", actor: "admin", path: up("admin", "image", B), parts: [pic("image", "anim.gif", PNG, "image/gif")] },
  { name: "cover 500 a truncated form (multer's error, the legacy global handler)", actor: "admin", path: up("admin", "image", B), raw: multipart([pic("image")]).subarray(0, 120), contentType: `multipart/form-data; boundary=${BOUNDARY}` },
  { name: "cover 404 soft-deleted Building", actor: "admin", path: up("admin", "image", B_GONE), parts: [pic("image")] },
  { name: "cover 404 another Company's Building", actor: "admin", path: up("admin", "image", B_ELSEWHERE), parts: [pic("image")] },
  { name: "cover 404 an id that is not an ObjectId", actor: "admin", path: up("admin", "image", "not-an-id"), parts: [pic("image")] },
  { name: "cover 400, user has no company", actor: "adminNoCompany", path: up("admin", "image", B), parts: [pic("image")] },
  { name: "cover 500 the Document write fails: the Building's imageUrl is not set", actor: "admin", path: up("admin", "image", B), parts: [pic("image")], faultOn: "document" },
  { name: "cover 500, disallowed Origin answered by the legacy error middleware", actor: "admin", path: up("admin", "image", B), parts: [pic("image")], headers: { origin: "https://not-allowed.example" } },
  { name: "gallery 200 two pictures, allowed Origin: one BUILDING_GALLERY Document each, in part order", actor: "admin", path: up("admin", "gallery", B), parts: [pic("gallery", "lobby.png"), pic("gallery", "roof.png", PNG_2)], headers: { origin: ORIGIN } },
  { name: "gallery 200 under gallery_, document_ and file; an image part is not one", actor: "admin", path: up("admin", "gallery", B), parts: [pic("gallery_1", "a.png"), pic("image", "cover.png"), pic("document_2", "b.png"), pic("file", "c.png")] },
  { name: "gallery 400 no gallery part", actor: "admin", path: up("admin", "gallery", B), parts: [pic("image")] },
  { name: "gallery 400 a picture over 2 MB, named; nothing stored", actor: "admin", path: up("admin", "gallery", B), parts: [pic("gallery", "ok.png"), pic("gallery", "huge.png", padded(2 * 1024 * 1024 + 1))] },
  { name: "gallery 404 soft-deleted Building", actor: "admin", path: up("admin", "gallery", B_GONE), parts: [pic("gallery")] },
  { name: "gallery 500 the Document write fails", actor: "admin", path: up("admin", "gallery", B), parts: [pic("gallery")], faultOn: "document" },
  { name: "branch cover 200", actor: "admin", path: up("branch", "image", B), parts: [pic("image")], headers: { origin: ORIGIN } },
  { name: "branch cover 404: Building not found, never Branch", actor: "admin", path: up("branch", "image", B_GONE), parts: [pic("image")] },
  { name: "branch gallery 200", actor: "admin", path: up("branch", "gallery", B), parts: [pic("gallery")] },
  { name: "branch gallery 404: Building not found", actor: "admin", path: up("branch", "gallery", B_GONE), parts: [pic("gallery")] },
  { name: "branch 403 role MANAGER on the admin mount", actor: "manager", path: up("branch", "image", B), parts: [pic("image")] },
  { name: "branch 401 no token", actor: null, path: up("branch", "gallery", B), parts: [pic("gallery")] },
  { name: "401 no token, allowed Origin", actor: null, path: up("admin", "image", B), parts: [pic("image")], headers: { origin: ORIGIN } },
  { name: "401 invalid token", actor: "admin", token: "bad-signature", path: up("admin", "image", B), parts: [pic("image")] },
  { name: "401 expired token", actor: "admin", token: "expired", path: up("admin", "gallery", B), parts: [pic("gallery")] },
  { name: "403 company switched off (COMPANY_DISABLED), admin mount", actor: "adminOff", path: up("admin", "image", B_ELSEWHERE), parts: [pic("image")] },
  { name: "403 role MANAGER on the admin mount", actor: "manager", path: up("admin", "image", B), parts: [pic("image")] },
  { name: "403 role TENANT on the admin mount", actor: "tenant", path: up("admin", "gallery", B), parts: [pic("gallery")] },
  { name: "403 role GLOBAL_ADMIN on the admin mount", actor: "global", path: up("admin", "image", B), parts: [pic("image")] },
  { name: "manager cover 200, assigned building, allowed Origin", actor: "manager", path: up("manager", "image", B), parts: [pic("image")], headers: { origin: ORIGIN } },
  { name: "manager gallery 200, assigned building", actor: "manager", path: up("manager", "gallery", B), parts: [pic("gallery")] },
  { name: "manager 403 BUILDING_ACCESS_DENIED: a Building not assigned, with no picture (403 before 400)", actor: "manager", path: up("manager", "image", B_OTHER), parts: [CAPTION] },
  { name: "manager 403 BUILDING_ACCESS_DENIED: a soft-deleted Building", actor: "manager", path: up("manager", "gallery", B_GONE), parts: [pic("gallery")] },
  { name: "manager 400 no picture on an assigned Building", actor: "manager", path: up("manager", "image", B), parts: [CAPTION] },
  { name: "manager 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", path: up("manager", "image", B), parts: [pic("image")] },
  { name: "manager 404 BUILDING_NOT_FOUND (assigned building deleted)", actor: "managerGone", path: up("manager", "gallery", B), parts: [pic("gallery")] },
  { name: "manager 403 role ADMIN on the manager mount", actor: "admin", path: up("manager", "image", B), parts: [pic("image")] },
  { name: "manager 401 no token", actor: null, path: up("manager", "image", B), parts: [pic("image")] },
  { name: "trailing slash and upper case reach the same route", actor: "admin", path: `/API/v1/admin/Buildings/Upload/${B}/Image/`, parts: [pic("image")] },
  { name: "branch: trailing slash and upper case reach the same route", actor: "admin", path: `/api/v1/ADMIN/Branches/upload/${B}/GALLERY/`, parts: [pic("gallery")] },
  { name: "malformed param: a bad percent-escape as the id, allowed Origin", actor: "admin", path: up("admin", "image", "%E0%A4%A"), parts: [pic("image")], headers: { origin: ORIGIN } },
  { name: "malformed param, no token: the legacy app authenticated first", actor: null, path: up("admin", "gallery", "%E0%A4%A"), parts: [pic("gallery")] },
  { name: "malformed param on the manager mount", actor: "manager", path: up("manager", "image", "%E0%A4%A"), parts: [pic("image")] },
  { name: "malformed param on the branch alias", actor: "admin", path: up("branch", "gallery", "%E0%A4%A"), parts: [pic("gallery")] },
  { name: "malformed param, GET (the route layer matched before the method)", method: "GET", actor: "admin", path: up("admin", "image", "%E0%A4%A") },
  { name: "an encoded id is decoded before the lookup", actor: "admin", path: up("admin", "image", encodeURIComponent(B).replace("b", "%62")), parts: [pic("image")] },
  { name: "preflight OPTIONS, allowed Origin", method: "OPTIONS", actor: null, path: up("admin", "image", B), headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour: GET on the upload path answers the legacy 404", method: "GET", actor: "admin", path: up("admin", "image", B) },
  { name: "neighbour: PUT on the upload path answers the legacy 404", method: "PUT", actor: "admin", path: up("admin", "gallery", B), json: { notes: "x" } },
  { name: "neighbour: POST to another upload kind answers the legacy 404", actor: "admin", path: up("admin", "banner", B), parts: [pic("image")] },
  { name: "neighbour still on Express: GET /buildings/:id", method: "GET", actor: "admin", path: `/api/v1/admin/buildings/${B}` },
];

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor, s.token)}`;
  let body: Buffer | undefined;
  if (s.parts) {
    body = multipart(s.parts);
    headers["content-type"] = `multipart/form-data; boundary=${BOUNDARY}`;
  } else if (s.json !== undefined) {
    body = Buffer.from(JSON.stringify(s.json));
    headers["content-type"] = "application/json";
  } else if (s.raw !== undefined) {
    body = Buffer.from(s.raw);
    headers["content-type"] = s.contentType ?? "application/json";
  }
  if (body !== undefined) headers["content-length"] = body.length;
  return { method: s.method ?? "POST", path: s.path, headers, body };
}

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown };
const rowsOf = async () => ({
  buildings: await h.db.asGlobalClient.building.findMany({ orderBy: { id: "asc" } }),
  documents: await h.db.asGlobalClient.document.findMany({ orderBy: { id: "asc" } }),
  auditLogs: await h.db.asGlobalClient.auditLog.findMany({ orderBy: { id: "asc" } }),
});

async function run(base: string, s: Scenario): Promise<{ answer: RawAnswer; rows: unknown }> {
  fresh();
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  // A refused connection is kept as status -1, not thrown: at HEAD the legacy app alone no longer has these
  // routes and answers its 404 before reading a large body, so the client sees a reset. The recording forbids it.
  const answer = await send(base, request(s)).catch((e: Error) => ({ status: -1, statusMessage: e.message, headers: [], body: Buffer.alloc(0) }) as RawAnswer);
  return { answer, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];
const legacyAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T09:00:00.000Z") });
  vi.spyOn(process, "uptime").mockReturnValue(42);
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    const opts = (typeof first === "object" && first ? first : {}) as { host?: string; path?: string };
    const host = opts.host ?? (typeof args[1] === "string" ? (args[1] as string) : undefined);
    const loopback = !!opts.path || (!!host && ["127.0.0.1", "localhost", "::1"].includes(host));
    if (!loopback) {
      process.nextTick(() => this.destroy(new Error(`network refused in the gateway test: ${host ?? "unknown"}`)));
      return this;
    }
    return (realConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("@/gateway/create-gateway");
  arms = await startArms(() => createLegacyExpressApp().app as never, (legacy) => createGateway(legacy, { logger: false }));
  // One pass per arm, in order, so each arm's rate limiter sees exactly the sequence the recording saw.
  for (const s of SCENARIOS) gatewayAnswers.push(await run(arms.after, s));
  for (const s of SCENARIOS) legacyAnswers.push(await run(arms.before, s));
}, 240_000);

afterAll(async () => {
  await arms?.close();
  net.Socket.prototype.connect = realConnect;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const at = (name: string) => {
  const i = SCENARIOS.findIndex((s) => s.name === name);
  if (i < 0) throw new Error(`no scenario ${name}`);
  return i;
};
const status = (name: string) => gatewayAnswers[at(name)].answer.status;
const body = (name: string) => JSON.parse(gatewayAnswers[at(name)].answer.body.toString("utf8") || "null");
type Rows = { buildings: Array<Record<string, unknown>>; documents: Array<Record<string, unknown>>; auditLogs: unknown[] };
const rows = (name: string) => gatewayAnswers[at(name)].rows as Rows;
const DATA_PNG = `data:image/png;base64,${PNG.toString("base64")}`;

describe("#107: the building picture uploads through the gateway answer their Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(legacyAnswers[i].answer.status, SCENARIOS[i].name).toBeGreaterThan(0);
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
    }
    const recorded: Recorded[] = SCENARIOS.map((s, i) => {
      const r = request(s);
      return { name: s.name, request: { method: r.method, path: r.path }, answer: comparable(legacyAnswers[i].answer), rows: JSON.parse(JSON.stringify(legacyAnswers[i].rows)) };
    });
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(RECORDING, JSON.stringify({ $comment: "Written by building-pictures-handover.test.ts with P2_RECORD_BUILDING_PICTURES=1 at the pinned ref (the last commit with the picture uploads on Express). Raw answers of the legacy app served directly; Date masked; bodies base64.", scenarios: recorded }, null, 2) + "\n");
  });

  it.skipIf(RECORD)("every scenario: the gateway's raw answer and the rows it left equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.filter((r) => r.answer.status <= 0)).toEqual([]);
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) {
      const rec = recording.scenarios[i];
      const got = comparable(gatewayAnswers[i].answer);
      expect({ name: rec.name, status: got.status, headers: got.headers, body: Buffer.from(got.body, "base64").toString("utf8") }).toEqual({
        name: rec.name,
        status: rec.answer.status,
        headers: rec.answer.headers,
        body: Buffer.from(rec.answer.body, "base64").toString("utf8"),
      });
      expect(got, rec.name).toEqual(rec.answer);
      expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), rec.name).toEqual(rec.rows);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    const okName = "cover 200, allowed Origin: a BUILDING_COVER Document and the Building's imageUrl, a data URL";
    expect(body(okName)).toEqual({ success: true, url: DATA_PNG, message: "Building image uploaded successfully" });
    expect(rows(okName).buildings.find((b) => b.id === B)?.imageUrl).toBe(DATA_PNG);
    expect(rows(okName).documents).toEqual([expect.objectContaining({ type: "BUILDING_COVER", name: "Waberi Heights - Cover", fileName: "front.png", url: DATA_PNG, buildingId: B, uploadedById: users.admin.id })]);
    expect(rows(okName).auditLogs).toEqual([]);
    expect(rows("cover 200: the first of logo and image is taken").documents.map((d) => d.fileName)).toEqual(["logo.png"]);
    expect(body("cover 200: a PNG declared as JPEG is corrected by the content check before the handler").url).toBe(DATA_PNG);
    expect(body("cover 400 a form with no picture")).toEqual({ success: false, error: "No image file uploaded" });
    expect(status("cover 400 a JSON body: multer passes it by, no part")).toBe(400);
    expect(body("cover 400 a cover over 5 MB")).toEqual({ success: false, error: "Building image must be 5MB or smaller" });
    expect(body("cover 200 a cover of exactly 5 MB (kept as a fallback URL: over the data-URL limit)").url).toMatch(/^fallback:\/\//);
    expect(body("cover 400 INVALID_FILE_CONTENT: PNG bytes declared a PDF").code).toBe("INVALID_FILE_CONTENT");
    expect(status("cover 500 a truncated form (multer's error, the legacy global handler)")).toBe(500);
    expect(status("cover 500 a GIF refused by multer's filter (the legacy global handler)")).toBe(500);
    expect(body("cover 404 soft-deleted Building")).toEqual({ success: false, error: "Building not found" });
    expect(body("cover 400, user has no company")).toEqual({ success: false, error: "Company ID required" });
    expect(body("cover 500 the Document write fails: the Building's imageUrl is not set")).toEqual({ success: false, error: "Failed to upload building image" });
    expect(rows("cover 500 the Document write fails: the Building's imageUrl is not set").buildings.find((b) => b.id === B)?.imageUrl ?? null).toBeNull();
    const two = body("gallery 200 two pictures, allowed Origin: one BUILDING_GALLERY Document each, in part order");
    expect(two.message).toBe("2 gallery image(s) uploaded successfully");
    expect(two.data.map((d: { name: string }) => d.name)).toEqual(["lobby.png", "roof.png"]);
    expect(body("gallery 200 under gallery_, document_ and file; an image part is not one").data.map((d: { name: string }) => d.name)).toEqual(["a.png", "b.png", "c.png"]);
    expect(body("gallery 400 no gallery part")).toEqual({ success: false, error: "No gallery files uploaded" });
    expect(body("gallery 400 a picture over 2 MB, named; nothing stored")).toEqual({ success: false, error: "Each gallery image must be 2MB or smaller (huge.png)" });
    expect(rows("gallery 400 a picture over 2 MB, named; nothing stored").documents).toEqual([]);
    expect(body("gallery 500 the Document write fails")).toEqual({ success: false, error: "Failed to upload gallery images" });
    expect(status("branch cover 200")).toBe(200);
    expect(body("branch cover 404: Building not found, never Branch")).toEqual({ success: false, error: "Building not found" });
    expect(body("401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("403 company switched off (COMPANY_DISABLED), admin mount")).toMatchObject({ code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" });
    expect(body("403 role MANAGER on the admin mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("manager cover 200, assigned building, allowed Origin")).toBe(200);
    expect(body("manager 403 BUILDING_ACCESS_DENIED: a Building not assigned, with no picture (403 before 400)")).toEqual({ success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" });
    expect(body("manager 403 MANAGER_NO_BUILDING").code).toBe("MANAGER_NO_BUILDING");
    expect(body("manager 404 BUILDING_NOT_FOUND (assigned building deleted)").code).toBe("BUILDING_NOT_FOUND");
    expect(status("trailing slash and upper case reach the same route")).toBe(200);
    expect(status("malformed param, no token: the legacy app authenticated first")).toBe(401);
    expect(status("malformed param: a bad percent-escape as the id, allowed Origin")).toBe(500);
    expect(status("an encoded id is decoded before the lookup")).toBe(200);
    expect(status("preflight OPTIONS, allowed Origin")).toBe(204);
    expect(status("neighbour: GET on the upload path answers the legacy 404")).toBe(404);
    expect(status("neighbour still on Express: GET /buildings/:id")).toBe(200);
  });
});

describe("#107: the picture uploads left Express on all three registrations - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to each; the gateway's router holds the Nest routes", () => {
    for (const name of [
      "cover 200, allowed Origin: a BUILDING_COVER Document and the Building's imageUrl, a data URL",
      "gallery 200 two pictures, allowed Origin: one BUILDING_GALLERY Document each, in part order",
      "branch cover 200",
      "branch gallery 200",
      "manager cover 200, assigned building, allowed Origin",
      "manager gallery 200, assigned building",
    ]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        "post /api/v1/admin/buildings/upload/:buildingId/image",
        "post /api/v1/manager/buildings/upload/:buildingId/image",
        "post /api/v1/admin/branches/upload/:buildingId/image",
        "post /api/v1/admin/buildings/upload/:buildingId/gallery",
        "post /api/v1/manager/buildings/upload/:buildingId/gallery",
        "post /api/v1/admin/branches/upload/:buildingId/gallery",
      ]),
    );
  });
});

describe("#107: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, ported-route requests meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.length;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", path: up("admin", "image", B), parts: [pic("image")] }));
      if (last.status === 429) break;
      expect(n).toBeLessThan(150);
    }
    const answer = comparable(last);
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[]; rateLimit?: { refusedAtRequest: number; answer: ReturnType<typeof comparable> } };
    if (RECORD) {
      recording.rateLimit = { refusedAtRequest: n, answer };
      fs.writeFileSync(RECORDING, JSON.stringify(recording, null, 2) + "\n");
    }
    expect({ refusedAtRequest: n, answer }).toEqual(recording.rateLimit);
    expect(last.body.toString("utf8")).toBe("Too many requests from this IP, please try again later.");
  }, 120_000);
});
