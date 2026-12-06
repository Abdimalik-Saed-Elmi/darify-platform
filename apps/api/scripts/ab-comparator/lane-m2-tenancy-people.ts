/*
 * M2 lane `m2-tenancy-people` (ticket 46) - THE READ ROUTES OF admin/ AND manager/ tenants, users,
 * unit-types and facilities, and admin/persons. The shape is lane-m2-leases.ts's.
 *
 *   /api/v1/admin/tenants                              /api/v1/manager/tenants                    (#25a)
 *   /api/v1/admin/tenants/:tenantId                    /api/v1/manager/tenants/:tenantId          (#25a)
 *   /api/v1/admin/tenants/:tenantId/documents          /api/v1/manager/tenants/:tenantId/documents
 *   /api/v1/admin/tenants/:tenantId/leases             /api/v1/manager/tenants/:tenantId/leases   (#25a)
 *   /api/v1/admin/unit-assignments                     /api/v1/manager/unit-assignments
 *   /api/v1/admin/users                                /api/v1/manager/users                      (#25a)
 *   /api/v1/admin/users/:userId                        /api/v1/manager/users/:userId              (#25a)
 *   /api/v1/admin/unit-types                           /api/v1/manager/unit-types
 *   /api/v1/admin/unit-types/:unitTypeId               /api/v1/manager/unit-types/:unitTypeId
 *   /api/v1/admin/facilities                           /api/v1/manager/facilities
 *   /api/v1/admin/facilities/:facilityId               /api/v1/manager/facilities/:facilityId
 *   /api/v1/admin/persons                              /api/v1/admin/persons/:personId
 *
 * STATUS-LITERAL SITES, COMPARED AS-IS (ticket 43): admin /tenants, /tenants/:tenantId and admin +
 * manager /unit-assignments read `LeaseStatus.ACTIVE` where Occupancy is ACTIVE + RENEWED. The literal
 * is today's behaviour and Phase 1 ports faithfully. The fixture holds no RENEWED lease, so a pass
 * here says nothing about the predicate.
 *
 * COMPARED UNDER THE OWNER'S RULING #25(a) (ticket 61), five of the ticket's 24, marked (#25a) above:
 * manager /users, /users/:userId, /tenants, /tenants/:tenantId, /tenants/:tenantId/leases. The OLD
 * SYSTEM answers 500 on MongoDB (Prisma's `OR` of `some` + `none` on one relation) and PostgreSQL
 * answers. Ticket 46 parked them; the owner ruled PostgreSQL keeps working and the 500-vs-200 is a
 * declared, reviewed difference (scripts/m2/expected-differences-tenancy-people.json). They are asked
 * exactly as the admin forms are, through every manager, so the probe's per-principal prediction
 * (mongo-500-evidence/probe-application-filters.txt) is checkable request by request.
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS: every Tenant, User, Person, UnitType the fixture
 * holds is asked about through EVERY principal - so a tenant outside a manager's buildings is asked too,
 * and the REFUSAL is an answer both sides must agree on.
 *
 * PRINCIPALS, all real rows of the fixture, in MongoDB ids (run.ts resolves them):
 *   - the Company ADMIN;
 *   - every MANAGER with an active StaffAssignment, carrying the Buildings those assignments give him.
 *
 * DECLARED REDUCTION, measured not manufactured: the source holds 0 Facility rows, so the facility
 * list compares the empty answer and `/:facilityId` is asked with ANOTHER MODEL'S row id (the
 * Company's, resolved per side): each side is asked for an id that exists in its own database and is
 * not a Facility, and both must answer the same not-found.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { TENANCY_PEOPLE_MONEY_POINTERS, TENANCY_PEOPLE_RULES } from "./rules-m2-tenancy-people";

const id = (v: unknown) => String(v);

export const m2TenancyPeople: Lane = {
  name: "m2-tenancy-people",
  // EXACTLY scripts/m2/model-set-tenancy-people.txt, in its order: every model loaded is counted on both sides.
  fixtureModels: [
    "Company",
    "User",
    "Address",
    "Person",
    "Building",
    "UnitType",
    "Facility",
    "Unit",
    "StaffAssignment",
    "Ownership",
    "ManagementMandate",
    "UnitFeeSettings",
    "RentalProfile",
    "RentalUnit",
    "PmBuildingAttachment",
    "Tenant",
    "Lease",
    "LeaseTenant",
    "RentSchedule",
    "Account",
    "PaymentMethod",
    "Invoice",
    "FinancialPayment",
    "OwnerLedgerTransaction",
    "Document",
  ],
  mongoCollections: {
    Address: "core_addresses",
    Person: "core_persons",
    ManagementMandate: "pm_management_mandates",
    RentalProfile: "pm_rental_profiles",
    RentalUnit: "pm_rental_units",
    PmBuildingAttachment: "pm_building_attachments",
  },
  rules: TENANCY_PEOPLE_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...TENANCY_PEOPLE_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const persons = await ctx.db.collection("core_persons").find({}).sort({ _id: 1 }).toArray();
    const unitTypes = await ctx.db.collection("UnitType").find({}).sort({ _id: 1 }).toArray();
    const facilities = await ctx.db.collection("Facility").find({}).sort({ _id: 1 }).toArray();
    if (!tenants.length) throw new Error("m2-tenancy-people: the fixture holds no Tenant, so every :tenantId route would be unreached");
    if (!persons.length) throw new Error("m2-tenancy-people: the fixture holds no Person, so /persons/:personId would be unreached");
    if (!unitTypes.length) throw new Error("m2-tenancy-people: the fixture holds no UnitType, so /unit-types/:unitTypeId would be unreached");
    const company = ctx.companies[0];
    if (!company) throw new Error("m2-tenancy-people: the fixture holds no Company");

    const staff: Array<{ scope: "admin" | "manager"; who: string; as: Principal }> = [];
    const admin = users.find((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admin) throw new Error("m2-tenancy-people: the fixture holds no ADMIN user, so the admin routes have no real principal");
    staff.push({ scope: "admin", who: `admin ${String(admin.email)}`, as: { userMongoId: id(admin._id), role: "ADMIN" } });
    for (const m of users.filter((u) => u.role === "MANAGER" && !u.isDeleted)) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      if (!mine.length) continue;
      staff.push({
        scope: "manager",
        who: `manager ${String(m.email)} (${mine.length} building(s))`,
        as: { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine },
      });
    }

    for (const { scope, who, as } of staff) {
      const prefix = `/api/v1/${scope}`;
      const add = (route: string, name: string, template: string, reason: string) =>
        out.push({ route: `${prefix}${route}`, name: `${who}: ${name}`, template: `${prefix}${template}`, reason, as });

      // ---- tenants: the nested reads. The manager forms of /:tenantId and /:tenantId/leases are
      // ruling #25(a)'s: MongoDB answers 500 (denyIfManagerTenantDenied), PostgreSQL answers --------
      for (const t of tenants) {
        const tid = id(t._id);
        add("/tenants/:tenantId/leases", `leases of tenant ${tid}`, `/tenants/{Tenant:${tid}}/leases`, "The tenant's leases through LeaseTenant, with unit and building, for every Tenant the fixture holds.");
        add("/tenants/:tenantId/documents", `documents of tenant ${tid}`, `/tenants/{Tenant:${tid}}/documents`, "The tenant's Document rows and identity-file index. SECURITY #26 (owner's ruling, 6 Dec 2026): listTenantDocuments now calls denyIfManagerTenantDenied, so the manager form REFUSES a tenant outside his buildings (403 on PostgreSQL; MongoDB 500s on the check itself, issue #25) - a recorded behaviour change, declared in expected-differences-tenancy-people.json.");
        add("/tenants/:tenantId", `tenant ${tid}`, `/tenants/{Tenant:${tid}}`, "STATUS-LITERAL SITE (ticket 43): the single-tenant read, whose contract rent sums the leases whose status is the literal ACTIVE (TenantController.ts:435). Every Tenant the fixture holds.");
      }

      // ---- tenant list (STATUS-LITERAL SITE, ticket 43: leaseStatus filters on ACTIVE). The manager
      // form is ruling #25(a)'s: managerTenantVisibleWhere (TenantController.ts:145) 500s on MongoDB ---
      {
        add("/tenants", "tenants", "/tenants", "The tenant list, default paging, with each tenant's outstanding breakdown.");
        add("/tenants", "tenants page 2 limit 10", "/tenants?page=2&limit=10", "Database skip/take on top of the order.");
        add("/tenants", "tenants leaseStatus active", "/tenants?leaseStatus=active", "STATUS-LITERAL SITE: `some` LeaseTenant whose lease status is the literal ACTIVE (TenantController.ts:70).");
        add("/tenants", "tenants leaseStatus ended", "/tenants?leaseStatus=ended", "STATUS-LITERAL SITE: NOT the ACTIVE condition AND any lease.");
        add("/tenants", "tenants leaseStatus no_lease", "/tenants?leaseStatus=no_lease", "No live LeaseTenant at all.");
        add("/tenants", "tenants search", "/tenants?search=a", "The free-text search the database translates.");
        add("/tenants", "tenants of one building", `/tenants?buildingId={Building:${id(ctx.buildings[0]._id)}}`, "The buildingId filter through LeaseTenant -> Lease -> Unit, with the id resolved per side.");
      }

      // ---- unit assignments (STATUS-LITERAL SITE, ticket 43: derived occupancy reads ACTIVE) ------
      add("/unit-assignments", "unit assignments", "/unit-assignments", "Units with their Ownership and owner, occupancy derived from the lease whose status is the literal ACTIVE (UnitAssignmentController.ts:270, :433); the manager form narrows by his buildings and managerUnitIdsOutsidePm.");
      add("/unit-assignments", "unit assignments assigned only", "/unit-assignments?assignedOnly=true", "Only units with an active ownership.");
      add("/unit-assignments", "unit assignments unassigned only", "/unit-assignments?unassignedOnly=true", "Only units with no active ownership.");
      add("/unit-assignments", "unit assignments RENTAL", "/unit-assignments?occupancyType=RENTAL", "STATUS-LITERAL SITE: the derived-occupancy filter.");
      add("/unit-assignments", "unit assignments VACANT", "/unit-assignments?occupancyType=VACANT", "STATUS-LITERAL SITE: the derived-occupancy filter, the other side.");
      add("/unit-assignments", "unit assignments page 2 limit 5", "/unit-assignments?page=2&limit=5", "Paging on top of the order and scope.");

      // ---- users: the Company's logins (a User is a login, never the identity of a human). The
      // manager forms are ruling #25(a)'s: managerVisibleUsersWhere 500s on MongoDB for the list and
      // for most ids (the probe: 10 of 14 Users, per manager) --------------------------------------
      add("/users", "users", "/users", "The Company's User list through companyUsersWhere (roles, and NOT_UTILITY_COMPANY_USER - the isSet arm translated through utils/mongo-filters.ts): the row set itself is the answer.");
      for (const u of users) {
        const uid = id(u._id);
        add("/users/:userId", `user ${String(u.email)}`, `/users/{User:${uid}}`, "Every User the fixture holds, the GLOBAL_ADMIN among them: a role companyUsersWhere excludes answers the refusal, and both sides must agree on which.");
      }

      // ---- unit types ----------------------------------------------------------------------------
      add("/unit-types", "unit types", "/unit-types", "The Company's UnitType catalogue, default paging.");
      add("/unit-types", "unit types active only", "/unit-types?isActive=true", "The isActive filter the database translates.");
      add("/unit-types", "unit types page 2 limit 2", "/unit-types?page=2&limit=2", "Database skip/take on top of the order.");
      add("/unit-types", "unit types search", "/unit-types?search=bed", "A case-insensitive `contains` on name: a filter the database translates.");
      for (const ut of unitTypes) {
        add("/unit-types/:unitTypeId", `unit type ${String(ut.name)}`, `/unit-types/{UnitType:${id(ut._id)}}`, "Every UnitType the fixture holds, one request each.");
      }

      // ---- facilities (0 rows in the source: declared reduction) ---------------------------------
      add("/facilities", "facilities", "/facilities", "The Company's Facility list. The source holds 0 Facility rows, so this compares the empty answer.");
      add("/facilities", "facilities search", "/facilities?search=gym", "The search filter over the same empty set.");
      for (const f of facilities) {
        add("/facilities/:facilityId", `facility ${String(f.name)}`, `/facilities/{Facility:${id(f._id)}}`, "Every Facility the fixture holds, one request each.");
      }
      add("/facilities/:facilityId", "facility by a non-facility id", `/facilities/{Company:${id(company._id)}}`, "DECLARED REDUCTION: no Facility row exists, so each side is asked for its own Company's id - a real row that is not a Facility - and both must answer the same not-found.");

      // ---- persons: admin only (admin/index.ts mounts /persons; Manager.Routes.ts does not) -------
      if (scope === "admin") {
        add("/persons", "persons", "/persons", "The Company's Person directory (a Person is recorded once per Company), with hasLogin from the User link.");
        add("/persons", "persons of kind INDIVIDUAL", "/persons?kind=INDIVIDUAL", "The kind filter the database translates.");
        add("/persons", "persons limit 2", "/persons?limit=2", "The limit on top of the directory's order: the order is the answer.");
        add("/persons", "persons search", "/persons?q=a", "The free-text search across the Person's names and contact fields.");
        add("/persons", "persons, invalid kind", "/persons?kind=NOT_A_KIND", "The validation refusal (400), which both sides must answer the same.");
        for (const p of persons) {
          add("/persons/:personId", `person ${id(p._id)}`, `/persons/{Person:${id(p._id)}}`, "Every Person the fixture holds, one request each.");
        }
      }
    }
    return out;
  },
};
