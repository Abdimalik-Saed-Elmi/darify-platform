/**
 * THE SAVES THAT READ "NOT ENDED YET" ON AN ASSOCIATION'S ROWS AND ON A TITLE CHAIN, ON A REAL POSTGRESQL: a levy run, a
 * change of an Association's Units and of its Property, a Building joining an Association and leaving it, and the close of
 * a sale. Each reads rows whose end date is empty, through utils/mongo-filters.ts.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { afterAll, expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { booked, changesOf, day, proveSaveRoutes, type Actor, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const C = hexId(0xc0e); // Hamar Homes
const D = hexId(0xd0e); // another Company, with the same Modules
const person = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa400 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C);
const D_ADMIN = person(3, "Farah", "ADMIN", D);
const TENANT_USER = person(4, "Amina", "TENANT", C);
const OWNER_USER = person(5, "Yusuf", "PROPERTY_OWNER", C); // of h1

const PROPERTY = hexId(0xb51);
/** The Hodan Owners hold HODAN's three Units; WARD is in no Association yet; SALE's one Unit is being sold. */
const BUILDING = { hodan: hexId(0xb52), ward: hexId(0xb53), sale: hexId(0xb54), lido: hexId(0xb55) };
const UNIT = { h1: hexId(0x1401), h2: hexId(0x1402), h3: hexId(0x1403), spare: hexId(0x1404), w1: hexId(0x1405), w2: hexId(0x1406), s1: hexId(0x1407), l1: hexId(0x1408), g1: hexId(0x1409), g2: hexId(0x140a) };
const PERSON = { yusuf: hexId(0x3401), abdi: hexId(0x3402), ilhan: hexId(0x3403) };
const ASSOC = { hodan: hexId(0x9701), ward: hexId(0x9702), lido: hexId(0x9703), gubta: hexId(0x9704) };
const PERIOD = { hodan: hexId(0x9711), lido: hexId(0x9712) };
const PART = { lift: hexId(0x9721), roof: hexId(0x9722) };
const BANK = hexId(0x8041);
const TITLE = { chain: hexId(0x9731), link: hexId(0x9732) };
const LISTING = hexId(0x9741);
const made = { budget: "", deal: "" };

/** The deployment releases the Modules by this variable, which the harness does not hold: set for this file only. */
const released = process.env.ENABLED_MODULES;
afterAll(() => {
  if (released === undefined) delete process.env.ENABLED_MODULES;
  else process.env.ENABLED_MODULES = released;
});

async function seed(app: SaveRouteApp) {
  process.env.ENABLED_MODULES = "assoc,sales";
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), ...at });
    for (const [n, capability] of ["assoc", "sales"].entries()) {
      await add("platform_entitlements", { id: hexId(0x6400 + n + (id === C ? 0 : 10)), company_id: id, capability, source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
    }
  }
  for (const u of [ADMIN, MANAGER, D_ADMIN, TENANT_USER, OWNER_USER]) await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, ...at });

  await add("core_properties", { id: PROPERTY, company_id: C, name: "Hodan land", ...at });
  for (const [key, name] of [["hodan", "Hodan Towers"], ["ward", "Wardhiigley House"], ["sale", "Sale House"], ["lido", "Lido House"]] as const) {
    await add("building", { id: BUILDING[key], company_id: C, name, ...at });
  }
  for (const [key, building, property_id] of [
    ["h1", "hodan", PROPERTY], ["h2", "hodan", PROPERTY], ["h3", "hodan", PROPERTY], ["spare", "hodan", PROPERTY], ["w1", "ward", null], ["w2", "ward", null], ["s1", "sale", null], ["l1", "lido", null], ["g1", "ward", null], ["g2", "ward", null],
  ] as const) {
    await add("unit", { id: UNIT[key], company_id: C, building_id: BUILDING[building], property_id, unit_number: key.toUpperCase(), floor_number: 1, size_sqm: 80, ...at });
  }
  for (const [key, name, phone] of [["yusuf", "Yusuf Ali", "+252615550301"], ["abdi", "Abdi Warsame", "+252615550302"], ["ilhan", "Ilhan Farah", "+252615550303"]] as const) {
    await add("core_persons", { id: PERSON[key], company_id: C, kind: "INDIVIDUAL", origin: "RECORDED", name, phone, ...at });
  }
  for (const [n, unit, who] of [[1, "h1", "yusuf"], [2, "h2", "abdi"], [3, "h3", "ilhan"], [4, "s1", "yusuf"], [5, "g1", "abdi"], [6, "g2", "ilhan"]] as const) {
    const owner = n === 1 ? OWNER_USER.id : hexId(0xa480 + n);
    if (n > 1) await add("user", { id: owner, company_id: C, email: `owner.${n}@example.test`, name: `Owner ${n}`, role: "PROPERTY_OWNER", is_active: true, ...at });
    await add("ownership", { id: hexId(0x3480 + n), company_id: C, unit_id: UNIT[unit], owner_id: owner, person_id: PERSON[who], owner_share: 10_000, start_date: day("2025-01-01"), is_active: true, ...at });
  }

  // The Hodan Owners at 50, 30 and 20 per cent since the spare Unit left them in June: each Unit that stayed has the share it had
  // before, ended, and the one it has now. The Gubta Owners lose g2 on 15 December, so in December's run both are still billed.
  for (const [key, name] of [["hodan", "Hodan Owners"], ["ward", "Wardhiigley Owners"], ["lido", "Lido Owners"], ["gubta", "Gubta Owners"]] as const) await add("assoc_associations", { id: ASSOC[key], company_id: C, name, ...at });
  const row = (association: keyof typeof ASSOC, unit: keyof typeof UNIT, from: string, to: string | null) => ({ company_id: C, association_id: ASSOC[association], unit_id: UNIT[unit], effective_from: day(from), effective_to: to ? day(to) : null, ...at });
  for (const [n, association, unit, to] of [
    [1, "hodan", "h1", null], [2, "hodan", "h2", null], [3, "hodan", "h3", null], [4, "hodan", "spare", "2026-06-01"], [5, "lido", "l1", null], [6, "gubta", "g1", null], [7, "gubta", "g2", "2026-12-15"],
  ] as const) await add("assoc_units", { id: hexId(0x9750 + n), ...row(association, unit, "2026-01-01", to), attached_by_id: ADMIN.id });
  for (const [n, association, unit, basis_points, version, from, to] of [
    [1, "hodan", "h1", 4000, 1, "2026-01-01", "2026-06-01"], [2, "hodan", "h2", 3000, 1, "2026-01-01", "2026-06-01"], [3, "hodan", "h3", 2000, 1, "2026-01-01", "2026-06-01"], [4, "hodan", "spare", 1000, 1, "2026-01-01", "2026-06-01"],
    [5, "hodan", "h1", 5000, 2, "2026-06-01", null], [6, "hodan", "h2", 3000, 2, "2026-06-01", null], [7, "hodan", "h3", 2000, 2, "2026-06-01", null], [8, "lido", "l1", 10_000, 1, "2026-01-01", null],
    [9, "gubta", "g1", 6000, 1, "2026-01-01", "2026-12-15"], [10, "gubta", "g2", 4000, 1, "2026-01-01", "2026-12-15"], [11, "gubta", "g1", 10_000, 2, "2026-12-15", null],
  ] as const) await add("assoc_quotas", { id: hexId(0x9760 + n), ...row(association, unit, from, to), basis_points, version, created_by_id: ADMIN.id });
  for (const key of ["hodan", "lido"] as const) {
    await add("assoc_building_attachments", { id: PERIOD[key], company_id: C, association_id: ASSOC[key], building_id: BUILDING[key], owner_person_id: PERSON.yusuf, owner_origin: "RECORDED", voting_rule: "BY_QUOTA", effective_from: day("2026-01-01"), open_slot: "OPEN", attached_by_id: ADMIN.id, ...at });
  }
  const ofLido = { company_id: C, association_id: ASSOC.lido, attachment_id: PERIOD.lido, effective_from: day("2026-01-01"), attached_by_id: ADMIN.id, ...at };
  await add("assoc_shared_parts", { id: PART.lift, ...ofLido, building_id: BUILDING.lido, kind: "LIFT", name: "The lift" });
  await add("assoc_shared_parts", { id: PART.roof, ...ofLido, building_id: BUILDING.lido, kind: "ROOF", name: "The roof", effective_to: day("2026-06-01") });
  await add("assoc_committee_members", { id: hexId(0x9723), ...ofLido, person_id: PERSON.abdi, office: "CHAIR" });
  await add("assoc_committee_members", { id: hexId(0x9724), ...ofLido, person_id: PERSON.yusuf, office: "TREASURER", effective_to: day("2026-06-01") });

  await add("account", { id: BANK, company_id: C, name: "Company bank", type: "BANK", balance: 0, ...at });
  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  await ensureChartOfAccounts(prisma, C);
  const { createAssocBudget } = await import("@/business/assoc/levy-run.service");
  made.budget = (await createAssocBudget({ companyId: C, associationId: ASSOC.hodan, periodStart: day("2026-12-01"), periodMonths: 1, totalMinor: 100_001, createdById: ADMIN.id })).id;
  await createAssocBudget({ companyId: C, associationId: ASSOC.gubta, periodStart: day("2026-12-01"), periodMonths: 1, totalMinor: 50_000, createdById: ADMIN.id });

  // A sale from Yusuf to Ilhan, one step before its close, with 500 of deposit held.
  const item = hexId(0x9742);
  await add("sales_inventory_items", { id: item, company_id: C, unit_id: UNIT.s1, effective_from: day("2026-10-01"), ...at });
  await add("sales_listings", { id: LISTING, company_id: C, sales_inventory_item_id: item, unit_id: UNIT.s1, asking_price_minor: 9_000_000, currency: "USD", state: "LISTED", state_changed_at: day("2026-10-01"), listed_at: day("2026-10-01"), ...at });
  await add("sales_title_chains", { id: TITLE.chain, company_id: C, unit_id: UNIT.s1, plot_number: "S-101", ...at });
  await add("sales_title_links", { id: TITLE.link, company_id: C, title_chain_id: TITLE.chain, sequence: 1, owner_person_id: PERSON.yusuf, acquired_on: day("2020-03-01"), acquired_by: "PURCHASE" });
  const deals = await import("@/business/sales/deal.service");
  const step = (occurredAt: string) => ({ companyId: C, byUserId: ADMIN.id, occurredAt });
  made.deal = (await deals.openOffer({ ...step("2026-11-02"), listingId: LISTING, buyerPersonId: PERSON.ilhan, sellerPersonId: PERSON.yusuf, offerPriceMinor: 8_800_000 })).id;
  await deals.reserve({ ...step("2026-11-05"), dealId: made.deal, depositMinor: 50_000, moneyAccountId: BANK });
  await deals.startClosing({ ...step("2026-11-20"), dealId: made.deal });
}

const FOREIGN_ADMIN = "another Company's admin";
const foreignSays = (status: number, error: string | RegExp) => ({ [FOREIGN_ADMIN]: [status, error] }) as Record<string, [number, string | RegExp]>;
const NOT_FOUND = foreignSays(404, "Association not found");
const from1December = expect.stringMatching(/^2026-12-01/);

/** These audit rows name the Company in their metadata, not in the column. */
const inMetadata = { company_id: null };

const cases: SaveRouteCase[] = [
  {
    route: "POST /assoc/associations/:associationId/levy-runs",
    mounts: ["admin"],
    params: { associationId: ASSOC.hodan },
    body: { periodStart: "2026-12-01" },
    status: 201,
    money: true,
    audit: [],
    writes: { assoc_levy_runs: "+1", assoc_budget_months: "~1", assoc_levies: "+3", document_number_counter: "+1", ledger_account: "+3", journal_entry: "+3", journal_line: "+6" },
    strangers: NOT_FOUND,
    async saved({ changes, app }) {
      expect(changes.assoc_levy_runs.added[0]).toMatchObject({ company_id: C, association_id: ASSOC.hodan, budget_id: made.budget, total_minor: 100_001, levy_count: 3, status: "ISSUED" });
      // The Association's first run opens its three Ledger Accounts.
      expect(changes.ledger_account.added.map((a) => a.name).sort()).toEqual(["Association Fund", "Levies Receivable", "Owner Credit"]);
      // 1000.01 at 50, 30 and 20 per cent; nothing on the Unit that left in June.
      const levies = changes.assoc_levies.added.map((l) => [l.unit_id, l.person_id, l.amount_minor]).sort();
      expect(levies).toEqual([[UNIT.h1, PERSON.yusuf, 50_001], [UNIT.h2, PERSON.abdi, 30_000], [UNIT.h3, PERSON.ilhan, 20_000]]);
      const lines = Object.values(await booked(app, changes)).map((l) => l.join(" | ")).sort();
      expect(lines).toEqual(["200", "300", "500.01"].map((n) => `Association Fund -${n} | Levies Receivable ${n}`));
      for (const e of changes.journal_entry.added) expect(e).toMatchObject({ company_id: C, book_ref: `assoc:${ASSOC.hodan}` });
    },
    refuses: [{ why: "a period with no budget", body: { periodStart: "2026-11-01" }, status: 404, error: "No budget for this association and period" }],
  },
  {
    route: "POST /associations/:associationId/membership",
    mounts: ["admin"],
    params: { associationId: ASSOC.hodan },
    body: { effectiveFrom: "2026-12-01", attach: [UNIT.spare], detach: [UNIT.h3], quotas: [{ unitId: UNIT.h1, basisPoints: 5000 }, { unitId: UNIT.h2, basisPoints: 3000 }, { unitId: UNIT.spare, basisPoints: 2000 }] },
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOCIATION", entity_id: ASSOC.hodan },
    // The rows ended in June keep their day: three shares end, not seven.
    writes: { assoc_units: "+1 ~1", assoc_quotas: "+3 ~3", core_unit_events: "+2" },
    strangers: NOT_FOUND,
    saved({ changes }) {
      expect(changes.audit_log.added[0].metadata).toMatchObject({ companyId: C });
      expect(changes.assoc_units.changed[0]).toMatchObject({ before: { unit_id: UNIT.h3, effective_to: null }, after: { effective_to: from1December, detached_by_id: ADMIN.id } });
      expect(changes.assoc_units.added[0]).toMatchObject({ unit_id: UNIT.spare, association_id: ASSOC.hodan, effective_to: null });
      expect(changes.assoc_quotas.changed.map((q) => q.after.unit_id).sort()).toEqual([UNIT.h1, UNIT.h2, UNIT.h3]);
      for (const { before, after } of changes.assoc_quotas.changed) expect([before.effective_to, after.effective_to]).toEqual([null, from1December]);
      expect(changes.assoc_quotas.added.map((q) => [q.unit_id, q.basis_points, q.version]).sort()).toEqual([[UNIT.h1, 5000, 3], [UNIT.h2, 3000, 3], [UNIT.spare, 2000, 3]]);
    },
    refuses: [{ why: "a schedule that leaves a Unit out", body: { effectiveFrom: "2026-12-01", quotas: [{ unitId: UNIT.h1, basisPoints: 10_000 }] }, status: 400, error: /^Participation Quotas refused: / }],
  },
  {
    route: "PATCH /associations/:associationId",
    mounts: ["admin"],
    params: { associationId: ASSOC.hodan },
    body: { propertyId: PROPERTY },
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOCIATION", entity_id: ASSOC.hodan },
    writes: { assoc_associations: "~1" },
    strangers: NOT_FOUND,
    saved({ changes }) {
      expect(changes.audit_log.added[0].metadata).toMatchObject({ companyId: C });
      expect(changes.assoc_associations.changed[0]).toMatchObject({ before: { property_id: null }, after: { id: ASSOC.hodan, property_id: PROPERTY } });
    },
    refuses: [{ why: "a Property its Units are not on", params: { associationId: ASSOC.lido }, status: 400, error: `Unit(s) not on the Association's Property: ${UNIT.l1}` }],
  },
  {
    route: "POST /associations/buildings/:buildingId/attachment",
    mounts: ["admin"],
    params: { buildingId: BUILDING.ward },
    body: { effectiveFrom: "2026-12-01", ownerPersonId: PERSON.ilhan, associationId: ASSOC.ward, votingRule: "BY_QUOTA", quotas: [{ unitId: UNIT.w1, basisPoints: 6000 }, { unitId: UNIT.w2, basisPoints: 4000 }] },
    status: 201,
    audit: { ...inMetadata, action: "CREATE", entity_type: "ASSOC_BUILDING_ATTACHMENT" },
    writes: { assoc_building_attachments: "+1", assoc_units: "+2", assoc_quotas: "+2", core_unit_events: "+2" },
    strangers: foreignSays(404, /Building not found/i),
    saved({ changes }) {
      expect(changes.audit_log.added[0].metadata).toMatchObject({ companyId: C });
      expect(changes.assoc_building_attachments.added[0]).toMatchObject({ company_id: C, building_id: BUILDING.ward, association_id: ASSOC.ward, owner_person_id: PERSON.ilhan, open_slot: "OPEN", effective_to: null });
      expect(changes.assoc_quotas.added.map((q) => [q.association_id, q.unit_id, q.basis_points, q.version]).sort()).toEqual([[ASSOC.ward, UNIT.w1, 6000, 1], [ASSOC.ward, UNIT.w2, 4000, 1]]);
    },
    refuses: [
      {
        why: "an Association that holds Units of another Building",
        body: { effectiveFrom: "2026-12-01", ownerPersonId: PERSON.ilhan, associationId: ASSOC.hodan, votingRule: "BY_QUOTA", quotas: [{ unitId: UNIT.w1, basisPoints: 10_000 }] },
        status: 409,
        error: /^This Association already holds Unit\(s\) (?=.*H1)(?=.*H2)(?=.*H3)H\d, H\d, H\d outside Wardhiigley House/,
      },
    ],
  },
  {
    route: "POST /associations/buildings/:buildingId/attachment/end",
    mounts: ["admin"],
    params: { buildingId: BUILDING.lido },
    body: { effectiveTo: "2026-12-01" },
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOC_BUILDING_ATTACHMENT", entity_id: PERIOD.lido },
    // The roof and the treasurer's term ended in June and are not touched.
    writes: { assoc_building_attachments: "~1", assoc_shared_parts: "~1", assoc_committee_members: "~1", assoc_units: "~1", assoc_quotas: "~1", core_unit_events: "+1" },
    strangers: foreignSays(404, /Building not found/i),
    saved({ changes }) {
      expect(changes.audit_log.added[0].metadata).toMatchObject({ companyId: C });
      const ended = { effective_to: from1December };
      expect(changes.assoc_building_attachments.changed[0].after).toMatchObject({ id: PERIOD.lido, open_slot: PERIOD.lido, ...ended });
      expect(changes.assoc_shared_parts.changed[0].after).toMatchObject({ id: PART.lift, ...ended });
      expect(changes.assoc_committee_members.changed[0].after).toMatchObject({ person_id: PERSON.abdi, ...ended });
      expect(changes.assoc_units.changed[0].after).toMatchObject({ unit_id: UNIT.l1, ...ended });
      expect(changes.assoc_quotas.changed[0].after).toMatchObject({ unit_id: UNIT.l1, ...ended });
    },
    refuses: [{ why: "a Building in no Association", params: { buildingId: BUILDING.ward }, status: 409, error: "This building is not in Association Management." }],
  },
  {
    route: "POST /sales/deals/:dealId/close",
    mounts: ["admin"],
    params: Object.defineProperty({}, "dealId", { enumerable: true, get: () => made.deal }) as Record<string, string>,
    body: { occurredAt: "2026-12-01" },
    status: 200,
    money: true,
    audit: [],
    writes: { sales_deals: "~1", sales_deal_events: "+1", sales_listings: "~1", sales_title_links: "+1 ~1", core_unit_events: "+2", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays(404, "Deal not found"),
    async saved({ changes, app }) {
      expect(changes.sales_deals.changed[0].after).toMatchObject({ id: made.deal, state: "CLOSED", deposit_outcome: "APPLIED_TO_PRICE" });
      // The seller's link ends on the day of the close, and the buyer's opens on it.
      expect(changes.sales_title_links.changed[0]).toMatchObject({ before: { id: TITLE.link, relinquished_on: null }, after: { owner_person_id: PERSON.yusuf, relinquished_on: from1December } });
      expect(changes.sales_title_links.added[0]).toMatchObject({ title_chain_id: TITLE.chain, sequence: 2, owner_person_id: PERSON.ilhan, acquired_on: from1December, acquired_by: "PURCHASE", relinquished_on: null });
      // 2050 Buyer Deposits Held, 2060 Owed to Sellers.
      expect(Object.values(await booked(app, changes))).toEqual([["2050 500", "2060 -500"]]);
    },
    refuses: [{ why: "a day before its last step", body: { occurredAt: "2026-11-01" }, status: 400, error: "A deal change cannot be dated before the deal's previous change" }],
  },
];

const also = [
  {
    title: "a Unit and its share that end after the period's first day are still billed for the period",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const answer = await app.request(ADMIN, "POST", `/admin/assoc/associations/${ASSOC.gubta}/levy-runs`, { periodStart: "2026-12-01" });
      expect(answer.status, answer.text).toBe(201);
      const changes = changesOf(before, await app.rows());
      // 500.00 at the shares of the first day, 60 and 40 per cent, not at the 100 per cent g1 has from the 15th.
      expect(changes.assoc_levies.added.map((l) => [l.unit_id, l.person_id, l.amount_minor]).sort()).toEqual([[UNIT.g1, PERSON.abdi, 30_000], [UNIT.g2, PERSON.ilhan, 20_000]]);
      expect(Object.values(await booked(app, changes)).map((l) => l.join(" | ")).sort()).toEqual(["200", "300"].map((n) => `Association Fund -${n} | Levies Receivable ${n}`));
    },
  },
];

proveSaveRoutes({
  name: "assoc_title",
  group: /^(POST \/api\/v1\/admin\/(assoc\/associations\/:associationId\/levy-runs|associations\/(:associationId\/membership|buildings\/:buildingId\/attachment(\/end)?)|sales\/deals\/:dealId\/close)|PATCH \/api\/v1\/admin\/associations\/:associationId)$/,
  mounts: {
    admin: {
      actor: ADMIN,
      strangers: [
        { who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Not found." },
        { who: "a manager", actor: MANAGER, status: 403, error: "Access denied. Insufficient permissions." },
        { who: "a tenant", actor: TENANT_USER, status: 403, error: "Access denied. Insufficient permissions." },
        { who: "an owner", actor: OWNER_USER, status: 403, error: "Access denied. Insufficient permissions." },
        { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." },
      ],
    },
  },
  seed,
  cases,
  also,
  named: {},
});
