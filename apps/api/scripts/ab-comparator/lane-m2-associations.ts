/*
 * M2 worker `m2-associations` - 16 READ ROUTES OF admin/associations AND admin/assoc.
 *
 *   /api/v1/admin/associations                                         (list)
 *   /api/v1/admin/associations/:associationId                          (one)
 *   /api/v1/admin/associations/:associationId/arrears
 *   /api/v1/admin/associations/:associationId/building-attachments
 *   /api/v1/admin/associations/:associationId/levy-payments
 *   /api/v1/admin/associations/:associationId/levy-payments/:levyPaymentId/receipt
 *   /api/v1/admin/associations/:associationId/owners/:personId/statement
 *   /api/v1/admin/associations/:associationId/period-owners
 *   /api/v1/admin/associations/:associationId/reconciliations
 *   /api/v1/admin/associations/:associationId/reconciliations/unresolved
 *   /api/v1/admin/associations/:associationId/statement
 *   /api/v1/admin/associations/buildings/:buildingId/attachments
 *   /api/v1/admin/assoc/associations/:associationId/budgets
 *   /api/v1/admin/assoc/associations/:associationId/levies
 *   /api/v1/admin/assoc/associations/:associationId/levies/:levyId/notice
 *   /api/v1/admin/assoc/associations/:associationId/levy-exclusions
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS: every Association, every Building, every
 * LevyPayment, every Levy, and every Person levied by an association is asked about, one request
 * each - so a row the seed adds is a request the plan adds. Dates in query strings are FIXED where a
 * route takes one, so two runs ask the same question; where a route defaults to "now" the default is
 * ALSO asked, because the default is the screen's own request and both sides answer it within the
 * same second.
 *
 * THE PRINCIPAL is the fixture's Company ADMIN, read out of the MongoDB side's User rows and
 * resolved per side by run.ts. The module gate's layer 2 (userMayEnter) reads UserModuleAccess by
 * that user's id, so a harness default user id would be judged against no row at all.
 *
 * ONE NOT-FOUND REQUEST is in the plan on purpose: the single-association read asked with a
 * Building's id, which is a well-formed id on each side that names no Association. The refusal is an
 * answer both sides must agree on, and it is the only request here whose answer is an error.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { ASSOCIATIONS_MONEY_POINTERS, ASSOCIATIONS_RULES } from "./rules-m2-associations";

const id = (v: unknown) => String(v);
const A = "/api/v1/admin/associations";
const L = "/api/v1/admin/assoc/associations";

// The seed's periods (scripts/m2/seed-associations.mjs): books start 2026-08-01, levies Sep-Nov 2026.
const FROM = "2026-08-01";
const TO = "2026-11-30";

export const m2Associations: Lane = {
  name: "m2-associations",
  // scripts/m2/model-set-associations.txt, in its order, MINUS ONE: EntitlementChange. It is still LOADED
  // (the loader takes its collection from the client's DMMF) and is in the in-PostgreSQL checksum proof,
  // but no route of this lane reads it (its one reader, describeCompanyEntitlements, is the platform
  // screen) and no id in any answer names one. Naming its collection here would put the append-only
  // log's raw collection name outside the area register, which ADR-043's gate refuses
  // (src/architecture/entitlement-change-append-only.test.ts) - and this entry existed only for a count.
  fixtureModels: [
    "Company",
    "CompanySettings",
    "User",
    "Person",
    "Address",
    "Property",
    "Building",
    "UnitType",
    "Unit",
    "Ownership",
    "Entitlement",
    "UserModuleAccess",
    "BooksSettings",
    "Account",
    "PaymentMethod",
    "LedgerAccount",
    "JournalEntry",
    "JournalLine",
    "AccountTransaction",
    "DocumentNumberCounter",
    "Document",
    "PostingFailure",
    "SmsMessage",
    "OutboundMessage",
    "Association",
    "AssocUnit",
    "ParticipationQuota",
    "AssocBuildingAttachment",
    "AssocSharedPart",
    "AssocCommitteeMember",
    "AssocBudget",
    "AssocBudgetMonth",
    "AssocBudgetCancellation",
    "LevyRun",
    "Levy",
    "AssocLevyExclusion",
    "LevyPayment",
    "LevyAllocation",
    "LevyReopening",
    "AssocReconciliation",
    "AssocReconciliationResolution",
  ],
  // Phase 0's own tables carry a `@@map`, so their collection is not their model name.
  mongoCollections: {
    Person: "core_persons",
    Address: "core_addresses",
    Property: "core_properties",
    Entitlement: "platform_entitlements",
    UserModuleAccess: "platform_user_module_access",
    AssocBudgetCancellation: "assoc_budget_cancellations",
    AssocReconciliationResolution: "assoc_reconciliation_resolutions",
    Association: "assoc_associations",
    AssocUnit: "assoc_units",
    ParticipationQuota: "assoc_quotas",
    AssocBuildingAttachment: "assoc_building_attachments",
    AssocSharedPart: "assoc_shared_parts",
    AssocCommitteeMember: "assoc_committee_members",
    AssocBudget: "assoc_budgets",
    AssocBudgetMonth: "assoc_budget_months",
    LevyRun: "assoc_levy_runs",
    Levy: "assoc_levies",
    AssocLevyExclusion: "assoc_levy_exclusions",
    LevyPayment: "assoc_levy_payments",
    LevyAllocation: "assoc_levy_allocations",
    LevyReopening: "assoc_levy_reopenings",
    AssocReconciliation: "assoc_reconciliations",
  },
  rules: ASSOCIATIONS_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...ASSOCIATIONS_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const company = id(ctx.companies[0]._id);
    const admin = users.find((u) => u.role === "ADMIN" && !u.isDeleted && id(u.companyId) === company);
    if (!admin) throw new Error("the fixture holds no ADMIN of its company, so no request can be made as one");
    const as: Principal = { userMongoId: id(admin._id), role: "ADMIN" };
    const associations = await ctx.db.collection("assoc_associations").find({}).sort({ _id: 1 }).toArray();
    const levies = await ctx.db.collection("assoc_levies").find({}).sort({ _id: 1 }).toArray();
    const payments = await ctx.db.collection("assoc_levy_payments").find({}).sort({ _id: 1 }).toArray();
    const push = (route: string, name: string, template: string, reason: string) => out.push({ route, name, template, reason, as });

    // ---- the list, and the building-level attachment reads ----------------------------------
    push(A, "associations, as of now", A, `The list read: every Association of the Company with its Units and quotas in force today. The fixture holds ${associations.length}.`);
    push(A, "associations, as of 2026-09-15", `${A}?asOf=2026-09-15`, "The same list as of a fixed day inside the levied periods, so two runs ask the same question.");
    push(A, "associations, as of 2026-07-01 (before any existed)", `${A}?asOf=2026-07-01`, "As of a day before every attachment's effectiveFrom: the in-force filter must leave nothing in force.");
    for (const b of ctx.buildings) {
      push(`${A}/buildings/:buildingId/attachments`, `attachments of building ${String(b.name)}`, `${A}/buildings/{Building:${id(b._id)}}/attachments`,
        "The building's association periods (brief 16 item 4), for EVERY building: two are attached, two are not, and an empty answer is an answer.");
    }

    // ---- one association's reads ---------------------------------------------------------------
    for (const a of associations) {
      const aid = id(a._id);
      const name = String(a.name);
      const T = `{Association:${aid}}`;
      push(`${A}/:associationId`, `${name}, as of now`, `${A}/${T}`, "The single-association read: Units, quotas, money account, apportionment.");
      push(`${A}/:associationId`, `${name}, as of 2026-09-15`, `${A}/${T}?asOf=2026-09-15`, "As of a fixed day.");
      push(`${A}/:associationId/building-attachments`, `${name}: building attachments`, `${A}/${T}/building-attachments`, "The association's attachment periods, with shared parts and committee.");
      push(`${A}/:associationId/period-owners`, `${name}: owners Sep-Oct 2026`, `${A}/${T}/period-owners?periodStart=2026-09-01&periodEnd=2026-10-31`,
        "Who owned each Unit for how many days of the two-month period: the apportionment's input, computed from Ownership.");
      push(`${A}/:associationId/period-owners`, `${name}: owners Nov 2026`, `${A}/${T}/period-owners?periodStart=2026-11-01&periodEnd=2026-11-30`, "The same for the one-month period.");
      push(`${A}/:associationId/arrears`, `${name}: arrears as of now`, `${A}/${T}/arrears`, "MONEY: what each owner still owes, aged. Compared exactly.");
      push(`${A}/:associationId/arrears`, `${name}: arrears as of 2026-10-01`, `${A}/${T}/arrears?asOf=2026-10-01`, "MONEY: the same as of a fixed day, between the two levy periods.");
      push(`${A}/:associationId/levy-payments`, `${name}: levy payments`, `${A}/${T}/levy-payments`, "MONEY: every payment, cancelled ones included by default.");
      push(`${A}/:associationId/levy-payments`, `${name}: levy payments, cancelled left out`, `${A}/${T}/levy-payments?includeCancelled=false`, "The same with includeCancelled=false: the cancelled payment must drop out on both sides.");
      push(`${A}/:associationId/reconciliations`, `${name}: reconciliations`, `${A}/${T}/reconciliations`, "MONEY: the three-way reconciliation runs, levies against payments against the Book.");
      push(`${A}/:associationId/reconciliations/unresolved`, `${name}: unresolved reconciliations`, `${A}/${T}/reconciliations/unresolved`, "The runs that found a difference and have no resolution.");
      push(`${A}/:associationId/statement`, `${name}: statement ${FROM}..${TO}`, `${A}/${T}/statement?from=${FROM}&to=${TO}`, "MONEY: the association's own statement over every levied period, with each exclusion's shortfall.");
      push(`${A}/:associationId/statement`, `${name}: statement Sep 2026`, `${A}/${T}/statement?from=2026-09-01&to=2026-09-30`, "MONEY: the same over one month, so a period boundary is crossed inside the two-month levy.");
      push(`${L}/:associationId/budgets`, `${name}: budgets`, `${L}/${T}/budgets`, "MONEY: the budgets and their months.");
      push(`${L}/:associationId/levies`, `${name}: levies`, `${L}/${T}/levies`, "MONEY: every levy issued, with its amount, owner and unit.");
      push(`${L}/:associationId/levies`, `${name}: levies of 2026-09-01`, `${L}/${T}/levies?periodStart=2026-09-01`, "The same filtered to one period.");
      push(`${L}/:associationId/levy-exclusions`, `${name}: levy exclusions`, `${L}/${T}/levy-exclusions`, "The exclusions, with reason and who made them.");
      push(`${L}/:associationId/levy-exclusions`, `${name}: levy exclusions of 2026-09-01`, `${L}/${T}/levy-exclusions?periodStart=2026-09-01`, "The same filtered to one period.");

      const mine = levies.filter((l) => id(l.associationId) === aid);
      const people = [...new Set(mine.map((l) => id(l.personId)))].sort();
      for (const pid of people) {
        push(`${A}/:associationId/owners/:personId/statement`, `${name}: statement of owner ${pid}`, `${A}/${T}/owners/{Person:${pid}}/statement?from=${FROM}&to=${TO}`,
          "MONEY: the owner's own statement - levies, payments and the running balance - for EVERY Person the association levied.");
      }
      if (people.length) {
        push(`${L}/:associationId/levies`, `${name}: levies of owner ${people[0]}`, `${L}/${T}/levies?personId={Person:${people[0]}}`, "The levies filtered by owner: an id in the QUERY STRING, resolved per side.");
        push(`${A}/:associationId/levy-payments`, `${name}: levy payments of owner ${people[0]}`, `${A}/${T}/levy-payments?personId={Person:${people[0]}}`, "The payments filtered by owner, an id in the query string.");
      }
      for (const l of mine) {
        push(`${L}/:associationId/levies/:levyId/notice`, `${name}: notice of levy ${String(l.levyNumber ?? id(l._id))}`, `${L}/${T}/levies/{Levy:${id(l._id)}}/notice`,
          "MONEY: the printable levy notice, for EVERY levy issued.");
      }
      for (const p of payments.filter((x) => id(x.associationId) === aid)) {
        push(`${A}/:associationId/levy-payments/:levyPaymentId/receipt`, `${name}: receipt of payment ${id(p._id)} (${String(p.status)})`,
          `${A}/${T}/levy-payments/{LevyPayment:${id(p._id)}}/receipt`, "MONEY: the printable receipt, for EVERY payment, the cancelled one included.");
      }
    }

    // ---- the not-found answer --------------------------------------------------------------------
    const b0 = ctx.buildings[0];
    if (b0)
      push(`${A}/:associationId`, "an id that names no association (a Building's)", `${A}/{Building:${id(b0._id)}}`,
        "A well-formed id on each side that names no Association: the not-found refusal both sides must agree on.");
    return out;
  },
};
