import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #194 (P2-15): SALES' TITLE CHAIN AND INVENTORY ITEMS - the six no-money writes (a Unit into and out of sales
 * inventory; on /sales/title a Unit's chain, its location, an owner and a piece of evidence) and the five reads on the
 * same routers (the rules, a Unit's chain, a chain, its completeness, a Unit's inventory periods) - ANSWER EXACTLY WHAT
 * EXPRESS ANSWERED, RAW BYTES, AND LEAVE THE SAME ROWS.
 *
 * The shape of business-doors-handover.test.ts (#110). The reference is a RECORDING (ADR-057): `__recordings__/sales-title.json`
 * was written by THIS file at the pinned ref - the last commit with these registrations on Express - from the legacy
 * app served directly, after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_SALES_TITLE=1 npx vitest run src/gateway/sales-title-handover.test.ts
 *
 * WHAT THIS FILE CARRIES THAT THE WRITE COMPARATOR CANNOT (docs/docs/findings/P2-15-sales-title-chain): a body that names
 * a row by id (a Person, a title link, a Document, an Address), a :param naming no row or another Company's, an
 * uploaded file's 2xx (the real store's private key is random, so here the store is a fake that answers a key derived
 * from the bytes), a Unit with an open Listing (a money route writes it), an Address written from the body, and the
 * five reads. Both arms share one database here, so those are recorded.
 *
 * THE STARTING STATES. Each scenario starts from the same seed; one that needs a row first runs its `prelude` - each a
 * request on the same database, whose answer must be a 2xx and is not itself compared (the rows it leaves are, after
 * the scenario). The inventory attach and the chain are routes of this slice; the Listing is a money route, moved after
 * it (ADR-060).
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "sales-title-handover-secret-32chars-x";
  // Layer 0 of the Module switch: sales released on this deployment, as on every deployment that sells it.
  process.env.ENABLED_MODULES = "sales";
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    stored: [] as Array<{ sha256: string; size: number; originalname: string; mimetype: string; category: string; visibility: unknown; context: unknown }>,
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
// The object store: a fake that keeps nothing and answers a private key derived from the bytes (the real one's key is
// random - generatePrivateFileKey's nanoid - so no recording could replay it). Every call is recorded with its options.
vi.mock("@/lib/digitalocean-spaces", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/digitalocean-spaces")>();
  return {
    ...actual,
    uploadFile: async (file: Express.Multer.File, _owner: string, category: string, meta: { visibility?: string; context?: string }) => {
      const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
      h.stored.push({ sha256, size: file.buffer.length, originalname: file.originalname, mimetype: file.mimetype, category, visibility: meta?.visibility ?? null, context: meta?.context ?? null });
      return { success: true, document: { fileUrl: `https://storage.example.invalid/private/${sha256.slice(0, 16)}`, visibility: meta?.visibility === "private" ? "private" : "public" } };
    },
  };
});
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
import { LANE_6_MOVED } from "@/gateway/moved-routes/lane-6";

const RECORDING = path.join(__dirname, "__recordings__", "sales-title.json");
const RECORD = process.env.P2_RECORD_SALES_TITLE === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B = "665f0000000000000000b001";
const B_OFF = "665f0000000000000000b003";
const U1 = "665f00000000000000009001";
const U2 = "665f00000000000000009002";
const U_GONE = "665f00000000000000009003";
const U_OFF = "665f00000000000000009004";
const HODAN = "665f0000000000000000d001";
const OTHERS = "665f0000000000000000d003";
const DOC_PRIVATE = "665f0000000000000000e001";
const DOC_PUBLIC = "665f0000000000000000e002";
const ADDR = "665f0000000000000000e101";
const ADDR_OFF = "665f0000000000000000e102";
const CHAIN_OFF = "665f0000000000000000f001";
const NONE = "665f0000000000000000ffff";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
};
type Actor = keyof typeof users;

function fresh(salesSuspended = false) {
  h.db = new FakePrisma({ schema: true });
  h.stored = [];
  const at = new Date("2026-11-02T00:00:00.000Z");
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, maxBuildings: 5 });
  h.db.seed("company", { id: C_OFF, name: "Another company", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("entitlement", { companyId: C, capability: "sales", status: salesSuspended ? "suspended" : "active", source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: null, password: "x", isDeleted: false, isActive: true, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  h.db.seed("building", { id: B, companyId: C, name: "Waberi Heights", floors: 4, propertyId: null, isDeleted: false, isActive: true, createdAt: at });
  h.db.seed("building", { id: B_OFF, companyId: C_OFF, name: "Elsewhere Tower", floors: 2, propertyId: null, isDeleted: false, isActive: true, createdAt: at });
  let n = 0;
  for (const [id, unitNumber, companyId, buildingId, isDeleted] of [
    [U1, "101", C, B, false],
    [U2, "102", C, B, false],
    [U_GONE, "103", C, B, true],
    [U_OFF, "201", C_OFF, B_OFF, false],
  ] as const) {
    const created = new Date(at.getTime() + ++n * 1000);
    h.db.seed("unit", { id, companyId, buildingId, unitNumber, floorNumber: 1, unitType: "Other", unitTypeId: null, propertyId: null, isDeleted, createdAt: created, updatedAt: created });
  }
  h.db.seed("person", { id: HODAN, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false, createdAt: at });
  h.db.seed("person", { id: OTHERS, companyId: C_OFF, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Another company's", isDeleted: false, createdAt: at });
  const doc = (id: string, visibility: string | null) =>
    h.db.seed("document", { id, companyId: C, name: "Sale deed", fileName: "deed.pdf", type: "TITLE_EVIDENCE", url: `https://storage.example.invalid/${id}.pdf`, fileSize: 1024, fileType: "application/pdf", uploadedById: users.admin.id, visibility, isDeleted: false, uploadedAt: at, updatedAt: at });
  doc(DOC_PRIVATE, "PRIVATE");
  doc(DOC_PUBLIC, null);
  h.db.seed("address", { id: ADDR, companyId: C, line: "Maka al Mukarama Road", city: "Mogadishu", country: "Somalia", isDeleted: false, createdAt: at, updatedAt: at });
  h.db.seed("address", { id: ADDR_OFF, companyId: C_OFF, line: "Elsewhere", city: "Hargeisa", isDeleted: false, createdAt: at, updatedAt: at });
  h.db.seed("titleChain", { id: CHAIN_OFF, companyId: C_OFF, unitId: U_OFF, propertyId: null, addressId: null, plotNumber: "OFF-1", parcelNumber: null, plotDescription: null, latitude: null, longitude: null, coordinateAccuracyM: null, coordinateDecimals: null, createdByUserId: null, createdAt: at, updatedAt: at });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

const S = "/api/v1/admin/sales";
const T = `${S}/title`;
/**
 * The id of a row a prelude wrote, read off the shared database once the preludes ran. After the move the legacy app
 * alone cannot run the chain or link preludes (those routes left it), and it is asked only for its 404s: on that pass
 * (`lenient`) a missing row is named by NONE, which every moved route answers alike.
 */
let lenient = false;
const chainOf = (unitId: string) => {
  const c = h.db.all("titleChain").find((r) => r.unitId === unitId);
  if (!c) {
    if (lenient) return NONE;
    throw new Error(`no title chain on ${unitId}: the scenario needs the chain prelude`);
  }
  return String(c.id);
};
const linkOf = (unitId: string) => {
  const chain = chainOf(unitId);
  const l = h.db.all("titleLink").find((r) => r.titleChainId === chain);
  if (!l) {
    if (lenient) return NONE;
    throw new Error(`no title link on ${unitId}'s chain: the scenario needs the link prelude`);
  }
  return String(l.id);
};

type Prelude = "attach" | "listing" | "chain" | "link";
const PRELUDES: Record<Prelude, () => { method: string; path: string; json: unknown }> = {
  attach: () => ({ method: "POST", path: `${S}/units/${U1}/inventory-item`, json: { effectiveFrom: "2026-01-01" } }),
  // A money route (an asking price), on Express on both arms.
  listing: () => ({ method: "POST", path: `${S}/listings`, json: { unitId: U1, askingPriceMinor: 12_500_000, state: "LISTED", availableFrom: "2026-02-01" } }),
  chain: () => ({ method: "POST", path: `${T}/units/${U1}/chain`, json: { plotNumber: "WH-101", parcelNumber: "MQ-7", latitude: 2.0469, longitude: 45.3182 } }),
  link: () => ({ method: "POST", path: `${T}/chains/${chainOf(U1)}/links`, json: { owner: { personId: HODAN }, acquiredOn: "2019-03-01", acquiredBy: "PURCHASE" } }),
};

type Part = { name: string; value?: string; filename?: string; type?: string; data?: Buffer };
const BOUNDARY = "----sales-title-handover-boundary";
function multipart(parts: Part[]): Buffer {
  return Buffer.concat([
    ...parts.flatMap((p) =>
      p.data
        ? [Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${p.name}"; filename="${p.filename}"\r\nContent-Type: ${p.type}\r\n\r\n`), p.data, Buffer.from("\r\n")]
        : [Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${p.name}"\r\n\r\n${p.value}\r\n`)],
    ),
    Buffer.from(`--${BOUNDARY}--\r\n`),
  ]);
}
const PNG_SIG = Buffer.from("89504e470d0a1a0a", "hex");
const DEED = Buffer.concat([PNG_SIG, crypto.createHash("sha512").update("deed").digest(), Buffer.alloc(512, 7)]);
const ID_CARD = Buffer.concat([PNG_SIG, crypto.createHash("sha512").update("id card").digest(), Buffer.alloc(256, 3)]);

type Scenario = {
  name: string;
  actor?: Actor | null;
  token?: "valid" | "expired" | "bad-signature";
  method: string;
  /** A path, or a path read off the database after the preludes (a chain or a link a prelude wrote). */
  path: string | (() => string);
  headers?: Record<string, string>;
  json?: unknown | (() => unknown);
  parts?: Part[];
  prelude?: Prelude[];
  suspended?: boolean;
  faultOn?: string;
};

/** In order. Do not reorder: the rate limiter's headers count every request before each one (a prelude counts too). Keep the total under 100. */
const SCENARIOS: Scenario[] = [
  // ---- the reads
  { name: "rules 200, allowed Origin", actor: "admin", method: "GET", path: `${T}/rules`, headers: { origin: ORIGIN } },
  { name: "rules 403 MODULE_DISABLED, sales suspended", actor: "admin", method: "GET", path: `${T}/rules`, suspended: true },
  { name: "rules 401 no token", actor: null, method: "GET", path: `${T}/rules` },
  { name: "unit chain GET 404, none yet", actor: "admin", method: "GET", path: `${T}/units/${U1}/chain` },
  { name: "unit chain GET 200 with its owner and completeness", actor: "admin", method: "GET", path: `${T}/units/${U1}/chain`, prelude: ["chain", "link"] },
  { name: "unit chain GET, another company's unit", actor: "admin", method: "GET", path: `${T}/units/${U_OFF}/chain` },
  { name: "unit chain GET 403 MODULE_DISABLED, a user with no company (the switch refuses before the handler asks)", actor: "adminNoCompany", method: "GET", path: `${T}/units/${U1}/chain` },
  { name: "unit chain GET 403 role MANAGER on the admin mount", actor: "manager", method: "GET", path: `${T}/units/${U1}/chain` },
  { name: "chain GET 200 by id", actor: "admin", method: "GET", path: () => `${T}/chains/${chainOf(U1)}`, prelude: ["chain"] },
  { name: "chain GET 404, no such chain", actor: "admin", method: "GET", path: `${T}/chains/${NONE}` },
  { name: "chain GET, another company's chain", actor: "admin", method: "GET", path: `${T}/chains/${CHAIN_OFF}` },
  { name: "chain GET 500, a malformed percent-escape in the chain id (refused after both switches)", actor: "admin", method: "GET", path: `${T}/chains/%E0%A4%A` },
  { name: "chain GET 403 MODULE_DISABLED before a malformed chain id, sales suspended", actor: "admin", method: "GET", path: `${T}/chains/%E0%A4%A`, suspended: true },
  { name: "completeness 200", actor: "admin", method: "GET", path: () => `${T}/chains/${chainOf(U1)}/completeness`, prelude: ["chain", "link"] },
  { name: "completeness 404, no such chain", actor: "admin", method: "GET", path: `${T}/chains/${NONE}/completeness` },
  { name: "inventory periods 200, none yet", actor: "admin", method: "GET", path: `${S}/units/${U1}/inventory-items` },
  { name: "inventory periods 200, one open", actor: "admin", method: "GET", path: `${S}/units/${U1}/inventory-items`, prelude: ["attach"] },
  { name: "inventory periods, another company's unit", actor: "admin", method: "GET", path: `${S}/units/${U_OFF}/inventory-items` },
  { name: "inventory attach 403 MODULE_DISABLED before a malformed unit id, sales suspended", actor: "admin", method: "POST", path: `${S}/units/%E0%A4%A/inventory-item`, json: {}, suspended: true },
  { name: "inventory attach 500, a malformed unit id", actor: "admin", method: "POST", path: `${S}/units/%E0%A4%A/inventory-item`, json: {} },
  { name: "inventory periods 403 MODULE_DISABLED", actor: "admin", method: "GET", path: `${S}/units/${U1}/inventory-items`, suspended: true },
  // ---- POST /sales/units/:unitId/inventory-item and .../detach
  { name: "attach 201 from a day", actor: "admin", method: "POST", path: `${S}/units/${U1}/inventory-item`, json: { effectiveFrom: "2026-03-01" } },
  { name: "attach, another company's unit", actor: "admin", method: "POST", path: `${S}/units/${U_OFF}/inventory-item`, json: { effectiveFrom: "2026-03-01" } },
  { name: "attach, a deleted unit", actor: "admin", method: "POST", path: `${S}/units/${U_GONE}/inventory-item`, json: {} },
  { name: "attach 409, already in inventory", actor: "admin", method: "POST", path: `${S}/units/${U1}/inventory-item`, json: { effectiveFrom: "2026-03-01" }, prelude: ["attach"] },
  { name: "attach 500, the audit write fails after the period", actor: "admin", method: "POST", path: `${S}/units/${U2}/inventory-item`, json: { effectiveFrom: "2026-03-01" }, faultOn: "auditLog" },
  { name: "detach 200 on a day", actor: "admin", method: "POST", path: `${S}/units/${U1}/inventory-item/detach`, json: { effectiveTo: "2026-06-01" }, prelude: ["attach"] },
  { name: "detach 409 OPEN_LISTING, the unit is listed", actor: "admin", method: "POST", path: `${S}/units/${U1}/inventory-item/detach`, json: { effectiveTo: "2026-06-01" }, prelude: ["attach", "listing"] },
  { name: "detach 400, not a day", actor: "admin", method: "POST", path: `${S}/units/${U1}/inventory-item/detach`, json: { effectiveTo: "someday" }, prelude: ["attach"] },
  { name: "detach 403 role TENANT, before the invalid body's 400", actor: "tenant", method: "POST", path: `${S}/units/${U1}/inventory-item/detach`, json: { effectiveTo: "someday" } },
  // ---- POST /sales/title/units/:unitId/chain
  { name: "chain 201 with a new address", actor: "admin", method: "POST", path: `${T}/units/${U1}/chain`, json: { plotNumber: "WH-101", address: { line: "KM4 junction", city: "Mogadishu", country: "Somalia" } } },
  { name: "chain 201 at an existing address", actor: "admin", method: "POST", path: `${T}/units/${U1}/chain`, json: { plotNumber: "WH-101", addressId: ADDR } },
  { name: "chain 404, another company's address", actor: "admin", method: "POST", path: `${T}/units/${U1}/chain`, json: { addressId: ADDR_OFF } },
  { name: "chain 404, another company's unit", actor: "admin", method: "POST", path: `${T}/units/${U_OFF}/chain`, json: { plotNumber: "X" } },
  { name: "chain 409, the unit already has one", actor: "admin", method: "POST", path: `${T}/units/${U1}/chain`, json: { plotNumber: "again" }, prelude: ["chain"] },
  { name: "chain 403 MODULE_DISABLED, before the invalid body's 400", actor: "admin", method: "POST", path: `${T}/units/${U1}/chain`, json: { latitude: "north" }, suspended: true },
  { name: "chain 500, the Unit Event write fails inside the transaction", actor: "admin", method: "POST", path: `${T}/units/${U2}/chain`, json: { plotNumber: "WH-102" }, faultOn: "unitEvent" },
  // ---- PATCH /sales/title/chains/:chainId
  { name: "patch 200 a new address", actor: "admin", method: "PATCH", path: () => `${T}/chains/${chainOf(U1)}`, json: { address: { line: "Lido beach road", city: "Mogadishu" } }, prelude: ["chain"] },
  { name: "patch 200 an existing address and a new pin", actor: "admin", method: "PATCH", path: () => `${T}/chains/${chainOf(U1)}`, json: { addressId: ADDR, latitude: 2.05, longitude: 45.33 }, prelude: ["chain"] },
  { name: "patch 404, no such chain", actor: "admin", method: "PATCH", path: `${T}/chains/${NONE}`, json: { plotNumber: "X" } },
  { name: "patch, another company's chain", actor: "admin", method: "PATCH", path: `${T}/chains/${CHAIN_OFF}`, json: { plotNumber: "X" } },
  // ---- POST /sales/title/chains/:chainId/links
  { name: "link 201 a Person by id", actor: "admin", method: "POST", path: () => `${T}/chains/${chainOf(U1)}/links`, json: { owner: { personId: HODAN }, acquiredOn: "2019-03-01" }, prelude: ["chain"] },
  { name: "link 201 the company itself, its Person recorded first", actor: "admin", method: "POST", path: () => `${T}/chains/${chainOf(U1)}/links`, json: { owner: { companySelf: true }, acquiredOn: "2020-01-01" }, prelude: ["chain"] },
  { name: "link 404, another company's Person", actor: "admin", method: "POST", path: () => `${T}/chains/${chainOf(U1)}/links`, json: { owner: { personId: OTHERS } }, prelude: ["chain"] },
  { name: "link 404, no such chain", actor: "admin", method: "POST", path: `${T}/chains/${NONE}/links`, json: { owner: { personId: HODAN } } },
  { name: "link, another company's chain", actor: "admin", method: "POST", path: `${T}/chains/${CHAIN_OFF}/links`, json: { owner: { personId: HODAN } } },
  { name: "link 400, no owner", actor: "admin", method: "POST", path: () => `${T}/chains/${chainOf(U1)}/links`, json: {}, prelude: ["chain"] },
  // ---- POST /sales/title/chains/:chainId/evidence
  { name: "evidence 201 an existing private document", actor: "admin", method: "POST", path: () => `${T}/chains/${chainOf(U1)}/evidence`, json: { kind: "SALE_DEED", documentId: DOC_PRIVATE }, prelude: ["chain"] },
  { name: "evidence, a document that is not private", actor: "admin", method: "POST", path: () => `${T}/chains/${chainOf(U1)}/evidence`, json: { kind: "SALE_DEED", documentId: DOC_PUBLIC }, prelude: ["chain"] },
  {
    name: "evidence 201 a witness to owner 1",
    actor: "admin",
    method: "POST",
    path: () => `${T}/chains/${chainOf(U1)}/evidence`,
    json: () => ({ kind: "WITNESS", titleLinkId: linkOf(U1), person: { personId: HODAN }, note: "Saw the sale" }),
    prelude: ["chain", "link"],
  },
  {
    name: "evidence 201 an uploaded deed, stored private",
    actor: "admin",
    method: "POST",
    path: () => `${T}/chains/${chainOf(U1)}/evidence`,
    parts: [{ name: "kind", value: "SALE_DEED" }, { name: "reference", value: "DEED-7" }, { name: "file", filename: "deed.png", type: "image/png", data: DEED }],
    prelude: ["chain"],
  },
  {
    name: "evidence 201 an uploaded identity card of a new Person",
    actor: "admin",
    method: "POST",
    path: () => `${T}/chains/${chainOf(U1)}/evidence`,
    parts: [{ name: "kind", value: "IDENTITY_DOCUMENT" }, { name: "person", value: "{\"identity\":{\"name\":\"Cali Nuur\"}}" }, { name: "file", filename: "id.png", type: "image/png", data: ID_CARD }],
    prelude: ["chain"],
  },
  { name: "evidence 404, no such chain", actor: "admin", method: "POST", path: `${T}/chains/${NONE}/evidence`, json: { kind: "OTHER" } },
  { name: "evidence, another company's chain", actor: "admin", method: "POST", path: `${T}/chains/${CHAIN_OFF}/evidence`, json: { kind: "OTHER" } },
  { name: "evidence 401, no token", actor: null, method: "POST", path: `${T}/chains/${NONE}/evidence`, json: { kind: "OTHER" } },
  // ---- the edges and the neighbours (the holds and the listings); ADR-060 moved these too, and the recording keeps their names
  { name: "preflight OPTIONS on the unit chain, allowed Origin", actor: null, method: "OPTIONS", path: `${T}/units/${U1}/chain`, headers: { origin: ORIGIN, "access-control-request-method": "POST" } },
  { name: "neighbour: GET /sales/title/holds stays on Express", actor: "admin", method: "GET", path: `${T}/holds` },
  { name: "neighbour: POST /sales/title/holds/:holdId/resolve stays on Express", actor: "admin", method: "POST", path: `${T}/holds/${NONE}/resolve`, json: { outcome: "CLEARED", note: "x", resolvedOn: "2026-12-01" } },
  { name: "neighbour: GET /sales/listings stays on Express", actor: "admin", method: "GET", path: `${S}/listings` },
];

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor, s.token)}`;
  let body: string | Buffer | undefined;
  if (s.parts) {
    body = multipart(s.parts);
    headers["content-type"] = `multipart/form-data; boundary=${BOUNDARY}`;
    headers["content-length"] = body.length;
  } else if (s.json !== undefined) {
    body = JSON.stringify(typeof s.json === "function" ? (s.json as () => unknown)() : s.json);
    headers["content-type"] = "application/json";
    headers["content-length"] = Buffer.byteLength(body);
  }
  return { method: s.method, path: typeof s.path === "function" ? s.path() : s.path, headers, body };
}
function preludeRequest(p: Prelude): RawRequest {
  const pr = PRELUDES[p]();
  const body = JSON.stringify(pr.json);
  return { method: pr.method, path: pr.path, headers: { authorization: `Bearer ${token("admin")}`, "content-type": "application/json", "content-length": Buffer.byteLength(body) }, body };
}

const MODELS = ["salesInventoryItem", "listing", "titleChain", "titleLink", "titleEvidence", "person", "address", "unitEvent", "document", "auditLog"] as const;
const rowsOf = async () => {
  const out: Record<string, unknown> = {};
  for (const m of MODELS) out[m] = await (h.db.asGlobalClient as unknown as Record<string, { findMany: (a: unknown) => Promise<unknown> }>)[m].findMany({ orderBy: { id: "asc" } });
  return out;
};

type Run = { preludes: number[]; request: { method: string; path: string }; answer: RawAnswer; rows: unknown; stored: unknown };
async function run(base: string, s: Scenario): Promise<Run> {
  fresh(s.suspended);
  const preludes: number[] = [];
  for (const p of s.prelude ?? []) preludes.push((await send(base, preludeRequest(p))).status);
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const r = request(s);
  const answer = await send(base, r);
  h.db.failOn.clear();
  return { preludes, request: { method: r.method, path: r.path }, answer, rows: await rowsOf(), stored: [...h.stored] };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Run[] = [];
const legacyAnswers: Run[] = [];
const requestsSent = SCENARIOS.reduce((n, s) => n + 1 + (s.prelude?.length ?? 0), 0);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-16T09:00:00.000Z") });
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
  lenient = !RECORD;
  for (const s of SCENARIOS) legacyAnswers.push(await run(arms.before, s));
  lenient = false;
}, 300_000);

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
type Rows = Record<(typeof MODELS)[number], Array<Record<string, unknown>>>;
const rowsAfter = (name: string) => gatewayAnswers[at(name)].rows as Rows;

/** Rows as JSON: a BigInt column (a minor amount) is written as "<digits>n". */
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x)));

type Recorded = { name: string; request: { method: string; path: string }; preludes: number[]; answer: ReturnType<typeof comparable>; rows: unknown; stored: unknown };

/** The scenarios whose route left Express: after the move the legacy app alone answers each its 404. */
const MOVED = [
  "rules 200, allowed Origin",
  "unit chain GET 200 with its owner and completeness",
  "chain GET 200 by id",
  "completeness 200",
  "inventory periods 200, one open",
  "attach 201 from a day",
  "detach 200 on a day",
  "chain 201 with a new address",
  "patch 200 a new address",
  "link 201 a Person by id",
  "evidence 201 an existing private document",
  // ADR-060: moved after them
  "neighbour: GET /sales/title/holds stays on Express",
  "neighbour: POST /sales/title/holds/:holdId/resolve stays on Express",
  "neighbour: GET /sales/listings stays on Express",
];

describe("#194: every sales title-chain and inventory-item route through the gateway answers its Express recording, byte for byte", () => {
  /*
   * At the pin both arms are Express, so both must answer every prelude. After the move the legacy app alone no longer
   * has the attach, the chain or the link: it answers those preludes its 404, and is asked only for the 404s of the
   * moved routes ("the routes left Express" below) - so after the move the preludes are judged on the gateway.
   */
  it("every prelude answered a 2xx, so every scenario starts where it says", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      const judged = RECORD ? [...gatewayAnswers[i].preludes, ...legacyAnswers[i].preludes] : gatewayAnswers[i].preludes;
      for (const st of judged) expect(st, SCENARIOS[i].name).toBeGreaterThanOrEqual(200);
      for (const st of judged) expect(st, SCENARIOS[i].name).toBeLessThan(300);
    }
    expect(requestsSent).toBeLessThan(100);
  });

  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
      expect(gatewayAnswers[i].stored, SCENARIOS[i].name).toEqual(legacyAnswers[i].stored);
    }
    const recorded: Recorded[] = SCENARIOS.map((s, i) => ({
      name: s.name,
      request: legacyAnswers[i].request,
      preludes: legacyAnswers[i].preludes,
      answer: comparable(legacyAnswers[i].answer),
      rows: plain(legacyAnswers[i].rows),
      stored: legacyAnswers[i].stored,
    }));
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by sales-title-handover.test.ts with P2_RECORD_SALES_TITLE=1 at the pinned ref (the last commit with the six no-money sales title-chain and inventory-item writes and their five reads on Express). Raw answers of the legacy app served directly, the rows each scenario left - its preludes included - and what the fake object store was asked to keep; Date masked; bodies base64.",
          scenarios: recorded,
        },
        null,
        2,
      ) + "\n",
    );
  });

  it.skipIf(RECORD)("every scenario: the gateway's raw answer, the rows it left and the files it stored equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) {
      const rec = recording.scenarios[i];
      const got = comparable(gatewayAnswers[i].answer);
      expect(gatewayAnswers[i].request, rec.name).toEqual(rec.request);
      expect({ name: rec.name, status: got.status, headers: got.headers, body: Buffer.from(got.body, "base64").toString("utf8") }).toEqual({
        name: rec.name,
        status: rec.answer.status,
        headers: rec.answer.headers,
        body: Buffer.from(rec.answer.body, "base64").toString("utf8"),
      });
      expect(got, rec.name).toEqual(rec.answer);
      expect(gatewayAnswers[i].preludes, rec.name).toEqual(rec.preludes);
      expect(plain(gatewayAnswers[i].rows), rec.name).toEqual(rec.rows);
      expect(gatewayAnswers[i].stored, rec.name).toEqual(rec.stored);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    // the reads
    expect(body("rules 200, allowed Origin").data).toHaveProperty("completenessWeights");
    expect(body("rules 403 MODULE_DISABLED, sales suspended").code).toBe("MODULE_DISABLED");
    expect(status("rules 401 no token")).toBe(401);
    expect(status("unit chain GET 404, none yet")).toBe(404);
    expect(body("unit chain GET 200 with its owner and completeness").data.links).toHaveLength(1);
    expect(body("unit chain GET 200 with its owner and completeness").data).toHaveProperty("completeness");
    expect(status("unit chain GET, another company's unit")).toBe(404);
    expect(body("unit chain GET 403 MODULE_DISABLED, a user with no company (the switch refuses before the handler asks)").code).toBe("MODULE_DISABLED");
    expect(status("unit chain GET 403 role MANAGER on the admin mount")).toBe(403);
    expect(status("chain GET 200 by id")).toBe(200);
    expect(status("chain GET 404, no such chain")).toBe(404);
    expect(status("chain GET, another company's chain")).toBe(404);
    expect(status("chain GET 500, a malformed percent-escape in the chain id (refused after both switches)")).toBe(500);
    expect(body("chain GET 403 MODULE_DISABLED before a malformed chain id, sales suspended").code).toBe("MODULE_DISABLED");
    expect(body("inventory attach 403 MODULE_DISABLED before a malformed unit id, sales suspended").code).toBe("MODULE_DISABLED");
    expect(status("inventory attach 500, a malformed unit id")).toBe(500);
    expect(status("completeness 200")).toBe(200);
    expect(status("completeness 404, no such chain")).toBe(404);
    expect(body("inventory periods 200, none yet").data).toEqual([]);
    expect(body("inventory periods 200, one open").data).toHaveLength(1);
    expect(body("inventory periods 403 MODULE_DISABLED").code).toBe("MODULE_DISABLED");
    // inventory items
    expect(status("attach 201 from a day")).toBe(201);
    expect(rowsAfter("attach 201 from a day").auditLog.some((a) => a.entityType === "SALES_INVENTORY_ITEM" && a.action === "CREATE")).toBe(true);
    expect(status("attach, another company's unit")).toBe(404);
    expect(status("attach, a deleted unit")).toBe(404);
    expect(body("attach 409, already in inventory").code).toBe("ALREADY_ATTACHED");
    expect(status("attach 500, the audit write fails after the period")).toBe(500);
    expect(rowsAfter("attach 500, the audit write fails after the period").salesInventoryItem).toHaveLength(1);
    expect(status("detach 200 on a day")).toBe(200);
    expect(rowsAfter("detach 200 on a day").salesInventoryItem[0].effectiveTo).not.toBeNull();
    expect(body("detach 409 OPEN_LISTING, the unit is listed").code).toBe("OPEN_LISTING");
    expect(rowsAfter("detach 409 OPEN_LISTING, the unit is listed").salesInventoryItem[0].effectiveTo ?? null).toBeNull();
    expect(status("detach 400, not a day")).toBe(400);
    expect(body("detach 403 role TENANT, before the invalid body's 400").code).toBe("INSUFFICIENT_PERMISSIONS");
    // the chain
    expect(status("chain 201 with a new address")).toBe(201);
    expect(rowsAfter("chain 201 with a new address").address.map((a) => a.line)).toContain("KM4 junction");
    expect(rowsAfter("chain 201 at an existing address").titleChain.find((c) => c.unitId === U1)?.addressId).toBe(ADDR);
    expect(status("chain 404, another company's address")).toBe(404);
    expect(status("chain 404, another company's unit")).toBe(404);
    expect(status("chain 409, the unit already has one")).toBe(409);
    expect(body("chain 403 MODULE_DISABLED, before the invalid body's 400").code).toBe("MODULE_DISABLED");
    expect(status("chain 500, the Unit Event write fails inside the transaction")).toBe(500);
    expect(status("patch 200 a new address")).toBe(200);
    expect(rowsAfter("patch 200 a new address").address.map((a) => a.line)).toContain("Lido beach road");
    expect(status("patch 200 an existing address and a new pin")).toBe(200);
    expect(status("patch 404, no such chain")).toBe(404);
    expect(status("patch, another company's chain")).toBe(404);
    expect(rowsAfter("patch, another company's chain").titleChain.find((c) => c.id === CHAIN_OFF)?.plotNumber).toBe("OFF-1");
    // owners
    expect(status("link 201 a Person by id")).toBe(201);
    expect(rowsAfter("link 201 a Person by id").titleLink[0]).toMatchObject({ ownerPersonId: HODAN, sequence: 1 });
    expect(status("link 201 the company itself, its Person recorded first")).toBe(201);
    expect(rowsAfter("link 201 the company itself, its Person recorded first").person.filter((p) => p.isCompanySelf === true)).toHaveLength(1);
    expect(status("link 404, another company's Person")).toBe(404);
    expect(status("link 404, no such chain")).toBe(404);
    expect(status("link, another company's chain")).toBe(404);
    expect(status("link 400, no owner")).toBe(400);
    // evidence
    expect(status("evidence 201 an existing private document")).toBe(201);
    expect(rowsAfter("evidence 201 an existing private document").titleEvidence[0]).toMatchObject({ documentId: DOC_PRIVATE, kind: "SALE_DEED" });
    expect(body("evidence, a document that is not private").code).toBe("DOCUMENT_NOT_PRIVATE");
    expect(rowsAfter("evidence, a document that is not private").titleEvidence).toHaveLength(0);
    expect(status("evidence 201 a witness to owner 1")).toBe(201);
    expect(status("evidence 201 an uploaded deed, stored private")).toBe(201);
    expect(gatewayAnswers[at("evidence 201 an uploaded deed, stored private")].stored).toEqual([expect.objectContaining({ visibility: "private", category: "OTHER", originalname: "deed.png" })]);
    expect(rowsAfter("evidence 201 an uploaded deed, stored private").document.find((d) => d.type === "TITLE_SALE_DEED")).toMatchObject({ visibility: "PRIVATE", unitId: U1 });
    expect(status("evidence 201 an uploaded identity card of a new Person")).toBe(201);
    expect(gatewayAnswers[at("evidence 201 an uploaded identity card of a new Person")].stored).toEqual([expect.objectContaining({ visibility: "private", category: "IDENTITY_CARD" })]);
    expect(rowsAfter("evidence 201 an uploaded identity card of a new Person").person.map((p) => p.name)).toContain("Cali Nuur");
    expect(status("evidence 404, no such chain")).toBe(404);
    expect(status("evidence, another company's chain")).toBe(404);
    expect(status("evidence 401, no token")).toBe(401);
    // the neighbours, which stayed on Express until ADR-060
    expect(status("preflight OPTIONS on the unit chain, allowed Origin")).toBe(204);
    expect(status("neighbour: GET /sales/title/holds stays on Express")).toBe(200);
    expect(status("neighbour: GET /sales/listings stays on Express")).toBe(200);
  });
});

describe("#194: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", () => {
    for (const name of MOVED) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        "get /api/v1/admin/sales/title/rules",
        "get /api/v1/admin/sales/title/units/:unitId/chain",
        "post /api/v1/admin/sales/title/units/:unitId/chain",
        "get /api/v1/admin/sales/title/chains/:chainId",
        "patch /api/v1/admin/sales/title/chains/:chainId",
        "post /api/v1/admin/sales/title/chains/:chainId/links",
        "post /api/v1/admin/sales/title/chains/:chainId/evidence",
        "get /api/v1/admin/sales/title/chains/:chainId/completeness",
        "get /api/v1/admin/sales/units/:unitId/inventory-items",
        "post /api/v1/admin/sales/units/:unitId/inventory-item",
        "post /api/v1/admin/sales/units/:unitId/inventory-item/detach",
      ]),
    );
    // ADR-060: the routes beside them left Express after them. Nest binds those, these eleven and the Building's door, nothing more.
    const rest = LANE_6_MOVED.filter((r) => r.includes(" /api/v1/admin/sales/")).map((r) => r.replace(/^[A-Z]+/, (method) => method.toLowerCase()));
    expect(rest).toEqual(expect.arrayContaining(["post /api/v1/admin/sales/title/deals/:dealId/double-sale", "post /api/v1/admin/sales/title/holds/:holdId/resolve", "post /api/v1/admin/sales/listings"]));
    const ofSales = [...new Set(routes.filter((r) => r.includes(" /api/v1/admin/sales/")))].filter((r) => !/sales\/buildings\/:buildingId\/(attachments|attachment\/end|title-chain|title-chain\/evidence)$/.test(r));
    expect(ofSales).toHaveLength(11 + rest.length);
    expect(ofSales).toEqual(expect.arrayContaining(rest));
  });
});

describe("#194: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, rules reads meet the 429 at the request number the recording met it", async () => {
    let n = requestsSent;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: `${T}/rules` }));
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
