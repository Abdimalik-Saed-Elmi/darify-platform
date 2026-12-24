import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #110 (P2-12): THE ELEVEN NO-MONEY ROUTES OF THE THREE BUSINESSES' BUILDING DOORS - GET .../attachments on the
 * pm, assoc and sales doors; POST /pm/buildings/:buildingId/attachment/owner; PATCH, POST .../shared-parts and POST
 * .../committee on /associations/buildings/:buildingId/attachment; POST /sales/buildings/:buildingId/attachment/end,
 * .../title-chain and .../title-chain/evidence - ANSWER EXACTLY WHAT EXPRESS ANSWERED, RAW BYTES, AND LEAVE THE SAME
 * ROWS.
 *
 * The shape of units-handover.test.ts (#108). The reference is a RECORDING (ADR-057): `__recordings__/business-doors.json`
 * was written by THIS file at the pinned ref - the last commit with these registrations on Express - from the legacy
 * app served directly, after checking that the gateway's fall-through answered the same bytes:
 *
 *   P2_RECORD_BUSINESS_DOORS=1 npx vitest run src/gateway/business-doors-handover.test.ts
 *
 * WHAT THIS FILE CARRIES THAT THE WRITE COMPARATOR CANNOT (docs/docs/findings/P2-12-business-doors): the comparator
 * sends a body VERBATIM to both databases, and a PostgreSQL id is not the MongoDB id (ADR-055), so no body that names
 * a Person, a shared part, a committee term or a Document can match across its arms - the owner change to a named
 * Person, every committee add and end, every shared-part end, and every evidence 2xx. Here both arms share one
 * database, so those are recorded.
 *
 * THE STARTING STATES. Each scenario starts from the same seed; one that needs a door open first runs its `prelude` -
 * the door's ATTACH - before its own request, on the same database. A prelude's answer must be a 2xx and is not itself compared: the rows it leaves are, after the scenario.
 *
 * Also recorded: the Module switches (assoc and sales suspended: 403 MODULE_DISABLED; pm suspended: a read passes, a
 * write is refused by the pm write gate), the role 403s BEFORE any 400 (owner ruling 6 Dec), a switched-off Company,
 * a malformed percent-escape in :buildingId, and the 500s. Date is frozen; a real JWT is minted per actor, so the REAL
 * authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "business-doors-handover-secret-32chars";
  // Layer 0 of the Module switches: assoc and sales released on this deployment, as on every deployment that sells them.
  process.env.ENABLED_MODULES = "assoc,sales";
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, oidSeq: 0 };
});
/*
 * An Association founded by the assoc attach takes `new ObjectId().toHexString()` (building-attachment.service.ts) - a
 * fresh random id on every call, which no recording could replay. Here a new ObjectId without an argument is the next
 * of a counter reset with every scenario's seed; an ObjectId built FROM a value is the real one.
 */
vi.mock("mongodb", async (importActual) => {
  const actual = await importActual<typeof import("mongodb")>();
  class ObjectId extends actual.ObjectId {
    constructor(...args: unknown[]) {
      if (args.length === 0 || args[0] === undefined) super(`6b17${String(++h.oidSeq).padStart(20, "0")}`);
      else super(...(args as [string]));
    }
  }
  return { ...actual, ObjectId, default: { ...actual, ObjectId } };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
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

const RECORDING = path.join(__dirname, "__recordings__", "business-doors.json");
const RECORD = process.env.P2_RECORD_BUSINESS_DOORS === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B = "665f0000000000000000b001";
const B_EMPTY = "665f0000000000000000b004";
const B_GONE = "665f0000000000000000b002";
const B_OFF = "665f0000000000000000b003";
const U1 = "665f00000000000000009001";
const U2 = "665f00000000000000009002";
const HODAN = "665f0000000000000000d001";
const CALI = "665f0000000000000000d002";
const OTHERS = "665f0000000000000000d003";
const DOC_PRIVATE = "665f0000000000000000e001";
const DOC_PUBLIC = "665f0000000000000000e002";
const PART = "665f0000000000000000f001";
const PART_ENDED = "665f0000000000000000f002";
const TERM = "665f0000000000000000f101";
const NONE = "665f0000000000000000ffff";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  adminOff: { id: "665f0000000000000000a003", email: "off@x.test", name: "Omar", role: "ADMIN", companyId: C_OFF },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
};
type Actor = keyof typeof users;
type Capability = "pm" | "assoc" | "sales";

function fresh(suspended: readonly Capability[] = []) {
  h.db = new FakePrisma({ schema: true });
  h.oidSeq = 0;
  const at = new Date("2026-11-02T00:00:00.000Z");
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, maxBuildings: 5 });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const capability of ["pm", "assoc", "sales"] as const) {
    const status = suspended.includes(capability) ? "suspended" : "active";
    h.db.seed("entitlement", { companyId: C, capability, status, source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
  }
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: null, password: "x", isDeleted: false, isActive: true, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  h.db.seed("building", { id: B, companyId: C, name: "Waberi Heights", floors: 4, propertyId: null, isDeleted: false, isActive: true, createdAt: at });
  h.db.seed("building", { id: B_EMPTY, companyId: C, name: "Bakara Plaza", floors: 3, propertyId: null, isDeleted: false, isActive: true, createdAt: at });
  h.db.seed("building", { id: B_GONE, companyId: C, name: "Demolished", floors: 2, isDeleted: true, isActive: false, createdAt: at });
  h.db.seed("building", { id: B_OFF, companyId: C_OFF, name: "Switched-off Tower", floors: 2, isDeleted: false, isActive: true, createdAt: at });
  let n = 0;
  for (const [id, unitNumber] of [
    [U1, "101"],
    [U2, "102"],
  ]) {
    const created = new Date(at.getTime() + ++n * 1000);
    h.db.seed("unit", { id, companyId: C, buildingId: B, unitNumber, floorNumber: 1, unitType: "Other", unitTypeId: null, isDeleted: false, createdAt: created, updatedAt: created });
  }
  h.db.seed("person", { id: HODAN, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false, createdAt: at });
  h.db.seed("person", { id: CALI, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Cali Nuur", isDeleted: false, createdAt: at });
  h.db.seed("person", { id: OTHERS, companyId: C_OFF, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Another company's", isDeleted: false, createdAt: at });
  const doc = (id: string, visibility: string | null) =>
    h.db.seed("document", { id, companyId: C, name: "Sale deed", fileName: "deed.pdf", type: "TITLE_EVIDENCE", url: `https://storage.example.invalid/${id}.pdf`, fileSize: 1024, fileType: "application/pdf", uploadedById: users.admin.id, visibility, isDeleted: false, uploadedAt: at, updatedAt: at });
  doc(DOC_PRIVATE, "PRIVATE");
  doc(DOC_PUBLIC, null);
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

const PM = `/api/v1/admin/pm/buildings/${B}`;
const AS = `/api/v1/admin/associations/buildings/${B}`;
const SA = `/api/v1/admin/sales/buildings/${B}`;

type Prelude = "pm" | "assoc" | "sales" | "chains";
/** The door's own ATTACH, or the building's title chain, as the admin. */
const PRELUDES: Record<Prelude, { method: string; path: string; json: unknown }> = {
  pm: { method: "POST", path: `${PM}/attachment`, json: { effectiveFrom: "2026-01-01", unitIds: [U1, U2], ownerPersonId: HODAN } },
  assoc: {
    method: "POST",
    path: `${AS}/attachment`,
    json: { effectiveFrom: "2026-01-01", companyOwnsIt: true, association: { name: "Waberi Heights Owners" }, votingRule: "ONE_PER_UNIT", quotaBasis: { basis: "EQUAL", units: [{ unitId: U1 }, { unitId: U2 }] } },
  },
  sales: { method: "POST", path: `${SA}/attachment`, json: { effectiveFrom: "2026-01-01", sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", ownerPersonId: HODAN } },
  chains: { method: "POST", path: `${SA}/title-chain`, json: { plotNumber: "WH-7", links: [{ owner: { personId: HODAN }, acquiredOn: "2019-03-01", acquiredBy: "PURCHASE" }] } },
};

type Scenario = {
  name: string;
  actor?: Actor | null;
  token?: "valid" | "expired" | "bad-signature";
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  rawBody?: string;
  prelude?: Prelude[];
  /** After the prelude: a shared part (PART open, PART_ENDED ended) and a committee term (TERM) on the open assoc period, by known ids. */
  assocRows?: boolean;
  suspended?: Capability[];
  faultOn?: string;
};

/** In order. Do not reorder: the rate limiter's headers count every request before each one (a prelude counts too). Keep the total under 100. */
const SCENARIOS: Scenario[] = [
  // ---- GET /pm/buildings/:buildingId/attachments
  { name: "pm GET periods 200, none yet, allowed Origin", actor: "admin", method: "GET", path: `${PM}/attachments`, headers: { origin: ORIGIN } },
  { name: "pm GET periods 200, attached with its owner", actor: "admin", method: "GET", path: `${PM}/attachments`, prelude: ["pm"] },
  { name: "pm GET periods 200 while pm is suspended: a read passes the pm write gate", actor: "admin", method: "GET", path: `${PM}/attachments`, suspended: ["pm"] },
  { name: "pm GET periods 404, a building id that is not an id", actor: "admin", method: "GET", path: "/api/v1/admin/pm/buildings/not-an-id/attachments" },
  { name: "pm GET periods, another company's building", actor: "admin", method: "GET", path: `/api/v1/admin/pm/buildings/${B_OFF}/attachments` },
  { name: "pm GET periods 400, user has no company", actor: "adminNoCompany", method: "GET", path: `${PM}/attachments` },
  { name: "pm GET periods 401 no token, allowed Origin", actor: null, method: "GET", path: `${PM}/attachments`, headers: { origin: ORIGIN } },
  { name: "pm GET periods 403 role MANAGER on the admin mount", actor: "manager", method: "GET", path: `${PM}/attachments` },
  { name: "pm GET periods, a malformed percent-escape in the building id", actor: "admin", method: "GET", path: "/api/v1/admin/pm/buildings/%E0%A4%A/attachments" },
  // ---- POST /pm/buildings/:buildingId/attachment/owner
  { name: "pm owner 200 changed to a named Person from a day", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "2026-06-01", ownerPersonId: CALI }, prelude: ["pm"] },
  { name: "pm owner 200 changed to the company itself", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "2026-06-01", companyOwnsIt: true }, prelude: ["pm"] },
  { name: "pm owner, a Person and the company at once", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "2026-06-01", ownerPersonId: CALI, companyOwnsIt: true }, prelude: ["pm"] },
  { name: "pm owner, no owner named", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "2026-06-01" }, prelude: ["pm"] },
  { name: "pm owner, a day before the owner on record took it", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "2025-06-01", ownerPersonId: CALI }, prelude: ["pm"] },
  { name: "pm owner, the building is not in Property Management", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "2026-06-01", ownerPersonId: CALI } },
  { name: "pm owner 400, no day", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { ownerPersonId: CALI }, prelude: ["pm"] },
  { name: "pm owner 403 MODULE_DISABLED, pm suspended, before the invalid body's 400", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "x" }, suspended: ["pm"] },
  { name: "pm owner 403 role TENANT, before the invalid body's 400", actor: "tenant", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "x" } },
  { name: "pm owner 403 company switched off", actor: "adminOff", method: "POST", path: `/api/v1/admin/pm/buildings/${B_OFF}/attachment/owner`, json: { effectiveFrom: "2026-06-01", ownerPersonId: CALI } },
  { name: "pm owner 500, the new owner period's write fails", actor: "admin", method: "POST", path: `${PM}/attachment/owner`, json: { effectiveFrom: "2026-06-01", ownerPersonId: CALI }, prelude: ["pm"], faultOn: "pmBuildingOwner" },
  // ---- GET /associations/buildings/:buildingId/attachments
  { name: "assoc GET periods 200, none yet", actor: "admin", method: "GET", path: `${AS}/attachments` },
  { name: "assoc GET periods 200, attached", actor: "admin", method: "GET", path: `${AS}/attachments`, prelude: ["assoc"], assocRows: true },
  { name: "assoc GET periods 403 MODULE_DISABLED, assoc suspended", actor: "admin", method: "GET", path: `${AS}/attachments`, suspended: ["assoc"] },
  { name: "assoc GET periods, another company's building", actor: "admin", method: "GET", path: `/api/v1/admin/associations/buildings/${B_OFF}/attachments` },
  { name: "assoc GET periods, a malformed percent-escape in the building id", actor: "admin", method: "GET", path: "/api/v1/admin/associations/buildings/%E0%A4%A/attachments" },
  // ---- PATCH /associations/buildings/:buildingId/attachment
  { name: "assoc PATCH 200 the voting rule and the quorum", actor: "admin", method: "PATCH", path: `${AS}/attachment`, json: { votingRule: "BY_QUOTA", quorumBasisPoints: 5100, foundedOn: "2025-12-01" }, prelude: ["assoc"] },
  { name: "assoc PATCH, no open period", actor: "admin", method: "PATCH", path: `${AS}/attachment`, json: { votingRule: "BY_QUOTA" } },
  { name: "assoc PATCH 400, an empty body", actor: "admin", method: "PATCH", path: `${AS}/attachment`, json: {}, prelude: ["assoc"] },
  { name: "assoc PATCH 403 MODULE_DISABLED, before the invalid body's 400", actor: "admin", method: "PATCH", path: `${AS}/attachment`, json: { colour: "blue" }, suspended: ["assoc"] },
  { name: "assoc PATCH 403 role MANAGER, before the invalid body's 400", actor: "manager", method: "PATCH", path: `${AS}/attachment`, json: { colour: "blue" } },
  // ---- POST /associations/buildings/:buildingId/attachment/shared-parts
  { name: "assoc shared parts 200 one added", actor: "admin", method: "POST", path: `${AS}/attachment/shared-parts`, json: { add: [{ kind: "LIFT", name: "Lift A", note: "Serves floors 1-4" }] }, prelude: ["assoc"] },
  { name: "assoc shared parts 200 one ended", actor: "admin", method: "POST", path: `${AS}/attachment/shared-parts`, json: { end: [{ id: PART, effectiveTo: "2026-09-01" }] }, prelude: ["assoc"], assocRows: true },
  { name: "assoc shared parts, ending one already ended", actor: "admin", method: "POST", path: `${AS}/attachment/shared-parts`, json: { end: [{ id: PART_ENDED, effectiveTo: "2026-09-01" }] }, prelude: ["assoc"], assocRows: true },
  { name: "assoc shared parts, ending one not on this building", actor: "admin", method: "POST", path: `${AS}/attachment/shared-parts`, json: { end: [{ id: NONE, effectiveTo: "2026-09-01" }] }, prelude: ["assoc"], assocRows: true },
  { name: "assoc shared parts 400, nothing to add or end", actor: "admin", method: "POST", path: `${AS}/attachment/shared-parts`, json: { add: [] }, prelude: ["assoc"] },
  { name: "assoc shared parts 403 role TENANT, before the invalid body's 400", actor: "tenant", method: "POST", path: `${AS}/attachment/shared-parts`, json: { add: "x" } },
  // ---- POST /associations/buildings/:buildingId/attachment/committee
  { name: "assoc committee 200 a chair added", actor: "admin", method: "POST", path: `${AS}/attachment/committee`, json: { add: [{ personId: CALI, office: "CHAIR", effectiveFrom: "2026-02-01" }] }, prelude: ["assoc"] },
  { name: "assoc committee 200 a term ended", actor: "admin", method: "POST", path: `${AS}/attachment/committee`, json: { end: [{ id: TERM, effectiveTo: "2026-08-01" }] }, prelude: ["assoc"], assocRows: true },
  { name: "assoc committee, another company's Person", actor: "admin", method: "POST", path: `${AS}/attachment/committee`, json: { add: [{ personId: OTHERS, office: "MEMBER" }] }, prelude: ["assoc"] },
  { name: "assoc committee, no open period", actor: "admin", method: "POST", path: `${AS}/attachment/committee`, json: { add: [{ personId: CALI, office: "MEMBER" }] } },
  { name: "assoc committee 400, an office that is not one", actor: "admin", method: "POST", path: `${AS}/attachment/committee`, json: { add: [{ personId: CALI, office: "KING" }] }, prelude: ["assoc"] },
  { name: "assoc committee 403 MODULE_DISABLED", actor: "admin", method: "POST", path: `${AS}/attachment/committee`, json: { add: [{ personId: CALI, office: "MEMBER" }] }, suspended: ["assoc"] },
  // ---- GET /sales/buildings/:buildingId/attachments
  { name: "sales GET periods 200, none yet", actor: "admin", method: "GET", path: `${SA}/attachments` },
  { name: "sales GET periods 200, attached", actor: "admin", method: "GET", path: `${SA}/attachments`, prelude: ["sales"] },
  { name: "sales GET periods 403 MODULE_DISABLED, sales suspended", actor: "admin", method: "GET", path: `${SA}/attachments`, suspended: ["sales"] },
  { name: "sales GET periods, a deleted building", actor: "admin", method: "GET", path: `/api/v1/admin/sales/buildings/${B_GONE}/attachments` },
  { name: "sales GET periods, a malformed percent-escape in the building id", actor: "admin", method: "GET", path: "/api/v1/admin/sales/buildings/%E0%A4%A/attachments" },
  // ---- POST /sales/buildings/:buildingId/attachment/end
  { name: "sales end 200 the building taken out of sales", actor: "admin", method: "POST", path: `${SA}/attachment/end`, json: { effectiveTo: "2026-06-01" }, prelude: ["sales"] },
  { name: "sales end, not in sales", actor: "admin", method: "POST", path: `${SA}/attachment/end`, json: { effectiveTo: "2026-06-01" } },
  { name: "sales end 400, no day", actor: "admin", method: "POST", path: `${SA}/attachment/end`, json: {}, prelude: ["sales"] },
  { name: "sales end 403 MODULE_DISABLED, before the invalid body's 400", actor: "admin", method: "POST", path: `${SA}/attachment/end`, json: { effectiveTo: "x" }, suspended: ["sales"] },
  { name: "sales end 403 role MANAGER, before the invalid body's 400", actor: "manager", method: "POST", path: `${SA}/attachment/end`, json: { effectiveTo: "x" } },
  { name: "sales end 500, the audit write fails after the end", actor: "admin", method: "POST", path: `${SA}/attachment/end`, json: { effectiveTo: "2026-06-01" }, prelude: ["sales"], faultOn: "auditLog" },
  // ---- POST /sales/buildings/:buildingId/title-chain
  { name: "sales title chain 201 on every unit, a named owner", actor: "admin", method: "POST", path: `${SA}/title-chain`, json: PRELUDES.chains.json },
  { name: "sales title chain 201, the company itself the owner", actor: "admin", method: "POST", path: `${SA}/title-chain`, json: { plotNumber: "WH-7", links: [{ owner: { companySelf: true }, acquiredOn: "2021-05-01" }] } },
  { name: "sales title chain 201, a new Person recorded once for both units", actor: "admin", method: "POST", path: `${SA}/title-chain`, json: { plotNumber: "WH-7", latitude: "2.0469", longitude: "45.3182", links: [{ owner: { identity: { name: "Faadumo Cali", phone: "+252610000009" } } }] } },
  { name: "sales title chain 201, every unit already has one: all skipped", actor: "admin", method: "POST", path: `${SA}/title-chain`, json: { plotNumber: "WH-8" }, prelude: ["chains"] },
  { name: "sales title chain, a building with no units", actor: "admin", method: "POST", path: `/api/v1/admin/sales/buildings/${B_EMPTY}/title-chain`, json: { plotNumber: "BP-1" } },
  { name: "sales title chain 400, a latitude off the earth", actor: "admin", method: "POST", path: `${SA}/title-chain`, json: { latitude: 123 } },
  { name: "sales title chain 403 MODULE_DISABLED, before the invalid body's 400", actor: "admin", method: "POST", path: `${SA}/title-chain`, json: { latitude: 123 }, suspended: ["sales"] },
  // ---- POST /sales/buildings/:buildingId/title-chain/evidence
  { name: "sales evidence 201 a private deed on every chain, behind owner 1", actor: "admin", method: "POST", path: `${SA}/title-chain/evidence`, json: { kind: "SALE_DEED", documentId: DOC_PRIVATE, linkSequence: 1, issuedOn: "2019-03-01", reference: "SD-77" }, prelude: ["chains"] },
  { name: "sales evidence 201, no chains yet: every unit skipped", actor: "admin", method: "POST", path: `${SA}/title-chain/evidence`, json: { kind: "SALE_DEED", documentId: DOC_PRIVATE } },
  { name: "sales evidence, a public-read document", actor: "admin", method: "POST", path: `${SA}/title-chain/evidence`, json: { kind: "SALE_DEED", documentId: DOC_PUBLIC }, prelude: ["chains"] },
  { name: "sales evidence 400, no document", actor: "admin", method: "POST", path: `${SA}/title-chain/evidence`, json: { kind: "SALE_DEED" } },
  { name: "sales evidence 403 role TENANT, before the invalid body's 400", actor: "tenant", method: "POST", path: `${SA}/title-chain/evidence`, json: { kind: "x" } },
  // ---- the edges and the neighbours (#319 moved the one named "still on Express"; its name is its recording's key)
  { name: "preflight OPTIONS on the pm owner change, allowed Origin", actor: null, method: "OPTIONS", path: `${PM}/attachment/owner`, headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type,authorization" } },
  { name: "neighbour still on Express: POST /pm/.../attachment/end (money)", actor: "admin", method: "POST", path: `${PM}/attachment/end`, json: { effectiveTo: "2026-06-01" } },
  { name: "neighbour: PUT /associations/.../attachment answers the legacy 404 after the guards", actor: "admin", method: "PUT", path: `${AS}/attachment`, json: { votingRule: "BY_QUOTA" } },
];

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor, s.token)}`;
  let body: string | undefined;
  if (s.json !== undefined) body = JSON.stringify(s.json);
  else if (s.rawBody !== undefined) body = s.rawBody;
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    headers["content-length"] = Buffer.byteLength(body);
  }
  return { method: s.method, path: s.path, headers, body };
}
function preludeRequest(p: Prelude): RawRequest {
  const body = JSON.stringify(PRELUDES[p].json);
  return { method: PRELUDES[p].method, path: PRELUDES[p].path, headers: { authorization: `Bearer ${token("admin")}`, "content-type": "application/json", "content-length": Buffer.byteLength(body) }, body };
}

/** A shared part open and one ended, and a committee term, on the open association period, by ids a body can name. */
function seedAssocRows() {
  const open = h.db.all("assocBuildingAttachment").find((a) => a.effectiveTo == null);
  if (!open) throw new Error("assocRows needs the assoc prelude's open period");
  const base = { companyId: C, attachmentId: open.id, buildingId: B, associationId: open.associationId, note: null, attachedById: users.admin.id, detachedById: null };
  h.db.seed("assocSharedPart", { ...base, id: PART, kind: "ROOF", name: "Roof terrace", effectiveFrom: new Date("2026-01-01T00:00:00Z"), effectiveTo: null });
  h.db.seed("assocSharedPart", { ...base, id: PART_ENDED, kind: "GENERATOR", name: "Old generator", effectiveFrom: new Date("2026-01-01T00:00:00Z"), effectiveTo: new Date("2026-03-01T00:00:00Z") });
  h.db.seed("assocCommitteeMember", { companyId: C, attachmentId: open.id, associationId: open.associationId, id: TERM, personId: HODAN, office: "TREASURER", effectiveFrom: new Date("2026-01-01T00:00:00Z"), effectiveTo: null, attachedById: users.admin.id, detachedById: null });
}

const MODELS = [
  "pmBuildingAttachment",
  "pmBuildingOwner",
  "rentalUnit",
  "association",
  "assocBuildingAttachment",
  "assocUnit",
  "participationQuota",
  "assocSharedPart",
  "assocCommitteeMember",
  "salesBuildingAttachment",
  "salesInventoryItem",
  "titleChain",
  "titleLink",
  "titleEvidence",
  "person",
  "unitEvent",
  "document",
  "auditLog",
] as const;
const rowsOf = async () => {
  const out: Record<string, unknown> = {};
  for (const m of MODELS) out[m] = await (h.db.asGlobalClient as unknown as Record<string, { findMany: (a: unknown) => Promise<unknown> }>)[m].findMany({ orderBy: { id: "asc" } });
  return out;
};

type Run = { preludes: number[]; answer: RawAnswer; rows: unknown };
async function run(base: string, s: Scenario): Promise<Run> {
  fresh(s.suspended);
  const preludes: number[] = [];
  for (const p of s.prelude ?? []) preludes.push((await send(base, preludeRequest(p))).status);
  // The legacy app alone has no association attach any more (ADR-060), so it has no open period to seed on.
  if (s.assocRows && (RECORD || base !== arms.before)) seedAssocRows();
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const answer = await send(base, request(s));
  h.db.failOn.clear();
  return { preludes, answer, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Run[] = [];
const legacyAnswers: Run[] = [];
const requestsSent = SCENARIOS.reduce((n, s) => n + 1 + (s.prelude?.length ?? 0), 0);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T09:00:00.000Z") });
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

/** Rows as JSON: a BigInt column (a quota's version, a minor amount) is written as "<digits>n". */
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x)));

type Recorded = { name: string; request: { method: string; path: string }; preludes: number[]; answer: ReturnType<typeof comparable>; rows: unknown };

describe("#110: every no-money business-door route through the gateway answers its Express recording, byte for byte", () => {
  /*
   * At the pin both arms are Express, so both must open every door. After the move the legacy app alone no longer has
   * the building title chain (the "chains" prelude): it answers that prelude its 404, and is asked only for the 404s
   * of the moved routes ("the routes left Express" below) - so after the move the preludes are judged on the gateway.
   */
  it("every prelude (a door's attach on Express, or the title chain) answered a 2xx, so every scenario starts where it says", () => {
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
    }
    const recorded: Recorded[] = SCENARIOS.map((s, i) => {
      const r = request(s);
      return { name: s.name, request: { method: r.method, path: r.path }, preludes: legacyAnswers[i].preludes, answer: comparable(legacyAnswers[i].answer), rows: plain(legacyAnswers[i].rows) };
    });
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by business-doors-handover.test.ts with P2_RECORD_BUSINESS_DOORS=1 at the pinned ref (the last commit with the eleven no-money business-door routes on Express). Raw answers of the legacy app served directly, and the rows each scenario left - its prelude (the door's attach, on Express) included; Date masked; bodies base64.",
          scenarios: recorded,
        },
        null,
        2,
      ) + "\n",
    );
  });

  it.skipIf(RECORD)("every scenario: the gateway's raw answer and the rows it left equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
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
      expect(gatewayAnswers[i].preludes, rec.name).toEqual(rec.preludes);
      expect(plain(gatewayAnswers[i].rows), rec.name).toEqual(rec.rows);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    // pm
    expect(body("pm GET periods 200, none yet, allowed Origin").data.periods).toEqual([]);
    expect(body("pm GET periods 200, attached with its owner").data.periods[0]).toMatchObject({ ownerPersonId: HODAN, ownerName: "Hodan Yusuf" });
    expect(status("pm GET periods 200 while pm is suspended: a read passes the pm write gate")).toBe(200);
    expect(status("pm GET periods 404, a building id that is not an id")).toBe(404);
    expect(status("pm GET periods 400, user has no company")).toBe(400);
    expect(status("pm GET periods 401 no token, allowed Origin")).toBe(401);
    expect(status("pm GET periods 403 role MANAGER on the admin mount")).toBe(403);
    expect(status("pm owner 200 changed to a named Person from a day")).toBe(200);
    const owners = rowsAfter("pm owner 200 changed to a named Person from a day").pmBuildingOwner;
    expect(owners.map((o) => [o.ownerPersonId, o.effectiveTo === null])).toEqual([
      [HODAN, false],
      [CALI, true],
    ]);
    expect(rowsAfter("pm owner 200 changed to a named Person from a day").auditLog.some((a) => String(a.description).includes("changed to Cali Nuur"))).toBe(true);
    expect(status("pm owner 200 changed to the company itself")).toBe(200);
    expect(rowsAfter("pm owner 200 changed to the company itself").person.filter((p) => p.isCompanySelf === true)).toHaveLength(1);
    expect(body("pm owner, a Person and the company at once").code).toBe("OWNER_AMBIGUOUS");
    expect(body("pm owner, no owner named").code).toBe("OWNER_REQUIRED");
    expect(status("pm owner 400, no day")).toBe(400);
    expect(body("pm owner 400, no day").code).toBe("VALIDATION_FAILED");
    expect(body("pm owner 403 MODULE_DISABLED, pm suspended, before the invalid body's 400").code).toBe("MODULE_DISABLED");
    expect(body("pm owner 403 role TENANT, before the invalid body's 400").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("pm owner 403 company switched off")).toBe(403);
    expect(status("pm owner 500, the new owner period's write fails")).toBe(500);
    expect(rowsAfter("pm owner 500, the new owner period's write fails").pmBuildingOwner).toHaveLength(1);
    // assoc
    expect(body("assoc GET periods 200, none yet").data.periods).toEqual([]);
    expect(body("assoc GET periods 200, attached").data.periods).toHaveLength(1);
    expect(body("assoc GET periods 403 MODULE_DISABLED, assoc suspended").code).toBe("MODULE_DISABLED");
    expect(status("assoc PATCH 200 the voting rule and the quorum")).toBe(200);
    expect(rowsAfter("assoc PATCH 200 the voting rule and the quorum").assocBuildingAttachment[0]).toMatchObject({ votingRule: "BY_QUOTA", quorumBasisPoints: 5100 });
    expect(rowsAfter("assoc PATCH 200 the voting rule and the quorum").auditLog.find((a) => a.entityType === "ASSOC_BUILDING_ATTACHMENT" && a.action === "UPDATE")?.oldData).toMatchObject({ votingRule: "ONE_PER_UNIT" });
    expect(status("assoc PATCH 400, an empty body")).toBe(400);
    expect(body("assoc PATCH 403 MODULE_DISABLED, before the invalid body's 400").code).toBe("MODULE_DISABLED");
    expect(status("assoc PATCH 403 role MANAGER, before the invalid body's 400")).toBe(403);
    expect(status("assoc shared parts 200 one added")).toBe(200);
    expect(rowsAfter("assoc shared parts 200 one added").assocSharedPart.map((p) => p.name)).toContain("Lift A");
    expect(status("assoc shared parts 200 one ended")).toBe(200);
    expect(rowsAfter("assoc shared parts 200 one ended").assocSharedPart.find((p) => p.id === PART)?.effectiveTo).not.toBeNull();
    expect(body("assoc shared parts, ending one already ended").code).toBe("SHARED_PART_ALREADY_ENDED");
    expect(body("assoc shared parts, ending one not on this building").code).toBe("SHARED_PART_NOT_FOUND");
    expect(status("assoc committee 200 a chair added")).toBe(200);
    expect(rowsAfter("assoc committee 200 a chair added").assocCommitteeMember.map((m) => [m.personId, m.office])).toContainEqual([CALI, "CHAIR"]);
    expect(status("assoc committee 200 a term ended")).toBe(200);
    expect(status("assoc committee 400, an office that is not one")).toBe(400);
    expect(body("assoc committee 403 MODULE_DISABLED").code).toBe("MODULE_DISABLED");
    // sales
    expect(body("sales GET periods 200, none yet").data.periods).toEqual([]);
    expect(body("sales GET periods 200, attached").data.periods).toHaveLength(1);
    expect(body("sales GET periods 403 MODULE_DISABLED, sales suspended").code).toBe("MODULE_DISABLED");
    expect(status("sales GET periods, a deleted building")).toBe(404);
    expect(status("sales end 200 the building taken out of sales")).toBe(200);
    expect(rowsAfter("sales end 200 the building taken out of sales").salesBuildingAttachment[0].effectiveTo).not.toBeNull();
    expect(rowsAfter("sales end 200 the building taken out of sales").salesInventoryItem.every((i) => i.effectiveTo !== null)).toBe(true);
    expect(status("sales end 400, no day")).toBe(400);
    expect(body("sales end 403 MODULE_DISABLED, before the invalid body's 400").code).toBe("MODULE_DISABLED");
    expect(status("sales end 403 role MANAGER, before the invalid body's 400")).toBe(403);
    expect(status("sales title chain 201 on every unit, a named owner")).toBe(201);
    expect(body("sales title chain 201 on every unit, a named owner").data.created).toHaveLength(2);
    expect(rowsAfter("sales title chain 201 on every unit, a named owner").titleLink).toHaveLength(2);
    expect(rowsAfter("sales title chain 201, a new Person recorded once for both units").person.filter((p) => p.name === "Faadumo Cali")).toHaveLength(1);
    expect(body("sales title chain 201, every unit already has one: all skipped").data.skipped).toHaveLength(2);
    expect(status("sales title chain 400, a latitude off the earth")).toBe(400);
    expect(status("sales evidence 201 a private deed on every chain, behind owner 1")).toBe(201);
    expect(rowsAfter("sales evidence 201 a private deed on every chain, behind owner 1").titleEvidence).toHaveLength(2);
    expect(body("sales evidence 201, no chains yet: every unit skipped").data.skipped).toHaveLength(2);
    expect(status("sales evidence 400, no document")).toBe(400);
    // the neighbours
    expect(status("preflight OPTIONS on the pm owner change, allowed Origin")).toBe(204);
    expect(body("neighbour: PUT /associations/.../attachment answers the legacy 404 after the guards").error).toBe("Route not found");
  });
});

describe("#110: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", async () => {
    for (const name of [
      "pm GET periods 200, none yet, allowed Origin",
      "pm owner 200 changed to a named Person from a day",
      "assoc GET periods 200, none yet",
      "assoc PATCH 200 the voting rule and the quorum",
      "assoc shared parts 200 one added",
      "assoc committee 200 a chair added",
      "sales GET periods 200, none yet",
      "sales end 200 the building taken out of sales",
      "sales title chain 201 on every unit, a named owner",
      "sales evidence 201 a private deed on every chain, behind owner 1",
    ]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        "get /api/v1/admin/pm/buildings/:buildingId/attachments",
        "post /api/v1/admin/pm/buildings/:buildingId/attachment/owner",
        "get /api/v1/admin/associations/buildings/:buildingId/attachments",
        "patch /api/v1/admin/associations/buildings/:buildingId/attachment",
        "post /api/v1/admin/associations/buildings/:buildingId/attachment/shared-parts",
        "post /api/v1/admin/associations/buildings/:buildingId/attachment/committee",
        "get /api/v1/admin/sales/buildings/:buildingId/attachments",
        "post /api/v1/admin/sales/buildings/:buildingId/attachment/end",
        "post /api/v1/admin/sales/buildings/:buildingId/title-chain",
        "post /api/v1/admin/sales/buildings/:buildingId/title-chain/evidence",
      ]),
    );
    // The money routes beside them were not taken with them. ADR-060 moved each of them later, as the next three blocks say.
    // Moved by ADR-060 after them: a Building put into sales, and its terms.
    for (const [method, json] of [["POST", PRELUDES.sales.json], ["PATCH", { costMinor: 1 }]] as const) {
      expect(routes, method).toContain(`${method.toLowerCase()} /api/v1/admin/sales/buildings/:buildingId/attachment`);
      fresh();
      const alone = await send(arms.before, request({ name: method, actor: "admin", method, path: `${SA}/attachment`, json }));
      expect(alone.status, method).toBe(404);
      expect(JSON.parse(alone.body.toString("utf8")).error, method).toBe("Route not found");
    }
    // ADR-060, lane 6: the association period's attach and end were left on Express here, as money. Now Nest has them.
    for (const path of ["attachment", "attachment/end"]) expect(routes, path).toContain(`post /api/v1/admin/associations/buildings/:buildingId/${path}`);
    // Moved by #319 (ADR-060): pm's period added and ended were left on Express here, as money. Now Nest has them.
    for (const path of ["attachment", "attachment/end"]) {
      expect(routes, path).toContain(`post /api/v1/admin/pm/buildings/:buildingId/${path}`);
      fresh();
      const alone = await send(arms.before, request({ name: path, actor: "admin", method: "POST", path: `${PM}/${path}`, json: { effectiveTo: "2026-06-01" } }));
      expect(alone.status, path).toBe(404);
      expect(JSON.parse(alone.body.toString("utf8")).error, path).toBe("Route not found");
    }
  });
});

describe("#110: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, period reads meet the 429 at the request number the recording met it", async () => {
    let n = requestsSent;
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: `${SA}/attachments` }));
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
