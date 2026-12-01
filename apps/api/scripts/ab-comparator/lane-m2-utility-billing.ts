/*
 * M2 lane `m2-utility-billing` (ticket 47) - THE 15 READ ROUTES OF utility/bills,
 * admin/utility-companies, admin/bulk-utility-bills, tenant/utility-bills, utility/dashboard AND
 * utility/property.
 *
 *   /api/v1/admin/utility-companies                       /api/v1/admin/bulk-utility-bills
 *   /api/v1/admin/utility-companies/assignable-users      /api/v1/admin/bulk-utility-bills/context
 *   /api/v1/admin/utility-companies/:utilityCompanyId     /api/v1/admin/bulk-utility-bills/:billId
 *   /api/v1/admin/utility-companies/:utilityCompanyId/users
 *   /api/v1/utility/dashboard                             /api/v1/tenant/utility-bills
 *   /api/v1/utility/property/buildings                    /api/v1/tenant/utility-bills/:billId
 *   /api/v1/utility/bills
 *   /api/v1/utility/bills/:billId
 *   /api/v1/utility/bills/:billId/send-context
 *   /api/v1/utility/bills/:billId/reminder-context
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS: every UtilityCompany and every BulkUtilityBill
 * the fixture holds is asked about, one request per row per route.
 *
 * THREE KINDS OF PRINCIPAL, all real rows of the fixture, in MongoDB ids (run.ts resolves them):
 *   - the Company ADMIN, for the seven admin routes;
 *   - every TENANT login named by a non-deleted Tenant row (the m2-leases rule), for the two tenant routes;
 *   - the utility portal: DECLARED REDUCTION, m2-core-manager's and m2-settings' rule unchanged. The
 *     source holds NO user whose role is UTILITY_ADMIN and none with a utilityCompanyId, so
 *     `resolveUtilityContext` (controller/utility/utility.helpers.ts) finds no provider account for
 *     any real principal. The principal is the fixture's ADMIN user carrying the UTILITY_ADMIN role:
 *     the application's own checkRole admits the request and the handler's own lookup answers. What
 *     the six utility routes compare is THE REFUSAL (403), on both sides.
 *
 * DECLARED PREMISE: the source holds 0 UtilityBill rows. The :billId routes are therefore asked with
 * an id no row has (NO_SUCH_BILL, a valid ObjectId spelling so neither side rejects its format), and
 * compare the not-found / refusal answer. No bill is manufactured.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { UTILITY_BILLING_MONEY_POINTERS, UTILITY_BILLING_RULES } from "./rules-m2-utility-billing";

const id = (v: unknown) => String(v);
const NO_SUCH_BILL = "000000000000000000000000";

export const m2UtilityBilling: Lane = {
  name: "m2-utility-billing",
  // EXACTLY scripts/m2/model-set-utility-billing.txt, in its order: every model loaded is counted on both sides.
  fixtureModels: [
    "Company",
    "Supplier",
    "UtilityCompany",
    "User",
    "UnitType",
    "Building",
    "Unit",
    "Tenant",
    "UtilityCustomer",
    "UtilityBill",
    "Account",
    "PaymentMethod",
    "AccountTransaction",
    "BulkUtilityBill",
    "BulkUtilityBillPayment",
  ],
  rules: UTILITY_BILLING_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...UTILITY_BILLING_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const providers = await ctx.db.collection("UtilityCompany").find({}).sort({ _id: 1 }).toArray();
    const bulkBills = await ctx.db.collection("BulkUtilityBill").find({}).sort({ _id: 1 }).toArray();
    const bills = await ctx.db.collection("UtilityBill").find({}).sort({ _id: 1 }).toArray();
    if (!providers.length) throw new Error("m2-utility-billing: the fixture holds no UtilityCompany, so every :utilityCompanyId route would be unreached");
    if (!bulkBills.length) throw new Error("m2-utility-billing: the fixture holds no BulkUtilityBill, so /admin/bulk-utility-bills/:billId would be unreached");

    const admin = users.find((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admin) throw new Error("m2-utility-billing: the fixture holds no ADMIN user, so the admin routes have no real principal");
    const adminAs: Principal = { userMongoId: id(admin._id), role: "ADMIN" };
    const who = `admin ${String(admin.email)}`;
    const add = (route: string, name: string, template: string, reason: string, as: Principal, by = who) =>
      out.push({ route, name: `${by}: ${name}`, template, reason, as });

    // ---- admin/utility-companies ---------------------------------------------------------------
    const UC = "/api/v1/admin/utility-companies";
    add(UC, "service providers", UC, "MONEY: the Company's Utility Providers ordered by type then name, with rates and user counts. Scoped by parentCompanyId - the column ADR-054 renamed to companyId.", adminAs);
    add(UC, "service providers type WATER", `${UC}?type=WATER`, "The type filter the query schema validates.", adminAs);
    add(UC, "service providers search", `${UC}?search=hamar`, "The case-insensitive OR search over name, email, contactPerson.", adminAs);
    add(`${UC}/assignable-users`, "assignable users", `${UC}/assignable-users`, "UTILITY_ADMIN users of the Company not yet assigned; the fixture holds none, so the empty answer is compared.", adminAs);
    for (const p of providers) {
      const pid = id(p._id);
      add(`${UC}/:utilityCompanyId`, `provider ${pid}`, `${UC}/{UtilityCompany:${pid}}`, "MONEY: one provider with its parent Company, rates, fixed amount and buying rate.", adminAs);
      add(`${UC}/:utilityCompanyId/users`, `users of provider ${pid}`, `${UC}/{UtilityCompany:${pid}}/users`, "The provider's portal users; none in the fixture, so the scope check and the empty answer are compared.", adminAs);
    }
    add(`${UC}/:utilityCompanyId`, "provider that does not exist", `${UC}/${NO_SUCH_BILL}`, "The not-found answer for an id no provider has.", adminAs);

    // ---- admin/bulk-utility-bills --------------------------------------------------------------
    const BB = "/api/v1/admin/bulk-utility-bills";
    add(`${BB}/context`, "bulk bill context", `${BB}/context`, "MONEY: the in-house providers with selling rate and margin, and the Company's buildings.", adminAs);
    add(BB, "bulk bills", BB, "MONEY: active bulk bills (default status filter), with overdue computed against the frozen clock and the owed/overdue/paidThisMonth summary.", adminAs);
    add(BB, "bulk bills status ALL", `${BB}?status=ALL`, "MONEY: every bulk bill including cancelled.", adminAs);
    add(BB, "bulk bills status PAID", `${BB}?status=PAID`, "An enum filter the database translates.", adminAs);
    add(BB, "bulk bills status OVERDUE", `${BB}?status=OVERDUE`, "The overdue filter, computed in JavaScript against the frozen clock.", adminAs);
    add(BB, "bulk bills from 2026-08 to 2026-09", `${BB}?fromMonth=2026-08&toMonth=2026-09`, "Month bounds in the Company's time zone, widened by a day.", adminAs);
    add(BB, "bulk bills search", `${BB}?search=EL-`, "The case-insensitive reference/notes search.", adminAs);
    const first = bulkBills[0];
    add(BB, "bulk bills of one provider", `${BB}?utilityCompanyId={UtilityCompany:${id(first.utilityCompanyId)}}`, "The utilityCompanyId filter, resolved per side.", adminAs);
    add(BB, "bulk bills of one building", `${BB}?buildingId={Building:${id(first.buildingId)}}`, "The buildingId filter, resolved per side.", adminAs);
    for (const b of bulkBills) {
      const bid = id(b._id);
      add(`${BB}/:billId`, `bulk bill ${bid}`, `${BB}/{BulkUtilityBill:${bid}}`, "MONEY: one bulk bill with its provider, building, supplier and every payment (amount, billBalanceAfter, account, method).", adminAs);
    }
    add(`${BB}/:billId`, "bulk bill that does not exist", `${BB}/${NO_SUCH_BILL}`, "The not-found answer.", adminAs);

    // ---- the utility portal: the refusal (declared reduction above) -----------------------------
    const utilityAs: Principal = { userMongoId: id(admin._id), role: "UTILITY_ADMIN" };
    const uwho = `utility (ADMIN user as UTILITY_ADMIN)`;
    const U = "/api/v1/utility";
    add(`${U}/dashboard`, "dashboard", `${U}/dashboard`, "resolveUtilityContext finds no provider account: the refusal both sides must agree on.", utilityAs, uwho);
    add(`${U}/property/buildings`, "property buildings", `${U}/property/buildings`, "The same refusal, through listPropertyBuildings.", utilityAs, uwho);
    add(`${U}/bills`, "bills", `${U}/bills`, "The same refusal, through listUtilityBills.", utilityAs, uwho);
    add(`${U}/bills`, "bills status UNPAID", `${U}/bills?status=UNPAID`, "The same refusal with the UNPAID filter.", utilityAs, uwho);
    const billIds = bills.length ? bills.map((b) => `{UtilityBill:${id(b._id)}}`) : [NO_SUCH_BILL];
    for (const bid of billIds) {
      add(`${U}/bills/:billId`, `bill ${bid}`, `${U}/bills/${bid}`, "The same refusal, through getUtilityBill.", utilityAs, uwho);
      add(`${U}/bills/:billId/send-context`, `send context ${bid}`, `${U}/bills/${bid}/send-context`, "The same refusal, through the send-context handler.", utilityAs, uwho);
      add(`${U}/bills/:billId/reminder-context`, `reminder context ${bid}`, `${U}/bills/${bid}/reminder-context`, "The same refusal, through the reminder-context handler.", utilityAs, uwho);
    }

    // ---- tenants: TenantPortal.Routes.ts's two utility-bill reads ------------------------------
    const tenantRowOf = (u: Record<string, unknown>) => tenants.find((t) => t.userId && id(t.userId) === id(u._id) && t.isDeleted !== true);
    const tenantLogins = users.filter((u) => u.role === "TENANT" && !u.isDeleted && tenantRowOf(u));
    if (!tenantLogins.length) throw new Error("m2-utility-billing: the fixture holds no TENANT user named by a Tenant row, so the tenant routes have no real principal");
    for (const u of tenantLogins) {
      const as: Principal = { userMongoId: id(u._id), role: "TENANT" };
      const twho = `tenant ${String(u.email)}`;
      add("/api/v1/tenant/utility-bills", "my utility bills", "/api/v1/tenant/utility-bills", "MONEY: THE TENANT SCOPE - the utility bills stamped with this Tenant, ordered by issueDate desc; empty in the fixture.", as, twho);
      for (const bid of billIds)
        add("/api/v1/tenant/utility-bills/:billId", `utility bill ${bid}`, `/api/v1/tenant/utility-bills/${bid}`, "One utility bill if it is his, 404 otherwise; no bill exists in the fixture, so the 404 is compared.", as, twho);
    }
    return out;
  },
};
