/**
 * THE SAVE ROUTES AND THE READS OF ASSOCIATION MANAGEMENT, ON A REAL POSTGRESQL: the Associations, their Units and
 * Participation Quotas, the Building's tick, the budgets and levy runs, the levy payments, the arrears, the statements and
 * the three-way reconciliation.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. After the cases, `also` proves what takes more
 * than one request: the same payment twice at once, a levy run asked twice, a run against a cancellation of its budget.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { afterAll, expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { booked, changesOf, day, figures, proveSaveRoutes, said, type Actor, type Answer, type Changes, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const C = hexId(0xc0d); // Hamar Homes
const D = hexId(0xd0d); // another Company, with Association Management
const S = hexId(0xe0d); // a Company whose Association Management is suspended
const person = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa300 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const LOCKED_ADMIN = person(2, "Nur", "ADMIN", C); // his access to the Module is taken away
const MANAGER = person(3, "Hassan", "MANAGER", C); // of HODAN
const TENANT_USER = person(4, "Amina", "TENANT", C);
const D_ADMIN = person(5, "Farah", "ADMIN", D);
const S_ADMIN = person(6, "Jama", "ADMIN", S);
const OWNER_USER = person(7, "Yusuf", "PROPERTY_OWNER", C); // holds h1 with Sahra

/** HODAN is the Hodan Owners', LIDO the Lido Owners'; WARD is in no Association; the Bakara Owners hold BAKARA's Units with no Building period. */
const BUILDING = { hodan: hexId(0xb31), bakara: hexId(0xb32), lido: hexId(0xb33), ward: hexId(0xb34), empty: hexId(0xb35), foreign: hexId(0xb36), suspended: hexId(0xb37) };
const PROPERTY = { ward: hexId(0xb41), foreign: hexId(0xb42) };
const UNIT = {
  h1: hexId(0x1301), h2: hexId(0x1302), h3: hexId(0x1303),
  b1: hexId(0x1304), b2: hexId(0x1305), b3: hexId(0x1306),
  l1: hexId(0x1307), l2: hexId(0x1308),
  w1: hexId(0x1309), w2: hexId(0x130a), w3: hexId(0x130b),
  foreign: hexId(0x130c),
};
/** Core Persons. `yusuf` and `sahra` own h1, 60 and 40; `gedi` has no phone; `chair` owns nothing. */
const PERSON = { yusuf: hexId(0x3301), sahra: hexId(0x3302), abdi: hexId(0x3303), gedi: hexId(0x3304), ilhan: hexId(0x3305), chair: hexId(0x3306), self: hexId(0x3307), foreign: hexId(0x3308) };
const ASSOC = { hodan: hexId(0x9601), bakara: hexId(0x9602), lido: hexId(0x9603), gone: hexId(0x9604), foreign: hexId(0x9605) };
const PERIOD = { hodan: hexId(0x9611), lido: hexId(0x9612), foreign: hexId(0x9613) };
/** `spare` has moved no money; `company` holds the Company's. */
const CASH = { hodan: hexId(0x8021), spare: hexId(0x8022), company: hexId(0x8023), foreign: hexId(0x8024) };
const METHOD = { own: hexId(0x8031), foreign: hexId(0x8032) };
/** Reconciliations. The Bakara Owners': September's mismatch is resolved by the run after it, October's is not. */
const RECON = { september: hexId(0x9621), after: hexId(0x9622), october: hexId(0x9623), later: hexId(0x9624), foreign: hexId(0x9625), foreignMatched: hexId(0x9626) };
/** Shared parts and committee terms: the Lido Owners' (the roof has ended), and another Company's. */
const PART = { lift: hexId(0x9631), roof: hexId(0x9632), foreign: hexId(0x9634) };
const TERM = { chair: hexId(0x9633), foreign: hexId(0x9635) };
const BYLAWS = { own: hexId(0x8411), foreign: hexId(0x8412) };
const NO_SUCH = hexId(0xffff);

const made = {
  octBudget: "", decBudget: "", quarterBudget: "", bakaraCancelled: "", bakaraDec: "", foreignBudget: "",
  yusufOct: "", yusufNov: "", abdiOct: "", foreignLevy: "",
  paid: "", part: "", cancelled: "", gateway: "", foreignPayment: "",
};
const madeIds = (params: Record<string, string>, of: Record<string, keyof typeof made>) =>
  Object.defineProperties({ ...params }, Object.fromEntries(Object.entries(of).map(([param, key]) => [param, { enumerable: true, get: () => made[key] }]))) as Record<string, string>;

/** The deployment releases the Module by this variable, which the harness does not hold: set for this file only. */
const released = process.env.ENABLED_MODULES;
afterAll(() => {
  if (released === undefined) delete process.env.ENABLED_MODULES;
  else process.env.ENABLED_MODULES = released;
});

async function seed(app: SaveRouteApp) {
  process.env.ENABLED_MODULES = "assoc";
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"], [S, "Jazeera Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "assoc", source: "plan", status: id === S ? "suspended" : "active", starts_on: day("2026-01-01"), ...at });
  }
  await add("company_sms_settings", { id: C, company_id: C, username: "hamar", api_password_encrypted: encryptSmsSecret("stand-in"), sender_id: "HAMAR", ...at });
  for (const u of [ADMIN, LOCKED_ADMIN, MANAGER, TENANT_USER, D_ADMIN, S_ADMIN, OWNER_USER]) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, ...at });
  }
  await add("platform_user_module_access", { id: hexId(0x6331), company_id: C, user_id: LOCKED_ADMIN.id, capability: "assoc", granted: false, changed_by_user_id: ADMIN.id, ...at });

  for (const [id, company_id, name] of [[PROPERTY.ward, C, "Wardhiigley House"], [PROPERTY.foreign, D, "Jaziira House"]]) await add("core_properties", { id, company_id, name, ...at });
  for (const [id, company_id, name, property_id] of [
    [BUILDING.hodan, C, "Hodan Towers", null], [BUILDING.bakara, C, "Bakara Plaza", null], [BUILDING.lido, C, "Lido House", null], [BUILDING.ward, C, "Wardhiigley House", PROPERTY.ward],
    [BUILDING.empty, C, "Empty House", null], [BUILDING.foreign, D, "Jaziira House", PROPERTY.foreign], [BUILDING.suspended, S, "Shangaani House", null],
  ] as const) await add("building", { id, company_id, name, property_id, ...at });
  await add("staff_assignment", { id: hexId(0x6332), company_id: C, user_id: MANAGER.id, building_id: BUILDING.hodan, role: "MANAGER", is_active: true, ...at });
  for (const [key, building_id, unit_number, size_sqm] of [
    ["h1", BUILDING.hodan, "H1", 120], ["h2", BUILDING.hodan, "H2", 80], ["h3", BUILDING.hodan, "H3", 60],
    ["b1", BUILDING.bakara, "B1", 100], ["b2", BUILDING.bakara, "B2", 90], ["b3", BUILDING.bakara, "B3", null],
    ["l1", BUILDING.lido, "L1", 50], ["l2", BUILDING.lido, "L2", 50],
    ["w1", BUILDING.ward, "W1", 70], ["w2", BUILDING.ward, "W2", 35], ["w3", BUILDING.ward, "W3", 35],
    ["foreign", BUILDING.foreign, "J1", 75],
  ] as const) {
    const company_id = key === "foreign" ? D : C;
    const property_id = building_id === BUILDING.ward ? PROPERTY.ward : key === "foreign" ? PROPERTY.foreign : null;
    await add("unit", { id: UNIT[key], company_id, building_id, property_id, unit_number, floor_number: 1, size_sqm, ...at });
  }

  for (const [key, name, phone, extra] of [
    ["yusuf", "Yusuf Ali", "+252615550201", {}], ["sahra", "Sahra Omar", "+252615550202", {}], ["abdi", "Abdi Warsame", "+252615550203", {}], ["gedi", "Gedi Nur", null, {}], ["ilhan", "Ilhan Farah", "+252615550205", {}],
    ["chair", "Khadra Jama", "+252615550206", {}], ["self", "Hamar Homes", null, { kind: "ORGANISATION", is_company_self: true }], ["foreign", "Liban Aden", "+252615550208", {}],
  ] as const) {
    await add("core_persons", { id: PERSON[key], company_id: key === "foreign" ? D : C, kind: "INDIVIDUAL", origin: "RECORDED", name, phone, email: phone ? `${key}@example.test` : null, ...extra, ...at });
  }
  // Each Owner's login: an Ownership still names one beside the Person.
  const own = async (n: number, unit: string, who: keyof typeof PERSON, share: number, login?: string, ended?: string) => {
    const company_id = who === "foreign" ? D : C;
    const user = login ?? hexId(0xa380 + n);
    if (!login) await add("user", { id: user, company_id, email: `owner.${n}@example.test`, name: `Owner ${n}`, role: "PROPERTY_OWNER", is_active: true, ...at });
    await add("ownership", { id: hexId(0x3400 + n), company_id, unit_id: unit, owner_id: user, person_id: PERSON[who], owner_share: share, start_date: day("2025-01-01"), end_date: ended ? day(ended) : null, is_active: !ended, ...at });
  };
  await own(1, UNIT.h1, "yusuf", 6000, OWNER_USER.id);
  await own(2, UNIT.h1, "sahra", 4000);
  await own(3, UNIT.h2, "abdi", 10_000);
  await own(4, UNIT.h3, "gedi", 10_000);
  await own(5, UNIT.b1, "ilhan", 10_000); // b2 has no Owner, and b3 none since 10 November
  await own(6, UNIT.l1, "chair", 10_000);
  await own(7, UNIT.l2, "chair", 10_000);
  await own(8, UNIT.w1, "ilhan", 10_000);
  await own(9, UNIT.foreign, "foreign", 10_000);
  await own(10, UNIT.b3, "gedi", 10_000, undefined, "2026-11-10");

  for (const [id, company_id, name, type] of [[CASH.hodan, C, "Hodan Owners' bank", "BANK"], [CASH.spare, C, "Bakara Owners' cash", "CASH"], [CASH.company, C, "Company bank", "BANK"], [CASH.foreign, D, "Jaziira Owners' bank", "BANK"]]) {
    await add("account", { id, company_id, name, type, balance: 0, ...at });
  }
  await add("payment_method", { id: METHOD.own, company_id: C, name: "Bank transfer", ...at });
  await add("payment_method", { id: METHOD.foreign, company_id: D, name: "Bank transfer", ...at });

  for (const [id, company_id, name, money_account_id, period_apportionment, is_deleted, created_at] of [
    [ASSOC.hodan, C, "Hodan Owners", CASH.hodan, "WHOLE_PERIOD", false, "2026-01-02"], [ASSOC.bakara, C, "Bakara Owners", null, "PRO_RATA", false, "2026-01-03"], [ASSOC.lido, C, "Lido Owners", null, "WHOLE_PERIOD", false, "2026-01-04"],
    [ASSOC.gone, C, "Old Owners", null, "WHOLE_PERIOD", true, "2026-01-05"], [ASSOC.foreign, D, "Jaziira Owners", CASH.foreign, "WHOLE_PERIOD", false, "2026-01-06"],
  ] as const) await add("assoc_associations", { id, company_id, name, money_account_id, period_apportionment, is_deleted, created_at: day(created_at), ...at });
  let n = 0;
  for (const [association_id, company_id, units] of [
    [ASSOC.hodan, C, [[UNIT.h1, 5000], [UNIT.h2, 3000], [UNIT.h3, 2000]]],
    [ASSOC.bakara, C, [[UNIT.b1, 4000], [UNIT.b2, 3000], [UNIT.b3, 3000]]],
    [ASSOC.lido, C, [[UNIT.l1, 5000], [UNIT.l2, 5000]]],
    [ASSOC.foreign, D, [[UNIT.foreign, 10_000]]],
  ] as Array<[string, string, Array<[string, number]>]>) {
    for (const [unit_id, basis_points] of units) {
      await add("assoc_units", { id: hexId(0x9700 + ++n), company_id, association_id, unit_id, effective_from: day("2026-01-01"), attached_by_id: ADMIN.id, ...at });
      await add("assoc_quotas", { id: hexId(0x9800 + n), company_id, association_id, unit_id, basis_points, version: 1, effective_from: day("2026-01-01"), created_by_id: ADMIN.id, ...at });
    }
  }
  for (const [id, company_id, association_id, building_id, owner_person_id, extra] of [
    [PERIOD.hodan, C, ASSOC.hodan, BUILDING.hodan, PERSON.yusuf, { voting_rule: "BY_QUOTA", quorum_basis_points: 5000, founded_on: day("2025-12-01") }],
    [PERIOD.lido, C, ASSOC.lido, BUILDING.lido, PERSON.self, { voting_rule: "ONE_PER_UNIT" }],
    [PERIOD.foreign, D, ASSOC.foreign, BUILDING.foreign, PERSON.foreign, { voting_rule: "BY_QUOTA" }],
  ] as const) {
    await add("assoc_building_attachments", { id, company_id, association_id, building_id, owner_person_id, owner_origin: "RECORDED", effective_from: day("2026-01-01"), open_slot: "OPEN", attached_by_id: ADMIN.id, ...extra, ...at });
  }
  const part = { company_id: C, association_id: ASSOC.lido, attachment_id: PERIOD.lido, attached_by_id: ADMIN.id, ...at };
  await add("assoc_shared_parts", { id: PART.lift, ...part, building_id: BUILDING.lido, kind: "LIFT", name: "The lift", effective_from: day("2026-01-01") });
  await add("assoc_shared_parts", { id: PART.roof, ...part, building_id: BUILDING.lido, kind: "ROOF", name: "The roof", effective_from: day("2026-02-01"), effective_to: day("2026-06-01") });
  await add("assoc_committee_members", { id: TERM.chair, ...part, person_id: PERSON.chair, office: "CHAIR", effective_from: day("2026-01-01") });
  const foreignPart = { ...part, company_id: D, association_id: ASSOC.foreign, attachment_id: PERIOD.foreign };
  await add("assoc_shared_parts", { id: PART.foreign, ...foreignPart, building_id: BUILDING.foreign, kind: "LIFT", name: "The lift", effective_from: day("2026-01-01") });
  await add("assoc_committee_members", { id: TERM.foreign, ...foreignPart, person_id: PERSON.foreign, office: "CHAIR", effective_from: day("2026-01-01") });
  for (const [id, company_id, building_id, uploaded_by_id] of [[BYLAWS.own, C, BUILDING.hodan, ADMIN.id], [BYLAWS.foreign, D, BUILDING.foreign, D_ADMIN.id]]) {
    await add("document", { id, company_id, building_id, name: "Bylaws", file_name: "bylaws.pdf", type: "OTHER", url: `https://storage.example.invalid/${id}.pdf`, file_size: 1024, file_type: "application/pdf", uploaded_by_id, ...at });
  }

  // What the Associations did since October, through the services: the runs and the payments post to the books.
  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts, OPEN_SLOT } = { ...(await import("@/services/books/books.service")), ...(await import("@/business/core/building-roles")) };
  expect(OPEN_SLOT, "the slot of an open Building period").toBe("OPEN");
  for (const company of [C, D]) await ensureChartOfAccounts(prisma, company);
  const levy = await import("@/business/assoc/levy-run.service");
  const pay = await import("@/business/assoc/levy-payments.service");
  const budget = async (associationId: string, start: string, totalMinor: number, periodMonths = 1, companyId = C) =>
    (await levy.createAssocBudget({ companyId, associationId, periodStart: day(start), periodMonths, totalMinor, memo: `From ${start}`, createdById: ADMIN.id })).id;
  const run = (associationId: string, start: string, companyId = C) => levy.runLevyRun({ companyId, associationId, periodStart: day(start), createdById: ADMIN.id });
  const exclude = (start: string, unitIds: string[]) => levy.recordLevyExclusion({ companyId: C, associationId: ASSOC.bakara, periodStart: day(start), unitIds, reason: "Not sold to anybody yet", excludedById: ADMIN.id });

  made.octBudget = await budget(ASSOC.hodan, "2026-10-01", 100_000);
  const october = await run(ASSOC.hodan, "2026-10-01");
  await budget(ASSOC.hodan, "2026-11-01", 100_001);
  const november = await run(ASSOC.hodan, "2026-11-01");
  made.decBudget = await budget(ASSOC.hodan, "2026-12-01", 90_000);
  made.quarterBudget = await budget(ASSOC.hodan, "2027-01-01", 300_000, 3);
  const levyOf = (r: typeof october, who: string) => r.levies.find((l) => l.personId === who)!.id;
  made.yusufOct = levyOf(october, PERSON.yusuf);
  made.yusufNov = levyOf(november, PERSON.yusuf);
  made.abdiOct = levyOf(october, PERSON.abdi);

  await budget(ASSOC.bakara, "2026-10-01", 50_000);
  await exclude("2026-10-01", [UNIT.b2]);
  await run(ASSOC.bakara, "2026-10-01");
  made.bakaraCancelled = await budget(ASSOC.bakara, "2026-11-01", 5_000);
  await levy.cancelAssocBudget({ companyId: C, associationId: ASSOC.bakara, budgetId: made.bakaraCancelled, reason: "Typed one zero too few", cancelledById: ADMIN.id });
  made.bakaraDec = await budget(ASSOC.bakara, "2026-12-01", 50_000);
  await exclude("2026-12-01", [UNIT.b3]);

  made.foreignBudget = await budget(ASSOC.foreign, "2026-11-01", 40_000, 1, D);
  made.foreignLevy = (await run(ASSOC.foreign, "2026-11-01", D)).levies[0].id;

  // A run numbers its levies in the order the database gives its Units, which nothing fixes: numbered here by Unit and owner.
  await app.raw.$executeRawUnsafe(`UPDATE assoc_levies SET levy_number = 'x' || id`);
  await app.raw.$executeRawUnsafe(`UPDATE assoc_levies l SET levy_number = 'LVY-2026-' || lpad(o.n::text, 5, '0') FROM (SELECT id, row_number() OVER (PARTITION BY association_id ORDER BY period_start, unit_id, person_id) AS n FROM assoc_levies) o WHERE o.id = l.id`);

  const paid = async (who: string, amountMinor: number, on: string, extra: object = {}, companyId = C, associationId = ASSOC.hodan) =>
    (await pay.recordLevyPaymentNow({ companyId, associationId, personId: who, amountMinor, paidAt: day(on), recordedById: ADMIN.id, ...extra })).payment.id;
  made.paid = await paid(PERSON.yusuf, 30_000, "2026-10-20", { notes: "At the office", paymentMethodId: METHOD.own });
  made.part = await paid(PERSON.abdi, 10_000, "2026-11-05");
  made.cancelled = await paid(PERSON.gedi, 20_000, "2026-11-10");
  await pay.correctLevyPaymentNow({ companyId: C, associationId: ASSOC.hodan, levyPaymentId: made.cancelled, reason: "The cheque came back", cancelledById: ADMIN.id });
  // The provider took more than Sahra owed: the rest is held for her.
  made.gateway = await paid(PERSON.sahra, 45_000, "2026-11-20", { gatewayReference: "waafi-assoc-1" });
  made.foreignPayment = await paid(PERSON.foreign, 15_000, "2026-11-12", {}, D, ASSOC.foreign);

  // The Company's own bank holds what the partners put in.
  const { createManualJournal } = await import("@/services/books/accounting.service");
  const { withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
  const bank = await prisma.ledgerAccount.findFirstOrThrow({ where: { cashAndBankAccountId: CASH.company } });
  const capital = await prisma.ledgerAccount.findFirstOrThrow({ where: { companyId: C, systemKey: "CAPITAL" } });
  await withCashAndBankTransaction((tx) => createManualJournal(tx, C, { date: "2026-01-02", memo: "Put in by the partners", lines: [{ ledgerAccountId: bank.id, debit: 1000 }, { ledgerAccountId: capital.id, credit: 1000 }] }, ADMIN.id));

  for (const [id, association_id, company_id, status, end, made_at] of [
    [RECON.september, ASSOC.bakara, C, "MISMATCH", "2026-09-30", "2026-10-02"], [RECON.after, ASSOC.bakara, C, "MATCHED", "2026-09-30", "2026-10-05"],
    [RECON.october, ASSOC.bakara, C, "MISMATCH", "2026-10-31", "2026-11-02"], [RECON.later, ASSOC.bakara, C, "MATCHED", "2026-11-30", "2026-12-02"],
    [RECON.foreign, ASSOC.foreign, D, "MISMATCH", "2026-10-31", "2026-11-03"], [RECON.foreignMatched, ASSOC.foreign, D, "MATCHED", "2026-11-30", "2026-12-03"],
  ] as const) {
    const off = status === "MISMATCH" ? 500 : 0;
    await add("assoc_reconciliations", { id, association_id, company_id, status, period_start: day(`${end.slice(0, 7)}-01`), period_end: new Date(`${end}T23:59:59.999Z`), created_at: day(made_at), book_ref: `assoc:${association_id}`, bank_minor: off, difference_minor: off, mismatches: off ? ["THREE_WAY: 5.00 more in the bank than the owners' register says"] : [] });
  }
  await add("assoc_reconciliation_resolutions", { id: hexId(0x9629), company_id: C, association_id: ASSOC.bakara, reconciliation_id: RECON.september, matched_reconciliation_id: RECON.after, reason: "A receipt typed twice", correcting_document: "LRC-2026-00001", resolved_by_id: ADMIN.id, created_at: day("2026-10-06") });
}

// ------------------------------------------------------------------ the requests

const FOREIGN_ADMIN = "another Company's admin";
const NO_MODULE = "the admin of a Company whose Association Management is suspended";
const foreignSays = (status: number, error: string | RegExp) => ({ [FOREIGN_ADMIN]: [status, error] }) as Record<string, [number, string | RegExp]>;
const NOT_FOUND = "Association not found";
const notInCompany = (...ids: string[]) => `Unit(s) not found in your company: ${ids.join(", ")}`;
const of = (association: keyof typeof ASSOC) => ({ associationId: ASSOC[association] });
const HODAN_BOOK = `assoc:${ASSOC.hodan}`;
const LEVIES = "Levies Receivable";
const FUND = "Association Fund";
const REASON = "Typed for the wrong period";
/** No line of an Association's posting is in the Company's own Book. */
const inBook = (changes: Changes, book: string) => {
  for (const row of [...(changes.journal_entry?.added ?? []), ...(changes.journal_line?.added ?? [])]) expect(row).toMatchObject({ company_id: C, book_ref: book });
};
const byUnit = (rows: Array<Record<string, unknown>>) => Object.fromEntries(rows.map((r) => [String(r.unit_id), r]));

const NEW_ASSOCIATION = { name: "Wardhiigley Owners", propertyId: PROPERTY.ward, periodApportionment: "PRO_RATA", effectiveFrom: "2026-12-01", quotas: [{ unitId: UNIT.w1, basisPoints: 6000 }, { unitId: UNIT.w2, basisPoints: 4000 }] };
/** By size: 70, 35 and 35 square metres of 140. */
const BY_SIZE = { quotaBasis: { basis: "AREA", units: [{ unitId: UNIT.w1 }, { unitId: UNIT.w2 }, { unitId: UNIT.w3 }] } };
const MEMBERSHIP = { effectiveFrom: "2026-12-01", attach: [UNIT.w1], detach: [UNIT.h3], quotas: [{ unitId: UNIT.h1, basisPoints: 5000 }, { unitId: UNIT.h2, basisPoints: 3000 }, { unitId: UNIT.w1, basisPoints: 2000 }] };
const TICK = {
  effectiveFrom: "2026-12-01", ownerPersonId: PERSON.ilhan, association: { name: "Wardhiigley Owners", periodApportionment: "PRO_RATA" }, foundedOn: "2026-11-01", votingRule: "BY_QUOTA", quorumBasisPoints: 5100,
  sharedParts: [{ kind: "STAIRS", name: "The stairs" }], committee: [{ personId: PERSON.chair, office: "CHAIR" }], ...BY_SIZE,
};
const NO_BUILDING = foreignSays(404, "Building not found");
const NEW_PARTS = { add: [{ kind: "GENERATOR", name: "The generator", note: "On the roof", effectiveFrom: "2026-11-01" }, { kind: "GROUNDS", name: "The yard" }], end: [{ id: PART.lift, effectiveTo: "2026-10-31" }] };
const NEW_COMMITTEE = { add: [{ personId: PERSON.abdi, office: "CHAIR", effectiveFrom: "2026-11-01" }, { personId: PERSON.chair, office: "MEMBER" }], end: [{ id: TERM.chair, effectiveTo: "2026-10-31" }] };
const NEW_BUDGET = { periodStart: "2027-04-01", periodMonths: 3, totalMinor: 270_050, memo: "Second quarter" };
const EXCLUSION = { periodStart: "2026-12-01", unitIds: [UNIT.b2], reason: "Not sold to anybody yet" };
/** Abdi owes 200 of October's 300 and all of November's. */
const PAYMENT = { personId: PERSON.abdi, amountMinor: 25_000, paidAt: "2026-12-05", paymentMethodId: METHOD.own, notes: "At the office" };

/** These audit rows name the Company in their metadata, not in the column. */
const inMetadata = { company_id: null };

const cases: SaveRouteCase[] = [
  // ------------------------------------------------------------------ the Associations
  {
    route: "POST /associations",
    mounts: ["admin"],
    body: NEW_ASSOCIATION,
    status: 201,
    audit: { ...inMetadata, action: "CREATE", entity_type: "ASSOCIATION" },
    writes: { assoc_associations: "+1", assoc_units: "+2", assoc_quotas: "+2", core_unit_events: "+2" },
    strangers: foreignSays(400, "Property not found in your company"),
    saved({ changes, answer }) {
      const [association] = changes.assoc_associations.added;
      expect(association).toMatchObject({ id: answer.body?.data.id, company_id: C, name: "Wardhiigley Owners", property_id: PROPERTY.ward, period_apportionment: "PRO_RATA", money_account_id: null, is_deleted: false });
      expect(byUnit(changes.assoc_quotas.added)).toMatchObject({ [UNIT.w1]: { association_id: association.id, basis_points: 6000, version: 1, basis: null, effective_to: null, created_by_id: ADMIN.id }, [UNIT.w2]: { basis_points: 4000 } });
      for (const row of changes.assoc_units.added) expect(row).toMatchObject({ company_id: C, association_id: association.id, effective_to: null, attached_by_id: ADMIN.id });
      expect(answer.body?.data).toMatchObject({ quotaSum: 10_000, units: [{ unitId: UNIT.w1 }, { unitId: UNIT.w2 }] });
    },
    refuses: [
      { why: "no name", body: { ...NEW_ASSOCIATION, name: " " }, status: 400, error: '{"name":["Name is required"]}' },
      { why: "no Units", body: { ...NEW_ASSOCIATION, quotas: [] }, status: 400, error: /^\{"quotas":\["Give the quota schedule by a basis/ },
      { why: "a share of nothing", body: { ...NEW_ASSOCIATION, quotas: [{ unitId: UNIT.w1, basisPoints: 0 }] }, status: 400, error: /^\{"quotas":/ },
      { why: "shares that are not the whole", body: { ...NEW_ASSOCIATION, quotas: [{ unitId: UNIT.w1, basisPoints: 6000 }, { unitId: UNIT.w2, basisPoints: 3999 }] }, status: 400, error: /^Participation Quotas refused: / },
      { why: "a Unit in another Association", body: { ...NEW_ASSOCIATION, propertyId: undefined, quotas: [{ unitId: UNIT.h1, basisPoints: 10_000 }] }, status: 409, error: /\(ALREADY_ATTACHED\)$/ },
      { why: "a Unit that is not on the Property", body: { ...NEW_ASSOCIATION, quotas: [{ unitId: UNIT.h1, basisPoints: 10_000 }] }, status: 400, error: `Unit(s) not on the Association's Property: ${UNIT.h1}` },
      { why: "another Company's Unit", body: { ...NEW_ASSOCIATION, propertyId: undefined, quotas: [{ unitId: UNIT.foreign, basisPoints: 10_000 }] }, status: 400, error: notInCompany(UNIT.foreign) },
      { why: "another Company's Property", body: { ...NEW_ASSOCIATION, propertyId: PROPERTY.foreign }, status: 400, error: "Property not found in your company" },
      { why: "another Company's Cash & Bank Account", body: { ...NEW_ASSOCIATION, moneyAccountId: CASH.foreign }, status: 400, error: "The association's Cash & Bank Account was not found" },
      { why: "an Account that holds the Company's money", body: { ...NEW_ASSOCIATION, moneyAccountId: CASH.company }, status: 400, error: /^This Cash & Bank Account already holds Company money/ },
    ],
  },
  {
    route: "POST /associations/quota-preview",
    mounts: ["admin"],
    body: BY_SIZE,
    status: 200,
    audit: [],
    writes: {},
    strangers: foreignSays(400, notInCompany(UNIT.w1, UNIT.w2, UNIT.w3)),
    saved({ answer }) {
      expect(answer.body?.data).toMatchObject({ basis: "AREA", basisInputUnit: "SQM", sum: 10_000, balanced: true, remainder: null, failures: [] });
      expect(answer.body?.data.quotas.map((q: { unitNumber: string; basisPoints: number }) => [q.unitNumber, q.basisPoints])).toEqual([["W1", 5000], ["W2", 2500], ["W3", 2500]]);
    },
    refuses: [
      { why: "a basis that is none", body: { quotaBasis: { ...BY_SIZE.quotaBasis, basis: "HEIGHT" } }, status: 400, error: /^\{"quotaBasis":/ },
      { why: "a value beside a size", body: { quotaBasis: { basis: "AREA", units: [{ unitId: UNIT.w1, value: 5 }] } }, status: 400, error: /^\{"quotaBasis":/ },
      { why: "a Unit with no size", body: { quotaBasis: { basis: "AREA", units: [{ unitId: UNIT.b3 }] } }, status: 400, error: /^Participation Quotas refused: .*B3/ },
      { why: "another Company's Unit", body: { quotaBasis: { basis: "EQUAL", units: [{ unitId: UNIT.foreign }] } }, status: 400, error: notInCompany(UNIT.foreign) },
      { why: "another Company's Association", body: { ...BY_SIZE, associationId: ASSOC.foreign }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "PATCH /associations/:associationId",
    mounts: ["admin"],
    params: of("bakara"),
    body: { name: "Bakara Plaza Owners", periodApportionment: "WHOLE_PERIOD", moneyAccountId: CASH.spare },
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOCIATION", entity_id: ASSOC.bakara },
    // The Account comes into the Association's own Book now, with its Ledger Account.
    writes: { assoc_associations: "~1", account: "~1", ledger_account: "~1" },
    strangers: foreignSays(404, NOT_FOUND),
    saved({ changes }) {
      expect(changes.assoc_associations.changed[0].after).toMatchObject({ id: ASSOC.bakara, name: "Bakara Plaza Owners", period_apportionment: "WHOLE_PERIOD", money_account_id: CASH.spare });
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.spare, book_ref: `assoc:${ASSOC.bakara}`, balance: 0 });
      expect(changes.ledger_account.changed[0].after).toMatchObject({ cash_and_bank_account_id: CASH.spare, book_ref: `assoc:${ASSOC.bakara}` });
    },
    refuses: [
      { why: "nothing to change", body: {}, status: 400, error: /At least one field is required/ },
      { why: "a field that is none", body: { quotas: [] }, status: 400, error: /Unrecognized key/ },
      { why: "an empty name", body: { name: "" }, status: 400, error: /"name":/ },
      { why: "another Association's Account", body: { moneyAccountId: CASH.hodan }, status: 400, error: "This Cash & Bank Account already belongs to another association's Book" },
      { why: "an Account that holds the Company's money", body: { moneyAccountId: CASH.company }, status: 400, error: /^This Cash & Bank Account already holds Company money/ },
      { why: "another Company's Account", body: { moneyAccountId: CASH.foreign }, status: 400, error: "The association's Cash & Bank Account was not found" },
      { why: "another Company's Property", body: { propertyId: PROPERTY.foreign }, status: 400, error: "Property not found in your company" },
      { why: "a Property its Units are not on", body: { propertyId: PROPERTY.ward }, status: 400, error: /^Unit\(s\) not on the Association's Property: / },
      { why: "an Association removed", params: of("gone"), status: 404, error: NOT_FOUND },
      { why: "another Company's Association", params: of("foreign"), status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /associations/:associationId/membership",
    mounts: ["admin"],
    params: of("hodan"),
    body: MEMBERSHIP,
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOCIATION", entity_id: ASSOC.hodan },
    writes: { assoc_units: "+1 ~1", assoc_quotas: "+3 ~3", core_unit_events: "+2" },
    strangers: foreignSays(404, NOT_FOUND),
    saved({ changes }) {
      expect(changes.assoc_units.added[0]).toMatchObject({ association_id: ASSOC.hodan, unit_id: UNIT.w1, effective_to: null, attached_by_id: ADMIN.id });
      expect(changes.assoc_units.changed[0]).toMatchObject({ before: { unit_id: UNIT.h3, effective_to: null }, after: { detached_by_id: ADMIN.id, effective_to: expect.stringMatching(/^2026-12-01/) } });
      for (const { after } of changes.assoc_quotas.changed) expect(after).toMatchObject({ version: 1, effective_to: expect.stringMatching(/^2026-12-01/) });
      expect(byUnit(changes.assoc_quotas.added)).toMatchObject({ [UNIT.h1]: { basis_points: 5000, version: 2, effective_to: null }, [UNIT.h2]: { basis_points: 3000 }, [UNIT.w1]: { basis_points: 2000 } });
    },
    refuses: [
      { why: "no day", body: { ...MEMBERSHIP, effectiveFrom: undefined }, status: 400, error: /^\{"effectiveFrom":/ },
      { why: "a day before the schedule in force", body: { ...MEMBERSHIP, effectiveFrom: "2025-12-31" }, status: 409, error: /^Changes only move forward: the schedule in force starts 2026-01-01/ },
      { why: "a schedule that leaves a Unit out", body: { ...MEMBERSHIP, detach: [] }, status: 400, error: /^Participation Quotas refused: .*H3/ },
      { why: "a Unit it holds already", body: { ...MEMBERSHIP, attach: [UNIT.h1] }, status: 409, error: `Unit(s) already attached to this Association: ${UNIT.h1}` },
      { why: "a Unit it does not hold", body: { ...MEMBERSHIP, detach: [UNIT.b1] }, status: 400, error: `Unit(s) not attached to this Association: ${UNIT.b1}` },
      { why: "a Unit of another Association", body: { ...MEMBERSHIP, attach: [UNIT.b1], quotas: [...MEMBERSHIP.quotas.slice(0, 2), { unitId: UNIT.b1, basisPoints: 2000 }] }, status: 409, error: /\(ALREADY_ATTACHED\)$/ },
      { why: "another Company's Unit", body: { ...MEMBERSHIP, attach: [UNIT.foreign] }, status: 400, error: notInCompany(UNIT.foreign) },
      { why: "another Company's Association", params: of("foreign"), status: 404, error: NOT_FOUND },
    ],
  },
  // ------------------------------------------------------------------ the Building's tick and its end
  {
    route: "POST /associations/buildings/:buildingId/attachment",
    mounts: ["admin"],
    params: { buildingId: BUILDING.ward },
    body: TICK,
    status: 201,
    audit: { ...inMetadata, action: "CREATE", entity_type: "ASSOC_BUILDING_ATTACHMENT" },
    writes: { assoc_building_attachments: "+1", assoc_associations: "+1", assoc_shared_parts: "+1", assoc_committee_members: "+1", assoc_units: "+3", assoc_quotas: "+3", core_unit_events: "+3" },
    strangers: foreignSays(404, /Building not found/i),
    saved({ changes, answer }) {
      const [period] = changes.assoc_building_attachments.added;
      const [association] = changes.assoc_associations.added;
      expect(period).toMatchObject({ id: answer.body?.data.id, company_id: C, building_id: BUILDING.ward, association_id: association.id, owner_person_id: PERSON.ilhan, owner_origin: "RECORDED", voting_rule: "BY_QUOTA", quorum_basis_points: 5100, open_slot: "OPEN", effective_to: null, attached_by_id: ADMIN.id });
      expect(association).toMatchObject({ company_id: C, name: "Wardhiigley Owners", property_id: PROPERTY.ward, period_apportionment: "PRO_RATA" });
      expect(changes.assoc_shared_parts.added[0]).toMatchObject({ attachment_id: period.id, kind: "STAIRS", name: "The stairs" });
      expect(changes.assoc_committee_members.added[0]).toMatchObject({ attachment_id: period.id, person_id: PERSON.chair, office: "CHAIR" });
      expect(byUnit(changes.assoc_quotas.added)).toMatchObject({ [UNIT.w1]: { association_id: association.id, basis: "AREA", basis_points: 5000, basis_input_thousandths: 70_000, version: 1 }, [UNIT.w2]: { basis_points: 2500 }, [UNIT.w3]: { basis_points: 2500 } });
    },
    refuses: [
      { why: "no voting rule", body: { ...TICK, votingRule: undefined }, status: 400, error: /"votingRule":/ },
      { why: "a field that is none", body: { ...TICK, owner: PERSON.ilhan }, status: 400, error: /Unrecognized key/ },
      { why: "no head owner", body: { ...TICK, ownerPersonId: undefined }, status: 409, error: /^Name this building's head owner\./ },
      { why: "a person and the Company at once", body: { ...TICK, companyOwnsIt: true }, status: 409, error: /^Choose either a person as the head owner/ },
      { why: "another Company's person as head owner", body: { ...TICK, ownerPersonId: PERSON.foreign }, status: 409, error: /^That head owner is not on this company's records/ },
      { why: "another Company's person on the committee", body: { ...TICK, committee: [{ personId: PERSON.foreign, office: "CHAIR" }] }, status: 400, error: "A committee member must be a Person of your company." },
      { why: "a bylaws document that is none", body: { ...TICK, bylawsDocumentId: NO_SUCH }, status: 400, error: "The bylaws document was not found in your company." },
      { why: "no Units", body: { ...TICK, quotaBasis: undefined }, status: 409, error: "Name at least one Unit of the Building with its quota." },
      { why: "a Unit of another Building", body: { ...TICK, quotaBasis: { basis: "EQUAL", units: [{ unitId: UNIT.b1 }] } }, status: 409, error: /^Unit\(s\) B1 are not in Wardhiigley House/ },
      { why: "another Company's Unit", body: { ...TICK, quotaBasis: { basis: "EQUAL", units: [{ unitId: UNIT.foreign }] } }, status: 409, error: new RegExp(`^Unit\\(s\\) ${UNIT.foreign} are not in Wardhiigley House`) },
      { why: "an Association that holds Units elsewhere", body: { ...TICK, association: undefined, associationId: ASSOC.bakara }, status: 409, error: /^This Association already holds Unit\(s\) (?=.*B1)(?=.*B2)(?=.*B3)B\d, B\d, B\d outside Wardhiigley House/ },
      { why: "another Company's Association", body: { ...TICK, association: undefined, associationId: ASSOC.foreign }, status: 404, error: NOT_FOUND },
      { why: "a Building that has no Units", params: { buildingId: BUILDING.empty }, body: { ...TICK, quotaBasis: undefined }, status: 409, error: "This Building has no Units yet. Add its Units first." },
      { why: "a Building in an Association already", params: { buildingId: BUILDING.hodan }, status: 409, error: /already/ },
      { why: "another Company's Building", params: { buildingId: BUILDING.foreign }, status: 404, error: /Building not found/i },
    ],
  },
  {
    route: "PATCH /associations/buildings/:buildingId/attachment",
    mounts: ["admin"],
    params: { buildingId: BUILDING.hodan },
    body: { foundedOn: null, bylawsDatedOn: "2026-02-10", bylawsDocumentId: BYLAWS.own, votingRule: "ONE_PER_UNIT", quorumBasisPoints: 6000 },
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOC_BUILDING_ATTACHMENT", entity_id: PERIOD.hodan, user_id: ADMIN.id, description: "Amended the building's association attachment" },
    writes: { assoc_building_attachments: "~1" },
    strangers: NO_BUILDING,
    saved({ changes, answer }) {
      const [{ before, after }] = changes.assoc_building_attachments.changed;
      expect(before).toMatchObject({ founded_on: "2025-12-01T00:00:00", bylaws_document_id: null, voting_rule: "BY_QUOTA", quorum_basis_points: 5000 });
      expect(after).toMatchObject({ id: PERIOD.hodan, founded_on: null, bylaws_dated_on: "2026-02-10T00:00:00", bylaws_document_id: BYLAWS.own, voting_rule: "ONE_PER_UNIT", quorum_basis_points: 6000, association_id: ASSOC.hodan, owner_person_id: PERSON.yusuf, effective_to: null, open_slot: "OPEN" });
      // The audit row keeps the row as it was: it is amended in place.
      expect(changes.audit_log.added[0]).toMatchObject({ old_data: { votingRule: "BY_QUOTA", quorumBasisPoints: 5000 }, new_data: { votingRule: "ONE_PER_UNIT", bylawsDocumentId: BYLAWS.own } });
      expect(answer.body?.data).toEqual({
        id: PERIOD.hodan, buildingId: BUILDING.hodan, associationId: ASSOC.hodan, associationName: "Hodan Owners", effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: null,
        foundedOn: null, bylawsDatedOn: "2026-02-10T00:00:00.000Z", bylawsDocumentId: BYLAWS.own, votingRule: "ONE_PER_UNIT", quorumBasisPoints: 6000, unitCount: 3, sharedParts: [], committee: [],
        ownerPersonId: PERSON.yusuf, ownerName: "Yusuf Ali", ownerIsCompanySelf: false, ownerOrigin: "RECORDED",
      });
    },
    refuses: [
      { why: "nothing to change", body: {}, status: 400, error: /At least one field is required/ },
      { why: "a field that is none", body: { associationId: ASSOC.bakara }, status: 400, error: /Unrecognized key/ },
      { why: "a day that is none", body: { foundedOn: "2026-02-30" }, status: 400, error: /"foundedOn":\["Not a valid date"\]/ },
      { why: "a quorum above the whole", body: { quorumBasisPoints: 10_001 }, status: 400, error: /"quorumBasisPoints":/ },
      { why: "a bylaws document that is none", body: { bylawsDocumentId: NO_SUCH }, status: 400, error: "The bylaws document was not found in your company." },
      { why: "another Company's bylaws document", body: { bylawsDocumentId: BYLAWS.foreign }, status: 400, error: "The bylaws document was not found in your company." },
      { why: "a Building in no Association", params: { buildingId: BUILDING.ward }, status: 409, error: "This building is not in Association Management." },
      { why: "another Company's Building", params: { buildingId: BUILDING.foreign }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "POST /associations/buildings/:buildingId/attachment/shared-parts",
    mounts: ["admin"],
    params: { buildingId: BUILDING.lido },
    body: NEW_PARTS,
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOC_BUILDING_ATTACHMENT", entity_id: PERIOD.lido, user_id: ADMIN.id, description: "Changed the shared parts of the building's association attachment" },
    writes: { assoc_shared_parts: "+2 ~1" },
    strangers: NO_BUILDING,
    saved({ changes, answer }) {
      const added = Object.fromEntries(changes.assoc_shared_parts.added.map((p) => [String(p.kind), p]));
      const own = { company_id: C, association_id: ASSOC.lido, attachment_id: PERIOD.lido, building_id: BUILDING.lido, attached_by_id: ADMIN.id, detached_by_id: null };
      expect(added.GENERATOR).toMatchObject({ ...own, name: "The generator", note: "On the roof", effective_from: "2026-11-01T00:00:00", effective_to: null });
      expect(added.GROUNDS).toMatchObject({ ...own, name: "The yard", note: null, effective_from: "2026-01-01T00:00:00" }); // no day given: the period's own
      expect(changes.assoc_shared_parts.changed).toMatchObject([{ before: { effective_to: null }, after: { id: PART.lift, name: "The lift", effective_to: "2026-10-31T00:00:00", detached_by_id: ADMIN.id } }]);
      expect(answer.body?.data).toMatchObject({ id: PERIOD.lido, buildingId: BUILDING.lido });
      expect(answer.body?.data.sharedParts.map((p: { name: string; effectiveTo: string | null }) => `${p.name} ${p.effectiveTo?.slice(0, 10) ?? ""}`).sort()).toEqual(["The generator ", "The lift 2026-10-31", "The roof 2026-06-01", "The yard "]);
    },
    refuses: [
      { why: "nothing to change", body: { add: [] }, status: 400, error: /Add or end at least one shared part/ },
      { why: "a kind that is none", body: { add: [{ kind: "POOL", name: "The pool" }] }, status: 400, error: /"add":/ },
      { why: "one that ends before it begins, after one that is right", body: { add: [NEW_PARTS.add[0], { kind: "OTHER", name: "The gate", effectiveFrom: "2026-05-01", effectiveTo: "2026-04-30" }] }, status: 400, error: "The shared part The gate cannot end before it begins." },
      { why: "one ended before it began", body: { end: [{ id: PART.lift, effectiveTo: "2025-12-31" }] }, status: 400, error: "The shared part The lift cannot end before it begins." },
      { why: "one ended already", body: { end: [{ id: PART.roof, effectiveTo: "2026-12-01" }] }, status: 409, error: "A shared part is already ended." },
      { why: "one named twice", body: { end: [NEW_PARTS.end[0], NEW_PARTS.end[0]] }, status: 400, error: "A shared part is named twice." },
      { why: "one that is none", body: { end: [{ id: NO_SUCH, effectiveTo: "2026-12-01" }] }, status: 404, error: "A shared part to end was not found on this Building's attachment." },
      { why: "one of another Building", params: { buildingId: BUILDING.hodan }, status: 404, error: "A shared part to end was not found on this Building's attachment." },
      { why: "another Company's", body: { ...NEW_PARTS, end: [{ id: PART.foreign, effectiveTo: "2026-12-01" }] }, status: 404, error: "A shared part to end was not found on this Building's attachment." },
      { why: "a Building in no Association", params: { buildingId: BUILDING.ward }, status: 409, error: "This building is not in Association Management." },
      { why: "another Company's Building", params: { buildingId: BUILDING.foreign }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "POST /associations/buildings/:buildingId/attachment/committee",
    mounts: ["admin"],
    params: { buildingId: BUILDING.lido },
    body: NEW_COMMITTEE,
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOC_BUILDING_ATTACHMENT", entity_id: PERIOD.lido, user_id: ADMIN.id, description: "Changed the committee of the building's association attachment" },
    writes: { assoc_committee_members: "+2 ~1" },
    strangers: NO_BUILDING,
    saved({ changes, answer }) {
      const added = Object.fromEntries(changes.assoc_committee_members.added.map((m) => [String(m.office), m]));
      const own = { company_id: C, association_id: ASSOC.lido, attachment_id: PERIOD.lido, attached_by_id: ADMIN.id, detached_by_id: null, effective_to: null };
      expect(added.CHAIR).toMatchObject({ ...own, person_id: PERSON.abdi, effective_from: "2026-11-01T00:00:00" });
      expect(added.MEMBER).toMatchObject({ ...own, person_id: PERSON.chair, effective_from: "2026-01-01T00:00:00" }); // no day given: the period's own
      expect(changes.assoc_committee_members.changed).toMatchObject([{ before: { effective_to: null }, after: { id: TERM.chair, person_id: PERSON.chair, office: "CHAIR", effective_to: "2026-10-31T00:00:00", detached_by_id: ADMIN.id } }]);
      expect(answer.body?.data).toMatchObject({ id: PERIOD.lido, buildingId: BUILDING.lido });
      expect(answer.body?.data.committee.map((m: { name: string; office: string; effectiveTo: string | null }) => `${m.office} ${m.name} ${m.effectiveTo?.slice(0, 10) ?? ""}`).sort()).toEqual(["CHAIR Abdi Warsame ", "CHAIR Khadra Jama 2026-10-31", "MEMBER Khadra Jama "]);
    },
    refuses: [
      { why: "nothing to change", body: { end: [] }, status: 400, error: /Add or end at least one committee term/ },
      { why: "an office that is none", body: { add: [{ personId: PERSON.abdi, office: "KING" }] }, status: 400, error: /"add":/ },
      { why: "the Company itself on the committee", body: { add: [{ personId: PERSON.self, office: "MEMBER" }] }, status: 400, error: "The company itself cannot be a committee member." },
      { why: "another Company's person", body: { ...NEW_COMMITTEE, add: [NEW_COMMITTEE.add[0], { personId: PERSON.foreign, office: "MEMBER" }] }, status: 400, error: "A committee member must be a Person of your company." },
      { why: "a term that ends before it begins, after one that is right", body: { add: [NEW_COMMITTEE.add[0], { personId: PERSON.gedi, office: "MEMBER", effectiveFrom: "2026-05-01", effectiveTo: "2026-04-30" }] }, status: 400, error: "A term of office cannot end before it begins." },
      { why: "a term ended before it began", body: { end: [{ id: TERM.chair, effectiveTo: "2025-12-31" }] }, status: 400, error: "A term of office cannot end before it begins." },
      { why: "a term named twice", body: { end: [NEW_COMMITTEE.end[0], NEW_COMMITTEE.end[0]] }, status: 400, error: "A committee term is named twice." },
      { why: "a term of another Building", params: { buildingId: BUILDING.hodan }, status: 404, error: "A committee term to end was not found on this Building's attachment." },
      { why: "another Company's term", body: { ...NEW_COMMITTEE, end: [{ id: TERM.foreign, effectiveTo: "2026-12-01" }] }, status: 404, error: "A committee term to end was not found on this Building's attachment." },
      { why: "a Building in no Association", params: { buildingId: BUILDING.ward }, status: 409, error: "This building is not in Association Management." },
      { why: "another Company's Building", params: { buildingId: BUILDING.foreign }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "POST /associations/buildings/:buildingId/attachment/end",
    mounts: ["admin"],
    params: { buildingId: BUILDING.lido },
    body: { effectiveTo: "2026-12-01" },
    status: 200,
    audit: { ...inMetadata, action: "UPDATE", entity_type: "ASSOC_BUILDING_ATTACHMENT", entity_id: PERIOD.lido },
    writes: { assoc_building_attachments: "~1", assoc_shared_parts: "~1", assoc_committee_members: "~1", assoc_units: "~2", assoc_quotas: "~2", core_unit_events: "+2" },
    strangers: foreignSays(404, /Building not found/i),
    saved({ changes }) {
      const ended = { effective_to: expect.stringMatching(/^2026-12-01/) };
      expect(changes.assoc_building_attachments.changed[0].after).toMatchObject({ id: PERIOD.lido, open_slot: PERIOD.lido, detached_by_id: ADMIN.id, ...ended });
      // The roof had ended in June and keeps its day.
      expect(changes.assoc_shared_parts.changed[0].after).toMatchObject({ name: "The lift", ...ended });
      expect(changes.assoc_committee_members.changed[0].after).toMatchObject({ person_id: PERSON.chair, ...ended });
      for (const { after } of [...changes.assoc_units.changed, ...changes.assoc_quotas.changed]) expect(after).toMatchObject({ association_id: ASSOC.lido, ...ended });
    },
    refuses: [
      { why: "no day", body: {}, status: 400, error: /"effectiveTo":/ },
      { why: "a day before it began", body: { effectiveTo: "2025-12-31" }, status: 409, error: /^A period in .+ cannot end before it began\.$/ },
      { why: "a Building whose levies are not paid", params: { buildingId: BUILDING.hodan }, status: 409, error: /^Hodan Towers cannot leave the Association yet: 5 unpaid levy\(ies\) on Units of Hodan Towers\.$/ },
      { why: "a Building in no Association", params: { buildingId: BUILDING.ward }, status: 409, error: "This building is not in Association Management." },
      { why: "another Company's Building", params: { buildingId: BUILDING.foreign }, status: 404, error: /Building not found/i },
    ],
  },
  // ------------------------------------------------------------------ budgets, exclusions and levy runs
  {
    route: "POST /assoc/associations/:associationId/budgets",
    mounts: ["admin"],
    params: of("hodan"),
    body: NEW_BUDGET,
    status: 201,
    audit: [],
    writes: { assoc_budgets: "+1", assoc_budget_months: "+3" },
    strangers: foreignSays(404, NOT_FOUND),
    saved({ changes, answer }) {
      const [budget] = changes.assoc_budgets.added;
      expect(budget).toMatchObject({ id: answer.body?.data.id, company_id: C, association_id: ASSOC.hodan, period_months: 3, total_minor: 270_050, memo: "Second quarter", created_by_id: ADMIN.id });
      expect([budget.period_start, budget.period_end].map((d) => String(d).slice(0, 10))).toEqual(["2027-04-01", "2027-06-30"]);
      expect(changes.assoc_budget_months.added.map((m) => [m.month, m.budget_id, m.levy_run_id]).sort()).toEqual(["2027-04", "2027-05", "2027-06"].map((m) => [m, budget.id, null]));
    },
    refuses: [
      { why: "no day", body: { ...NEW_BUDGET, periodStart: undefined }, status: 400, error: "periodStart must be a date (YYYY-MM-DD)" },
      { why: "a day that is none", body: { ...NEW_BUDGET, periodStart: "2027-02-30" }, status: 400, error: "periodStart must be a valid date" },
      { why: "a day in the middle of a period", body: { ...NEW_BUDGET, periodStart: "2027-05-01" }, status: 400, error: "periodStart must be the first day of a billing period (a UTC day)" },
      { why: "part of a cent", body: { ...NEW_BUDGET, totalMinor: 10.5 }, status: 400, error: "totalMinor must be a whole number, 0 or more" },
      { why: "no months", body: { ...NEW_BUDGET, periodMonths: 0 }, status: 400, error: "periodMonths must be a whole number of months, 1 or more" },
      { why: "days that have a budget", body: { ...NEW_BUDGET, periodStart: "2027-01-01" }, status: 409, error: /^This budget's period overlaps the association's budget for 2027-01-01 to 2027-03-31/ },
      { why: "another Company's Association", params: of("foreign"), status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /assoc/associations/:associationId/budgets/:budgetId/cancel",
    mounts: ["admin"],
    params: madeIds(of("hodan"), { budgetId: "quarterBudget" }),
    body: { reason: REASON },
    status: 201,
    audit: [],
    writes: { assoc_budget_cancellations: "+1", assoc_budget_months: "-3" },
    strangers: foreignSays(404, NOT_FOUND),
    saved({ changes, answer }) {
      expect(changes.assoc_budget_cancellations.added[0]).toMatchObject({ company_id: C, association_id: ASSOC.hodan, budget_id: made.quarterBudget, total_minor: 300_000, reason: REASON, cancelled_by_id: ADMIN.id });
      expect(changes.assoc_budget_months.removed.map((m) => m.month).sort()).toEqual(["2027-01", "2027-02", "2027-03"]);
      expect(answer.body?.message).toBe("Budget cancelled; 3 month(s) released");
    },
    refuses: [
      { why: "a short reason", body: { reason: "Wrong" }, status: 400, error: "Say why the budget is cancelled (at least 10 characters)" },
      { why: "a budget owners were billed from", params: madeIds(of("hodan"), { budgetId: "octBudget" }), status: 409, error: /^Levies were issued against this budget \(the run for 2026-10-01 to 2026-10-31, ISSUED\)/ },
      { why: "a budget cancelled already", params: madeIds(of("bakara"), { budgetId: "bakaraCancelled" }), status: 409, error: /^This budget was already cancelled on / },
      { why: "another Association's budget", params: madeIds(of("bakara"), { budgetId: "quarterBudget" }), status: 404, error: "Budget not found" },
      { why: "another Company's budget", params: madeIds(of("hodan"), { budgetId: "foreignBudget" }), status: 404, error: "Budget not found" },
      { why: "another Company's Association", params: madeIds(of("foreign"), { budgetId: "foreignBudget" }), status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /assoc/associations/:associationId/levy-exclusions",
    mounts: ["admin"],
    params: of("bakara"),
    body: EXCLUSION,
    status: 201,
    audit: [],
    writes: { assoc_levy_exclusions: "+1" },
    strangers: foreignSays(404, NOT_FOUND),
    saved({ changes }) {
      expect(changes.assoc_levy_exclusions.added[0]).toMatchObject({ company_id: C, association_id: ASSOC.bakara, unit_id: UNIT.b2, reason: EXCLUSION.reason, excluded_by_id: ADMIN.id });
    },
    refuses: [
      { why: "a short reason", body: { ...EXCLUSION, reason: "Empty" }, status: 400, error: "Give a reason for the exclusion (at least 10 characters)" },
      { why: "no Unit", body: { ...EXCLUSION, unitIds: [] }, status: 400, error: "Name the Units to exclude" },
      { why: "a Unit that has an Owner", body: { ...EXCLUSION, unitIds: [UNIT.b1] }, status: 400, error: `Unit ${UNIT.b1} has an Owner on every day of the period; only a Unit with no Owner can be excluded` },
      { why: "a Unit excluded already", body: { ...EXCLUSION, unitIds: [UNIT.b3] }, status: 409, error: `Unit ${UNIT.b3} is already excluded for this period` },
      { why: "another Company's Unit", body: { ...EXCLUSION, unitIds: [UNIT.foreign] }, status: 400, error: `Unit ${UNIT.foreign} is not in the association on the period's first day` },
      { why: "a period whose levies are issued", body: { ...EXCLUSION, periodStart: "2026-10-01" }, status: 409, error: /^This period's levies have already been run/ },
      { why: "a period whose budget is cancelled", body: { ...EXCLUSION, periodStart: "2026-11-01" }, status: 404, error: /^No budget for this association and period: its budget was cancelled on / },
      { why: "another Company's Association", params: of("foreign"), status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /assoc/associations/:associationId/levy-runs",
    mounts: ["admin"],
    params: of("hodan"),
    body: { periodStart: "2026-12-01" },
    status: 201,
    money: true,
    audit: [],
    writes: { assoc_levy_runs: "+1", assoc_budget_months: "~1", assoc_levies: "+4", document_number_counter: "~1", journal_entry: "+4", journal_line: "+8" },
    strangers: foreignSays(404, NOT_FOUND),
    async saved({ changes, app }) {
      const [run] = changes.assoc_levy_runs.added;
      expect(run).toMatchObject({ company_id: C, association_id: ASSOC.hodan, budget_id: made.decBudget, total_minor: 90_000, levy_count: 4, status: "ISSUED", excluded_minor: 0, created_by_id: ADMIN.id });
      expect(changes.assoc_budget_months.changed[0].after).toMatchObject({ month: "2026-12", budget_id: made.decBudget, levy_run_id: run.id });
      // 900.00 at 50, 30 and 20 per cent; h1's 450.00 is Yusuf's 60 and Sahra's 40.
      expect(changes.assoc_levies.added.map((l) => [l.unit_id, l.person_id, l.amount_minor]).sort()).toEqual([[UNIT.h1, PERSON.yusuf, 27_000], [UNIT.h1, PERSON.sahra, 18_000], [UNIT.h2, PERSON.abdi, 27_000], [UNIT.h3, PERSON.gedi, 18_000]].sort());
      expect(changes.assoc_levies.added.map((l) => l.levy_number).sort()).toEqual(["LVY-2026-00009", "LVY-2026-00010", "LVY-2026-00011", "LVY-2026-00012"]);
      inBook(changes, HODAN_BOOK);
      expect(Object.values(await booked(app, changes)).map((l) => l.join(" | ")).sort()).toEqual([180, 180, 270, 270].map((n) => `${FUND} -${n} | ${LEVIES} ${n}`));
      expect(new Set(changes.journal_entry.added.map((e) => e.source_id))).toEqual(new Set(changes.assoc_levies.added.map((l) => l.id)));
    },
    refuses: [
      { why: "no period", body: {}, status: 400, error: "periodStart must be a date (YYYY-MM-DD)" },
      { why: "a period with no budget", body: { periodStart: "2026-09-01" }, status: 404, error: "No budget for this association and period" },
      { why: "a period whose budget is cancelled", params: of("bakara"), body: { periodStart: "2026-11-01" }, status: 404, error: /^No budget for this association and period: its budget was cancelled on / },
      { why: "a Unit with no Owner that is not excluded", params: of("bakara"), status: 400, error: new RegExp(`^Some Units have no Owner for this period: ${UNIT.b2} UNOWNED`) },
      { why: "another Company's Association", params: of("foreign"), status: 404, error: NOT_FOUND },
    ],
  },
  // ------------------------------------------------------------------ levy payments and arrears
  {
    route: "POST /associations/:associationId/levy-payments",
    mounts: ["admin"],
    params: of("hodan"),
    body: PAYMENT,
    status: 201,
    money: true,
    audit: [],
    writes: { assoc_levy_payments: "+1", assoc_levy_allocations: "+2", document_number_counter: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays(404, NOT_FOUND),
    async saved({ changes, app, answer }) {
      const [payment] = changes.assoc_levy_payments.added;
      expect(payment).toMatchObject({ id: answer.body?.data.id, company_id: C, association_id: ASSOC.hodan, person_id: PERSON.abdi, amount_minor: 25_000, applied_minor: 25_000, overpayment_minor: 0, status: "PAID", account_id: CASH.hodan, payment_method_id: METHOD.own, receipt_number: "LRC-2026-00005", recorded_by_id: ADMIN.id, gateway_reference: null });
      // October's 200 first, then 50 of November's.
      const order = [...changes.assoc_levy_allocations.added].sort((a, b) => Number(a.sequence) - Number(b.sequence));
      expect(order.map((a) => [a.sequence, a.amount_minor, a.levy_payment_id])).toEqual([[1, 20_000, payment.id], [2, 5_000, payment.id]]);
      expect(order[0].levy_id).toBe(made.abdiOct);
      expect(changes.account_transaction.added[0]).toMatchObject({ company_id: C, account_id: CASH.hodan, type: "CREDIT", amount: 250, reference_type: "LEVY_PAYMENT", reference_id: payment.id });
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.hodan, balance: Number(changes.account.changed[0].before.balance) + 250 });
      inBook(changes, HODAN_BOOK);
      const lines = Object.values(await booked(app, changes)).flat();
      expect(lines).toHaveLength(2);
      expect(lines).toContain(`${LEVIES} -250`);
    },
    refuses: [
      { why: "no payer", body: { ...PAYMENT, personId: undefined }, status: 400, error: /^\{"personId":/ },
      { why: "no money", body: { ...PAYMENT, amountMinor: 0 }, status: 400, error: /^\{"amountMinor":/ },
      { why: "part of a cent", body: { ...PAYMENT, amountMinor: 10.5 }, status: 400, error: /^\{"amountMinor":/ },
      { why: "one cent more than is owed", body: { ...PAYMENT, amountMinor: 50_001 }, status: 400, error: /^Payment exceeds what the levies still owe \(500\.00\)$/ },
      { why: "a levy that is paid", body: { ...PAYMENT, personId: PERSON.yusuf, get levyIds() { return [made.yusufOct]; } }, status: 400, error: /^Cannot record payment on a fully paid levy \(LVY-2026-0000\d\)$/ },
      { why: "another owner's levy", body: { ...PAYMENT, get levyIds() { return [made.yusufNov]; } }, status: 404, error: "Levy not found for this owner" },
      { why: "another Company's levy", body: { ...PAYMENT, get levyIds() { return [made.foreignLevy]; } }, status: 404, error: "Levy not found for this owner" },
      { why: "the Company's own bank", body: { ...PAYMENT, accountId: CASH.company }, status: 400, error: "A levy payment goes into the association's own Cash & Bank Account" },
      { why: "another Company's bank", body: { ...PAYMENT, accountId: CASH.foreign }, status: 400, error: "A levy payment goes into the association's own Cash & Bank Account" },
      { why: "another Company's payment method", body: { ...PAYMENT, paymentMethodId: METHOD.foreign }, status: 400, error: "Payment method not found" },
      { why: "a day before the books began", body: { ...PAYMENT, paidAt: "2025-12-31" }, status: 400, error: /is dated before the Books Start Date \(\d{4}-\d\d-\d\d\)\. Money before that date is part of the Opening Balances/ },
      { why: "the Company itself as the payer", body: { ...PAYMENT, personId: PERSON.self }, status: 400, error: "The company itself cannot pay a levy" },
      { why: "another Company's person", body: { ...PAYMENT, personId: PERSON.foreign }, status: 404, error: "Not found." },
      { why: "an Association with no bank", params: of("bakara"), body: { ...PAYMENT, personId: PERSON.ilhan }, status: 400, error: "This association has no Cash & Bank Account to receive levies" },
      { why: "another Company's Association", params: of("foreign"), status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /associations/:associationId/levy-payments/:levyPaymentId/correct",
    mounts: ["admin"],
    params: madeIds(of("hodan"), { levyPaymentId: "paid" }),
    body: { reason: "The amount was 250", replacement: { amountMinor: 25_000, paidAt: "2026-10-20" } },
    status: 200,
    money: true,
    audit: [],
    writes: { assoc_levy_payments: "+1 ~1", assoc_levy_allocations: "+1", assoc_levy_reopenings: "+1", document_number_counter: "~1", account: "~1", account_transaction: "+2", journal_entry: "+2 ~1", journal_line: "+4" },
    strangers: foreignSays(404, "Not found."),
    async saved({ changes, app }) {
      expect(changes.assoc_levy_payments.changed[0].after).toMatchObject({ id: made.paid, status: "CANCELLED", amount_minor: 30_000, cancel_reason: "The amount was 250", cancelled_by_id: ADMIN.id });
      const [right] = changes.assoc_levy_payments.added;
      expect(right).toMatchObject({ status: "PAID", person_id: PERSON.yusuf, amount_minor: 25_000, applied_minor: 25_000, account_id: CASH.hodan, replaces_levy_payment_id: made.paid });
      expect(changes.assoc_levy_reopenings.added[0]).toMatchObject({ levy_id: made.yusufOct, levy_payment_id: made.paid, amount_minor: 30_000 });
      expect(changes.assoc_levy_allocations.added[0]).toMatchObject({ levy_id: made.yusufOct, levy_payment_id: right.id, amount_minor: 25_000 });
      expect(changes.account.changed[0].after.balance).toBe(Number(changes.account.changed[0].before.balance) - 50);
      expect(changes.account_transaction.added.map((m) => [m.type, m.amount, m.reference_type]).sort()).toEqual([["CREDIT", 250, "LEVY_PAYMENT"], ["DEBIT", 300, "LEVY_PAYMENT_CANCEL"]]);
      inBook(changes, HODAN_BOOK);
      const receivable = Object.values(await booked(app, changes)).flat().filter((l) => l.startsWith(LEVIES)).sort();
      expect(receivable).toEqual([`${LEVIES} -250`, `${LEVIES} 300`]);
      const [{ before, after }] = changes.journal_entry.changed;
      expect([before.reversed_by_id, before.source_id]).toEqual([null, made.paid]);
      expect(changes.journal_entry.added.find((e) => e.id === after.reversed_by_id)).toMatchObject({ reversal_of_id: after.id, total_amount: 300 });
    },
    refuses: [
      { why: "no reason", body: { reason: " " }, status: 400, error: '{"reason":["Give a reason for cancelling this payment"]}' },
      { why: "a payment cancelled already", params: madeIds(of("hodan"), { levyPaymentId: "cancelled" }), status: 409, error: "This levy payment is already cancelled" },
      { why: "a payment the provider took", params: madeIds(of("hodan"), { levyPaymentId: "gateway" }), status: 409, error: /^WaafiPay gateway payments cannot be cancelled\./ },
      { why: "a replacement over what is owed", body: { reason: REASON, replacement: { amountMinor: 60_002, paidAt: "2026-10-20" } }, status: 400, error: /^Payment exceeds what the levies still owe/ },
      { why: "another Association's payment", params: madeIds(of("bakara"), { levyPaymentId: "paid" }), status: 404, error: "Not found." },
      { why: "another Company's payment", params: madeIds(of("hodan"), { levyPaymentId: "foreignPayment" }), status: 404, error: "Not found." },
      { why: "another Company's payment, in its own Association", params: madeIds(of("foreign"), { levyPaymentId: "foreignPayment" }), status: 404, error: "Not found." },
    ],
  },
  {
    route: "POST /associations/:associationId/arrears/send-reminders",
    mounts: ["admin"],
    params: of("hodan"),
    status: 200,
    audit: [],
    writes: { sms_message: "+2", outbound_message: "+2" },
    strangers: { [FOREIGN_ADMIN]: null }, // answered 500: asked in `also`
    saved({ changes, app, answer }) {
      // Abdi owes the most, then Gedi, who has no phone, then Yusuf. Sahra owes nothing.
      expect(answer.body?.data).toEqual([{ personId: PERSON.abdi, success: true }, { personId: PERSON.gedi, success: false, skipped: "NO_PHONE" }, { personId: PERSON.yusuf, success: true }]);
      expect(app.sent.map((m) => m.to).sort()).toEqual(["615550201", "615550203"]);
      expect(app.sent.find((m) => m.to === "615550203")!.message).toMatch(/^Hi Abdi Warsame, levy reminder: .*500\.00.* is overdue for Hodan Owners \(oldest due 2026-10-05\)\. .* - Hamar Homes$/);
      for (const m of changes.sms_message.added) expect(m).toMatchObject({ company_id: C, related_entity_type: "ASSOC_ASSOCIATION", status: "SENT", created_by_id: ADMIN.id });
    },
    refuses: [],
  },
  // ------------------------------------------------------------------ the reconciliation
  {
    route: "POST /associations/:associationId/reconciliations",
    mounts: ["admin"],
    params: of("hodan"),
    body: { periodStart: "2026-11-01", periodEnd: "2026-11-30" },
    status: 201,
    audit: [],
    writes: { assoc_reconciliations: "+1" },
    strangers: foreignSays(404, NOT_FOUND),
    saved({ changes, answer }) {
      // To the end of November: 2000.01 levied, 1050 received and one receipt of them cancelled in December.
      expect(changes.assoc_reconciliations.added[0]).toMatchObject({ id: answer.body?.data.id, company_id: C, association_id: ASSOC.hodan, status: "MATCHED", difference_minor: 0, mismatches: [], levied_minor: 200_001, received_minor: 105_000, bank_minor: 105_000, fund_minor: 200_001, foreign_cash_count: 0, book_ref: HODAN_BOOK, book_net_minor: 0 });
      expect(answer.body?.data.failed).toEqual([]);
    },
    refuses: [
      { why: "no period", body: {}, status: 400, error: "periodStart and periodEnd are required (YYYY-MM-DD)" },
      { why: "a period that ends before it starts", body: { periodStart: "2026-11-30", periodEnd: "2026-11-01" }, status: 400, error: "periodStart and periodEnd are required (YYYY-MM-DD)" },
      { why: "an Association that is none", params: { associationId: "nonsense" }, status: 400, error: "associationId must be an id" },
      { why: "another Company's Association", params: of("foreign"), status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /associations/:associationId/reconciliations/:reconciliationId/resolve",
    mounts: ["admin"],
    params: { ...of("bakara"), reconciliationId: RECON.october },
    body: { matchedReconciliationId: RECON.later, reason: "A receipt typed twice", correctingDocument: "LRC-2026-00002" },
    status: 201,
    audit: [],
    writes: { assoc_reconciliation_resolutions: "+1" },
    strangers: foreignSays(404, "Not found."),
    saved({ changes }) {
      expect(changes.assoc_reconciliation_resolutions.added[0]).toMatchObject({ company_id: C, association_id: ASSOC.bakara, reconciliation_id: RECON.october, matched_reconciliation_id: RECON.later, reason: "A receipt typed twice", correcting_document: "LRC-2026-00002", resolved_by_id: ADMIN.id });
    },
    refuses: [
      { why: "no document", body: { matchedReconciliationId: RECON.later, reason: "A receipt typed twice" }, status: 400, error: /^\{"correctingDocument":/ },
      { why: "a short reason", body: { matchedReconciliationId: RECON.later, reason: "Fixed", correctingDocument: "LRC-2026-00002" }, status: 400, error: "Say why the mismatch is resolved (at least 10 characters)" },
      { why: "a run that is earlier", body: { matchedReconciliationId: RECON.after, reason: "A receipt typed twice", correctingDocument: "LRC-2026-00002" }, status: 400, error: /^The resolving reconciliation must be a later run/ },
      { why: "a run that matched", params: { ...of("bakara"), reconciliationId: RECON.after }, status: 400, error: "Only a MISMATCH reconciliation is resolved" },
      { why: "one resolved already", params: { ...of("bakara"), reconciliationId: RECON.september }, status: 409, error: "This mismatch is already resolved" },
      { why: "another Association's", params: { ...of("hodan"), reconciliationId: RECON.october }, status: 404, error: "Not found." },
      { why: "another Company's", params: { ...of("bakara"), reconciliationId: RECON.foreign }, status: 404, error: "Not found." },
      { why: "another Company's matched run", body: { matchedReconciliationId: RECON.foreignMatched, reason: "A receipt typed twice", correctingDocument: "LRC-2026-00002" }, status: 404, error: "Not found." },
    ],
  },
];

// ------------------------------------------------------------------ more than one request

const ok = async (answer: Promise<Answer>, status = 200) => {
  const a = await answer;
  expect(a.status, a.text).toBe(status);
  return a;
};
const changesOfRun = async (app: SaveRouteApp, work: () => Promise<unknown>): Promise<Changes> => {
  const before = await app.rows();
  await work();
  return changesOf(before, await app.rows());
};
const HODAN_PATH = `/admin/associations/${ASSOC.hodan}`;
const RUN_PATH = `/admin/assoc/associations/${ASSOC.hodan}/levy-runs`;
const DECEMBER = { periodStart: "2026-12-01" };
const statuses = (answers: Answer[]) => answers.map((a) => a.status).sort();

const also = [
  {
    title: "a levy run asked twice: the second answers that it was issued, and changes nothing",
    async run(app: SaveRouteApp) {
      await ok(app.request(ADMIN, "POST", RUN_PATH, DECEMBER), 201);
      const again = await changesOfRun(app, async () => {
        const answer = await ok(app.request(ADMIN, "POST", RUN_PATH, DECEMBER));
        expect(answer.body).toMatchObject({ message: "This period's levies were already issued; nothing was changed", data: { status: "EXISTS" } });
        expect(answer.body?.data.levies).toHaveLength(4);
      });
      expect(again).toEqual({});
    },
  },
  {
    title: "two levy runs of one period at once: every levy is issued and posted once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("assoc_levy_runs", [0, 1].map(() => () => app.request(ADMIN, "POST", RUN_PATH, DECEMBER)));
        expect(race.waited).toBe(2);
        expect(statuses(race.answers)).toContain(201);
        expect([200, 202]).toContain(statuses(race.answers)[0] === 201 ? statuses(race.answers)[1] : statuses(race.answers)[0]);
      });
      expect(changes.assoc_levy_runs.added).toHaveLength(1);
      expect(changes.assoc_levies.added.reduce((sum, l) => sum + Number(l.amount_minor), 0)).toBe(90_000);
      expect([changes.assoc_levies.added.length, changes.journal_entry.added.length]).toEqual([4, 4]);
    },
  },
  {
    title: "a levy run and the cancellation of its budget at once: one of the two is done, never both",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("assoc_budget_months", [
          () => app.request(ADMIN, "POST", RUN_PATH, DECEMBER),
          () => app.request(ADMIN, "POST", `/admin/assoc/associations/${ASSOC.hodan}/budgets/${made.decBudget}/cancel`, { reason: REASON }),
        ]);
        expect(race.waited).toBe(2);
        expect(race.answers.filter((a) => a.status === 201)).toHaveLength(1);
      });
      expect((changes.assoc_levy_runs?.added.length ?? 0) + (changes.assoc_budget_cancellations?.added.length ?? 0)).toBe(1);
    },
  },
  {
    title: "one payment sent twice at once, for all that is owed: taken once, and the other is refused",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("document_number_counter", [0, 1].map(() => () => app.request(ADMIN, "POST", `${HODAN_PATH}/levy-payments`, { ...PAYMENT, amountMinor: 50_000 })));
        expect(race.waited).toBe(2);
        expect(statuses(race.answers)[0]).toBe(201);
        expect(statuses(race.answers)[1]).toSatisfy((n: number) => n >= 400 && n < 500);
      });
      expect(changes.assoc_levy_payments.added).toHaveLength(1);
      expect(changes.account_transaction.added.map((m) => m.amount)).toEqual([500]);
      expect(changes.journal_entry.added).toHaveLength(1);
    },
  },
  {
    title: "one payment cancelled twice at once: reversed once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("assoc_levy_payments", [0, 1].map(() => () => app.request(ADMIN, "POST", `${HODAN_PATH}/levy-payments/${made.part}/correct`, { reason: REASON })));
        expect([race.waited, ...statuses(race.answers)]).toEqual([2, 200, 409]);
      });
      expect(changes.assoc_levy_payments.changed.map((c) => [c.after.id, c.after.status])).toEqual([[made.part, "CANCELLED"]]);
      expect(changes.account_transaction.added.map((m) => [m.type, m.amount])).toEqual([["DEBIT", 100]]);
      expect([changes.journal_entry.added.length, changes.assoc_levy_reopenings.added.length]).toEqual([1, 1]);
    },
  },
  {
    title: "a payment and its cancellation: every figure of money is as it was, and the levy is owed again",
    async run(app: SaveRouteApp) {
      const before = figures(await app.rows());
      const paid = await ok(app.request(ADMIN, "POST", `${HODAN_PATH}/levy-payments`, PAYMENT), 201);
      expect(figures(await app.rows())).not.toEqual(before);
      await ok(app.request(ADMIN, "POST", `${HODAN_PATH}/levy-payments/${paid.body!.data.id}/correct`, { reason: REASON }));
      expect(figures(await app.rows())).toEqual(before);
      const arrears = await ok(app.request(ADMIN, "GET", `${HODAN_PATH}/arrears`));
      expect(arrears.body!.data.rows.find((r: { personId: string }) => r.personId === PERSON.abdi)).toMatchObject({ openLevies: 2, buckets: { total: 50_000 } });
    },
  },
  {
    title: "one Building ticked twice at once: one period, one Association",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("assoc_building_attachments", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/associations/buildings/${BUILDING.ward}/attachment`, TICK)));
        expect([race.waited, ...statuses(race.answers)]).toEqual([2, 201, 409]);
      });
      expect([changes.assoc_building_attachments.added.length, changes.assoc_associations.added.length, changes.assoc_units.added.length]).toEqual([1, 1, 3]);
    },
  },
  {
    title: "a shared part and a committee term ended twice: the second is refused, and both keep the day they ended",
    async run(app: SaveRouteApp) {
      for (const [what, id, table, says] of [
        ["shared-parts", PART.lift, "assoc_shared_parts", "A shared part is already ended."],
        ["committee", TERM.chair, "assoc_committee_members", "A committee term is already ended."],
      ] as const) {
        const end = (effectiveTo: string, status: number) => ok(app.request(ADMIN, "POST", `/admin/associations/buildings/${BUILDING.lido}/attachment/${what}`, { end: [{ id, effectiveTo }] }), status);
        const changes = await changesOfRun(app, async () => {
          await end("2026-11-01", 200);
          expect(said(await end("2026-12-01", 409))).toBe(says);
        });
        expect(changes[table]).toMatchObject({ added: [], changed: [{ after: { id, effective_to: "2026-11-01T00:00:00" } }] });
      }
    },
  },
  {
    title: "an Association with a Unit two people own: both are read, each with his share",
    async run(app: SaveRouteApp) {
      const { body } = await ok(app.request(ADMIN, "GET", HODAN_PATH));
      expect(body!.data).toMatchObject({ id: ASSOC.hodan, name: "Hodan Owners", moneyAccountId: CASH.hodan, quotaSum: 10_000 });
      const units = (body!.data.units as Array<{ unitNumber: string; quotaBasisPoints: number; owners: Array<{ name: string; ownerShare: number }> }>).map((u) => [u.unitNumber, u.quotaBasisPoints, u.owners.map((o) => `${o.name} ${o.ownerShare}`).sort()]);
      expect(units).toEqual([["H1", 5000, ["Sahra Omar 4000", "Yusuf Ali 6000"]], ["H2", 3000, ["Abdi Warsame 10000"]], ["H3", 2000, ["Gedi Nur 10000"]]]);
    },
  },
  {
    title: "a reconciliation that does not match: its row says why, and the books alarm is raised",
    async run(app: SaveRouteApp) {
      // A levy no run issued and no entry posted.
      await app.insert("assoc_levies", { id: hexId(0x9641), company_id: C, association_id: ASSOC.hodan, levy_run_id: NO_SUCH, unit_id: UNIT.h1, person_id: PERSON.yusuf, levy_number: "LVY-2025-00001", amount_minor: 700, due_date: day("2026-11-05"), period_start: day("2026-11-01"), period_end: day("2026-11-30") });
      const changes = await changesOfRun(app, async () => {
        const answer = await ok(app.request(ADMIN, "POST", `${HODAN_PATH}/reconciliations`, { periodStart: "2026-11-01", periodEnd: "2026-11-30" }), 201);
        expect(answer.body?.data).toMatchObject({ status: "MISMATCH", failed: expect.arrayContaining(["RECEIVABLE", "FUND_LEVIED", "RUN_TOTAL"]) });
      });
      const [row] = changes.assoc_reconciliations.added;
      expect(row).toMatchObject({ status: "MISMATCH", levied_minor: 200_701, fund_minor: 200_001 });
      expect(changes.posting_failure.added).toEqual([expect.objectContaining({ company_id: C, operation: "ASSOC_RECONCILIATION_MISMATCH", source_type: "ASSOC_RECONCILIATION", source_id: row.id })]);
    },
  },
  {
    title: "reminders of another Company's Association: refused, nothing is sent and nothing changes",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        for (const [who, association] of [[ADMIN, ASSOC.foreign], [D_ADMIN, ASSOC.hodan]] as const) {
          const answer = await app.request(who, "POST", `/admin/associations/${association}/arrears/send-reminders`);
          expect([answer.status, said(answer)]).toEqual([500, "Failed sending levy reminders"]);
        }
      });
      expect(changes).toEqual({});
      expect(app.sent).toEqual([]);
    },
  },
];

// ------------------------------------------------------------------ the reads (ADR-060)

/** Every read is asked as another Company's admin, one without the Module, one whose access to it is taken away, a manager of its Building, a tenant and nobody. */
const ASKERS: ReadAsk[] = [
  { why: "another Company's admin", actor: D_ADMIN },
  { why: "the admin of a Company whose Association Management is suspended", actor: S_ADMIN },
  { why: "an admin whose access to the Module is taken away", actor: LOCKED_ADMIN },
  { why: "a manager is refused", actor: MANAGER },
  { why: "a tenant is refused", actor: TENANT_USER },
  { why: "an owner is refused", actor: OWNER_USER },
  { why: "nobody signed in", actor: null },
];
const UNREADABLE = "%E0%A4%A";
/** What a read of one Association is asked beside its own: `query` is the read's usual one. */
const read = (route: string, more: ReadAsk[] = [], params?: Record<string, string>, query?: string): ReadRouteCase => {
  const others: ReadAsk[] = route.includes(":associationId")
    ? [
        { why: "an Association removed", params: of("gone") },
        { why: "another Company's Association", params: of("foreign") },
        { why: "bad input: an Association that is none", params: { associationId: "nonsense" } },
        { why: "bad input: an id that cannot be decoded", params: { associationId: UNREADABLE } },
        { why: "an id that cannot be decoded, asked without the Module", actor: S_ADMIN, params: { associationId: UNREADABLE } },
        { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { associationId: UNREADABLE } },
      ]
    : [];
  const whole = (a: ReadAsk): ReadAsk => ({ ...(query && { query }), ...a, ...((params || a.params) && { params: Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(params ?? {}), ...Object.getOwnPropertyDescriptors(a.params ?? {}) }) as Record<string, string> }) });
  return { route: `GET ${route}`, mounts: ["admin"], asks: [{ why: "the Company's own" }, ...ASKERS, ...others, ...more].map(whole) };
};
const YEAR = "from=2026-10-01&to=2026-12-31";
const HODAN_PARAMS = of("hodan");
const reads: ReadRouteCase[] = [
  read("/associations", [
    { why: "as of a day before the Units joined", query: "asOf=2025-12-31" },
    { why: "bad input: a day that is none", query: "asOf=nonsense" },
  ]),
  // The joint owners of one Unit come in no fixed order, so the Hodan Owners, who have two, are read in `also`.
  read("/associations/:associationId", [
    { why: "one with a Unit that has no Owner", params: of("bakara") },
    { why: "as of a day before the Units joined", query: "asOf=2025-12-31" },
    { why: "bad input: a day that is none", query: "asOf=nonsense" },
  ], of("lido")),
  read("/associations/:associationId/building-attachments", [
    { why: "one with shared parts and a committee", params: of("lido") },
    { why: "one with no Building period", params: of("bakara") },
  ], HODAN_PARAMS),
  read("/associations/:associationId/period-owners", [
    { why: "one whose Units have no Owner", params: of("bakara") },
    { why: "bad input: no period", query: "" },
    { why: "bad input: a period that ends before it starts", query: "periodStart=2026-10-31&periodEnd=2026-10-01" },
  ], HODAN_PARAMS, "periodStart=2026-10-01&periodEnd=2026-10-31"),
  read("/associations/:associationId/levy-payments", [
    { why: "of one owner", query: `personId=${PERSON.yusuf}` },
    { why: "the cancelled left out", query: "includeCancelled=false" },
    { why: "of another Company's person", query: `personId=${PERSON.foreign}` },
    { why: "one with no payment", params: of("bakara") },
  ], HODAN_PARAMS),
  read("/associations/:associationId/levy-payments/:levyPaymentId/receipt", [
    { why: "of a payment cancelled", params: madeIds({}, { levyPaymentId: "cancelled" }) },
    { why: "of a payment that was more than was owed", params: madeIds({}, { levyPaymentId: "gateway" }) },
    { why: "of another Association's payment", params: madeIds(of("bakara"), { levyPaymentId: "paid" }) },
    { why: "of another Company's payment", params: madeIds({}, { levyPaymentId: "foreignPayment" }) },
    { why: "of another Company's payment, in its own Association", params: madeIds(of("foreign"), { levyPaymentId: "foreignPayment" }) },
    { why: "bad input: a payment that is none", params: { levyPaymentId: "nonsense" } },
    { why: "bad input: a payment that cannot be decoded", params: { levyPaymentId: UNREADABLE } },
  ], madeIds(HODAN_PARAMS, { levyPaymentId: "paid" })),
  read("/associations/:associationId/arrears", [
    { why: "as of a day before the second was due", query: "asOf=2026-11-01" },
    { why: "one whose two owners owe one levy each", params: of("bakara") },
    { why: "bad input: a day that is none", query: "asOf=nonsense" },
  ], HODAN_PARAMS),
  read("/associations/:associationId/owners/:personId/statement", [
    { why: "of an owner whose payment was cancelled", params: { personId: PERSON.gedi } },
    { why: "of an owner in credit", params: { personId: PERSON.sahra } },
    { why: "with an opening balance", query: "from=2026-11-01&to=2026-11-30" },
    { why: "of a person who owns nothing there", params: { personId: PERSON.ilhan } },
    { why: "of another Company's person", params: { personId: PERSON.foreign } },
    { why: "of another Company's person, in its own Association", params: { ...of("foreign"), personId: PERSON.foreign } },
    { why: "bad input: a person that is none", params: { personId: "nonsense" } },
    { why: "bad input: a person that cannot be decoded", params: { personId: UNREADABLE } },
    { why: "bad input: no period", query: "" },
    { why: "bad input: a period that ends before it starts", query: "from=2026-12-31&to=2026-10-01" },
  ], { ...HODAN_PARAMS, personId: PERSON.abdi }, YEAR),
  read("/associations/:associationId/statement", [
    { why: "one short of its budget by the Units with no Owner", params: of("bakara") },
    { why: "of a period with no levy", query: "from=2026-01-01&to=2026-01-31" },
    { why: "bad input: no period", query: "" },
    { why: "bad input: a day that is none", query: "from=2026-13-01&to=2026-12-31" },
  ], HODAN_PARAMS, YEAR),
  read("/associations/:associationId/reconciliations", [{ why: "one never reconciled", params: HODAN_PARAMS }], of("bakara")),
  read("/associations/:associationId/reconciliations/unresolved", [{ why: "one never reconciled", params: HODAN_PARAMS }], of("bakara")),
  read("/assoc/associations/:associationId/budgets", [{ why: "one with a budget cancelled", params: of("bakara") }], HODAN_PARAMS),
  read("/assoc/associations/:associationId/levies", [
    { why: "of one period", query: "periodStart=2026-10-01" },
    { why: "of one owner", query: `personId=${PERSON.gedi}` },
    { why: "of one Unit", query: `unitId=${UNIT.h1}` },
    { why: "of another Company's Unit", query: `unitId=${UNIT.foreign}` },
    { why: "bad input: a period that is none", query: "periodStart=nonsense" },
  ], HODAN_PARAMS),
  read("/assoc/associations/:associationId/levy-exclusions", [
    { why: "of one period", query: "periodStart=2026-12-01" },
    { why: "one with none", params: HODAN_PARAMS },
    { why: "bad input: a period that is none", query: "periodStart=2026-02-30" },
  ], of("bakara")),
  read("/assoc/associations/:associationId/levies/:levyId/notice", [
    { why: "of a levy paid", params: madeIds({}, { levyId: "yusufOct" }) },
    { why: "of another Association's levy", params: madeIds(of("bakara"), { levyId: "abdiOct" }) },
    { why: "of another Company's levy", params: madeIds({}, { levyId: "foreignLevy" }) },
    { why: "of another Company's levy, in its own Association", params: madeIds(of("foreign"), { levyId: "foreignLevy" }) },
    { why: "bad input: a levy that is none", params: { levyId: "nonsense" } },
    { why: "bad input: a levy that cannot be decoded", params: { levyId: UNREADABLE } },
  ], madeIds(HODAN_PARAMS, { levyId: "abdiOct" })),
];

const refused = "Access denied. Insufficient permissions.";
proveSaveRoutes({
  name: "associations",
  group: /^\w+ \/api\/v1\/admin\/(associations|assoc)(\/|$)/,
  mounts: {
    admin: {
      actor: ADMIN,
      strangers: [
        { who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: NOT_FOUND },
        { who: NO_MODULE, actor: S_ADMIN, status: 403, error: "This needs the Association Management module." },
        { who: "an admin whose access to the Module is taken away", actor: LOCKED_ADMIN, status: 403, error: "Ask your administrator for access to the Association Management module." },
        { who: "a manager", actor: MANAGER, status: 403, error: refused },
        { who: "a tenant", actor: TENANT_USER, status: 403, error: refused },
        { who: "an owner", actor: OWNER_USER, status: 403, error: refused },
        { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." },
      ],
    },
  },
  seed,
  cases,
  also,
  named: {},
  reads: {
    recording: path.join(__dirname, "__recordings__", "assoc-reads.json"),
    cases: reads,
    named: { "GET /api/v1/admin/associations/buildings/:buildingId/attachments": "Moved by issue #110: src/gateway/business-doors-handover.test.ts proves it." },
  },
});
