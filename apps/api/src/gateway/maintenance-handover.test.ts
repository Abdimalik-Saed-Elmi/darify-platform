import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #163 (P2-13): THE MAINTENANCE REQUESTS - EVERY ROUTE OF THE FIVE REGISTRATIONS - ANSWER EXACTLY WHAT
 * EXPRESS ANSWERED, RAW BYTES.
 *
 *   /admin/maintenance-requests                       requirePmForWrites, MaintenanceCompany.Routes.ts
 *   /manager/maintenance-requests                     (no pm gate), the same router
 *   /admin/buildings/:buildingId/maintenance-requests requirePmForWrites, BuildingMaintenance.Routes.ts
 *   /admin/branches/:branchId/maintenance-requests    requirePmForWrites, the same router (the legacy alias)
 *   /manager/buildings/:buildingId/maintenance-requests (no pm gate), the same router
 *
 * The shape of facilities-rest-handover.test.ts (#104). The reference is a RECORDING (ADR-057):
 * `__recordings__/maintenance.json` was written by THIS file at the pinned ref - the last commit with these
 * registrations on Express - from the legacy app served directly, after checking that the gateway's
 * fall-through answered the same bytes:
 *
 *   P2_RECORD_MAINTENANCE=1 npx vitest run src/gateway/maintenance-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status message,
 * every raw header IN WIRE ORDER (only `Date` masked) and the body byte for byte - and leave the same rows, audit
 * rows included. It holds what the write comparator cannot: every READ (the lists, the single reads, and the
 * costs read with its PR #16 ruling - a cancelled Expense is not a cost), the ids in a body (a Unit of another
 * Building, an assignee of another Company, a real assignee), the pm write gate on each admin mount and its
 * absence on the manager mount, the manager scope, the undecodable :param on each mount, HEAD, a preflight and
 * the shared rate limiter's 429. Date is frozen; a real JWT is minted per actor, so the REAL authenticate runs.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "maintenance-handover-secret-32chars!";
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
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
import { auditRowForResponse } from "@/lib/audit-redaction";

/** The recording was made before audit images hid their secrets: the same rule is applied to its audit rows, and to nothing else. */
const withHiddenSecrets = (rows: unknown) => {
  const recorded = rows as { auditLogs: object[] };
  return { ...recorded, auditLogs: recorded.auditLogs.map((row) => auditRowForResponse(row)) };
};

const RECORDING = path.join(__dirname, "__recordings__", "maintenance.json");
const RECORD = process.env.P2_RECORD_MAINTENANCE === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B1 = "665f0000000000000000b001"; // Hodan Towers: the manager's
const B2 = "665f0000000000000000b002"; // Bakara Plaza: not the manager's
const B_GONE = "665f0000000000000000b003";
const B_OFF = "665f0000000000000000b004";
const U1 = "665f0000000000000000e001"; // in B1
const U2 = "665f0000000000000000e002"; // in B2
const U_GONE = "665f0000000000000000e003"; // in B1, deleted
const R1 = "665f0000000000000000d001"; // B1, on U1, OPEN: costs point at it
const R2 = "665f0000000000000000d002"; // B2, IN_PROGRESS
const R3 = "665f0000000000000000d003"; // B1, deleted
const R4 = "665f0000000000000000d004"; // C_OFF's
const R5 = "665f0000000000000000d005"; // B1, assigned, COMPLETED
const R_NONE = "665f0000000000000000d0ff";
const ITEM = "665f0000000000000000f101";
const IU1 = "665f0000000000000000f201";
const IU2 = "665f0000000000000000f202";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const BAD = "%E0%A4%A"; // a :param that does not decode
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  adminOff: { id: "665f0000000000000000a003", email: "off@x.test", name: "Omar", role: "ADMIN", companyId: C_OFF },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  managerUnassigned: { id: "665f0000000000000000a005", email: "unassigned@x.test", name: "Hodan", role: "MANAGER", companyId: C },
  staff: { id: "665f0000000000000000a006", email: "staff@x.test", name: "Sahra", role: "MANAGER", companyId: C },
  outsider: { id: "665f0000000000000000a007", email: "outsider@x.test", name: "Guled", role: "ADMIN", companyId: C_OFF },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
};
type Actor = keyof typeof users;

function fresh(s: Scenario) {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  const since = new Date("2026-01-01T00:00:00Z");
  h.db.seed("entitlement", { companyId: C, capability: "pm", status: s.pm ?? "active", source: "manual_override", startsOn: since, endsOn: null, trialEndsOn: null });
  h.db.seed("companySettings", { companyId: C, maintenanceAlertsEnabled: true, automationEnabled: true, emailChannelEnabled: false, smsChannelEnabled: false, rentReminderDays: [7, 3, 1], leaseExpiryReminderDays: [60, 30, 7], maintenanceIdleHours: 48 });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B1, companyId: C, name: "Hodan Towers", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B2, companyId: C, name: "Bakara Plaza", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B_GONE, companyId: C, name: "Demolished", isDeleted: true, isActive: false });
  h.db.seed("building", { id: B_OFF, companyId: C_OFF, name: "Switched-off Tower", isDeleted: false, isActive: true });
  h.db.seed("unit", { id: U1, companyId: C, buildingId: B1, unitNumber: "A-1", floorNumber: 1, isDeleted: false });
  h.db.seed("unit", { id: U2, companyId: C, buildingId: B2, unitNumber: "B-7", floorNumber: 3, isDeleted: false });
  h.db.seed("unit", { id: U_GONE, companyId: C, buildingId: B1, unitNumber: "A-9", floorNumber: 2, isDeleted: true });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B1, role: "MANAGER", isActive: true, isDeleted: false });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a02", companyId: C, userId: users.staff.id, buildingId: B2, role: "MANAGER", isActive: true, isDeleted: false });
  const at = (d: string) => new Date(d);
  const mr = (id: string, companyId: string, buildingId: string, extra: Record<string, unknown>) =>
    h.db.seed("maintenanceRequest", {
      id, companyId, buildingId, unitId: null, description: null, status: "OPEN", priority: "MEDIUM", scheduledAt: null, completedAt: null,
      assignedToId: null, reportedById: users.admin.id, isDeleted: false, ...extra,
    });
  mr(R1, C, B1, { title: "Sink leak", unitId: U1, description: "Under the bathroom sink", reportedAt: at("2026-11-01T08:00:00Z"), createdAt: at("2026-11-01T08:00:00Z"), updatedAt: at("2026-11-01T08:00:00Z") });
  mr(R2, C, B2, { title: "Generator noise", description: "Loud at night", status: "IN_PROGRESS", priority: "HIGH", reportedById: users.staff.id, reportedAt: at("2026-11-02T08:00:00Z"), createdAt: at("2026-11-02T08:00:00Z"), updatedAt: at("2026-11-02T08:00:00Z") });
  mr(R3, C, B1, { title: "Old request", isDeleted: true, reportedAt: at("2026-10-01T08:00:00Z"), createdAt: at("2026-10-01T08:00:00Z"), updatedAt: at("2026-10-01T08:00:00Z") });
  mr(R4, C_OFF, B_OFF, { title: "Other company leak", reportedById: users.outsider.id, reportedAt: at("2026-11-03T08:00:00Z"), createdAt: at("2026-11-03T08:00:00Z"), updatedAt: at("2026-11-03T08:00:00Z") });
  mr(R5, C, B1, { title: "Door lock", status: "COMPLETED", priority: "LOW", assignedToId: users.staff.id, completedAt: at("2026-11-05T10:00:00Z"), reportedAt: at("2026-11-04T08:00:00Z"), createdAt: at("2026-11-04T08:00:00Z"), updatedAt: at("2026-11-05T10:00:00Z") });
  // The costs of R1: two supply usages (one drawn from a batch, one legacy with a typed unit cost) and two Expenses,
  // one of them cancelled (PR #16: a cancelled expense is not a cost).
  h.db.seed("inventoryItem", { id: ITEM, companyId: C, name: "Washer", isDeleted: false });
  h.db.seed("inventoryUsage", { id: IU1, companyId: C, itemId: ITEM, recordedById: users.admin.id, maintenanceRequestId: R1, unitId: U1, quantityUsed: 2, balanceAfter: 8, reason: "Replace", unitCost: null, totalCost: 7, costMissing: false, chargedToOwner: false, usedAt: at("2026-11-02T09:00:00Z"), createdAt: at("2026-11-02T09:00:00Z"), updatedAt: at("2026-11-02T09:00:00Z") });
  h.db.seed("inventoryUsage", { id: IU2, companyId: C, itemId: ITEM, recordedById: users.admin.id, maintenanceRequestId: R1, unitId: null, quantityUsed: 1, balanceAfter: 7, reason: null, unitCost: 4.25, totalCost: null, costMissing: null, chargedToOwner: true, usedAt: at("2026-11-03T09:00:00Z"), createdAt: at("2026-11-03T09:00:00Z"), updatedAt: at("2026-11-03T09:00:00Z") });
  h.db.seed("stockBatchDraw", { id: "665f0000000000000000f301", companyId: C, itemKind: "INVENTORY", itemId: ITEM, batchId: "665f0000000000000000f401", quantity: 2, costPerUnit: 3.5, costMissing: false, sourceType: "SUPPLY_USAGE", sourceId: IU1, drawnAt: at("2026-11-02T09:00:00Z"), createdAt: at("2026-11-02T09:00:00Z") });
  h.db.seed("expense", { id: "665f0000000000000000f501", companyId: C, maintenanceRequestId: R1, title: "Plumber callout", amount: 120.5, isOwnerChargeable: false, createdAt: at("2026-11-02T10:00:00Z"), cancelledAt: null });
  h.db.seed("expense", { id: "665f0000000000000000f502", companyId: C, maintenanceRequestId: R1, title: "Cancelled callout", amount: 80, isOwnerChargeable: true, createdAt: at("2026-11-02T11:00:00Z"), cancelledAt: at("2026-11-02T12:00:00Z") });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Scenario = {
  name: string;
  actor?: Actor | null;
  token?: "valid" | "expired" | "bad-signature";
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  raw?: string;
  contentType?: string;
  faultOn?: string;
  pm?: "suspended";
};
const AC = "/api/v1/admin/maintenance-requests";
const MC = "/api/v1/manager/maintenance-requests";
const AB = (b: string) => `/api/v1/admin/buildings/${b}/maintenance-requests`;
const ABR = (b: string) => `/api/v1/admin/branches/${b}/maintenance-requests`;
const MB = (b: string) => `/api/v1/manager/buildings/${b}/maintenance-requests`;

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  // ---- GET /maintenance-requests (the Company's list)
  { name: "admin GET company list 200, allowed Origin", actor: "admin", method: "GET", path: AC, headers: { origin: ORIGIN } },
  { name: "admin GET company list 200, search in the title, case-insensitive", actor: "admin", method: "GET", path: `${AC}?search=SINK` },
  { name: "admin GET company list 200, search in the description", actor: "admin", method: "GET", path: `${AC}?search=at%20night` },
  { name: "admin GET company list 200, status, priority and unit filters", actor: "admin", method: "GET", path: `${AC}?status=OPEN&priority=MEDIUM&unitId=${U1}` },
  { name: "admin GET company list 200, one building", actor: "admin", method: "GET", path: `${AC}?buildingId=${B2}` },
  { name: "admin GET company list 404, a deleted building", actor: "admin", method: "GET", path: `${AC}?buildingId=${B_GONE}` },
  { name: "admin GET company list 200, page 2 of 3", actor: "admin", method: "GET", path: `${AC}?page=2&limit=1` },
  { name: "admin GET company list 400, status not one", actor: "admin", method: "GET", path: `${AC}?status=DONE` },
  { name: "admin GET company list 400, limit over the cap", actor: "admin", method: "GET", path: `${AC}?limit=1000` },
  { name: "admin GET company list 400, user has no company", actor: "adminNoCompany", method: "GET", path: AC },
  { name: "admin GET company list 200, company switched off: a read passes requireWritableCompany", actor: "adminOff", method: "GET", path: AC },
  { name: "admin GET company list 200, pm suspended: a read passes the pm gate", actor: "admin", method: "GET", path: AC, pm: "suspended" },
  { name: "GET company list 401 no token, allowed Origin", actor: null, method: "GET", path: AC, headers: { origin: ORIGIN } },
  { name: "GET company list 401 expired token", actor: "admin", token: "expired", method: "GET", path: AC },
  { name: "GET company list 403 role MANAGER on the admin mount", actor: "manager", method: "GET", path: AC },
  { name: "GET company list 403 role TENANT on the manager mount", actor: "tenant", method: "GET", path: MC },
  { name: "HEAD company list 200", actor: "admin", method: "HEAD", path: AC },
  { name: "manager GET company list 200: his buildings only", actor: "manager", method: "GET", path: MC },
  { name: "manager GET company list 200, his building asked for", actor: "manager", method: "GET", path: `${MC}?buildingId=${B1}` },
  { name: "manager GET company list 403, a building not his", actor: "manager", method: "GET", path: `${MC}?buildingId=${B2}` },
  { name: "manager GET company list 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", method: "GET", path: MC },
  // ---- GET /maintenance-requests/:maintenanceId and its costs
  { name: "admin GET one 200", actor: "admin", method: "GET", path: `${AC}/${R1}` },
  { name: "admin GET one 404, deleted", actor: "admin", method: "GET", path: `${AC}/${R3}` },
  { name: "admin GET one 404, another company's", actor: "admin", method: "GET", path: `${AC}/${R4}` },
  { name: "admin GET one 404, no such id", actor: "admin", method: "GET", path: `${AC}/${R_NONE}` },
  { name: "manager GET one 200", actor: "manager", method: "GET", path: `${MC}/${R5}` },
  { name: "manager GET one 403, not his building", actor: "manager", method: "GET", path: `${MC}/${R2}` },
  { name: "HEAD one 200", actor: "admin", method: "HEAD", path: `${AC}/${R1}` },
  { name: "admin GET costs 200: a cancelled expense is not a cost", actor: "admin", method: "GET", path: `${AC}/${R1}/costs` },
  { name: "admin GET costs 200, no supplies and no expenses", actor: "admin", method: "GET", path: `${AC}/${R2}/costs` },
  { name: "admin GET costs 404, deleted", actor: "admin", method: "GET", path: `${AC}/${R3}/costs` },
  { name: "admin GET costs 404, another company's", actor: "admin", method: "GET", path: `${AC}/${R4}/costs` },
  { name: "manager GET costs 200", actor: "manager", method: "GET", path: `${MC}/${R1}/costs` },
  { name: "manager GET costs 403, not his building", actor: "manager", method: "GET", path: `${MC}/${R2}/costs` },
  { name: "GET costs 401 no token", actor: null, method: "GET", path: `${AC}/${R1}/costs` },
  // ---- GET a Building's requests (three registrations)
  { name: "admin GET building list 200", actor: "admin", method: "GET", path: AB(B1) },
  { name: "admin GET building list 200, status filter", actor: "admin", method: "GET", path: `${AB(B1)}?status=COMPLETED` },
  { name: "admin GET building list 400, priority not one", actor: "admin", method: "GET", path: `${AB(B1)}?priority=SOON` },
  { name: "admin GET building list 404, deleted building", actor: "admin", method: "GET", path: AB(B_GONE) },
  { name: "admin GET building list 404, another company's building", actor: "admin", method: "GET", path: AB(B_OFF) },
  { name: "admin GET branch list 200 (the legacy alias)", actor: "admin", method: "GET", path: ABR(B2) },
  { name: "manager GET building list 200", actor: "manager", method: "GET", path: MB(B1) },
  { name: "manager GET building list 403, not his building (before the building is read)", actor: "manager", method: "GET", path: MB(B_GONE) },
  { name: "admin GET building one 200", actor: "admin", method: "GET", path: `${AB(B1)}/${R5}` },
  { name: "admin GET building one 404, the request is in another building", actor: "admin", method: "GET", path: `${AB(B1)}/${R2}` },
  { name: "admin GET building one 404, deleted building", actor: "admin", method: "GET", path: `${AB(B_GONE)}/${R1}` },
  { name: "admin GET branch one 200", actor: "admin", method: "GET", path: `${ABR(B2)}/${R2}` },
  { name: "manager GET building one 200", actor: "manager", method: "GET", path: `${MB(B1)}/${R1}` },
  { name: "manager GET building one 403", actor: "manager", method: "GET", path: `${MB(B2)}/${R2}` },
  { name: "HEAD building list 401 no token", actor: null, method: "HEAD", path: AB(B1) },
  // ---- POST /maintenance-requests (the Building in the body)
  { name: "admin POST company 201, on a unit", actor: "admin", method: "POST", path: AC, json: { buildingId: B1, title: "  Window stuck  ", description: "Bedroom", priority: "HIGH", unitId: U1, scheduledAt: "2026-12-09T09:00:00.000Z" }, headers: { origin: ORIGIN } },
  { name: "admin POST company 201, title only", actor: "admin", method: "POST", path: AC, json: { buildingId: B2, title: "Lift" } },
  { name: "admin POST company 400, a unit of another building", actor: "admin", method: "POST", path: AC, json: { buildingId: B1, title: "Wrong unit", unitId: U2 } },
  { name: "admin POST company 400, a deleted unit", actor: "admin", method: "POST", path: AC, json: { buildingId: B1, title: "Gone unit", unitId: U_GONE } },
  { name: "admin POST company 404, a deleted building", actor: "admin", method: "POST", path: AC, json: { buildingId: B_GONE, title: "Nowhere" } },
  { name: "admin POST company 404, another company's building", actor: "admin", method: "POST", path: AC, json: { buildingId: B_OFF, title: "Nowhere" } },
  { name: "admin POST company 400, empty body", actor: "admin", method: "POST", path: AC, json: {} },
  { name: "admin POST company 400, malformed JSON", actor: "admin", method: "POST", path: AC, raw: "{\"title\":" },
  { name: "admin POST company 403 pm suspended", actor: "admin", method: "POST", path: AC, json: { buildingId: B1, title: "Refused" }, pm: "suspended" },
  { name: "admin POST company 500, the audit write fails after the row", actor: "admin", method: "POST", path: AC, json: { buildingId: B1, title: "Half written" }, faultOn: "auditLog" },
  { name: "manager POST company 201, his building", actor: "manager", method: "POST", path: MC, json: { buildingId: B1, title: "Hall light" } },
  { name: "manager POST company 403, not his building (after the building is read)", actor: "manager", method: "POST", path: MC, json: { buildingId: B2, title: "Refused" } },
  { name: "manager POST company 201 with pm suspended: no gate on the manager mount", actor: "manager", method: "POST", path: MC, json: { buildingId: B1, title: "Still allowed" }, pm: "suspended" },
  // ---- POST a Building's request
  { name: "admin POST building 201", actor: "admin", method: "POST", path: AB(B1), json: { title: "Roof", description: "   ", priority: "URGENT" } },
  { name: "admin POST branch 201", actor: "admin", method: "POST", path: ABR(B2), json: { title: "Gate", unitId: U2 } },
  { name: "admin POST building 404 before the body is read", actor: "admin", method: "POST", path: AB(B_GONE), json: { title: 5 } },
  { name: "admin POST building 400 unit of another building", actor: "admin", method: "POST", path: AB(B1), json: { title: "Wrong", unitId: U2 } },
  { name: "admin POST building 403 pm suspended", actor: "admin", method: "POST", path: AB(B1), json: { title: "Refused" }, pm: "suspended" },
  { name: "admin POST branch 403 pm suspended", actor: "admin", method: "POST", path: ABR(B1), json: { title: "Refused" }, pm: "suspended" },
  { name: "manager POST building 201", actor: "manager", method: "POST", path: MB(B1), json: { title: "Stairs" } },
  { name: "manager POST building 403 before the building is read", actor: "manager", method: "POST", path: MB(B2), json: { title: 5 } },
  { name: "manager POST building 201 with pm suspended", actor: "manager", method: "POST", path: MB(B1), json: { title: "Stairs again" }, pm: "suspended" },
  // ---- PUT
  { name: "admin PUT company 200, assign a staff member and start", actor: "admin", method: "PUT", path: `${AC}/${R1}`, json: { status: "IN_PROGRESS", assignedToId: users.staff.id } },
  { name: "admin PUT company 200, clear unit and assignee", actor: "admin", method: "PUT", path: `${AC}/${R5}`, json: { unitId: null, assignedToId: null, description: "Fixed" } },
  { name: "admin PUT company 200, move to a unit of its building", actor: "admin", method: "PUT", path: `${AC}/${R5}`, json: { unitId: U1, completedAt: "2026-11-06T10:00:00.000Z" } },
  { name: "admin PUT company 400, a unit of another building", actor: "admin", method: "PUT", path: `${AC}/${R1}`, json: { unitId: U2 } },
  { name: "admin PUT company 400, an assignee of another company", actor: "admin", method: "PUT", path: `${AC}/${R1}`, json: { assignedToId: users.outsider.id } },
  { name: "admin PUT company 400, empty body (validation before the lookup)", actor: "admin", method: "PUT", path: `${AC}/${R_NONE}`, json: {} },
  { name: "admin PUT company 404, deleted", actor: "admin", method: "PUT", path: `${AC}/${R3}`, json: { title: "Back" } },
  { name: "admin PUT company 403 pm suspended", actor: "admin", method: "PUT", path: `${AC}/${R1}`, json: { title: "Refused" }, pm: "suspended" },
  { name: "admin PUT company 500, the audit write fails after the change", actor: "admin", method: "PUT", path: `${AC}/${R1}`, json: { title: "Half edited" }, faultOn: "auditLog" },
  { name: "manager PUT company 200", actor: "manager", method: "PUT", path: `${MC}/${R1}`, json: { priority: "URGENT" } },
  { name: "manager PUT company 403, not his building", actor: "manager", method: "PUT", path: `${MC}/${R2}`, json: { priority: "URGENT" } },
  { name: "admin PUT building 200", actor: "admin", method: "PUT", path: `${AB(B1)}/${R1}`, json: { title: "Sink leak, urgent", priority: "URGENT", assignedToId: users.manager.id } },
  { name: "admin PUT building 404, the request is in another building", actor: "admin", method: "PUT", path: `${AB(B1)}/${R2}`, json: { title: "No" } },
  { name: "admin PUT building 400 empty body (after the scope, before the lookup)", actor: "admin", method: "PUT", path: `${AB(B1)}/${R_NONE}`, json: {} },
  { name: "admin PUT branch 200", actor: "admin", method: "PUT", path: `${ABR(B2)}/${R2}`, json: { status: "COMPLETED", completedAt: "2026-11-07T10:00:00.000Z" } },
  { name: "manager PUT building 200", actor: "manager", method: "PUT", path: `${MB(B1)}/${R5}`, json: { status: "CANCELLED" } },
  { name: "manager PUT building 403 before the body is read", actor: "manager", method: "PUT", path: `${MB(B2)}/${R2}`, json: { status: 5 } },
  // ---- DELETE
  { name: "admin DELETE company 200, a request with costs", actor: "admin", method: "DELETE", path: `${AC}/${R1}` },
  { name: "admin DELETE company 404, deleted", actor: "admin", method: "DELETE", path: `${AC}/${R3}` },
  { name: "admin DELETE company 403 pm suspended", actor: "admin", method: "DELETE", path: `${AC}/${R1}`, pm: "suspended" },
  { name: "admin DELETE company 500, the audit write fails after the row is marked", actor: "admin", method: "DELETE", path: `${AC}/${R2}`, faultOn: "auditLog" },
  { name: "manager DELETE company 200", actor: "manager", method: "DELETE", path: `${MC}/${R5}` },
  { name: "manager DELETE company 403, not his building", actor: "manager", method: "DELETE", path: `${MC}/${R2}` },
  { name: "admin DELETE building 200", actor: "admin", method: "DELETE", path: `${AB(B2)}/${R2}` },
  { name: "admin DELETE building 404, the request is in another building", actor: "admin", method: "DELETE", path: `${AB(B2)}/${R1}` },
  { name: "admin DELETE branch 200", actor: "admin", method: "DELETE", path: `${ABR(B1)}/${R5}` },
  { name: "manager DELETE building 200", actor: "manager", method: "DELETE", path: `${MB(B1)}/${R1}` },
  { name: "manager DELETE building 403", actor: "manager", method: "DELETE", path: `${MB(B2)}/${R2}` },
  { name: "DELETE building 401 invalid token", actor: "admin", token: "bad-signature", method: "DELETE", path: `${AB(B1)}/${R1}` },
  // ---- the edges of the paths
  { name: "undecodable :maintenanceId on the admin company mount (GET)", actor: "admin", method: "GET", path: `${AC}/${BAD}` },
  { name: "undecodable :maintenanceId on the admin company mount (PUT, pm suspended: the gate runs first)", actor: "admin", method: "PUT", path: `${AC}/${BAD}`, json: { title: "x" }, pm: "suspended" },
  { name: "undecodable :maintenanceId on costs", actor: "admin", method: "GET", path: `${AC}/${BAD}/costs` },
  { name: "undecodable :maintenanceId on the manager company mount", actor: "manager", method: "DELETE", path: `${MC}/${BAD}` },
  { name: "undecodable :buildingId on the admin building mount (POST, pm suspended)", actor: "admin", method: "POST", path: AB(BAD), json: { title: "x" }, pm: "suspended" },
  { name: "undecodable :branchId on the alias", actor: "admin", method: "GET", path: ABR(BAD) },
  { name: "undecodable :maintenanceId on the admin building mount", actor: "admin", method: "PUT", path: `${AB(B1)}/${BAD}`, json: { title: "x" } },
  { name: "undecodable :maintenanceId on the alias (DELETE, pm suspended: the mount's gate runs before the router's decode)", actor: "admin", method: "DELETE", path: `${ABR(B1)}/${BAD}`, pm: "suspended" },
  { name: "undecodable :buildingId on the manager building mount", actor: "manager", method: "GET", path: MB(BAD) },
  { name: "undecodable :buildingId without a token: the guards first", actor: null, method: "GET", path: MB(BAD) },
  { name: "trailing slash and upper case reach GET /maintenance-requests", actor: "admin", method: "GET", path: "/api/v1/admin/Maintenance-Requests/" },
  { name: "trailing slash reaches GET a building's requests", actor: "admin", method: "GET", path: `${AB(B1)}/` },
  { name: "query string on PUT is ignored", actor: "admin", method: "PUT", path: `${AC}/${R2}?status=OPEN`, json: { title: "Query" } },
  { name: "preflight OPTIONS on /maintenance-requests/:maintenanceId, allowed Origin", actor: null, method: "OPTIONS", path: `${AC}/${R1}`, headers: { origin: ORIGIN, "access-control-request-method": "PUT" } },
  { name: "neighbour: POST /maintenance-requests/:maintenanceId answers the legacy 404 after the guards", actor: "admin", method: "POST", path: `${AC}/${R1}`, json: {} },
  { name: "neighbour: PATCH a building's request answers the legacy 404", actor: "admin", method: "PATCH", path: `${AB(B1)}/${R1}`, json: {} },
  { name: "neighbour: GET /maintenance-requests/:id/costs/x answers the legacy 404", actor: "admin", method: "GET", path: `${AC}/${R1}/costs/x` },
  { name: "neighbour still on Express: GET /buildings/:buildingId/report", actor: "admin", method: "GET", path: `/api/v1/admin/buildings/${B1}/report` },
];

/**
 * THE LIMITER'S TWO WINDOWS. The legacy limiter allows 100 requests per IP in 15 minutes, and these scenarios are
 * more than that. The legacy app trusts one proxy (trust proxy 1), so a request that names X-Forwarded-For is
 * counted under that address: every scenario from WINDOW_2_FROM on is sent from 203.0.113.50, a second window of
 * the same limiter, and the 429 test below counts the first window on from where its scenarios left it.
 */
const WINDOW_2_FROM = "admin PUT company 200, assign a staff member and start";
const WINDOW_2_IP = "203.0.113.50";
const inWindow2 = (s: Scenario) => SCENARIOS.indexOf(s) >= SCENARIOS.findIndex((x) => x.name === WINDOW_2_FROM);

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(inWindow2(s) ? { "x-forwarded-for": WINDOW_2_IP } : {}), ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor, s.token)}`;
  let body: string | undefined;
  if (s.json !== undefined) {
    body = JSON.stringify(s.json);
    headers["content-type"] = "application/json";
  } else if (s.raw !== undefined) {
    body = s.raw;
    headers["content-type"] = s.contentType ?? "application/json";
  }
  if (body !== undefined) headers["content-length"] = Buffer.byteLength(body);
  return { method: s.method, path: s.path, headers, body };
}

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown };
const rowsOf = async () => ({
  maintenanceRequests: await h.db.asGlobalClient.maintenanceRequest.findMany({ orderBy: { id: "asc" } }),
  auditLogs: await h.db.asGlobalClient.auditLog.findMany({ orderBy: { id: "asc" } }),
  companySettings: await h.db.asGlobalClient.companySettings.findMany({ orderBy: { id: "asc" } }),
  expenses: await h.db.asGlobalClient.expense.findMany({ orderBy: { id: "asc" } }),
  inventoryUsages: await h.db.asGlobalClient.inventoryUsage.findMany({ orderBy: { id: "asc" } }),
});

/** The detached staff alerts (void send...Messages) read after the answer; let them settle before the rows are read. */
const settle = () => new Promise((r) => setImmediate(r)).then(() => new Promise((r) => setTimeout(r, 5)));

async function run(base: string, s: Scenario): Promise<{ answer: RawAnswer; rows: unknown }> {
  fresh(s);
  if (s.faultOn) h.db.failOn.add(s.faultOn);
  const answer = await send(base, request(s));
  await settle();
  return { answer, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];
const legacyAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];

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
const titles = (name: string) => (body(name).data as Array<{ title: string }>).map((r) => r.title);
type MrRow = { id: string; title: string; isDeleted: boolean; unitId: string | null; assignedToId: string | null; status: string; description: string | null };
const requestsAfter = (name: string) => (gatewayAnswers[at(name)].rows as { maintenanceRequests: MrRow[] }).maintenanceRequests;
const auditsAfter = (name: string) => (gatewayAnswers[at(name)].rows as { auditLogs: Array<{ action: string; entityId: string }> }).auditLogs;

describe("#163: every maintenance-request route through the gateway answers its Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
    }
    const recorded: Recorded[] = SCENARIOS.map((s, i) => {
      const r = request(s);
      return { name: s.name, request: { method: r.method, path: r.path }, answer: comparable(legacyAnswers[i].answer), rows: JSON.parse(JSON.stringify(legacyAnswers[i].rows)) };
    });
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by maintenance-handover.test.ts with P2_RECORD_MAINTENANCE=1 at the pinned ref (the last commit with the five maintenance-request registrations on Express). Raw answers of the legacy app served directly; Date masked; bodies base64.",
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
      expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), rec.name).toEqual(withHiddenSecrets(rec.rows));
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    expect(titles("admin GET company list 200, allowed Origin")).toEqual(["Door lock", "Generator noise", "Sink leak"]);
    expect(titles("admin GET company list 200, search in the title, case-insensitive")).toEqual(["Sink leak"]);
    expect(titles("admin GET company list 200, search in the description")).toEqual(["Generator noise"]);
    expect(titles("admin GET company list 200, status, priority and unit filters")).toEqual(["Sink leak"]);
    expect(titles("admin GET company list 200, one building")).toEqual(["Generator noise"]);
    expect(status("admin GET company list 404, a deleted building")).toBe(404);
    expect(titles("admin GET company list 200, page 2 of 3")).toEqual(["Generator noise"]);
    for (const n of ["admin GET company list 400, status not one", "admin GET company list 400, limit over the cap", "admin GET company list 400, user has no company"]) expect(status(n), n).toBe(400);
    expect(titles("admin GET company list 200, company switched off: a read passes requireWritableCompany")).toEqual(["Other company leak"]);
    expect(status("admin GET company list 200, pm suspended: a read passes the pm gate")).toBe(200);
    expect(body("GET company list 401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("GET company list 403 role MANAGER on the admin mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(titles("manager GET company list 200: his buildings only")).toEqual(["Door lock", "Sink leak"]);
    expect(body("manager GET company list 403, a building not his").code).toBe("BUILDING_ACCESS_DENIED");
    expect(body("manager GET company list 403 MANAGER_NO_BUILDING").code).toBe("MANAGER_NO_BUILDING");
    expect(body("admin GET one 200").data).toMatchObject({ id: R1, title: "Sink leak", building: { id: B1, name: "Hodan Towers" }, unit: { id: U1 } });
    for (const n of ["admin GET one 404, deleted", "admin GET one 404, another company's", "admin GET one 404, no such id"]) expect(body(n), n).toEqual({ success: false, error: "Maintenance request not found" });
    expect(body("manager GET one 403, not his building").code).toBe("BUILDING_ACCESS_DENIED");
    const costs = body("admin GET costs 200: a cancelled expense is not a cost").data;
    expect(costs.expenses.map((e: { title: string }) => e.title)).toEqual(["Plumber callout"]);
    expect(costs.supplies).toHaveLength(2);
    expect(costs.summary.expensesTotal).toBe(120.5);
    expect(body("admin GET costs 200, no supplies and no expenses").data.summary.total).toBe(0);
    expect(status("admin GET costs 404, deleted")).toBe(404);
    expect(status("manager GET costs 403, not his building")).toBe(403);
    expect(titles("admin GET building list 200")).toEqual(["Door lock", "Sink leak"]);
    expect(titles("admin GET building list 200, status filter")).toEqual(["Door lock"]);
    expect(body("admin GET building list 404, deleted building")).toEqual({ success: false, error: "Building not found" });
    expect(titles("admin GET branch list 200 (the legacy alias)")).toEqual(["Generator noise"]);
    expect(body("manager GET building list 403, not his building (before the building is read)").code).toBe("BUILDING_ACCESS_DENIED");
    expect(status("admin GET building one 404, the request is in another building")).toBe(404);
    expect(body("admin POST company 201, on a unit")).toMatchObject({ success: true, data: { title: "Window stuck", unitId: U1, priority: "HIGH" }, message: "Maintenance request created successfully" });
    expect(auditsAfter("admin POST company 201, on a unit").map((a) => a.action)).toEqual(["CREATE"]);
    expect(body("admin POST company 400, a unit of another building")).toEqual({ success: false, error: "Unit does not belong to this building." });
    expect(body("admin POST company 400, a deleted unit")).toEqual({ success: false, error: "Unit does not belong to this building." });
    expect(body("admin POST company 404, another company's building")).toEqual({ success: false, error: "Building not found" });
    expect(body("admin POST company 403 pm suspended").code).toBe("MODULE_DISABLED");
    expect(body("admin POST company 500, the audit write fails after the row")).toEqual({ success: false, error: "Failed to create maintenance request" });
    expect(requestsAfter("admin POST company 500, the audit write fails after the row").map((r) => r.title)).toContain("Half written");
    expect(body("manager POST company 403, not his building (after the building is read)").code).toBe("BUILDING_ACCESS_DENIED");
    expect(status("manager POST company 201 with pm suspended: no gate on the manager mount")).toBe(201);
    expect(body("admin POST building 201").data).toMatchObject({ title: "Roof", description: null, priority: "URGENT", buildingId: B1 });
    expect(status("admin POST branch 201")).toBe(201);
    expect(body("admin POST building 404 before the body is read")).toEqual({ success: false, error: "Building not found" });
    expect(body("admin POST branch 403 pm suspended").code).toBe("MODULE_DISABLED");
    expect(body("manager POST building 403 before the building is read").code).toBe("BUILDING_ACCESS_DENIED");
    expect(status("manager POST building 201 with pm suspended")).toBe(201);
    expect(requestsAfter("admin PUT company 200, assign a staff member and start").find((r) => r.id === R1)).toMatchObject({ status: "IN_PROGRESS", assignedToId: users.staff.id });
    expect(requestsAfter("admin PUT company 200, clear unit and assignee").find((r) => r.id === R5)).toMatchObject({ unitId: null, assignedToId: null, description: "Fixed" });
    expect(body("admin PUT company 400, an assignee of another company")).toEqual({ success: false, error: "Assignee must be a user in your company." });
    expect(status("admin PUT company 400, empty body (validation before the lookup)")).toBe(400);
    expect(body("admin PUT company 500, the audit write fails after the change")).toEqual({ success: false, error: "Failed to update maintenance request" });
    expect(requestsAfter("admin PUT company 500, the audit write fails after the change").find((r) => r.id === R1)?.title).toBe("Half edited");
    expect(body("manager PUT company 403, not his building").code).toBe("BUILDING_ACCESS_DENIED");
    expect(status("admin PUT building 404, the request is in another building")).toBe(404);
    expect(status("admin PUT building 400 empty body (after the scope, before the lookup)")).toBe(400);
    expect(body("manager PUT building 403 before the body is read").code).toBe("BUILDING_ACCESS_DENIED");
    expect(body("admin DELETE company 200, a request with costs")).toEqual({ success: true, message: "Maintenance request deleted successfully" });
    const afterDelete = gatewayAnswers[at("admin DELETE company 200, a request with costs")].rows as { maintenanceRequests: MrRow[]; expenses: unknown[]; inventoryUsages: unknown[] };
    expect(afterDelete.maintenanceRequests.find((r) => r.id === R1)?.isDeleted).toBe(true);
    expect(afterDelete.expenses).toHaveLength(2);
    expect(afterDelete.inventoryUsages).toHaveLength(2);
    expect(body("admin DELETE company 500, the audit write fails after the row is marked")).toEqual({ success: false, error: "Failed to delete maintenance request" });
    expect(requestsAfter("admin DELETE company 500, the audit write fails after the row is marked").find((r) => r.id === R2)?.isDeleted).toBe(true);
    expect(status("admin DELETE building 404, the request is in another building")).toBe(404);
    expect(status("DELETE building 401 invalid token")).toBe(401);
    expect(status("undecodable :buildingId without a token: the guards first")).toBe(401);
    expect(status("trailing slash and upper case reach GET /maintenance-requests")).toBe(200);
    expect(status("trailing slash reaches GET a building's requests")).toBe(200);
    expect(body("query string on PUT is ignored").data).toMatchObject({ id: R2, title: "Query", status: "IN_PROGRESS" });
    expect(status("preflight OPTIONS on /maintenance-requests/:maintenanceId, allowed Origin")).toBe(204);
    expect(body("neighbour: POST /maintenance-requests/:maintenanceId answers the legacy 404 after the guards").error).toBe("Route not found");
    expect(body("neighbour: PATCH a building's request answers the legacy 404").error).toBe("Route not found");
    expect(status("neighbour still on Express: GET /buildings/:buildingId/report")).not.toBe(404);
  });
});

describe("#163: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route on the five registrations; the gateway's router holds the Nest routes", () => {
    for (const name of [
      "admin GET company list 200, allowed Origin",
      "admin GET one 200",
      "admin GET costs 200: a cancelled expense is not a cost",
      "admin POST company 201, title only",
      "admin PUT company 200, assign a staff member and start",
      "admin DELETE company 200, a request with costs",
      "manager GET company list 200: his buildings only",
      "manager GET costs 200",
      "admin GET building list 200",
      "admin GET branch list 200 (the legacy alias)",
      "manager GET building list 200",
      "admin POST building 201",
      "admin POST branch 201",
      "manager POST building 201",
      "admin PUT building 200",
      "admin PUT branch 200",
      "manager PUT building 200",
      "admin DELETE building 200",
      "admin DELETE branch 200",
      "manager DELETE building 200",
    ]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    const want: string[] = [];
    for (const m of ["admin", "manager"]) {
      want.push(`get /api/v1/${m}/maintenance-requests`, `post /api/v1/${m}/maintenance-requests`, `get /api/v1/${m}/maintenance-requests/:maintenanceId/costs`);
      for (const v of ["get", "put", "delete"]) want.push(`${v} /api/v1/${m}/maintenance-requests/:maintenanceId`);
    }
    for (const b of ["admin/buildings/:buildingId", "admin/branches/:branchId", "manager/buildings/:buildingId"]) {
      want.push(`get /api/v1/${b}/maintenance-requests`, `post /api/v1/${b}/maintenance-requests`);
      for (const v of ["get", "put", "delete"]) want.push(`${v} /api/v1/${b}/maintenance-requests/:maintenanceId`);
    }
    expect(routes).toEqual(expect.arrayContaining(want));
  });
});

describe("#163: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, list reads meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.findIndex((x) => x.name === WINDOW_2_FROM);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(100);
    expect(SCENARIOS.length - n).toBeLessThan(100);
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh({ name: "rate", method: "GET", path: AC });
      last = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: AC }));
      if (last.status === 429) break;
      expect(n).toBeLessThan(200);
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
