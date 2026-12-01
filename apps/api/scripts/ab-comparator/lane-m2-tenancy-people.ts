/*
 * M2 lane `m2-tenancy-people` (ticket 46) - THE READ ROUTES OF admin/ AND manager/ tenants, users,
 * unit-types and facilities, and admin/persons. The shape is lane-m2-leases.ts's.
 *
 *   /api/v1/admin/tenants/:tenantId/documents          /api/v1/manager/tenants/:tenantId/documents
 *   /api/v1/admin/tenants/:tenantId/leases
 *   /api/v1/admin/users
 *   /api/v1/admin/users/:userId
 *   /api/v1/admin/unit-types                           /api/v1/manager/unit-types
 *   /api/v1/admin/unit-types/:unitTypeId               /api/v1/manager/unit-types/:unitTypeId
 *   /api/v1/admin/facilities                           /api/v1/manager/facilities
 *   /api/v1/admin/facilities/:facilityId               /api/v1/manager/facilities/:facilityId
 *   /api/v1/admin/persons
 *   /api/v1/admin/persons/:personId
 *
 * UNREACHED, and not mounted (lane-mounts.ts says why), nine of the ticket's 24:
 *   - GET /tenants, GET /tenants/:tenantId, GET /unit-assignments, admin and manager (six): their
 *     handlers answer the Occupancy question with the status literal `LeaseStatus.ACTIVE`, where the
 *     glossary's Occupancy is ACTIVE + RENEWED. Reading the predicate changes what they answer for a
 *     RENEWED lease; that is ticket 41/43's reviewed product change, not this lane's.
 *   - manager GET /users, /users/:userId, /tenants/:tenantId/leases (three): the OLD SYSTEM answers
 *     500 on MongoDB (Prisma's `OR` of `some` + `none` on one relation) and PostgreSQL answers.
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

      // ---- tenants: the nested reads (the list and the single read are unreached; so is the
      // manager's /leases, which MongoDB itself answers 500) ---------------------------------------
      for (const t of tenants) {
        const tid = id(t._id);
        if (scope === "admin") add("/tenants/:tenantId/leases", `leases of tenant ${tid}`, `/tenants/{Tenant:${tid}}/leases`, "The tenant's leases through LeaseTenant, with unit and building, for every Tenant the fixture holds.");
        add("/tenants/:tenantId/documents", `documents of tenant ${tid}`, `/tenants/{Tenant:${tid}}/documents`, "The tenant's Document rows and identity-file index; the manager form refuses a tenant outside his buildings.");
      }

      // ---- users: the Company's logins (a User is a login, never the identity of a human). Admin
      // only: the manager forms are unreached (MongoDB answers 500 on managerVisibleUsersWhere) ----
      if (scope === "admin") add("/users", "users", "/users", "The Company's User list through companyUsersWhere (roles, and NOT_UTILITY_COMPANY_USER - the isSet arm translated through utils/mongo-filters.ts): the row set itself is the answer.");
      for (const u of scope === "admin" ? users : []) {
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
