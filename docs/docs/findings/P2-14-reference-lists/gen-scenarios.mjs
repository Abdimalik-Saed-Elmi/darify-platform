// Generates the #189 write-comparator scenario files (twenty: the reference lists' writes on the admin and manager
// mounts - units of measure POST/PATCH, suppliers POST/PATCH, inventory categories POST/PUT/DELETE and shop
// (POS product) categories POST/PUT/DELETE). Run from apps/api:  node ../../docs/docs/findings/P2-14-reference-lists/gen-scenarios.mjs
//
// The fixture (sukaan_b23_test, one Company "Hamar Homes"): ten Units of Measure (piece, box, pack, kg, gram, litre,
// metre, bag, roll, set - all active), five Suppliers (BECO, Mogadishu Water Agency, Banadir Waste Services, Bakaara
// Hardware Store, Xamar Wholesale Foods), three inventory categories (Electrical, Plumbing, Cleaning - one supply in
// each) and two shop categories (Drinks - one product; Groceries - three products). No row is soft-deleted.
//
// What no scenario sends (each is compared in src/gateway/reference-lists-handover.test.ts instead):
//   - a category name or description that is not a string: `name.trim()` / `description?.trim()` throws, and both
//     arms answer 500 - a 5xx fails the comparator whatever the other arm says;
//   - a soft-deleted category's name again: MongoDB's unique index covers deleted rows (400), PostgreSQL's partial
//     index does not (201) - plan 03 section 4, a finding, never a preserved scenario.
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const CO = { model: "Company", where: { name: "Hamar Homes" } };
const NK = ["companyId", "name"];
const EMAIL = { admin: "ahmed@gmail.com", manager: "hassan.manager@hamarhomes.test" };
const UOM = (name) => ({ model: "UnitOfMeasure", where: { companyId: CO, name } });
const SUP = (name) => ({ model: "Supplier", where: { companyId: CO, name } });
const ICAT = (name) => ({ model: "InventoryCategory", where: { companyId: CO, name } });
const SCAT = (name) => ({ model: "SaleProductCategory", where: { companyId: CO, name } });
/** 3005 characters with no repeat a compressor can use: a PostgreSQL btree entry holds about 2704 bytes (#117). */
const incompressible = (n) => {
  let s = "";
  let x = 2463534242;
  while (s.length < n) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    s += "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[x % 62];
  }
  return s;
};
const LONG = incompressible(3005);
const exactly = (n, c = "x") => c.repeat(n);

/** The guard chain's refusals, the same request each time (the shape of P2-13's). */
function guards(mount, req) {
  const me = mount === "manager" ? "manager" : "admin";
  const s = (name, covers, extra, more = {}) => ({ name, covers, ...more, requests: [{ ...req(), actor: me, ...extra }] });
  const roles =
    mount === "manager"
      ? [["admin", "ADMIN"], ["global", "GLOBAL_ADMIN"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]]
      : [["global", "GLOBAL_ADMIN"], ["manager", "MANAGER"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]];
  return [
    s("refuse-no-token", ["guard:authenticate:NO_TOKEN"], { actor: null, expect: { status: 401, code: "NO_TOKEN" } }),
    s("refuse-invalid-token", ["guard:authenticate:INVALID_TOKEN"], { token: "bad-signature", expect: { status: 401, code: "INVALID_TOKEN" } }),
    s("refuse-expired-token", ["guard:authenticate:TOKEN_EXPIRED"], { token: "expired", expect: { status: 401, code: "TOKEN_EXPIRED" } }),
    {
      name: "refuse-revoked-token",
      covers: ["guard:authenticate:TOKEN_REVOKED"],
      why: "POST /auth/logout blacklists the bearer token (in memory: the arms run without Redis); the same token is then refused",
      requests: [{ actor: me, method: "POST", path: "/api/v1/auth/logout", expect: { status: 200, code: "LOGOUT_SUCCESS" } }, { ...req(), actor: me, expect: { status: 401, code: "TOKEN_REVOKED" } }],
    },
    s("refuse-user-deleted", ["guard:authenticate:USER_NOT_FOUND"], { expect: { status: 401, code: "USER_NOT_FOUND" } }, { setup: [{ model: "User", where: { email: EMAIL[me] }, set: { isDeleted: true } }] }),
    s("refuse-user-inactive", ["guard:authenticate:USER_INACTIVE"], { expect: { status: 403, code: "USER_INACTIVE" } }, { setup: [{ model: "User", where: { email: EMAIL[me] }, set: { isActive: false } }] }),
    s("refuse-authenticate-fails", ["guard:authenticate:AUTH_ERROR"], { expect: { status: 500, code: "AUTH_ERROR" } }, {
      why: "the user lookup throws (a declared fault at User.findUnique, both arms): authenticate's catch-all answers 500 AUTH_ERROR, and nothing is written",
      fault: "User.findUnique",
    }),
    s("refuse-company-disabled", ["guard:writable-company:COMPANY_DISABLED"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" } }, { setup: [{ model: "Company", where: { name: "Hamar Homes" }, set: { isActive: false } }] }),
    s("refuse-company-deleted", ["guard:writable-company:COMPANY_NOT_FOUND"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "COMPANY_NOT_FOUND" } }, { setup: [{ model: "Company", where: { name: "Hamar Homes" }, set: { isDeleted: true } }] }),
    s("refuse-membership-expired", ["guard:writable-company:MEMBERSHIP_EXPIRED"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "MEMBERSHIP_EXPIRED" } }, {
      why: "the harness clock is frozen at 2026-12-01T12:00:00Z on both arms (freeze-clock.cjs); an endDate in 2020 is expired against it",
      setup: [{ model: "CompanyMembership", where: { status: "ACTIVE" }, set: { endDate: "2020-01-01T00:00:00.000Z" } }],
    }),
    ...roles.map(([actor, role]) => s(`refuse-role-${role.toLowerCase().replace(/_/g, "-")}`, [`guard:role:${role}`], { actor, expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } })),
    s("refuse-role-utility-admin", ["guard:role:UTILITY_ADMIN"], { actor: "utility", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }, {
      why: "the fixture holds no UTILITY_ADMIN; one owner's role is set to it for this scenario on both arms and restored after",
      setup: [{ model: "User", where: { email: "mohamed.owner@hamarhomes.test" }, set: { role: "UTILITY_ADMIN" } }],
    }),
    ...(mount === "manager"
      ? [
          s("refuse-manager-no-building", [], { actor: "managerB", expect: { status: 403, code: "MANAGER_NO_BUILDING" } }, {
            why: "requireManagerScope: sahra's one StaffAssignment (Bakara Plaza) is made inactive on both arms, so the guard answers 403 MANAGER_NO_BUILDING (pins guard:manager-scope:MANAGER_NO_BUILDING, bindings.ts)",
            setup: [{ model: "StaffAssignment", where: { createdAt: "2026-11-18T07:52:25.837Z" }, set: { isActive: false } }],
          }),
          s("refuse-manager-building-not-found", [], { actor: "managerB", expect: { status: 404, code: "BUILDING_NOT_FOUND" } }, {
            why: "requireManagerScope: sahra's one assigned Building is soft-deleted on both arms, so the guard finds none and answers 404 BUILDING_NOT_FOUND (pins guard:manager-scope:BUILDING_NOT_FOUND, bindings.ts)",
            setup: [{ model: "Building", where: { name: "Bakara Plaza" }, set: { isDeleted: true } }],
          }),
        ]
      : []),
  ];
}

const files = [];
const write = (name, route, naturalKeys, scenarios) => {
  const n = scenarios.reduce((k, s) => k + s.requests.length, 0);
  if (n > 90) throw new Error(`${name}: ${n} requests per arm`);
  files.push([name, { lane: "p2-core-writes", route, actors, naturalKeys, scenarios }]);
};
const one = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });

const UOM_KEYS = { UnitOfMeasure: NK, SaleProduct: NK, InventoryItem: NK };
const SUP_KEYS = { Supplier: NK };
const ICAT_KEYS = { InventoryCategory: NK };
const SCAT_KEYS = { SaleProductCategory: NK };

for (const mount of ["admin", "manager"]) {
  const me = mount === "manager" ? "manager" : "admin";
  const A = `/api/v1/${mount}`;

  // ======================================================================== units of measure
  {
    const route = `POST ${A}/units-of-measure`;
    const r = (body, expect) => ({ actor: me, method: "POST", path: `${A}/units-of-measure`, body, expect });
    const sc =
      mount === "admin"
        ? [
            one("create-a-unit", ["handler:2xx"], r({ name: "crate" }, { status: 201 })),
            one("create-spacing-collapsed", ["handler:2xx"], r({ name: "  tin    can " }, { status: 201 }), { why: "normalizeUnitName trims and collapses inner spacing before the name is stored" }),
            one("create-forty-characters", ["handler:2xx"], r({ name: exactly(40, "u") }, { status: 201 }), { why: "the longest name normalizeUnitName accepts (MAX_NAME_LENGTH 40)" }),
            one("create-html-significant-characters", ["handler:2xx"], r({ name: "m&m" }, { status: 201 }), { why: "sanitizeAll rewrites & before the handler stores it (m&amp;m)" }),
            one("refuse-name-differs-only-by-case", [], r({ name: "BOX" }, { status: 400 }), { why: "unitNameKey compares lower-cased names in the handler, so BOX is box on both arms - never the database's case rules (pins handler:duplicate-name-400, bindings.ts)" }),
            one("create-inner-spacing-kept", ["handler:2xx"], r({ name: " Pi ece " }, { status: 201 }), { why: "inner spacing is collapsed, not removed: 'Pi ece' is a new unit beside 'piece' on both arms" }),
            one("refuse-name-missing", [], r({}, { status: 400 }), { why: "pins handler:name-invalid-400 (bindings.ts)" }),
            one("refuse-name-not-a-string", [], r({ name: 5 }, { status: 400 }), { why: "normalizeUnitName reads a non-string as empty: 400, not 500" }),
            one("refuse-name-blank", [], r({ name: "    " }, { status: 400 })),
            one("refuse-name-forty-one", [], r({ name: exactly(41, "u") }, { status: 400 })),
            one("refuse-body-not-an-object", [], r(["x"], { status: 400 })),
            ...guards(mount, () => r({ name: "P2 Refused" }, undefined)),
          ]
        : [
            one("refuse-route-admits-admins-only", ["guard:role:MANAGER"], r({ name: "crate" }, { status: 403, code: "INSUFFICIENT_PERMISSIONS" }), {
              why: "the route's own authorize(UserRole.ADMIN) (UnitsOfMeasure.Routes.ts) after the manager mount's checkRole([MANAGER]): a manager is refused 403 current MANAGER and nothing is read",
            }),
            ...guards(mount, () => r({ name: "P2 Refused" }, undefined)),
          ];
    write(`scenarios-${mount}-units-of-measure-post.json`, route, UOM_KEYS, sc);
  }
  {
    const route = `PATCH ${A}/units-of-measure/:unitId`;
    const p = (name, body, expect, ref = UOM(name)) => ({ actor: me, method: "PATCH", path: `${A}/units-of-measure/:unitId`, params: { unitId: ref }, body, expect });
    const sc =
      mount === "admin"
        ? [
            one("deactivate-a-unit", ["handler:2xx"], p("bag", { isActive: false }, { status: 200 })),
            one("deactivate-with-the-string-false", ["handler:2xx"], p("roll", { isActive: "false" }, { status: 200 })),
            one("an-unparsed-value-deactivates", ["handler:2xx"], p("metre", { isActive: "yes" }, { status: 200 }), { why: "parseBool reads anything but true, 'true' and '1' as false" }),
            // Was deactivate-then-activate (two PATCHes of one row): the first answer's updatedAt is an instant no row
            // holds after the second, so R4 cannot mask it and the dry run failed on the clock alone (dry-capped/
            // admin-uom-patch at 12d13cc3). A setup edit cannot name the unit (run.ts matches a setup `where` by literal
            // value, and companyId is an ObjectId on MongoDB: dry-capped-uom-patch-fixed, CANNOT ANSWER), so the string
            // '1' is sent to an active unit once: parseBool still reads it as true, and the row is written.
            one("activate-with-the-string-one", ["handler:2xx"], p("set", { isActive: "1" }, { status: 200 }), {
              why: "parseBool reads '1' as true; the unit is active already, so the row is written with isActive true (updatedAt moves on both arms)",
            }),
            one("activate-an-active-unit", ["handler:2xx"], p("litre", { isActive: true }, { status: 200 }), { why: "the row is written although nothing changes (updatedAt moves on both arms)" }),
            one("refuse-isActive-missing", [], p("gram", { name: "grams" }, { status: 400 }), { why: "pins handler:is-active-required-400 (bindings.ts); a name is never written by this route" }),
            one("refuse-not-a-unit", [], p(null, { isActive: false }, { status: 400 }, SUP("BECO")), {
              why: "the :unitId is a real id of ANOTHER model (the Supplier BECO) on each arm: no Unit of Measure of the Company has it, so 400 'Unit of Measure not found' (pins handler:not-found-400, bindings.ts)",
            }),
            one("refuse-body-not-an-object", [], p("kg", ["x"], { status: 400 })),
            ...guards(mount, () => p("pack", { isActive: false }, undefined)),
          ]
        : [
            one("refuse-route-admits-admins-only", ["guard:role:MANAGER"], p("bag", { isActive: false }, { status: 403, code: "INSUFFICIENT_PERMISSIONS" }), {
              why: "the route's own authorize(UserRole.ADMIN) after the manager mount's guards: a manager is refused 403 current MANAGER before the handler",
            }),
            ...guards(mount, () => p("pack", { isActive: false }, undefined)),
          ];
    write(`scenarios-${mount}-units-of-measure-patch.json`, route, { UnitOfMeasure: NK }, sc);
  }

  // ======================================================================== suppliers
  const supPost = (body, expect) => ({ actor: me, method: "POST", path: `${A}/suppliers`, body, expect });
  {
    const route = `POST ${A}/suppliers`;
    const sc = [
      one("create-a-supplier", ["handler:2xx"], supPost({ name: "Hormuud Supplies", phone: " +252 61 5000000 ", email: "Sales@Hormuud.SO", address: "  KM4   Road ", notes: "  bulk orders  " }, { status: 201 }), {
        why: "planSupplier collapses spacing in name, phone and address, lower-cases the email and trims the notes",
      }),
      one("create-name-only", ["handler:2xx"], supPost({ name: "  Daallo    Traders " }, { status: 201 })),
      one("create-a-number-name-is-text", ["handler:2xx"], supPost({ name: 777 }, { status: 201 }), { why: "planSupplier stringifies the name: 777 is stored as '777' on both arms" }),
      one("create-a-hundred-and-twenty", ["handler:2xx"], supPost({ name: exactly(120, "s") }, { status: 201 }), { why: "the longest name planSupplier accepts (MAX_NAME 120)" }),
      one("create-blank-optionals-are-null", ["handler:2xx"], supPost({ name: "Jubba Hardware", phone: "  ", email: "", address: null, notes: "   " }, { status: 201 })),
      one("refuse-name-differs-only-by-case", [], supPost({ name: "beco" }, { status: 400 }), { why: "supplierNameKey compares lower-cased names in the service: 400, never the database's case rules (pins handler:duplicate-name-400, bindings.ts)" }),
      one("refuse-name-differs-only-by-spacing", [], supPost({ name: "Mogadishu   Water  agency" }, { status: 400 })),
      one("refuse-name-missing", [], supPost({ phone: "+252" }, { status: 400 }), { why: "pins handler:rule-400 (bindings.ts)" }),
      one("refuse-name-blank", [], supPost({ name: "   " }, { status: 400 })),
      one("refuse-name-a-hundred-and-twenty-one", [], supPost({ name: exactly(121, "s") }, { status: 400 })),
      one("refuse-email-not-an-address", [], supPost({ name: "Bad Mail Co", email: "not-an-email" }, { status: 400 })),
      one("refuse-body-not-an-object", [], supPost(["x"], { status: 400 })),
      ...guards(mount, () => supPost({ name: "P2 Refused" }, undefined)),
    ];
    write(`scenarios-${mount}-suppliers-post.json`, route, SUP_KEYS, sc);
  }
  {
    const route = `PATCH ${A}/suppliers/:supplierId`;
    const p = (name, body, expect, ref = SUP(name)) => ({ actor: me, method: "PATCH", path: `${A}/suppliers/:supplierId`, params: { supplierId: ref }, body, expect });
    const made = (name, extra = {}) => supPost({ name, ...extra }, { status: 201 });
    const sc = [
      one("rename-a-fixture-supplier", ["handler:2xx"], p("BECO", { name: "BECO Power" }, { status: 200 })),
      one("change-phone-and-clear-notes", ["handler:2xx"], p("Banadir Waste Services", { phone: " +252 61 1111111 ", notes: null }, { status: 200 })),
      one("deactivate", ["handler:2xx"], p("Bakaara Hardware Store", { isActive: false }, { status: 200 })),
      one("change-own-name-case", ["handler:2xx"], p("Xamar Wholesale Foods", { name: "XAMAR wholesale foods" }, { status: 200 }), {
        why: "the same key (supplierNameKey) as its own name: the name-free check is skipped and the new case is stored",
      }),
      { name: "an-unparsed-isActive-deactivates", covers: ["handler:2xx"], why: "isActive 'yes' is neither true nor 'true': it deactivates", requests: [made("P2 Patch A"), p("P2 Patch A", { isActive: "yes" }, { status: 200 })] },
      { name: "empty-body-rewrites-the-row", covers: ["handler:2xx"], why: "every field falls back to the stored one; the row is still written", requests: [made("P2 Patch B", { phone: "1" }), p("P2 Patch B", {}, { status: 200 })] },
      { name: "set-email-and-address", covers: ["handler:2xx"], requests: [made("P2 Patch C"), p("P2 Patch C", { email: " Ops@Example.COM ", address: " Hodan  district " }, { status: 200 })] },
      { name: "refuse-rename-to-another-by-case", covers: [], why: "another Supplier's name in another case (pins handler:duplicate-name-400, bindings.ts)", requests: [made("P2 Patch D"), p("P2 Patch D", { name: "mogadishu water agency" }, { status: 400 })] },
      { name: "refuse-name-blank", covers: [], requests: [made("P2 Patch E"), p("P2 Patch E", { name: "   " }, { status: 400 })] },
      { name: "refuse-email-not-an-address", covers: [], requests: [made("P2 Patch F"), p("P2 Patch F", { email: "nope" }, { status: 400 })] },
      { name: "refuse-name-too-long", covers: [], requests: [made("P2 Patch G"), p("P2 Patch G", { name: exactly(121, "s") }, { status: 400 })] },
      one("refuse-not-a-supplier", [], p(null, { name: "P2 Nowhere" }, { status: 400 }, UOM("kg")), {
        why: "the :supplierId is a real id of ANOTHER model (the Unit of Measure kg) on each arm: no Supplier of the Company has it, so 400 'Supplier not found' (pins handler:not-found-400, bindings.ts)",
      }),
      ...guards(mount, () => p("Mogadishu Water Agency", { notes: "P2 Refused" }, undefined)),
    ];
    write(`scenarios-${mount}-suppliers-patch.json`, route, SUP_KEYS, sc);
  }

  // ======================================================================== categories (inventory and shop: one shape)
  for (const kind of ["inventory", "shop"]) {
    const base = kind === "inventory" ? `${A}/inventory/categories` : `${A}/pos/products/categories`;
    const slug = kind === "inventory" ? "inventory-categories" : "shop-categories";
    const REF = kind === "inventory" ? ICAT : SCAT;
    const KEYS = kind === "inventory" ? ICAT_KEYS : SCAT_KEYS;
    const [ONE_ITEM, MANY_ITEMS] = kind === "inventory" ? ["Electrical", "Plumbing"] : ["Drinks", "Groceries"];
    const post = (body, expect) => ({ actor: me, method: "POST", path: base, body, expect });
    const made = (name, extra = {}) => post({ name, ...extra }, { status: 201 });
    {
      const route = `POST ${base}`;
      const sc = [
        one("create-a-category", ["handler:2xx"], post({ name: "Painting", description: "  walls and doors  " }, { status: 201 })),
        one("create-name-differs-only-by-case", ["handler:2xx"], post({ name: ONE_ITEM.toLowerCase() }, { status: 201 }), {
          why: `the (name, companyId) unique index compares bytes on both arms (MongoDB's default collation; PostgreSQL's COLLATE "C" name, whose folded companion name_folded is not indexed): '${ONE_ITEM.toLowerCase()}' beside '${ONE_ITEM}' is a new category`,
        }),
        one("create-trimmed-blank-description-null", ["handler:2xx"], post({ name: "  Tools  ", description: "   " }, { status: 201 })),
        one("create-two-hundred-characters", ["handler:2xx"], post({ name: exactly(200, "c") }, { status: 201 }), { why: "#117: the longest name accepted" }),
        one("create-html-significant-characters", ["handler:2xx"], post({ name: "Pipes & Fittings" }, { status: 201 }), { why: "sanitizeAll rewrites & before the handler stores it" }),
        one("refuse-duplicate-name", [], post({ name: MANY_ITEMS }, { status: 400 }), { why: "P2002 on the (name, companyId) unique index on both arms: 400 (pins handler:duplicate-name-400, bindings.ts)" }),
        one("refuse-duplicate-after-trim", [], post({ name: `  ${MANY_ITEMS} ` }, { status: 400 })),
        one("refuse-name-missing", [], post({ description: "no name" }, { status: 400 }), { why: "pins handler:name-required-400 (bindings.ts)" }),
        one("refuse-name-blank", [], post({ name: "   " }, { status: 400 })),
        one("refuse-name-over-two-hundred", [], post({ name: exactly(201, "c") }, { status: 400 }), { why: "#117 (owner ruling, 6 Dec 2026): a name is at most 200 characters on both systems (pins handler:name-too-long-400, bindings.ts)" }),
        one("refuse-name-longer-than-a-btree-entry", [], post({ name: LONG }, { status: 400 }), {
          why: "3005 incompressible characters: without the #117 cap MongoDB stores it (201) and PostgreSQL's (name, company_id) unique btree refuses the row (500). With the cap both arms answer 400 before a write",
        }),
        one("refuse-body-not-an-object", [], post(["x"], { status: 400 })),
        ...guards(mount, () => post({ name: "P2 Refused" }, undefined)),
      ];
      write(`scenarios-${mount}-${slug}-post.json`, route, KEYS, sc);
    }
    {
      const route = `PUT ${base}/:categoryId`;
      const put = (name, body, expect, ref = REF(name)) => ({ actor: me, method: "PUT", path: `${base}/:categoryId`, params: { categoryId: ref }, body, expect });
      const sc = [
        one("rename-a-fixture-category", ["handler:2xx"], put(ONE_ITEM, { name: `${ONE_ITEM} works`, description: "renamed" }, { status: 200 })),
        one("deactivate-a-fixture-category", ["handler:2xx"], put(MANY_ITEMS, { isActive: "false" }, { status: 200 })),
        { name: "rename-differs-only-by-case", covers: ["handler:2xx"], why: "another category's name in another case is a new name on both arms (byte comparison)", requests: [made("P2 Put A"), put("P2 Put A", { name: MANY_ITEMS.toUpperCase() }, { status: 200 })] },
        { name: "a-number-name-is-text", covers: ["handler:2xx"], why: "the update handler stringifies the name (String(name).trim())", requests: [made("P2 Put B"), put("P2 Put B", { name: 42 }, { status: 200 })] },
        { name: "clear-description", covers: ["handler:2xx"], requests: [made("P2 Put C", { description: "old" }), put("P2 Put C", { description: "  " }, { status: 200 })] },
        { name: "empty-body-rewrites-nothing-but-the-row", covers: ["handler:2xx"], why: "no field defined: Prisma updates with empty data on both arms", requests: [made("P2 Put D"), put("P2 Put D", {}, { status: 200 })] },
        { name: "an-unparsed-isActive-deactivates", covers: ["handler:2xx"], why: "parseBool reads 'yes' as false", requests: [made("P2 Put E"), put("P2 Put E", { isActive: "yes" }, { status: 200 })] },
        { name: "rename-to-two-hundred", covers: ["handler:2xx"], requests: [made("P2 Put F"), put("P2 Put F", { name: exactly(200, "p") }, { status: 200 })] },
        { name: "refuse-rename-to-a-taken-name", covers: [], why: "P2002 on both arms: 400 (pins handler:duplicate-name-400, bindings.ts)", requests: [made("P2 Put G"), put("P2 Put G", { name: MANY_ITEMS }, { status: 400 })] },
        { name: "refuse-name-blank", covers: [], why: "pins handler:name-empty-400 (bindings.ts)", requests: [made("P2 Put H"), put("P2 Put H", { name: "   " }, { status: 400 })] },
        { name: "refuse-name-over-two-hundred", covers: [], why: "#117 cap (pins handler:name-too-long-400, bindings.ts)", requests: [made("P2 Put I"), put("P2 Put I", { name: exactly(201, "p") }, { status: 400 })] },
        { name: "refuse-name-longer-than-a-btree-entry", covers: [], why: "without the #117 cap: 200 on MongoDB, 500 on PostgreSQL; with it, 400 on both", requests: [made("P2 Put J"), put("P2 Put J", { name: LONG }, { status: 400 })] },
        one("refuse-soft-deleted-category", [], put(MANY_ITEMS, { name: "P2 Refused" }, { status: 404 }), {
          why: "soft-deleted by a setup edit on both arms: the lookup finds no live category (pins handler:not-found-404, bindings.ts)",
          setup: [{ model: kind === "inventory" ? "InventoryCategory" : "SaleProductCategory", where: { name: MANY_ITEMS }, set: { isDeleted: true } }],
        }),
        one("refuse-not-a-category", [], put(null, { name: "P2 Refused" }, { status: 404 }, UOM("box")), { why: "the :categoryId is a real id of ANOTHER model (the Unit of Measure box) on each arm" }),
        ...guards(mount, () => put(MANY_ITEMS, { description: "P2 Refused" }, undefined)),
      ];
      write(`scenarios-${mount}-${slug}-put.json`, route, KEYS, sc);
    }
    {
      const route = `DELETE ${base}/:categoryId`;
      const del = (name, expect, ref = REF(name)) => ({ actor: me, method: "DELETE", path: `${base}/:categoryId`, params: { categoryId: ref }, expect });
      const ITEM_MODEL = kind === "inventory" ? "InventoryItem" : "SaleProduct";
      const ONLY_ITEM = kind === "inventory" ? "LED bulb 12W" : "Drinking water 1.5 L";
      const sc = [
        { name: "delete-an-empty-category", covers: ["handler:2xx"], requests: [made("P2 Delete A"), del("P2 Delete A", { status: 200 })] },
        one("delete-a-category-whose-items-are-deleted", ["handler:2xx"], del(ONE_ITEM, { status: 200 }), {
          why: `its one ${ITEM_MODEL} ('${ONLY_ITEM}') is soft-deleted by a setup edit on both arms: the count of live items is 0, so the category is marked deleted (isDeleted, isActive false); the item is restored after`,
          setup: [{ model: ITEM_MODEL, where: { name: ONLY_ITEM }, set: { isDeleted: true } }],
        }),
        one("refuse-a-category-with-items", [], del(MANY_ITEMS, { status: 400 }), { why: `live ${ITEM_MODEL} rows point at it (pins handler:has-items-400, bindings.ts)` }),
        { name: "refuse-deleted-twice", covers: [], why: "the second DELETE finds no live category: 404", requests: [made("P2 Delete B"), del("P2 Delete B", { status: 200 }), del("P2 Delete B", { status: 404 })] },
        one("refuse-not-a-category", [], del(null, { status: 404 }, UOM("box")), { why: "a real id of ANOTHER model (pins handler:not-found-404, bindings.ts)" }),
        ...guards(mount, () => del(MANY_ITEMS, undefined)),
      ];
      write(`scenarios-${mount}-${slug}-delete.json`, route, KEYS, sc);
    }
  }
}

for (const [name, body] of files) {
  fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
  process.stdout.write(`${name}: ${body.scenarios.length} scenarios, ${body.scenarios.reduce((k, s) => k + s.requests.length, 0)} requests per arm\n`);
}
