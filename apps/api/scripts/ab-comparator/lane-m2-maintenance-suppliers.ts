/*
 * M2 lane `m2-maintenance-suppliers` (ticket 51) - THE 16 READ ROUTES OF maintenance-requests (admin,
 * manager, tenant, property-owner), supplier-accounts, suppliers (admin, manager), reservations and
 * the PM building attachments.
 *
 *   /api/v1/admin/maintenance-requests[/:maintenanceId[/costs]]     /api/v1/admin/supplier-accounts[/:supplierId]
 *   /api/v1/manager/maintenance-requests[/:maintenanceId[/costs]]   /api/v1/admin/suppliers
 *   /api/v1/tenant/maintenance-requests                             /api/v1/manager/suppliers
 *   /api/v1/property-owner/maintenance-requests[/:maintenanceId]    /api/v1/admin/reservations[/:reservationId]
 *                                                                   /api/v1/admin/pm/buildings/:buildingId/attachments
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS: the ADMIN login, every MANAGER login with the
 * Buildings his own StaffAssignments give him (the m2-core-manager rule), every TENANT login named by a
 * non-deleted Tenant row (the m2-leases rule), every PROPERTY_OWNER login, and per principal every
 * MaintenanceRequest, Supplier, Reservation and Building there is - plus an id no row has (the
 * not-found answer). No row is manufactured: the source holds 0 Reservations, so the reservation
 * reads are reached on an EMPTY PREMISE (the list answers [] and the detail answers not-found).
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { MAINTENANCE_SUPPLIERS_MONEY_POINTERS, MAINTENANCE_SUPPLIERS_RULES } from "./rules-m2-maintenance-suppliers";

const id = (v: unknown) => String(v);
const NO_SUCH_ID = "000000000000000000000000";

export const m2MaintenanceSuppliers: Lane = {
  name: "m2-maintenance-suppliers",
  // EXACTLY scripts/m2/model-set-maintenance-suppliers.txt, in its order: every model loaded is counted on both sides.
  fixtureModels: [
    "Company",
    "Supplier",
    "UtilityCompany",
    "User",
    "Person",
    "UnitType",
    "Building",
    "PmBuildingAttachment",
    "PmBuildingOwner",
    "Unit",
    "RentalUnit",
    "StaffAssignment",
    "Ownership",
    "Tenant",
    "Lease",
    "LeaseTenant",
    "RentSchedule",
    "Account",
    "PaymentMethod",
    "AccountTransaction",
    "LedgerAccount",
    "Invoice",
    "UtilityCharge",
    "FinancialPayment",
    "ExpenseCategory",
    "MaintenanceRequest",
    "Expense",
    "UnitOfMeasure",
    "InventoryCategory",
    "InventoryItem",
    "StockBatch",
    "InventoryUsage",
    "StockBatchDraw",
    "SupplierBill",
    "SupplierPayment",
    "BulkUtilityBill",
    "BulkUtilityBillPayment",
    "JournalEntry",
    "JournalLine",
    "Reservation",
    "ReservationEvent",
  ],
  mongoCollections: {
    Person: "core_persons",
    PmBuildingAttachment: "pm_building_attachments",
    PmBuildingOwner: "pm_building_owners",
    RentalUnit: "pm_rental_units",
    Reservation: "pm_reservations",
    ReservationEvent: "pm_reservation_events",
  },
  rules: MAINTENANCE_SUPPLIERS_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...MAINTENANCE_SUPPLIERS_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const requests = await ctx.db.collection("MaintenanceRequest").find({}).sort({ _id: 1 }).toArray();
    const suppliers = await ctx.db.collection("Supplier").find({}).sort({ _id: 1 }).toArray();
    const reservations = await ctx.db.collection("pm_reservations").find({}).sort({ _id: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const buildings = [...ctx.buildings].sort((a, b) => id(a._id).localeCompare(id(b._id)));
    const add = (route: string, by: string, name: string, template: string, reason: string, as: Principal) =>
      out.push({ route, name: `${by}: ${name}`, template, reason, as });

    // ---- admin ---------------------------------------------------------------------------------
    const admins = users.filter((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admins.length) throw new Error("m2-maintenance-suppliers: the fixture holds no ADMIN user, so the admin routes have no real principal");
    const admin = admins[0];
    const adminAs: Principal = { userMongoId: id(admin._id), role: "ADMIN" };
    const aBy = `admin ${String(admin.email)}`;
    const AM = "/api/v1/admin/maintenance-requests";
    add(AM, aBy, "maintenance requests, default paging", AM, "The Company's non-deleted requests by createdAt desc with building, unit, reporter and assignee.", adminAs);
    add(AM, aBy, "maintenance requests page 2 limit 2", `${AM}?page=2&limit=2`, "Paging, translated by the database.", adminAs);
    add(AM, aBy, "maintenance requests status OPEN", `${AM}?status=OPEN`, "The status filter.", adminAs);
    add(AM, aBy, "maintenance requests search 'a'", `${AM}?search=a`, "The case-insensitive contains search over title and description.", adminAs);
    for (const b of buildings)
      add(AM, aBy, `maintenance requests of building ${id(b._id)}`, `${AM}?buildingId={Building:${id(b._id)}}`, "The buildingId filter, resolved per side.", adminAs);
    add(AM, aBy, "maintenance requests of a building that does not exist", `${AM}?buildingId=${NO_SUCH_ID}`, "The building-not-found answer.", adminAs);
    for (const r of requests) {
      add(`${AM}/:maintenanceId`, aBy, `request ${id(r._id)}`, `${AM}/{MaintenanceRequest:${id(r._id)}}`, "One request with its includes.", adminAs);
      add(`${AM}/:maintenanceId/costs`, aBy, `costs of request ${id(r._id)}`, `${AM}/{MaintenanceRequest:${id(r._id)}}/costs`, "MONEY: supplies used (costed from their Stock Batch draws) and non-cancelled Expenses, with the summary (PR #16's ruled behaviour).", adminAs);
    }
    add(`${AM}/:maintenanceId`, aBy, "request that does not exist", `${AM}/${NO_SUCH_ID}`, "The not-found answer.", adminAs);
    add(`${AM}/:maintenanceId/costs`, aBy, "costs of a request that does not exist", `${AM}/${NO_SUCH_ID}/costs`, "The not-found answer.", adminAs);

    const SA = "/api/v1/admin/supplier-accounts";
    add(SA, aBy, "supplier accounts", SA, "MONEY: active Suppliers by name with billed/paid/overdue totals, and outstanding/uncollected from the books.", adminAs);
    add(SA, aBy, "supplier accounts includeInactive", `${SA}?includeInactive=true`, "MONEY: the same with inactive Suppliers.", adminAs);
    for (const s of suppliers)
      add(`${SA}/:supplierId`, aBy, `supplier ${String(s.name)}`, `${SA}/{Supplier:${id(s._id)}}`, "MONEY: one Supplier's profile - ledger, utilities, totals, bills, payments, purchases and statement.", adminAs);
    add(`${SA}/:supplierId`, aBy, "supplier that does not exist", `${SA}/${NO_SUCH_ID}`, "The not-found answer.", adminAs);

    const AS = "/api/v1/admin/suppliers";
    add(AS, aBy, "suppliers", AS, "Active Suppliers by name.", adminAs);
    add(AS, aBy, "suppliers includeInactive", `${AS}?includeInactive=true`, "With inactive Suppliers.", adminAs);
    add(AS, aBy, "suppliers search 'water'", `${AS}?search=water`, "The case-insensitive contains search over name and phone.", adminAs);
    /*
     * A NON-ASCII SEARCH, so this lane can SEE the ctype class (PR #61's review, item 4).
     * Every search request this lane issued was ASCII - `?search=a` and `?search=water` - and
     * `COLLATE "C"` folds ASCII case exactly as `en_US.utf8` does, so the lane could not tell the
     * two collations apart on an insensitive search and passed while the divergence was real.
     * `o" + "m` with a diaeresis matches ticket 64's planted "Omer"/"omer" Suppliers (diaeresis
     * forms) ONLY where the engine folds non-ASCII case: MongoDB does, `en_US.utf8` does, `C` does
     * not. On the UNPLANTED fixture it matches nothing on either arm, which is still a comparison
     * and still agrees - so this request is safe to run with or without the plant, and reddens the
     * moment a planted accented name is searched over a `C` column.
     */
    add(AS, aBy, "suppliers search non-ASCII 'öm'", `${AS}?search=${encodeURIComponent("öm")}`, "THE CTYPE CASE: a case-insensitive contains search whose needle is NOT ASCII. en_US.utf8 and MongoDB fold the diaeresis, COLLATE \"C\" does not, so this is the request that tells the two collations apart. Ticket 64's plant supplies the accented names it matches.", adminAs);

    const AR = "/api/v1/admin/reservations";
    add(AR, aBy, "reservations", AR, "The Company's Reservations newest first, with holdLive against the frozen clock. EMPTY PREMISE: 0 rows.", adminAs);
    add(AR, aBy, "reservations live=true", `${AR}?live=true`, "The live filter. EMPTY PREMISE.", adminAs);
    add(AR, aBy, "reservations state HELD", `${AR}?state=HELD`, "The state filter. EMPTY PREMISE.", adminAs);
    for (const r of reservations)
      add(`${AR}/:reservationId`, aBy, `reservation ${id(r._id)}`, `${AR}/{Reservation:${id(r._id)}}`, "One Reservation with its events.", adminAs);
    add(`${AR}/:reservationId`, aBy, "reservation that does not exist", `${AR}/${NO_SUCH_ID}`, "The not-found answer.", adminAs);

    const PM = "/api/v1/admin/pm/buildings/:buildingId/attachments";
    for (const b of buildings)
      add(PM, aBy, `pm periods of building ${id(b._id)}`, `/api/v1/admin/pm/buildings/{Building:${id(b._id)}}/attachments`, "Every PM period of the Building, with its units and owner on record.", adminAs);
    add(PM, aBy, "pm periods of a building that does not exist", `/api/v1/admin/pm/buildings/${NO_SUCH_ID}/attachments`, "The building-not-found answer.", adminAs);

    // ---- managers: Manager.Routes.ts, each with his own Buildings ------------------------------
    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    if (!managers.length) throw new Error("m2-maintenance-suppliers: the fixture holds no MANAGER user, so the manager routes have no real principal");
    const MM = "/api/v1/manager/maintenance-requests";
    for (const m of managers) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      const as: Principal = { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine };
      const by = `manager ${String(m.email)} (${mine.length} building(s))`;
      add(MM, by, "maintenance requests", MM, "His scoped requests (applyManagerBuildingId).", as);
      for (const b of buildings)
        add(MM, by, `maintenance requests of building ${id(b._id)}`, `${MM}?buildingId={Building:${id(b._id)}}`, "The buildingId filter under his scope: his building answers, another is refused.", as);
      for (const r of requests) {
        add(`${MM}/:maintenanceId`, by, `request ${id(r._id)}`, `${MM}/{MaintenanceRequest:${id(r._id)}}`, "One request: his building answers, another is refused (denyIfManagerBuildingDenied).", as);
        add(`${MM}/:maintenanceId/costs`, by, `costs of request ${id(r._id)}`, `${MM}/{MaintenanceRequest:${id(r._id)}}/costs`, "MONEY: the costs read under his scope.", as);
      }
      add(`${MM}/:maintenanceId`, by, "request that does not exist", `${MM}/${NO_SUCH_ID}`, "The not-found answer.", as);
      add("/api/v1/manager/suppliers", by, "suppliers", "/api/v1/manager/suppliers", "Active Suppliers by name, as a manager recording a Stock In sees them.", as);
    }

    // ---- tenants: TenantPortal.Routes.ts:36 ---------------------------------------------------
    const tenantRowOf = (u: Record<string, unknown>) => tenants.find((t) => t.userId && id(t.userId) === id(u._id) && t.isDeleted !== true);
    const tenantLogins = users.filter((u) => u.role === "TENANT" && !u.isDeleted && tenantRowOf(u));
    if (!tenantLogins.length) throw new Error("m2-maintenance-suppliers: the fixture holds no TENANT user named by a Tenant row, so the tenant route has no real principal");
    for (const u of tenantLogins)
      add("/api/v1/tenant/maintenance-requests", `tenant ${String(u.email)}`, "my maintenance requests", "/api/v1/tenant/maintenance-requests", "The requests he reported. PARTIAL PREMISE: every request in the source was reported by the ADMIN login, so this answers [] on both sides.", { userMongoId: id(u._id), role: "TENANT" });

    // ---- property owners: PropertyOwner.Routes.ts:32-33 ----------------------------------------
    const owners = users.filter((u) => u.role === "PROPERTY_OWNER" && !u.isDeleted);
    if (!owners.length) throw new Error("m2-maintenance-suppliers: the fixture holds no PROPERTY_OWNER user, so the owner routes have no real principal");
    const PO = "/api/v1/property-owner/maintenance-requests";
    for (const o of owners) {
      const as: Principal = { userMongoId: id(o._id), role: "PROPERTY_OWNER" };
      const by = `owner ${String(o.email)}`;
      add(PO, by, "maintenance requests", PO, "The requests on his units or reported by him (ownerMaintenanceAccessWhere).", as);
      for (const r of requests)
        add(`${PO}/:maintenanceId`, by, `request ${id(r._id)}`, `${PO}/{MaintenanceRequest:${id(r._id)}}`, "One request: on his unit it answers, otherwise refused.", as);
      add(`${PO}/:maintenanceId`, by, "request that does not exist", `${PO}/${NO_SUCH_ID}`, "The not-found answer.", as);
    }
    return out;
  },
};
