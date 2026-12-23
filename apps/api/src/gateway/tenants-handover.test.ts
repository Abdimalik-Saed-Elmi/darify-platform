import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #203 (P2-16): PM'S TENANTS - the twelve writes (create, bulk import, a portal login, edit, delete and a document
 * upload, on the admin and the manager mounts) and the six reads on the same routers (the list, one Tenant and its
 * documents, on each mount) - ANSWER EXACTLY WHAT EXPRESS ANSWERED, RAW BYTES, AND LEAVE THE SAME ROWS.
 *
 * The shape of sales-title-handover.test.ts (#194). The reference is a RECORDING (ADR-057): `__recordings__/tenants.json`
 * was written by THIS file at the pinned ref - the last commit with these registrations on Express - from the legacy
 * app served directly, after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_TENANTS=1 npx vitest run src/gateway/tenants-handover.test.ts
 *
 * WHAT THIS FILE CARRIES THAT THE WRITE COMPARATOR CANNOT (docs/docs/findings/P2-16-tenants):
 *   - a portal login's 2xx. The User row's password is a bcrypt hash with a random salt. Here bcryptjs's `hash` is the
 *     real bcrypt run with ONE FIXED SALT (FIXED_SALT below), so the hash - in the row, and in the answer, where the
 *     fake client returns whole rows - is the same bytes on every run; the named-for checks prove with
 *     bcrypt.compareSync that it is the hash of the password the request sent. Nothing is masked. A `password` key in
 *     a recorded body is that fake returning whole rows for a `select`, not the app's answer: the real omission is
 *     proven on PostgreSQL by src/business/pm/tenants/infrastructure/tenant-login-and-upload.postgres.test.ts;
 *   - a document upload's 2xx (the real fallback store names the file with a nanoid; here the store is a fake that
 *     answers a url derived from the bytes, and every call is recorded with its arguments), PASSPORT_PHOTO included;
 *   - a body that names a login by userId (link, promote, refuse), which the comparator cannot send across two arms;
 *   - an edit naming a userId no User has (the handler's catch answers 500);
 *   - SECURITY #26 (the owner's ruling of 6 Dec 2026), RE-PROVEN: a manager is refused a Tenant outside his Buildings
 *     on every route that names one - the single read, the documents list and upload, the login, the edit, the delete;
 *   - the six reads, the neighbours (a Tenant's leases, on Express when this was recorded; #319 moved them), and the rate limiter's window.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "tenants-handover-secret-32chars-xyz";
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    stored: [] as Array<{ sha256: string; size: number; originalname: string; mimetype: string; ownerId: string; category: string; name: unknown; context: unknown; companyId: unknown }>,
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
// The object store: a fake that keeps nothing and answers a url derived from the bytes (the real fallback's name is a
// nanoid, so no recording could replay it). Every call is recorded with its arguments.
vi.mock("@/lib/digitalocean-spaces", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/digitalocean-spaces")>();
  return {
    ...actual,
    uploadFile: async (file: Express.Multer.File, ownerId: string, category: string, meta: { name?: string; context?: string; companyId?: string }) => {
      const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
      h.stored.push({ sha256, size: file.buffer.length, originalname: file.originalname, mimetype: file.mimetype, ownerId, category, name: meta?.name ?? null, context: meta?.context ?? null, companyId: meta?.companyId ?? null });
      return { success: true, document: { fileUrl: `https://storage.example.invalid/tenant/${sha256.slice(0, 16)}-${file.originalname}` } };
    },
  };
});
// bcrypt with one fixed salt (22 characters of bcrypt's alphabet): the real hash, the same bytes on every run.
vi.mock("bcryptjs", async (importActual) => {
  const actual = await importActual<typeof import("bcryptjs")>();
  const FIXED_SALT = "$2a$10$p216tenantshandoversle";
  const hash = async (s: string) => actual.hashSync(s, FIXED_SALT);
  return { ...actual, hash, default: { ...(actual as unknown as { default: object }).default, hash } };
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
import { auditRowForResponse } from "@/lib/audit-redaction";

/** The recording predates the audit redaction rule: the same rule is applied to its audit rows, and to nothing else. */
const withHiddenSecrets = (rows: unknown) => {
  const recorded = rows as { auditLog: object[] };
  return { ...recorded, auditLog: recorded.auditLog.map((row) => auditRowForResponse(row)) };
};

const RECORDING = path.join(__dirname, "__recordings__", "tenants.json");
const RECORD = process.env.P2_RECORD_TENANTS === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B1 = "665f0000000000000000b001"; // Hodan Towers: the manager's
const B2 = "665f0000000000000000b002"; // Bakara Plaza: not the manager's
const U1 = "665f00000000000000009001"; // in B1
const U2 = "665f00000000000000009002"; // in B2
const U3 = "665f00000000000000009003"; // in B1
const L1 = "665f00000000000000008001"; // ACTIVE, U1
const L2 = "665f00000000000000008002"; // ACTIVE, U2
const L3 = "665f00000000000000008003"; // ENDED, U3
const T_IN = "665f00000000000000007001"; // on L1: in the manager's scope
const T_OUT = "665f00000000000000007002"; // on L2 only: outside it
const T_FREE = "665f00000000000000007003"; // no lease, no login: in scope by the `none` arm
const T_LOGIN = "665f00000000000000007004"; // on L3 (ended), with a portal login
const T_GONE = "665f00000000000000007005"; // deleted
const T_OFF = "665f00000000000000007006"; // another Company's
const DOC_IN = "665f0000000000000000e001";
const NONE = "665f0000000000000000ffff";
const BAD = "%E0%A4%A"; // a :param that does not decode
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  tenantLogin: { id: "665f0000000000000000a008", email: "deeqa@x.test", name: "Deeqa", role: "TENANT", companyId: C },
  free: { id: "665f0000000000000000a010", email: "free@x.test", name: "Faarax", role: "TENANT", companyId: C },
  utility: { id: "665f0000000000000000a011", email: "utility@x.test", name: "Ubax", role: "UTILITY_ADMIN", companyId: null },
  owner: { id: "665f0000000000000000a012", email: "owner@x.test", name: "Odawaa", role: "PROPERTY_OWNER", companyId: C },
  offTenant: { id: "665f0000000000000000a013", email: "off@x.test", name: "Ogaal", role: "TENANT", companyId: C_OFF },
};
type Actor = "admin" | "manager" | "tenantLogin";

function fresh(pmSuspended = false) {
  h.db = new FakePrisma({ schema: true });
  h.stored = [];
  const at = new Date("2026-11-02T00:00:00.000Z");
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Another company", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("entitlement", { companyId: C, capability: "pm", status: pmSuspended ? "suspended" : "active", source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: null, password: "x", isDeleted: false, isActive: true, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  h.db.seed("building", { id: B1, companyId: C, name: "Hodan Towers", isDeleted: false, isActive: true, createdAt: at });
  h.db.seed("building", { id: B2, companyId: C, name: "Bakara Plaza", isDeleted: false, isActive: true, createdAt: at });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B1, role: "MANAGER", isActive: true, isDeleted: false });
  for (const [id, unitNumber, buildingId] of [[U1, "101", B1], [U2, "G01", B2], [U3, "102", B1]] as const) {
    h.db.seed("unit", { id, companyId: C, buildingId, unitNumber, floorNumber: 1, isDeleted: false, createdAt: at, updatedAt: at });
  }
  const tenant = (id: string, displayName: string, extra: Record<string, unknown> = {}) =>
    h.db.seed("tenant", { id, companyId: C, userId: null, personId: null, displayName, contactPhone: "+252610000000", contactEmail: null, nationalId: null, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, ...extra });
  tenant(T_IN, "Amina In Scope", { nationalId: "SO-IN-1" });
  tenant(T_OUT, "Bashir Out Of Scope");
  tenant(T_FREE, "Cali No Lease");
  tenant(T_LOGIN, "Deeqa With Login", { userId: users.tenantLogin.id, contactEmail: "deeqa@x.test" });
  tenant(T_GONE, "Gone Tenant", { isDeleted: true, isActive: false });
  tenant(T_OFF, "Another company's tenant", { companyId: C_OFF });
  const lease = (id: string, unitId: string, status: string, tenantId: string, n: number) => {
    h.db.seed("lease", { id, companyId: C, unitId, startDate: new Date("2026-01-01T00:00:00Z"), endDate: new Date("2026-12-31T00:00:00Z"), rentAmount: 500, securityDeposit: 500, currency: "USD", status, occupantType: "TENANT", isDeleted: false, createdAt: at, updatedAt: at });
    h.db.seed("leaseTenant", { id: `665f0000000000000000610${n}`, companyId: C, leaseId: id, tenantId, role: "PRIMARY", isActive: true, isDeleted: false, startDate: new Date("2026-01-01T00:00:00Z"), endDate: null, createdAt: at });
  };
  lease(L1, U1, "ACTIVE", T_IN, 1);
  lease(L2, U2, "ACTIVE", T_OUT, 2);
  lease(L3, U3, "ENDED", T_LOGIN, 3);
  h.db.seed("document", { id: DOC_IN, companyId: C, tenantId: T_IN, name: "National ID", fileName: "id.png", type: "NATIONAL_ID", url: "https://storage.example.invalid/tenant/seeded-id.png", fileSize: 1024, fileType: "image/png", status: "PENDING", uploadedById: users.admin.id, isDeleted: false, uploadedAt: at, updatedAt: at });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor): string {
  const u = users[actor];
  return jwt.sign({ id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined }, SECRET(), { expiresIn: "1h" });
}

const A = "/api/v1/admin/tenants";
const M = "/api/v1/manager/tenants";

type Part = { name: string; value?: string; filename?: string; type?: string; data?: Buffer };
const BOUNDARY = "----tenants-handover-boundary";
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
const ID_CARD = Buffer.concat([PNG_SIG, crypto.createHash("sha512").update("id card").digest(), Buffer.alloc(256, 3)]);
const PHOTO = Buffer.concat([PNG_SIG, crypto.createHash("sha512").update("passport photo").digest(), Buffer.alloc(128, 5)]);
const LEASE_SCAN = Buffer.concat([PNG_SIG, crypto.createHash("sha512").update("lease scan").digest(), Buffer.alloc(64, 9)]);
const file = (name: string, filename: string, data: Buffer): Part => ({ name, filename, type: "image/png", data });

/** The one password every login scenario sends; the named-for checks prove each stored hash is its hash. */
const PASSWORD = "p2-16-portal-password";

type Scenario = {
  name: string;
  actor?: Actor | null;
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  parts?: Part[];
  pmSuspended?: boolean;
  faultOn?: string;
};

/** In order. Do not reorder: the rate limiter's headers count every request before each one. Keep the total under 100. */
const SCENARIOS: Scenario[] = [
  // ---- the reads
  { name: "admin list 200, allowed Origin", actor: "admin", method: "GET", path: A, headers: { origin: ORIGIN } },
  { name: "admin list 200, search", actor: "admin", method: "GET", path: `${A}?search=amina` },
  { name: "admin list 200, no lease", actor: "admin", method: "GET", path: `${A}?leaseStatus=no_lease` },
  { name: "admin list 200, ended", actor: "admin", method: "GET", path: `${A}?leaseStatus=ended` },
  { name: "admin list 200, one building", actor: "admin", method: "GET", path: `${A}?buildingId=${B2}` },
  { name: "admin list 400, limit zero", actor: "admin", method: "GET", path: `${A}?limit=0` },
  { name: "manager list 200, scoped to his buildings", actor: "manager", method: "GET", path: M },
  { name: "manager list 403, a building that is not his", actor: "manager", method: "GET", path: `${M}?buildingId=${B2}` },
  { name: "admin get 200 with its leases and documents", actor: "admin", method: "GET", path: `${A}/${T_IN}` },
  { name: "admin get 404, no such tenant", actor: "admin", method: "GET", path: `${A}/${NONE}` },
  { name: "admin get 404, another company's tenant", actor: "admin", method: "GET", path: `${A}/${T_OFF}` },
  { name: "admin get 404, a deleted tenant", actor: "admin", method: "GET", path: `${A}/${T_GONE}` },
  { name: "admin get 500, a malformed tenant id", actor: "admin", method: "GET", path: `${A}/${BAD}` },
  { name: "manager get 200, in scope", actor: "manager", method: "GET", path: `${M}/${T_IN}` },
  { name: "manager get 403, outside his buildings (SECURITY #26)", actor: "manager", method: "GET", path: `${M}/${T_OUT}` },
  { name: "admin documents 200", actor: "admin", method: "GET", path: `${A}/${T_IN}/documents` },
  { name: "admin documents 404, another company's tenant", actor: "admin", method: "GET", path: `${A}/${T_OFF}/documents` },
  { name: "manager documents 200, in scope", actor: "manager", method: "GET", path: `${M}/${T_IN}/documents` },
  { name: "manager documents 403, outside his buildings (SECURITY #26)", actor: "manager", method: "GET", path: `${M}/${T_OUT}/documents` },
  // ---- POST /tenants
  { name: "create 201", actor: "admin", method: "POST", path: A, json: { displayName: "Hodan Created", contactPhone: "+252610001111", dateOfBirth: "1990-05-01" } },
  { name: "create 201 linking a tenant login", actor: "admin", method: "POST", path: A, json: { displayName: "Faarax Linked", userId: users.free.id } },
  { name: "create 201 promoting a login to TENANT", actor: "admin", method: "POST", path: A, json: { displayName: "Ubax Promoted", userId: users.utility.id } },
  { name: "create 400, an owner's login", actor: "admin", method: "POST", path: A, json: { displayName: "Odawaa", userId: users.owner.id } },
  { name: "create 400, another company's login", actor: "admin", method: "POST", path: A, json: { displayName: "Ogaal", userId: users.offTenant.id } },
  { name: "create 400, a login already a tenant", actor: "admin", method: "POST", path: A, json: { displayName: "Deeqa Again", userId: users.tenantLogin.id } },
  { name: "create 400, nothing to identify", actor: "admin", method: "POST", path: A, json: { occupation: "Teacher" } },
  { name: "create 403 MODULE_DISABLED, pm suspended", actor: "admin", method: "POST", path: A, json: { displayName: "Never" }, pmSuspended: true },
  { name: "manager create 201", actor: "manager", method: "POST", path: M, json: { displayName: "Manager Created" } },
  { name: "manager create 201, pm suspended (no gate on the manager mount)", actor: "manager", method: "POST", path: M, json: { displayName: "Manager PM Off" }, pmSuspended: true },
  // ---- POST /tenants/import
  { name: "import 200, one row linking a login, one refused", actor: "admin", method: "POST", path: `${A}/import`, json: { tenants: [{ displayName: "Imported One", userId: users.free.id }, { displayName: "Imported Two" }, { displayName: "Imported Refused", userId: users.owner.id }] } },
  { name: "manager import 200", actor: "manager", method: "POST", path: `${M}/import`, json: { tenants: [{ displayName: "Manager Imported" }] } },
  // ---- POST /tenants/:tenantId/create-user
  { name: "create-user 201", actor: "admin", method: "POST", path: `${A}/${T_FREE}/create-user`, json: { name: "Cali Portal", email: "Cali.Portal@X.test", password: PASSWORD, phone: "+252610002222" } },
  { name: "manager create-user 201, in scope", actor: "manager", method: "POST", path: `${M}/${T_IN}/create-user`, json: { name: "Amina Portal", email: "amina.portal@x.test", password: PASSWORD } },
  { name: "manager create-user 403, outside his buildings (SECURITY #26)", actor: "manager", method: "POST", path: `${M}/${T_OUT}/create-user`, json: { name: "Bashir Portal", email: "bashir.portal@x.test", password: PASSWORD } },
  { name: "create-user 500, the audit write fails after the login commits", actor: "admin", method: "POST", path: `${A}/${T_FREE}/create-user`, json: { name: "Cali Portal", email: "cali.fault@x.test", password: PASSWORD }, faultOn: "auditLog" },
  { name: "create-user 400, the tenant already has a login", actor: "admin", method: "POST", path: `${A}/${T_LOGIN}/create-user`, json: { name: "Deeqa", email: "deeqa.two@x.test", password: PASSWORD } },
  { name: "create-user 404, another company's tenant", actor: "admin", method: "POST", path: `${A}/${T_OFF}/create-user`, json: { name: "Off", email: "off.two@x.test", password: PASSWORD } },
  // ---- PUT /tenants/:tenantId
  { name: "put 200 linking a login", actor: "admin", method: "PUT", path: `${A}/${T_FREE}`, json: { userId: users.free.id, notes: "linked" } },
  { name: "put 400, a login linked to another tenant", actor: "admin", method: "PUT", path: `${A}/${T_FREE}`, json: { userId: users.tenantLogin.id } },
  { name: "put 500, a userId no User has", actor: "admin", method: "PUT", path: `${A}/${T_FREE}`, json: { userId: NONE } },
  { name: "put 404, another company's tenant", actor: "admin", method: "PUT", path: `${A}/${T_OFF}`, json: { notes: "x" } },
  { name: "put 500, a malformed tenant id", actor: "admin", method: "PUT", path: `${A}/${BAD}`, json: { notes: "x" } },
  { name: "manager put 200, in scope", actor: "manager", method: "PUT", path: `${M}/${T_IN}`, json: { occupation: "Nurse", isActive: false } },
  { name: "manager put 403, outside his buildings (SECURITY #26)", actor: "manager", method: "PUT", path: `${M}/${T_OUT}`, json: { notes: "outside" } },
  // ---- DELETE /tenants/:tenantId
  { name: "delete 200", actor: "admin", method: "DELETE", path: `${A}/${T_FREE}` },
  { name: "delete 400, an active lease", actor: "admin", method: "DELETE", path: `${A}/${T_IN}` },
  { name: "delete 404, a deleted tenant", actor: "admin", method: "DELETE", path: `${A}/${T_GONE}` },
  { name: "manager delete 200, in scope by having no lease", actor: "manager", method: "DELETE", path: `${M}/${T_FREE}` },
  { name: "manager delete 403, outside his buildings (SECURITY #26)", actor: "manager", method: "DELETE", path: `${M}/${T_OUT}` },
  // ---- POST /tenants/:tenantId/documents (multipart)
  { name: "upload 200, an identity card", actor: "admin", method: "POST", path: `${A}/${T_IN}/documents`, parts: [{ name: "documentType", value: "NATIONAL_ID" }, { name: "name", value: "ID card" }, { name: "description", value: "front" }, { name: "isRequired", value: "true" }, { name: "expiryDate", value: "2030-01-01" }, file("file", "id.png", ID_CARD)] },
  { name: "upload 200, a passport photo becomes the tenant's photo", actor: "admin", method: "POST", path: `${A}/${T_IN}/documents`, parts: [{ name: "documentType", value: "PASSPORT_PHOTO" }, file("file", "photo.png", PHOTO)] },
  { name: "upload 200, a file in a document_ field, no type", actor: "admin", method: "POST", path: `${A}/${T_FREE}/documents`, parts: [file("document_lease", "lease.png", LEASE_SCAN)] },
  { name: "upload 400, no file", actor: "admin", method: "POST", path: `${A}/${T_IN}/documents`, parts: [{ name: "documentType", value: "NATIONAL_ID" }] },
  { name: "upload 404, another company's tenant", actor: "admin", method: "POST", path: `${A}/${T_OFF}/documents`, parts: [file("file", "id.png", ID_CARD)] },
  { name: "upload 403 MODULE_DISABLED, pm suspended", actor: "admin", method: "POST", path: `${A}/${T_IN}/documents`, parts: [file("file", "id.png", ID_CARD)], pmSuspended: true },
  { name: "manager upload 200, in scope", actor: "manager", method: "POST", path: `${M}/${T_IN}/documents`, parts: [{ name: "documentType", value: "NATIONAL_ID" }, file("file", "id.png", ID_CARD)] },
  { name: "manager upload 200, in scope by having no lease", actor: "manager", method: "POST", path: `${M}/${T_FREE}/documents`, parts: [file("file", "id.png", ID_CARD)] },
  { name: "manager upload 403, outside his buildings (SECURITY #26)", actor: "manager", method: "POST", path: `${M}/${T_OUT}/documents`, parts: [{ name: "documentType", value: "NATIONAL_ID" }, file("file", "id.png", ID_CARD)] },
  // ---- the edges and the neighbours (a Tenant's leases, which #319 moved; the names are the recording's keys)
  { name: "preflight OPTIONS on the tenants list, allowed Origin", actor: null, method: "OPTIONS", path: A, headers: { origin: ORIGIN, "access-control-request-method": "POST" } },
  { name: "create 401, no token", actor: null, method: "POST", path: A, json: { displayName: "x" } },
  { name: "manager create 403, a tenant's login on the manager mount", actor: "tenantLogin", method: "POST", path: M, json: { displayName: "x" } },
  { name: "neighbour: GET /tenants/:tenantId/leases stays on Express", actor: "admin", method: "GET", path: `${A}/${T_IN}/leases` },
  { name: "neighbour: GET /manager/tenants/:tenantId/leases stays on Express", actor: "manager", method: "GET", path: `${M}/${T_IN}/leases` },
];

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor)}`;
  let body: string | Buffer | undefined;
  if (s.parts) {
    body = multipart(s.parts);
    headers["content-type"] = `multipart/form-data; boundary=${BOUNDARY}`;
    headers["content-length"] = body.length;
  } else if (s.json !== undefined) {
    body = JSON.stringify(s.json);
    headers["content-type"] = "application/json";
    headers["content-length"] = Buffer.byteLength(body);
  }
  return { method: s.method, path: s.path, headers, body };
}

const MODELS = ["tenant", "person", "user", "document", "auditLog", "lease", "leaseTenant"] as const;
const rowsOf = async () => {
  const out: Record<string, unknown> = {};
  for (const m of MODELS) {
    const rows = (await (h.db.asGlobalClient as unknown as Record<string, { findMany: (a: unknown) => Promise<Array<Record<string, unknown>>> }>)[m].findMany({ orderBy: { id: "asc" } })) ?? [];
    out[m] = rows;
  }
  return out;
};

type Run = { request: { method: string; path: string }; answer: RawAnswer; rows: unknown; stored: unknown };
async function run(base: string, s: Scenario): Promise<Run> {
  fresh(s.pmSuspended);
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const r = request(s);
  const answer = await send(base, r);
  h.db.failOn.clear();
  return { request: { method: r.method, path: r.path }, answer, rows: await rowsOf(), stored: [...h.stored] };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Run[] = [];
const legacyAnswers: Run[] = [];
const requestsSent = SCENARIOS.length;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-17T09:00:00.000Z") });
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
const tenantAfter = (name: string, id: string) => rowsAfter(name).tenant.find((t) => t.id === id);

/** Rows as JSON: a BigInt column is written as "<digits>n". */
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x)));

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown; stored: unknown };

/** The scenarios whose route left Express: after the move the legacy app alone answers each its 404. */
const MOVED = [
  "admin list 200, allowed Origin",
  "manager list 200, scoped to his buildings",
  "admin get 200 with its leases and documents",
  "manager get 200, in scope",
  "admin documents 200",
  "manager documents 200, in scope",
  "create 201",
  "manager create 201",
  "import 200, one row linking a login, one refused",
  "manager import 200",
  "create-user 201",
  "manager create-user 201, in scope",
  "put 200 linking a login",
  "manager put 200, in scope",
  "delete 200",
  "manager delete 200, in scope by having no lease",
  "upload 200, an identity card",
  "manager upload 200, in scope",
];

describe("#203: every tenant route through the gateway answers its Express recording, byte for byte", () => {
  it("the scenarios stay under the rate limiter's window", () => {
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
            "Written by tenants-handover.test.ts with P2_RECORD_TENANTS=1 at the pinned ref (the last commit with the twelve tenant writes and their six reads on Express). Raw answers of the legacy app served directly, the rows each scenario left, and what the fake object store was asked to keep; Date masked; bodies base64; bcrypt ran with one fixed salt, so a login's hash is the same bytes on every run. A `password` key in a recorded body is the FAKE client returning whole rows for a `select` - not the app's answer; the real omission (no password, no hash, in the login's 201) is proven on PostgreSQL by src/business/pm/tenants/infrastructure/tenant-login-and-upload.postgres.test.ts.",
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
      expect(plain(gatewayAnswers[i].rows), rec.name).toEqual(withHiddenSecrets(rec.rows));
      expect(gatewayAnswers[i].stored, rec.name).toEqual(rec.stored);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    // the reads
    expect(body("admin list 200, allowed Origin").data.map((t: { id: string }) => t.id).sort()).toEqual([T_IN, T_OUT, T_FREE, T_LOGIN].sort());
    expect(body("admin list 200, search").data.map((t: { id: string }) => t.id)).toEqual([T_IN]);
    expect(body("admin list 200, no lease").data.map((t: { id: string }) => t.id)).toEqual([T_FREE]);
    expect(body("admin list 200, ended").data.map((t: { id: string }) => t.id)).toEqual([T_LOGIN]);
    expect(body("admin list 200, one building").data.map((t: { id: string }) => t.id)).toEqual([T_OUT]);
    expect(status("admin list 400, limit zero")).toBe(400);
    expect(body("manager list 200, scoped to his buildings").data.map((t: { id: string }) => t.id).sort()).toEqual([T_IN, T_FREE, T_LOGIN].sort());
    expect(status("manager list 403, a building that is not his")).toBe(403);
    expect(body("admin get 200 with its leases and documents").data).toMatchObject({ id: T_IN, financialSummary: { leaseCount: 1, activeLeaseCount: 1 } });
    expect(body("admin get 200 with its leases and documents").data.documents).toHaveLength(1);
    expect(status("admin get 404, no such tenant")).toBe(404);
    expect(status("admin get 404, another company's tenant")).toBe(404);
    expect(status("admin get 404, a deleted tenant")).toBe(404);
    expect(status("admin get 500, a malformed tenant id")).toBe(500);
    expect(status("manager get 200, in scope")).toBe(200);
    expect(body("manager get 403, outside his buildings (SECURITY #26)").code).toBe("BUILDING_ACCESS_DENIED");
    expect(body("admin documents 200").data).toHaveLength(1);
    expect(status("admin documents 404, another company's tenant")).toBe(404);
    expect(status("manager documents 200, in scope")).toBe(200);
    expect(body("manager documents 403, outside his buildings (SECURITY #26)").code).toBe("BUILDING_ACCESS_DENIED");
    // create
    expect(status("create 201")).toBe(201);
    expect(rowsAfter("create 201").tenant.find((t) => t.displayName === "Hodan Created")?.personId).toBeTruthy();
    expect(rowsAfter("create 201").auditLog.some((a) => a.entityType === "TENANT" && a.action === "CREATE")).toBe(true);
    expect(status("create 201 linking a tenant login")).toBe(201);
    expect(rowsAfter("create 201 linking a tenant login").tenant.find((t) => t.displayName === "Faarax Linked")?.userId).toBe(users.free.id);
    expect(status("create 201 promoting a login to TENANT")).toBe(201);
    expect(rowsAfter("create 201 promoting a login to TENANT").user.find((u) => u.id === users.utility.id)).toMatchObject({ role: "TENANT", companyId: C });
    expect(body("create 400, an owner's login").error).toBe("This user role cannot be registered as a tenant");
    expect(body("create 400, another company's login").error).toBe("User belongs to a different company");
    expect(body("create 400, a login already a tenant").error).toBe("This user is already a tenant in your company");
    expect(status("create 400, nothing to identify")).toBe(400);
    expect(body("create 403 MODULE_DISABLED, pm suspended").code).toBe("MODULE_DISABLED");
    expect(status("manager create 201")).toBe(201);
    expect(status("manager create 201, pm suspended (no gate on the manager mount)")).toBe(201);
    // import
    expect(body("import 200, one row linking a login, one refused").data).toMatchObject({ created: 2, failed: 1 });
    expect(rowsAfter("import 200, one row linking a login, one refused").tenant.find((t) => t.displayName === "Imported One")?.userId).toBe(users.free.id);
    expect(body("manager import 200").data).toMatchObject({ created: 1, failed: 0 });
    // the portal login: bcrypt ran with the test's one fixed salt; compareSync proves the stored hash is the password's
    expect(status("create-user 201")).toBe(201);
    const login = rowsAfter("create-user 201").user.find((u) => u.email === "cali.portal@x.test");
    expect(login).toMatchObject({ role: "TENANT", companyId: C });
    expect(bcrypt.compareSync(PASSWORD, login?.password as string)).toBe(true);
    expect(tenantAfter("create-user 201", T_FREE)?.userId).toBe(login?.id);
    expect(status("manager create-user 201, in scope")).toBe(201);
    expect(body("manager create-user 403, outside his buildings (SECURITY #26)").code).toBe("BUILDING_ACCESS_DENIED");
    expect(rowsAfter("manager create-user 403, outside his buildings (SECURITY #26)").user.some((u) => u.email === "bashir.portal@x.test")).toBe(false);
    expect(status("create-user 500, the audit write fails after the login commits")).toBe(500);
    expect(rowsAfter("create-user 500, the audit write fails after the login commits").user.some((u) => u.email === "cali.fault@x.test")).toBe(true);
    expect(status("create-user 400, the tenant already has a login")).toBe(400);
    expect(status("create-user 404, another company's tenant")).toBe(404);
    // edit
    expect(status("put 200 linking a login")).toBe(200);
    expect(tenantAfter("put 200 linking a login", T_FREE)?.userId).toBe(users.free.id);
    expect(status("put 400, a login linked to another tenant")).toBe(400);
    expect(status("put 500, a userId no User has")).toBe(500);
    expect(status("put 404, another company's tenant")).toBe(404);
    expect(status("put 500, a malformed tenant id")).toBe(500);
    expect(tenantAfter("manager put 200, in scope", T_IN)).toMatchObject({ occupation: "Nurse", isActive: false });
    expect(body("manager put 403, outside his buildings (SECURITY #26)").code).toBe("BUILDING_ACCESS_DENIED");
    expect(tenantAfter("manager put 403, outside his buildings (SECURITY #26)", T_OUT)?.notes ?? null).toBeNull();
    // delete
    expect(tenantAfter("delete 200", T_FREE)).toMatchObject({ isDeleted: true, isActive: false });
    expect(body("delete 400, an active lease").error).toBe("Cannot delete tenant with an active lease");
    expect(status("delete 404, a deleted tenant")).toBe(404);
    expect(tenantAfter("manager delete 200, in scope by having no lease", T_FREE)).toMatchObject({ isDeleted: true });
    expect(body("manager delete 403, outside his buildings (SECURITY #26)").code).toBe("BUILDING_ACCESS_DENIED");
    expect(tenantAfter("manager delete 403, outside his buildings (SECURITY #26)", T_OUT)).toMatchObject({ isDeleted: false });
    // documents
    expect(status("upload 200, an identity card")).toBe(200);
    expect(gatewayAnswers[at("upload 200, an identity card")].stored).toEqual([expect.objectContaining({ ownerId: T_IN, category: "NATIONAL_ID", context: "tenant", originalname: "id.png" })]);
    expect(rowsAfter("upload 200, an identity card").document.find((d) => d.fileName === "id.png" && d.id !== DOC_IN)).toMatchObject({ tenantId: T_IN, isRequired: true, status: "PENDING" });
    expect(tenantAfter("upload 200, a passport photo becomes the tenant's photo", T_IN)?.photoUrl).toMatch(/photo\.png$/);
    expect(status("upload 200, a file in a document_ field, no type")).toBe(200);
    expect(body("upload 400, no file").error).toBe("No document file uploaded");
    expect(status("upload 404, another company's tenant")).toBe(404);
    expect(gatewayAnswers[at("upload 404, another company's tenant")].stored).toEqual([]);
    expect(body("upload 403 MODULE_DISABLED, pm suspended").code).toBe("MODULE_DISABLED");
    expect(status("manager upload 200, in scope")).toBe(200);
    expect(status("manager upload 200, in scope by having no lease")).toBe(200);
    expect(body("manager upload 403, outside his buildings (SECURITY #26)").code).toBe("BUILDING_ACCESS_DENIED");
    expect(gatewayAnswers[at("manager upload 403, outside his buildings (SECURITY #26)")].stored).toEqual([]);
    expect(rowsAfter("manager upload 403, outside his buildings (SECURITY #26)").document).toHaveLength(1);
    // the edges and the neighbours
    expect(status("preflight OPTIONS on the tenants list, allowed Origin")).toBe(204);
    expect(status("create 401, no token")).toBe(401);
    expect(status("manager create 403, a tenant's login on the manager mount")).toBe(403);
    expect(status("neighbour: GET /tenants/:tenantId/leases stays on Express")).toBe(200);
    expect(status("neighbour: GET /manager/tenants/:tenantId/leases stays on Express")).toBe(200);
  });
});

describe("#203: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", () => {
    for (const name of MOVED) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    for (const mount of ["admin", "manager"]) {
      const X = `/api/v1/${mount}/tenants`;
      expect(routes).toEqual(
        expect.arrayContaining([
          `get ${X}`,
          `post ${X}`,
          `post ${X}/import`,
          `post ${X}/:tenantId/create-user`,
          `get ${X}/:tenantId`,
          `put ${X}/:tenantId`,
          `delete ${X}/:tenantId`,
          `get ${X}/:tenantId/documents`,
          `post ${X}/:tenantId/documents`,
        ]),
      );
      // Moved by #319 (ADR-060): the leases under a Tenant were left on Express here, as money. Now Nest has them.
      expect(routes, `${X}/:tenantId/leases`).toContain(`get ${X}/:tenantId/leases`);
    }
    for (const name of ["neighbour: GET /tenants/:tenantId/leases stays on Express", "neighbour: GET /manager/tenants/:tenantId/leases stays on Express"]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
  });
});

describe("#203: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, list reads meet the 429 at the request number the recording met it", async () => {
    let n = requestsSent;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: A }));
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
