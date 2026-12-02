/*
 * M2 lane `m2-messaging-webhooks` (ticket 50) - THE 19 READ ROUTES OF admin/sms, manager/sms,
 * admin/communication, manager/communication, admin/messages, global/notifications, admin/automation
 * AND THE THREE PUBLIC WEBHOOKS.
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS: the ADMIN login(s), every MANAGER login with the
 * Buildings his own StaffAssignments give him (the m2-core-manager rule), the GLOBAL_ADMIN login(s), and
 * every OutboundMessage by id - plus the refusals (a role the router refuses) and the not-found answers.
 * No row is manufactured.
 *
 * THE WEBHOOKS. Each GET handler WRITES on its success branch (Hormuud: SmsMessage.status/dlrPayload;
 * WaafiPay callback: the transaction's rawResponse; the platform callback: finalize). A read lane does
 * not drive writes, so only the non-writing branches are requested: no token, and a token no settings
 * row holds. The valid-token branches are NOT requested on purpose: the only valid token is the stored
 * CompanySmsSettings.dlrWebhookSecret, and a request URL is written into the committed report, so
 * requesting it would commit a secret. The source holds 0 CompanyWaafiPaySettings rows and a
 * PlatformIntegrationSettings row with no webhookSecret, so no valid token exists for the WaafiPay
 * routes at all.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { MESSAGING_WEBHOOKS_RULES } from "./rules-m2-messaging-webhooks";

const id = (v: unknown) => String(v);
const NO_SUCH_ID = "000000000000000000000000";
const NOT_A_TOKEN = "not-a-webhook-token-of-any-row";

export const m2MessagingWebhooks: Lane = {
  name: "m2-messaging-webhooks",
  // EXACTLY scripts/m2/model-set-messaging-webhooks.txt, in its order: every model loaded is counted on both sides.
  fixtureModels: [
    "Company",
    "User",
    "Person",
    "UnitType",
    "Building",
    "Unit",
    "StaffAssignment",
    "Tenant",
    "Lease",
    "LeaseTenant",
    "RentSchedule",
    "Entitlement",
    "UserModuleAccess",
    "PlatformIntegrationSettings",
    "CompanySmsSettings",
    "CompanyWaafiPaySettings",
    "SmsBatch",
    "SmsMessage",
    "OutboundMessage",
  ],
  mongoCollections: {
    Person: "core_persons",
    Entitlement: "platform_entitlements",
    UserModuleAccess: "platform_user_module_access",
    CompanyWaafiPaySettings: "company_waafipay_settings",
  },
  rules: MESSAGING_WEBHOOKS_RULES,
  moneyPointers: { ...MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const outbound = await ctx.db.collection("OutboundMessage").find({}).sort({ _id: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const add = (route: string, by: string, name: string, template: string, reason: string, as?: Principal) =>
      out.push({ route, name: `${by}: ${name}`, template, reason, ...(as ? { as } : {}) });

    const admins = users.filter((u) => u.role === "ADMIN" && !u.isDeleted);
    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    const globals = users.filter((u) => u.role === "GLOBAL_ADMIN" && !u.isDeleted);
    if (!admins.length) throw new Error("m2-messaging-webhooks: the fixture holds no ADMIN user");
    if (!managers.length) throw new Error("m2-messaging-webhooks: the fixture holds no MANAGER user");
    if (!globals.length) throw new Error("m2-messaging-webhooks: the fixture holds no GLOBAL_ADMIN user");

    // ---- the SMS section: one router, SmsAdmin.Routes.ts, mounted for admin and (read-only) manager ----
    const smsReads = (base: string, by: string, as: Principal) => {
      add(`${base}/sms/messages`, by, "sms log, default", `${base}/sms/messages`, "THE MESSAGE LOG: the Company's (or his Buildings') SmsMessages, hidden-trace filter applied; the reservation-link redaction must come back exactly as stored.", as);
      add(`${base}/sms/messages`, by, "sms log status=SENT", `${base}/sms/messages?status=SENT`, "The status filter, a row present.", as);
      add(`${base}/sms/messages`, by, "sms log status=FAILED", `${base}/sms/messages?status=FAILED`, "The status filter, no row.", as);
      add(`${base}/sms/messages`, by, "sms log page 2 limit 1", `${base}/sms/messages?page=2&limit=1`, "Paging past the end.", as);
      add(`${base}/sms/messages`, by, "sms log batchId that does not exist", `${base}/sms/messages?batchId=${NO_SUCH_ID}`, "The batch filter on an id no row has.", as);
      add(`${base}/sms/messages`, by, "sms log status invalid", `${base}/sms/messages?status=BOGUS`, "The validation refusal (400).", as);
      add(`${base}/sms/batches`, by, "sms batches, default", `${base}/sms/batches`, "SmsBatch list.", as);
      add(`${base}/sms/batches`, by, "sms batches page 2 limit 1", `${base}/sms/batches?page=2&limit=1`, "Paging.", as);
      add(`${base}/sms/analytics`, by, "sms analytics, default", `${base}/sms/analytics`, "Counts by status over the default window against the frozen clock.", as);
      add(`${base}/sms/analytics`, by, "sms analytics days=7", `${base}/sms/analytics?days=7`, "A window that excludes the stored message.", as);
      add(`${base}/sms/analytics`, by, "sms analytics days=90", `${base}/sms/analytics?days=90`, "The widest window.", as);
      add(`${base}/sms/analytics`, by, "sms analytics days=0", `${base}/sms/analytics?days=0`, "The validation refusal (400).", as);
      add(`${base}/sms/recipients`, by, "sms recipients, default", `${base}/sms/recipients`, "The recipient resolver: tenants and users with a phone.", as);
      add(`${base}/sms/recipients`, by, "sms recipients search=Abdi", `${base}/sms/recipients?search=Abdi`, "The search filter (a name prefix the fixture holds).", as);
      add(`${base}/sms/recipients`, by, "sms recipients limit 1", `${base}/sms/recipients?limit=1`, "The limit.", as);
    };

    for (const a of admins) {
      const as: Principal = { userMongoId: id(a._id), role: "ADMIN" };
      const by = `admin ${String(a.email)}`;
      smsReads("/api/v1/admin", by, as);
      const C = "/api/v1/admin/communication";
      add(`${C}/alerts`, by, "communication alerts", `${C}/alerts`, "Alert counts over SmsMessage, RentSchedule and CompanySmsSettings.", as);
      add(`${C}/monitor`, by, "communication monitor, default", `${C}/monitor`, "Recent SmsMessages and SmsBatches.", as);
      add(`${C}/monitor`, by, "communication monitor limit 1", `${C}/monitor?limit=1`, "The limit.", as);
      const M = "/api/v1/admin/messages";
      add(M, by, "outbound messages, default", M, "THE OUTBOUND MESSAGE LOG: the reservation-link redaction must come back exactly as stored.", as);
      add(M, by, "outbound messages channel=SMS", `${M}?channel=SMS`, "The channel filter.", as);
      add(M, by, "outbound messages status=SENT", `${M}?status=SENT`, "The status filter.", as);
      add(M, by, "outbound messages search=Hodan", `${M}?search=Hodan`, "The search filter.", as);
      add(M, by, "outbound messages page 2 limit 1", `${M}?page=2&limit=1`, "Paging past the end.", as);
      add(M, by, "outbound messages from 2026-11-01 to 2026-11-30", `${M}?from=2026-11-01&to=2026-11-30`, "The date range.", as);
      for (const m of outbound)
        add(`${M}/:id`, by, `outbound message ${id(m._id)}`, `${M}/{OutboundMessage:${id(m._id)}}`, "One outbound message, redaction kept.", as);
      add(`${M}/:id`, by, "outbound message that does not exist", `${M}/${NO_SUCH_ID}`, "The not-found answer.", as);
      add("/api/v1/admin/automation/jobs", by, "automation jobs", "/api/v1/admin/automation/jobs", "In-process job statuses for the Company and the job names (no table).", as);
      add("/api/v1/global/notifications/messages", by, "global inbox as ADMIN", "/api/v1/global/notifications/messages", "THE ROLE REFUSAL: authorize(GLOBAL_ADMIN).", as);
    }

    for (const m of managers) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      const as: Principal = { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine };
      const by = `manager ${String(m.email)} (${mine.length} building(s))`;
      smsReads("/api/v1/manager", by, as);
      add("/api/v1/manager/communication", by, "manager communication", "/api/v1/manager/communication", "The dashboard communication snapshot scoped to his Buildings.", as);
      add("/api/v1/admin/sms/messages", by, "admin sms log as MANAGER", "/api/v1/admin/sms/messages", "THE ROLE REFUSAL: authorize(ADMIN).", as);
    }

    for (const g of globals) {
      const as: Principal = { userMongoId: id(g._id), role: "GLOBAL_ADMIN" };
      const by = `global admin ${String(g.email)}`;
      const N = "/api/v1/global/notifications/messages";
      add(N, by, "global inbox", N, "Messaging is not enabled: an empty inbox (no table).", as);
      add(`${N}/:threadId`, by, `thread ${NO_SUCH_ID}`, `${N}/${NO_SUCH_ID}`, "Messaging is not enabled: an empty thread (no table).", as);
    }

    // ---- the public webhooks, no principal: GATEWAY RESPONSES, verbatim, non-writing branches only ----
    const H = "/api/v1/webhooks/hormuud/dlr";
    add(H, "gateway", "DLR without token", H, "VERBATIM GATEWAY RESPONSE: 400 'missing token'.");
    add(H, "gateway", "DLR with a token no settings row holds", `${H}?token=${NOT_A_TOKEN}&MessageID=STUB-1&DLRStatus=Delivered`, "VERBATIM GATEWAY RESPONSE: CompanySmsSettings looked up by dlrWebhookSecret, none, 403 'forbidden'. Nothing written.");
    const W = "/api/v1/webhooks/waafipay/callback";
    add(W, "gateway", "WaafiPay callback without token", W, "VERBATIM GATEWAY RESPONSE: resolveCompanyWaafiSettings finds nothing, 403 'forbidden'.");
    add(W, "gateway", "WaafiPay callback with a token no settings row holds", `${W}?token=${NOT_A_TOKEN}&referenceId=no-such-reference`, "VERBATIM GATEWAY RESPONSE: 403 'forbidden'. Nothing written.");
    const P = "/api/v1/webhooks/waafipay/platform";
    add(P, "gateway", "platform callback without token", P, "VERBATIM GATEWAY RESPONSE: the PlatformIntegrationSettings row is FOUND (not created) and holds no webhookSecret, 401.");
    add(P, "gateway", "platform callback with a token", `${P}?token=${NOT_A_TOKEN}`, "VERBATIM GATEWAY RESPONSE: 401. Nothing written.");
    return out;
  },
};
