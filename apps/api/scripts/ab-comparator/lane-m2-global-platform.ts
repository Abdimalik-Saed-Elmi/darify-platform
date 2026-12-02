/*
 * M2 lane `m2-global-platform` (ticket 49) - THE 25 READ ROUTES OF THE PLATFORM (global/*) AND THE
 * FIVE PERSONA DASHBOARDS.
 *
 *   /api/v1/global/plans, /plans/:id, /plans/features, /plans/for-sale
 *   /api/v1/global/payments, /payments/:id, /payments/export
 *   /api/v1/global/dashboard/overview, /dashboard/platform
 *   /api/v1/global/promo-codes, /promo-codes/:id/usages
 *   /api/v1/global/reports/companies-financials, /reports/platform-summary
 *   /api/v1/global/selling/:companyId/billing, /selling/:companyId/overrides
 *   /api/v1/global/user/get, /user/get-by-id/:id
 *   /api/v1/global/alarms                      /api/v1/global/entitlements/companies/:companyId
 *   /api/v1/admin/alarms, /admin/dashboard, /admin/module-access
 *   /api/v1/manager/dashboard, /tenant/dashboard, /property-owner/dashboard
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS. Global routes are made as THE fixture's
 * GLOBAL_ADMIN login (the one User whose role is GLOBAL_ADMIN); the platform reads cross companies
 * BY DESIGN and the plan does not narrow them. Every :id is every row of its model, plus one id no
 * row has (the not-found answer). Admin routes are made as the ADMIN login, the manager dashboard as
 * each MANAGER with the Buildings his own StaffAssignments give him (the m2-core-manager rule), the
 * tenant dashboard as each TENANT login named by a non-deleted Tenant row (the m2-leases rule), the
 * owner dashboard as each PROPERTY_OWNER login. No row is manufactured: the empty tables
 * (PlatformPayment, PromoCode, PromoCodeUsage, CompanyOverride, PostingFailure, AlarmSeen,
 * UserModuleAccess) are compared EMPTY and are labelled so in the findings README.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { GLOBAL_PLATFORM_MONEY_POINTERS, GLOBAL_PLATFORM_RULES } from "./rules-m2-global-platform";

const id = (v: unknown) => String(v);
const NO_SUCH_ID = "000000000000000000000000";

export const m2GlobalPlatform: Lane = {
  name: "m2-global-platform",
  // scripts/m2/model-set-global-platform.txt, in its order, MINUS ONE: EntitlementChange (m2-associations'
  // precedent). It is still LOADED (the loader takes its collection from the client's DMMF) and is in the
  // in-PostgreSQL checksum proof, but naming its raw collection here would put the append-only log's
  // collection name outside the area register, which ADR-043's gate refuses
  // (src/architecture/entitlement-change-append-only.test.ts; it failed CI run 46805811685 on this file).
  // Its one reader on this lane's routes is describeCompanyEntitlements: global/entitlements is declared
  // whole at /data and UNREACHED (ticket 54), and admin/module-access strips `changes` before answering.
  fixtureModels: [
    "SubscriptionFeatureDefinition",
    "SubscriptionPlan",
    "SubscriptionPlanVersion",
    "SubscriptionPlanFeature",
    "Company",
    "CompanySettings",
    "User",
    "CompanyMembership",
    "PromoCode",
    "PlatformWaafiPayTransaction",
    "PlatformPayment",
    "PromoCodeUsage",
    "CompanyOverride",
    "Entitlement",
    "UserModuleAccess",
    "AuditLog",
    "PostingFailure",
    "AlarmSeen",
    "Person",
    "Address",
    "UnitType",
    "Building",
    "PmBuildingAttachment",
    "Unit",
    "RentalUnit",
    "RentalProfile",
    "StaffAssignment",
    "Ownership",
    "Tenant",
    "Lease",
    "LeaseTenant",
    "RentSchedule",
    "Account",
    "PaymentMethod",
    "Invoice",
    "UtilityCompany",
    "UtilityBill",
    "FinancialPayment",
    "Facility",
    "MaintenanceRequest",
    "ExpenseCategory",
    "Expense",
    "SmsBatch",
    "SmsMessage",
  ],
  mongoCollections: {
    PlatformWaafiPayTransaction: "platform_waafipay_transactions",
    Entitlement: "platform_entitlements",
    UserModuleAccess: "platform_user_module_access",
    AlarmSeen: "books_alarm_seen",
    Person: "core_persons",
    Address: "core_addresses",
    PmBuildingAttachment: "pm_building_attachments",
    RentalUnit: "pm_rental_units",
    RentalProfile: "pm_rental_profiles",
  },
  rules: GLOBAL_PLATFORM_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...GLOBAL_PLATFORM_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const plans = await ctx.db.collection("SubscriptionPlan").find({}).sort({ _id: 1 }).toArray();
    const payments = await ctx.db.collection("PlatformPayment").find({}).sort({ _id: 1 }).toArray();
    const promos = await ctx.db.collection("PromoCode").find({}).sort({ _id: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const add = (route: string, by: string, name: string, template: string, reason: string, as: Principal) =>
      out.push({ route, name: `${by}: ${name}`, template, reason, as });

    // ---- the platform: routes/global/index.ts, as the fixture's GLOBAL_ADMIN ----------------------
    const globals = users.filter((u) => u.role === "GLOBAL_ADMIN" && !u.isDeleted);
    if (globals.length !== 1) throw new Error(`m2-global-platform: expected exactly one GLOBAL_ADMIN login in the fixture, found ${globals.length}`);
    const g = globals[0];
    const G = "/api/v1/global";
    const gAs: Principal = { userMongoId: id(g._id), role: "GLOBAL_ADMIN" };
    const gBy = `global admin ${String(g.email)}`;
    const ga = (route: string, name: string, template: string, reason: string) => add(`${G}${route}`, gBy, name, `${G}${template}`, reason, gAs);

    // plans: a price is a version, never an edit
    ga("/plans", "every plan with its matrix", "/plans", "MONEY: every SubscriptionPlan with its current version's prices, its features and the companies on it.");
    ga("/plans/for-sale", "plans for sale", "/plans/for-sale", "MONEY: the plans a NEW company may be put on (retired plans excluded).");
    ga("/plans/features", "feature definitions", "/plans/features", "The feature definitions of the plan matrix.");
    for (const p of plans)
      ga("/plans/:id", `plan ${String(p.name)}`, `/plans/{SubscriptionPlan:${id(p._id)}}`, "MONEY: one plan with its version history (a price is a version) and features.");
    ga("/plans/:id", "plan that does not exist", `/plans/${NO_SUCH_ID}`, "The not-found answer.");

    // payments: platform money, never posted to a company's books
    ga("/payments", "payments, default paging", "/payments", "MONEY: every PlatformPayment, newest first, with pagination.");
    ga("/payments", "payments page 1 limit 2", "/payments?page=1&limit=2", "Paging, translated by the database.");
    ga("/payments", "payments status PAID", "/payments?status=PAID", "A filter, translated by the database.");
    ga("/payments", "payments invalid status", "/payments?status=NOPE", "The validation refusal (400), answered before any read.");
    ga("/payments/export", "payments CSV", "/payments/export", "MONEY: the same list as CSV text.");
    ga("/payments/export", "payments CSV status PAID", "/payments/export?status=PAID", "The filtered CSV.");
    for (const p of payments)
      ga("/payments/:id", `payment ${id(p._id)}`, `/payments/{PlatformPayment:${id(p._id)}}`, "MONEY: one PlatformPayment with company, promo code, membership and WaafiPay transaction.");
    ga("/payments/:id", "payment that does not exist", `/payments/${NO_SUCH_ID}`, "The not-found answer.");

    // dashboards
    ga("/dashboard/overview", "overview", "/dashboard/overview", "MONEY: the platform overview across every company.");
    ga("/dashboard/platform", "platform", "/dashboard/platform", "The platform dashboard: plans, memberships, overrides, entitlements, recent audit.");

    // promo codes: a discount is an override with a reason and a date
    ga("/promo-codes", "promo codes", "/promo-codes", "MONEY: every PromoCode.");
    for (const p of promos)
      ga("/promo-codes/:id/usages", `usages of ${String(p.code)}`, `/promo-codes/{PromoCode:${id(p._id)}}/usages`, "MONEY: one promo code's usage history.");
    ga("/promo-codes/:id/usages", "usages of a promo code that does not exist", `/promo-codes/${NO_SUCH_ID}/usages`, "The not-found (or empty) answer.");

    // reports
    ga("/reports/platform-summary", "platform summary", "/reports/platform-summary", "MONEY: the platform-wide summary.");
    ga("/reports/companies-financials", "companies financials, default range", "/reports/companies-financials", "MONEY: every company's collections and expenses, default range against the frozen clock.");
    ga("/reports/companies-financials", "companies financials 2026", "/reports/companies-financials?from=2026-01-01&to=2026-12-31", "MONEY: an explicit range.");
    ga("/reports/companies-financials", "companies financials quarterly 2025-2026", "/reports/companies-financials?from=2025-01-01&to=2026-12-31&granularity=quarterly", "MONEY: an explicit range, quarterly.");

    // selling (overrides + billing picture), per company
    for (const c of ctx.companies) {
      const cid = id(c._id);
      ga("/selling/:companyId/billing", `billing of ${String(c.name)}`, `/selling/{Company:${cid}}/billing`, "MONEY: the company's billing picture - plan version, overrides, price.");
      ga("/selling/:companyId/overrides", `overrides of ${String(c.name)}`, `/selling/{Company:${cid}}/overrides`, "MONEY: the company's active overrides with the billing picture.");
      ga("/selling/:companyId/overrides", `overrides of ${String(c.name)} incl. revoked`, `/selling/{Company:${cid}}/overrides?includeRevoked=true`, "MONEY: the same with revoked overrides.");
      ga("/entitlements/companies/:companyId", `entitlements of ${String(c.name)}`, `/entitlements/companies/{Company:${cid}}`, "The company's module switches with their change log ('off means gone').");
    }
    ga("/selling/:companyId/billing", "billing of a company that does not exist", `/selling/${NO_SUCH_ID}/billing`, "The not-found answer.");
    ga("/selling/:companyId/overrides", "overrides of a company that does not exist", `/selling/${NO_SUCH_ID}/overrides`, "The not-found answer.");
    ga("/entitlements/companies/:companyId", "entitlements of a company that does not exist", `/entitlements/companies/${NO_SUCH_ID}`, "The not-found answer.");

    // users: the platform's own logins, and any login by id (no role filter on get-by-id - preserved)
    ga("/user/get", "global users", "/user/get", "Every GLOBAL_ADMIN login.");
    for (const u of users)
      ga("/user/get-by-id/:id", `user ${String(u.email)}`, `/user/get-by-id/{User:${id(u._id)}}`, "One login by id, any role, any company - the old system's scope, preserved.");
    ga("/user/get-by-id/:id", "user that does not exist", `/user/get-by-id/${NO_SUCH_ID}`, "The not-found answer.");

    // alarms
    ga("/alarms", "platform alarms", "/alarms", "The platform's process faults, newest first.");
    ga("/alarms", "platform alarms limit 2", "/alarms?limit=2", "The same, one page of 2.");

    // ---- the company's admin: routes/admin/index.ts ----------------------------------------------
    const admins = users.filter((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admins.length) throw new Error("m2-global-platform: the fixture holds no ADMIN login");
    const buildings = ctx.buildings;
    for (const a of admins) {
      const as: Principal = { userMongoId: id(a._id), role: "ADMIN" };
      const by = `admin ${String(a.email)}`;
      add("/api/v1/admin/alarms", by, "company alarms", "/api/v1/admin/alarms", "This company's alarms, newest first.", as);
      add("/api/v1/admin/alarms", by, "company alarms limit 2", "/api/v1/admin/alarms?limit=2", "One page of 2.", as);
      add("/api/v1/admin/dashboard", by, "dashboard", "/api/v1/admin/dashboard", "MONEY: the admin property dashboard, whole company.", as);
      for (const b of buildings)
        add("/api/v1/admin/dashboard", by, `dashboard of ${String(b.name)}`, `/api/v1/admin/dashboard?buildingId={Building:${id(b._id)}}`, "MONEY: the dashboard narrowed to one building.", as);
      add("/api/v1/admin/module-access", by, "module access", "/api/v1/admin/module-access", "The company's modules (without the platform's change log) and each login's access.", as);
    }

    // ---- managers, each with his own Buildings -----------------------------------------------------
    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    if (!managers.length) throw new Error("m2-global-platform: the fixture holds no MANAGER login");
    for (const m of managers) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      const as: Principal = { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine };
      const by = `manager ${String(m.email)} (${mine.length} building(s))`;
      add("/api/v1/manager/dashboard", by, "dashboard", "/api/v1/manager/dashboard", "MONEY: the manager dashboard scoped to his buildings.", as);
      for (const b of mine)
        add("/api/v1/manager/dashboard", by, `dashboard of building ${b}`, `/api/v1/manager/dashboard?buildingId={Building:${b}}`, "The dashboard narrowed to one of his buildings.", as);
    }

    // ---- tenants ------------------------------------------------------------------------------------
    const tenantRowOf = (u: Record<string, unknown>) => tenants.find((t) => t.userId && id(t.userId) === id(u._id) && t.isDeleted !== true);
    const tenantLogins = users.filter((u) => u.role === "TENANT" && !u.isDeleted && tenantRowOf(u));
    if (!tenantLogins.length) throw new Error("m2-global-platform: the fixture holds no TENANT login named by a Tenant row");
    for (const u of tenantLogins)
      add("/api/v1/tenant/dashboard", `tenant ${String(u.email)}`, "dashboard", "/api/v1/tenant/dashboard", "MONEY: the tenant dashboard - his leases, next schedule, payments, requests, utility bills.", { userMongoId: id(u._id), role: "TENANT" });

    // ---- property owners ---------------------------------------------------------------------------
    const owners = users.filter((u) => u.role === "PROPERTY_OWNER" && !u.isDeleted);
    if (!owners.length) throw new Error("m2-global-platform: the fixture holds no PROPERTY_OWNER login");
    for (const o of owners)
      add("/api/v1/property-owner/dashboard", `owner ${String(o.email)}`, "dashboard", "/api/v1/property-owner/dashboard", "The owner dashboard - his units, occupancy and requests.", { userMongoId: id(o._id), role: "PROPERTY_OWNER" });
    return out;
  },
};
