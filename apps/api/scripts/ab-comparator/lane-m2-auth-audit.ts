/*
 * M2 lane `m2-auth-audit` (ticket 52) - THE 11 READ ROUTES OF auth/check, auth/invitation,
 * auth/profile, auth/reservation-link, global/audit-logs AND admin/audit-logs.
 *
 *   /api/v1/auth/check                          /api/v1/global/audit-logs
 *   /api/v1/auth/profile                        /api/v1/global/audit-logs/stats
 *   /api/v1/auth/invitation/:token              /api/v1/global/audit-logs/entity/:entityType/:entityId
 *   /api/v1/auth/reservation-link/:token        /api/v1/global/audit-logs/user/:userId
 *                                               /api/v1/global/audit-logs/:id
 *   /api/v1/admin/audit-logs                    /api/v1/admin/audit-logs/stats
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS (the m2-owner-tenant-financials shape):
 *   - auth/check and auth/profile as EVERY login of the fixture - every principal class (GLOBAL_ADMIN,
 *     ADMIN, MANAGER with his own StaffAssignment Buildings, PROPERTY_OWNER, TENANT), lane 49's rule;
 *   - the two token routes ONLY on their refusal answers: a malformed token and a well-formed token
 *     no row has. Only a token's sha256 is stored, no raw token exists, and none is requested or
 *     manufactured (the lane 50 precedent) - so their 200 arms are UNREACHED, and a reviewer may
 *     challenge that. The invitation route is asked AS THE ADMINISTRATOR, because the ruling under
 *     test is "an invitation link is never returned to an administrator";
 *   - every AuditLog by id, every (entityType, entityId) pair and every login's audit trail, the list
 *     with each of its filters, the not-found answers and the validation refusals.
 * No row is manufactured.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { AUTH_AUDIT_MONEY_POINTERS, AUTH_AUDIT_RULES } from "./rules-m2-auth-audit";

const id = (v: unknown) => String(v);
const NO_SUCH_ID = "000000000000000000000000";
// 64 lowercase hex: passes the invitation route's own format check and names no row.
const WELL_FORMED_UNKNOWN_TOKEN = "0".repeat(64);
const MALFORMED_TOKEN = "not-a-token";

export const m2AuthAudit: Lane = {
  name: "m2-auth-audit",
  // scripts/m2/model-set-auth-audit.txt, in its order, MINUS ONE: EntitlementChange - the
  // m2-associations precedent (lane-m2-associations.ts:50-55), unchanged. It is still LOADED (the
  // loader takes its collection from the client's DMMF) and is in the in-PostgreSQL checksum proof and
  // the drift probe, but no route of this lane reads it and no id in any answer names one. Naming its
  // collection here would put the append-only log's raw collection name outside the area register,
  // which ADR-043's gate refuses (src/architecture/entitlement-change-append-only.test.ts).
  fixtureModels: [
    "Company",
    "User",
    "Person",
    "UnitType",
    "Building",
    "Unit",
    "StaffAssignment",
    "Entitlement",
    "UserModuleAccess",
    "AuditLog",
    "UserInvitation",
    "ReservationLink",
  ],
  mongoCollections: {
    Person: "core_persons",
    Entitlement: "platform_entitlements",
    UserModuleAccess: "platform_user_module_access",
    UserInvitation: "platform_user_invitations",
    ReservationLink: "pm_reservation_links",
  },
  rules: AUTH_AUDIT_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...AUTH_AUDIT_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const logs = await ctx.db.collection("AuditLog").find({}).sort({ _id: 1 }).toArray();
    const add = (route: string, by: string, name: string, template: string, reason: string, as: Principal) =>
      out.push({ route, name: `${by}: ${name}`, template, reason, as });

    const principalOf = (u: Record<string, unknown>): Principal => {
      const role = String(u.role);
      if (role !== "MANAGER") return { userMongoId: id(u._id), role };
      const mine = assignments
        .filter((a) => id(a.userId) === id(u._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      return { userMongoId: id(u._id), role, buildingMongoIds: mine };
    };
    const logins = users.filter((u) => !u.isDeleted);
    const globalAdmin = logins.find((u) => u.role === "GLOBAL_ADMIN");
    const admin = logins.find((u) => u.role === "ADMIN");
    if (!globalAdmin) throw new Error("m2-auth-audit: the fixture holds no GLOBAL_ADMIN login, so global/audit-logs has no real principal");
    if (!admin) throw new Error("m2-auth-audit: the fixture holds no ADMIN login, so admin/audit-logs has no real principal");
    if (!logs.length) throw new Error("m2-auth-audit: the fixture holds no AuditLog row");

    // ---- auth/check and auth/profile: every login, every principal class ----------------------
    for (const u of logins) {
      const as = principalOf(u);
      const by = `${String(u.role)} ${String(u.email)}`;
      add("/api/v1/auth/check", by, "auth check", "/api/v1/auth/check", "PER PRINCIPAL: optionalAuth then checkAuth - authenticated, his own userId and role.", as);
      add("/api/v1/auth/profile", by, "profile", "/api/v1/auth/profile", "PER PRINCIPAL: his User with the Company's auth select, his StaffAssignment buildingIds, permissions and companyAccess.", as);
    }

    // ---- the two token routes: refusal answers only (no raw token exists; none is manufactured) -
    const asAdmin = principalOf(admin);
    const byAdmin = `ADMIN ${String(admin.email)}`;
    add("/api/v1/auth/invitation/:token", byAdmin, "malformed invitation token", `/api/v1/auth/invitation/${MALFORMED_TOKEN}`, "SECURITY RULING: an invitation link is never returned to an administrator. A token the format check refuses answers the one 'no longer valid' 404, and no link.", asAdmin);
    add("/api/v1/auth/invitation/:token", byAdmin, "well-formed invitation token no row has", `/api/v1/auth/invitation/${WELL_FORMED_UNKNOWN_TOKEN}`, "SECURITY RULING: the sha256 lookup finds nothing (0 UserInvitation rows: an EMPTY PREMISE) and answers the same 404, and no link.", asAdmin);
    add("/api/v1/auth/reservation-link/:token", byAdmin, "malformed reservation-link token", `/api/v1/auth/reservation-link/${MALFORMED_TOKEN}`, "SECURITY RULING: a reservation link reserves nothing; an unknown token answers the one refusal, never the offer.", asAdmin);
    add("/api/v1/auth/reservation-link/:token", byAdmin, "well-formed reservation-link token no row has", `/api/v1/auth/reservation-link/${WELL_FORMED_UNKNOWN_TOKEN}`, "SECURITY RULING: the sha256 lookup misses the one stored link and answers the refusal.", asAdmin);

    // ---- global/audit-logs: the GLOBAL_ADMIN ------------------------------------------------
    const G = "/api/v1/global/audit-logs";
    const asG = principalOf(globalAdmin);
    const byG = `GLOBAL_ADMIN ${String(globalAdmin.email)}`;
    const firstAction = String(logs[0].action);
    const firstEntityType = String(logs[0].entityType);
    const companyIds = [...new Set(logs.filter((l) => l.companyId).map((l) => id(l.companyId)))].sort();
    const listQueries: Array<[string, string, string]> = [
      ["list, defaults", "", "VERBATIM RECORDS: every non-deleted AuditLog, timestamp desc, page 1 of 20 - the raw row, images (oldData/newData/metadata) included."],
      ["list page 2 limit 10", "?page=2&limit=10", "Paging, translated by the database."],
      ["list limit 100", "?limit=100", "Every row on one page."],
      ["list includeDeleted", "?includeDeleted=true&limit=100", "The deleted rows too."],
      ["list sortBy action asc", "?sortBy=action&sortOrder=asc&limit=100", "Sort by action ascending."],
      ["list sortBy entityType desc", "?sortBy=entityType&sortOrder=desc&limit=100", "Sort by entityType descending."],
      ["list sortBy userName asc", "?sortBy=userName&sortOrder=asc&limit=100", "Sort by userName ascending - rows without a userName included."],
      ["list sortBy userName asc, page 1 of 20", "?sortBy=userName&sortOrder=asc", "WHERE NULL SORTS DECIDES WHICH ROWS PAGE 1 SHOWS: 43 of the 60 rows have no userName. MongoDB puts NULL first on ascending, PostgreSQL last - measured here as members, not order."],
      [`list action=${firstAction}`, `?action=${encodeURIComponent(firstAction)}&limit=100`, "Filter by action."],
      [`list entityType=${firstEntityType}`, `?entityType=${encodeURIComponent(firstEntityType)}&limit=100`, "Filter by entityType."],
      ["list search=admin", "?search=admin&limit=100", "Case-insensitive contains over description, userName, userEmail, entityId."],
      ["list since 2026-01-01", "?startDate=2026-01-01T00:00:00.000Z&limit=100", "A date range."],
      ["list sortBy refused", "?sortBy=bogus", "THE VALIDATION REFUSAL: a sortBy outside the enum answers 400 with the zod format."],
      ["list limit refused", "?limit=1000", "THE VALIDATION REFUSAL: a limit over 100 answers 400."],
    ];
    for (const c of companyIds) listQueries.push([`list companyId=${c}`, `?companyId={Company:${c}}&limit=100`, "Filter by companyId, resolved per side."]);
    for (const [name, q, reason] of listQueries) add(G, byG, name, `${G}${q}`, reason, asG);

    add(`${G}/stats`, byG, "stats", `${G}/stats`, "Counts by action, entityType and top users, plus the 24h activity against the frozen clock.", asG);
    add(`${G}/stats`, byG, "stats since 2026-01-01", `${G}/stats?startDate=2026-01-01T00:00:00.000Z`, "The same, inside a date range.", asG);

    for (const l of logs) add(`${G}/:id`, byG, `audit log ${id(l._id)}`, `${G}/{AuditLog:${id(l._id)}}`, "VERBATIM RECORD: one AuditLog row exactly as stored, images included.", asG);
    add(`${G}/:id`, byG, "audit log that does not exist", `${G}/${NO_SUCH_ID}`, "The not-found answer.", asG);

    const pairs = new Map<string, [string, string]>();
    for (const l of logs) if (l.entityId) pairs.set(`${String(l.entityType)}|${String(l.entityId)}`, [String(l.entityType), String(l.entityId)]);
    for (const [, [t, e]] of [...pairs.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      add(`${G}/entity/:entityType/:entityId`, byG, `entity ${t}/${e}`, `${G}/entity/${encodeURIComponent(t)}/${encodeURIComponent(e)}`, "VERBATIM RECORDS: one entity's audit trail; entityId is a free String carried unchanged, so the path is the same on both sides.", asG);
    add(`${G}/entity/:entityType/:entityId`, byG, "entity no row names", `${G}/entity/Nothing/${NO_SUCH_ID}`, "The empty answer.", asG);

    for (const u of logins)
      add(`${G}/user/:userId`, byG, `user ${String(u.email)}`, `${G}/user/{User:${id(u._id)}}`, "VERBATIM RECORDS: one login's audit trail, resolved per side.", asG);
    add(`${G}/user/:userId`, byG, "user no row names", `${G}/user/${NO_SUCH_ID}`, "The empty answer.", asG);

    // ---- admin/audit-logs: the ADMIN, scoped to his Company ---------------------------------
    const A = "/api/v1/admin/audit-logs";
    const adminQueries: Array<[string, string, string]> = [
      ["company list, defaults", "", "VERBATIM RECORDS: his Company's non-deleted AuditLogs less hidden modules' entity types, timestamp desc, page 1 of 20."],
      ["company list page 2 limit 5", "?page=2&limit=5", "Paging."],
      ["company list limit 100", "?limit=100", "Every row of his Company on one page."],
      [`company list action=${firstAction}`, `?action=${encodeURIComponent(firstAction)}&limit=100`, "Filter by action."],
      [`company list entityType=${firstEntityType}`, `?entityType=${encodeURIComponent(firstEntityType)}&limit=100`, "Filter by entityType."],
      ["company list search=admin", "?search=admin&limit=100", "Case-insensitive contains."],
      ["company list since 2026-01-01", "?startDate=2026-01-01&limit=100", "A date range (parseDate, any Date-parsable string)."],
    ];
    for (const [name, q, reason] of adminQueries) add(A, byAdmin, name, `${A}${q}`, reason, asAdmin);
    add(`${A}/stats`, byAdmin, "company stats", `${A}/stats`, "His Company's counts, top five actions and entity types, 24h activity against the frozen clock.", asAdmin);
    return out;
  },
};
