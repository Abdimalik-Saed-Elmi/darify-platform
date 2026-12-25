/**
 * THE SAVE ROUTES AND THE READS OF REAL ESTATE SALES, ON A REAL POSTGRESQL: a Building put into sales and taken out, the
 * listings, the deals with their deposits, the double-sale holds, the title chains with their evidence, and the Units in sales
 * inventory.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. After the cases, `also` proves what takes more than
 * one request.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { afterAll, expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { booked, changesOf, day, proveSaveRoutes, said, Upload, type Actor, type SaveRouteApp, type SaveRouteCase, type Snapshot } from "@/test-support/pg-save-routes";

// The deployment releases the Module: the first question its gate asks.
const released = process.env.ENABLED_MODULES;
process.env.ENABLED_MODULES = "sales";
afterAll(() => {
  if (released === undefined) delete process.env.ENABLED_MODULES;
  else process.env.ENABLED_MODULES = released;
});

const C = hexId(0xc1c); // Hamar Homes
const D = hexId(0xd1c); // another Company
const S = hexId(0xe1c); // a Company whose Real Estate is suspended
const R = hexId(0xf1c); // a Company switched off, which may read and not write
const login = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa300 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = login(1, "Ahmed", "ADMIN", C); // opened every deal
const SECOND_ADMIN = login(2, "Sahra", "ADMIN", C); // worked on none of them
const THIRD_ADMIN = login(3, "Nuur", "ADMIN", C); // a login with no Person
const MANAGER = login(4, "Hassan", "MANAGER", C); // of HODAN
const TENANT_USER = login(5, "Amina", "TENANT", C);
const D_ADMIN = login(6, "Farah", "ADMIN", D);
const S_ADMIN = login(7, "Jama", "ADMIN", S);
const OWNER_USER = login(8, "Yusuf", "PROPERTY_OWNER", C);
const R_ADMIN = login(9, "Hibo", "ADMIN", R);

const HODAN = hexId(0xb31); // in sales
const BAKARA = hexId(0xb32); // not in sales yet
const EMPTY = hexId(0xb33); // no Units
const D_BUILDING = hexId(0xb34);
const DAYAX = hexId(0xb35); // in sales, with nothing open: it can be taken out
const HODAN_PERIOD = hexId(0xb41);
const DAYAX_PERIOD = hexId(0xb42);
const PERSON = {
  seller: hexId(0x3301), buyer: hexId(0x3302), second: hexId(0x3303), stranger: hexId(0x3304), ahmed: hexId(0x3305), sahra: hexId(0x3306),
  foreignSeller: hexId(0x3307), foreignBuyer: hexId(0x3308),
};

/** One Unit for each state a sale can be in, so that no deal is another's double sale. */
const NUMBERS = { free: "101", draft: "102", listed: "103", offer: "104", reserved: "105", closing: "106", bare: "107", held: "108", sold: "109", back: "110", none: "111", b1: "B1", b2: "B2", foreign: "201", e1: "E1", e2: "E2", e3: "E3", foreignTitled: "202" } as const;
type Key = keyof typeof NUMBERS;
const KEYS = Object.keys(NUMBERS) as Key[];
const ids = (from: number) => Object.fromEntries(KEYS.map((k, i) => [k, hexId(from + i)])) as Record<Key, string>;
const UNIT = ids(0x1301);
const ITEM = ids(0x1401);
const LISTING = ids(0x1501);
const DEAL = ids(0x1601);
const CHAIN = ids(0x1701);
const LINK = ids(0x1801);
const companyOf = (k: Key) => (k === "foreign" || k === "foreignTitled" ? D : C);
const buildingOf = (k: Key) => (companyOf(k) === D ? D_BUILDING : k === "b1" || k === "b2" ? BAKARA : k === "e1" || k === "e2" || k === "e3" ? DAYAX : HODAN);
/** In no sales inventory. */
const OUTSIDE: Key[] = ["none", "b1", "b2", "e3"];
const CASH = { bank: hexId(0x8311), till: hexId(0x8312), foreign: hexId(0x8313) };
const PAPER = hexId(0x8411);
/** Papers no deal holds: one stored for anyone to read, and another Company's. */
const LOOSE = { open: hexId(0x8412), foreign: hexId(0x8413) };
const ADDRESS = { foreign: hexId(0x8511) };
const made = { hold: "", oldHold: "", foreignHold: "" };
const madeHold = (of: keyof typeof made) => ({ get holdId() { return made[of]; } }) as Record<string, string>;

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"], [S, "Jazeera Homes"], [R, "Warta Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: id !== R, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "sales", source: "plan", status: id === S ? "suspended" : "active", starts_on: day("2026-01-01"), ...at });
  }
  for (const u of [ADMIN, SECOND_ADMIN, THIRD_ADMIN, MANAGER, TENANT_USER, OWNER_USER, D_ADMIN, S_ADMIN, R_ADMIN]) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, ...at });
  }
  for (const [id, company_id, name, extra] of [
    [PERSON.seller, C, "Hodan Yusuf", { id_type: "NATIONAL_ID", national_id: "SO-1001" }],
    [PERSON.buyer, C, "Abdi Warsame", { id_type: "NATIONAL_ID", national_id: "SO-1002" }],
    [PERSON.second, C, "Faduma Ali", { id_type: "NATIONAL_ID", national_id: "SO-1003" }],
    [PERSON.stranger, C, "Omar Jama", { id_type: "NATIONAL_ID", national_id: "SO-1004" }],
    [PERSON.ahmed, C, "Ahmed Nur", { user_id: ADMIN.id, national_id: "SO-1005" }],
    [PERSON.sahra, C, "Sahra Nur", { user_id: SECOND_ADMIN.id, national_id: "SO-1006" }],
    [PERSON.foreignSeller, D, "Ilhan Farah", {}],
    [PERSON.foreignBuyer, D, "Khadra Farah", {}],
  ] as const) await add("core_persons", { id, company_id, kind: "INDIVIDUAL", origin: "RECORDED", name, ...extra, ...at });
  for (const [id, company_id, name] of [[HODAN, C, "Hodan Towers"], [BAKARA, C, "Bakara Plaza"], [EMPTY, C, "Empty Plot"], [DAYAX, C, "Dayax Court"], [D_BUILDING, D, "Lido House"]]) await add("building", { id, company_id, name, ...at });
  await add("staff_assignment", { id: HODAN, company_id: C, user_id: MANAGER.id, building_id: HODAN, role: "MANAGER", is_active: true, ...at });
  await add("sales_building_attachments", {
    id: HODAN_PERIOD, company_id: C, building_id: HODAN, effective_from: day("2026-09-01"), open_slot: "OPEN", sell_mode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", cost_minor: 50_000_000, currency: "USD",
    owner_person_id: PERSON.seller, owner_origin: "RECORDED", attached_by_user_id: ADMIN.id, ...at,
  });
  await add("sales_building_attachments", {
    id: DAYAX_PERIOD, company_id: C, building_id: DAYAX, effective_from: day("2026-10-01"), open_slot: "OPEN", sell_mode: "UNIT_BY_UNIT", capacity: "AGENT", currency: "USD",
    owner_person_id: PERSON.second, owner_origin: "RECORDED", attached_by_user_id: ADMIN.id, ...at,
  });
  for (const key of KEYS) {
    await add("unit", { id: UNIT[key], company_id: companyOf(key), building_id: buildingOf(key), unit_number: NUMBERS[key], floor_number: 1, ...at });
    if (OUTSIDE.includes(key)) continue;
    await add("sales_inventory_items", { id: ITEM[key], company_id: companyOf(key), unit_id: UNIT[key], effective_from: day("2026-09-01"), attached_by_user_id: ADMIN.id, ...at });
  }
  // 102 is let until next October: its listing is sold subject to that tenancy.
  await add("lease", { id: UNIT.draft, company_id: C, unit_id: UNIT.draft, status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2027-10-31"), rent_amount: 300, billing_period_months: 1, currency: "USD", ...at });

  // The listings, a day apart, so that a list has one order.
  let n = 0;
  const listing = (key: Key, state: string, price: number, extra: object = {}) => {
    const created_at = new Date(day("2026-10-01").getTime() + n++ * 86_400_000);
    return add("sales_listings", { id: LISTING[key], company_id: companyOf(key), unit_id: UNIT[key], sales_inventory_item_id: ITEM[key], asking_price_minor: price, currency: "USD", state, state_changed_at: created_at, listed_at: state === "DRAFT" ? null : created_at, created_by_user_id: ADMIN.id, created_at, ...at, ...extra });
  };
  await listing("draft", "DRAFT", 9_500_000, { available_from: day("2027-11-01"), notes: "Let until October" });
  await listing("listed", "LISTED", 10_000_000);
  for (const key of ["offer", "reserved", "closing", "bare", "held", "foreign"] as const) await listing(key, "LISTED", 10_000_000 + n * 100_000);
  await listing("sold", "SOLD", 11_000_000);
  await listing("back", "WITHDRAWN", 8_000_000);

  // Who holds the title: the seller, bought a year apart; another person holds 108. 107, 109 and D's have no chain.
  for (const [i, [key, owner]] of ([["listed", PERSON.seller], ["offer", PERSON.seller], ["reserved", PERSON.seller], ["closing", PERSON.seller], ["held", PERSON.stranger]] as const).entries()) {
    await add("sales_title_chains", { id: CHAIN[key], company_id: C, unit_id: UNIT[key], plot_number: `HT-${NUMBERS[key]}`, created_by_user_id: ADMIN.id, ...at });
    await add("sales_title_links", { id: LINK[key], company_id: C, title_chain_id: CHAIN[key], sequence: 1, owner_person_id: owner, acquired_on: day(`${2015 + i}-03-01`), recorded_by_user_id: ADMIN.id });
  }
  await add("sales_title_chains", { id: CHAIN.foreignTitled, company_id: D, unit_id: UNIT.foreignTitled, plot_number: "LH-202", created_by_user_id: D_ADMIN.id, ...at });
  await add("sales_title_links", { id: LINK.foreignTitled, company_id: D, title_chain_id: CHAIN.foreignTitled, sequence: 1, owner_person_id: PERSON.foreignSeller, acquired_on: day("2016-05-01"), recorded_by_user_id: D_ADMIN.id });
  await add("core_addresses", { id: ADDRESS.foreign, company_id: D, line: "Lido road 2", city: "Mogadishu", ...at });

  // The deals: each an offer first, a day apart.
  let m = 0;
  for (const [key, price] of [["offer", 9_000_000], ["reserved", 9_100_000], ["closing", 9_200_000], ["bare", 9_300_000], ["held", 9_400_000], ["foreign", 9_500_000], ["sold", 9_600_000]] as const) {
    const created_at = new Date(day("2026-11-01").getTime() + m++ * 86_400_000);
    const own = key !== "foreign";
    const by = own ? ADMIN : D_ADMIN;
    await add("sales_deals", {
      id: DEAL[key], company_id: companyOf(key), listing_id: LISTING[key], unit_id: UNIT[key], buyer_person_id: own ? PERSON.buyer : PERSON.foreignBuyer, seller_person_id: own ? PERSON.seller : PERSON.foreignSeller,
      state: key === "sold" ? "CLOSED" : "OFFER", offer_price_minor: price, currency: "USD", state_changed_at: created_at, created_by_id: by.id, created_at, ...at,
    });
    await add("sales_deal_events", { id: DEAL[key], company_id: companyOf(key), deal_id: DEAL[key], kind: "TRANSITION", from_state: "LISTED", to_state: "OFFER", occurred_at: created_at, by_user_id: by.id, facts: { effect: "NONE", offerPriceMinor: price }, created_at });
  }
  await add("document", { id: PAPER, company_id: C, unit_id: UNIT.sold, building_id: HODAN, name: "Transfer deed", file_name: "deed.pdf", type: "SALES_TRANSFER_DEED", url: "https://storage.example.invalid/private/deed.pdf", file_size: 1024, file_type: "application/pdf", uploaded_by_id: ADMIN.id, visibility: "PRIVATE", ...at });
  await add("document", { id: LOOSE.open, company_id: C, building_id: HODAN, name: "Brochure", file_name: "brochure.pdf", type: "OTHER", url: "https://storage.example.invalid/brochure.pdf", file_size: 1024, file_type: "application/pdf", uploaded_by_id: ADMIN.id, ...at });
  await add("document", { id: LOOSE.foreign, company_id: D, building_id: D_BUILDING, name: "Deed of 202", file_name: "deed.pdf", type: "TITLE_SALE_DEED", url: "https://storage.example.invalid/private/foreign.pdf", file_size: 1024, file_type: "application/pdf", uploaded_by_id: D_ADMIN.id, visibility: "PRIVATE", ...at });
  await add("sales_deal_documents", { id: PAPER, company_id: C, deal_id: DEAL.sold, document_id: PAPER, kind: "TRANSFER_DEED", by_user_id: ADMIN.id, attached_at: day("2026-11-09") });

  for (const [id, company_id, name, type] of [[CASH.bank, C, "Main bank", "BANK"], [CASH.till, C, "Office cash", "CASH"], [CASH.foreign, D, "Lido bank", "BANK"]]) await add("account", { id, company_id, name, type, balance: 0, ...at });
  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  for (const company of [C, D]) await ensureChartOfAccounts(prisma, company);

  // Three deposits held in the bank: 5,000 on 105, 8,000 on 106 and 3,000 on 108; the last two are closing.
  const deals = await import("@/business/sales/deal.service");
  const by = { companyId: C, byUserId: ADMIN.id };
  for (const [key, depositMinor] of [["reserved", 500_000], ["closing", 800_000], ["held", 300_000]] as const) await deals.reserve({ ...by, dealId: DEAL[key], depositMinor, moneyAccountId: CASH.bank, occurredAt: "2026-11-15" });
  for (const key of ["closing", "held"] as const) await deals.startClosing({ ...by, dealId: DEAL[key], occurredAt: "2026-11-25" });
  await app.raw.$executeRawUnsafe(`UPDATE sales_deal_events SET created_at = occurred_at`); // the order they are read in

  // The holds: 108's, whose seller does not hold the title, is open; 109's and D's have no chain, and 109's was upheld.
  const { assertNoDoubleSale, DoubleSaleBlocked, resolveDoubleSaleHold } = await import("@/business/sales/double-sale");
  for (const [name, companyId, dealId, now] of [["oldHold", C, DEAL.sold, "2026-11-08"], ["foreignHold", D, DEAL.foreign, "2026-11-20"], ["hold", C, DEAL.held, "2026-12-01"]] as const) {
    const blocked = await assertNoDoubleSale(prisma as never, { companyId, dealId }, { byUserId: companyId === C ? ADMIN.id : D_ADMIN.id, now: day(now) }).catch((e) => e);
    if (!(blocked instanceof DoubleSaleBlocked)) throw blocked;
    made[name] = blocked.hold.id;
  }
  await resolveDoubleSaleHold(prisma as never, { companyId: C, holdId: made.oldHold, outcome: "UPHELD", note: "The buyer had bought another flat already", resolvedOn: day("2026-11-10"), resolvedByUserId: SECOND_ADMIN.id });
}

// ------------------------------------------------------------------ the requests

const FOREIGN_ADMIN = "another Company's admin";
const NO_SALES_ADMIN = "the admin of a Company whose Real Estate is suspended";
const foreignSays = (status: number, error: string | RegExp) => ({ [FOREIGN_ADMIN]: [status, error] }) as Record<string, [number, string | RegExp]>;
const NONE = hexId(0xffff);
const READ_ONLY = "Your company account is in read-only mode. Contact your administrator to renew or reactivate.";
const NOTE = "The parties showed the deed: Omar sold it to Hodan in May";
const CLEARED = { outcome: "CLEARED", note: NOTE, resolvedOn: "2026-12-05" };
const NEW_PERIOD = { effectiveFrom: "2026-12-01", ownerPersonId: PERSON.seller, sellMode: "UNIT_BY_UNIT", capacity: "AGENT", costMinor: 40_000_000, askingPriceMinor: 60_000_000, description: "Two flats" };
const NEW_LISTING = { unitId: UNIT.free, askingPriceMinor: 12_500_050, availableFrom: "2027-01-01", notes: "Corner flat", state: "LISTED" };
const NEW_OFFER = { listingId: LISTING.listed, buyerPersonId: PERSON.buyer, sellerPersonId: PERSON.seller, offerPriceMinor: 9_800_000, occurredAt: "2026-12-08", note: "By phone" };

const NO_DEAL = foreignSays(404, "Deal not found");
const RESERVE = { depositMinor: 450_000, moneyAccountId: CASH.till, agreedPriceMinor: 8_950_000, occurredAt: "2026-12-05", note: "Paid at the office" };
const CORRECTION = { depositMinor: 600_000, note: "Typed 5,000 for 6,000", occurredAt: "2026-12-05" };
const CASH_MOVED = { account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" };
const SIGNED = { field: "file", name: "agreement.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4 signed agreement") };

const NO_BUILDING = foreignSays(404, "Building not found");
const NO_UNIT = foreignSays(404, "Unit not found");
const NO_CHAIN = foreignSays(404, "Title chain not found");
const DEED = { field: "file", name: "deed-1998.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4 made-up title deed") };
const HAWA = { identity: { name: "Hawa Elmi", idType: "NATIONAL_ID", nationalId: "SO-2001", phone: "+252615550301" } };
const NEW_LINK = { owner: HAWA, acquiredOn: "2021-06-15", acquiredOnPrecision: "MONTH", acquiredBy: "INHERITANCE", note: "From her father" };
const NEW_CHAIN = { plotNumber: "HT-101", parcelNumber: "P-7", plotDescription: "Corner plot", latitude: 2.0412, longitude: 45.3421, coordinateAccuracyM: 5, address: { line: "Maka al-Mukarama 12", city: "Mogadishu" } };
/** The holders of a whole Building's title: Hawa, new to the records, and then the seller. */
const BUILDING_CHAIN = {
  plotNumber: "HT-0", parcelNumber: "P-1", latitude: 2.0412, longitude: 45.3421,
  links: [{ owner: HAWA, acquiredOn: "1998-02-01", relinquishedOn: "2015-02-28" }, { owner: { personId: PERSON.seller }, acquiredOn: "2015-02-28" }],
};
const WITNESSED = { kind: "WITNESS", documentId: PAPER, linkSequence: 1, person: { identity: { name: "Cali Dhuux", idType: "NATIONAL_ID", nationalId: "SO-2002" } }, issuedOn: "2026-11-20", reference: "W-1", note: "Saw the deed signed" };
/** The Units of HODAN by what a Building's title chain finds: five have a chain, six have none. */
const TITLED: Key[] = ["listed", "offer", "reserved", "closing", "held"];
const UNTITLED: Key[] = ["free", "draft", "bare", "sold", "back", "none"];
const unitsOf = (keys: Key[]) => keys.map((k) => UNIT[k]).sort();
const unitIds = (rows: Array<Record<string, unknown>>) => rows.map((r) => String(r.unitId ?? r.unit_id)).sort();

/** What the deals of each Company hold of their buyers' money is what Buyer Deposits Held (2050) holds. */
function depositFaults(rows: Snapshot): string[] {
  return [C, D].flatMap((company) => {
    const held = rows.sales_deals.filter((d) => d.company_id === company && !d.deposit_outcome).reduce((n, d) => n + Number(d.deposit_minor), 0);
    const accounts = new Set((rows.ledger_account ?? []).filter((l) => l.company_id === company && l.code === "2050").map((l) => l.id));
    const booked = (rows.journal_line ?? []).filter((l) => accounts.has(l.ledger_account_id)).reduce((n, l) => n + Math.round((Number(l.credit ?? 0) - Number(l.debit ?? 0)) * 100), 0);
    return held === booked ? [] : [`${company}: the deals hold ${held}, account 2050 holds ${booked} (cents)`];
  });
}

const adminCases: Array<Omit<SaveRouteCase, "mounts">> = [
  // ------------------------------------------------------------------ a Building in sales
  {
    route: "POST /sales/buildings/:buildingId/attachment",
    params: { buildingId: BAKARA },
    body: NEW_PERIOD,
    status: 201,
    audit: { action: "CREATE", entity_type: "SALES_BUILDING_ATTACHMENT", user_id: ADMIN.id },
    writes: { sales_building_attachments: "+1", sales_inventory_items: "+2", core_unit_events: "+2" },
    strangers: foreignSays(404, "Building not found"),
    saved({ changes, answer }) {
      const [period] = changes.sales_building_attachments.added;
      expect(period).toMatchObject({ id: answer.body?.data.attachment.id, company_id: C, building_id: BAKARA, open_slot: "OPEN", effective_to: null, sell_mode: "UNIT_BY_UNIT", capacity: "AGENT", cost_minor: 40_000_000, asking_price_minor: 60_000_000, currency: "USD", owner_person_id: PERSON.seller, owner_origin: "RECORDED", attached_by_user_id: ADMIN.id });
      expect(changes.sales_inventory_items.added.map((i) => i.unit_id).sort()).toEqual([UNIT.b1, UNIT.b2]);
      expect(answer.body?.data.attachedUnitIds.sort()).toEqual([UNIT.b1, UNIT.b2]);
    },
    refuses: [
      { why: "no seller", body: { ...NEW_PERIOD, ownerPersonId: undefined }, status: 409, error: /^Name this building's seller\./ },
      { why: "a seller and the Company at once", body: { ...NEW_PERIOD, companyOwnsIt: true }, status: 409, error: /not both\.$/ },
      { why: "another Company's Person as the seller", body: { ...NEW_PERIOD, ownerPersonId: PERSON.foreignSeller }, status: 409, error: /^That seller is not on this company's records\./ },
      { why: "a date that is none", body: { ...NEW_PERIOD, effectiveFrom: "2026-02-30" }, status: 400, error: /^\{"effectiveFrom":/ },
      { why: "a cost below nothing", body: { ...NEW_PERIOD, costMinor: -1 }, status: 400, error: /^\{"costMinor":/ },
      { why: "a Unit of another Building", body: { ...NEW_PERIOD, unitIds: [UNIT.free] }, status: 409, error: "These are not in this building: unit 101." },
      { why: "another Company's Unit, which is not named", body: { ...NEW_PERIOD, unitIds: [UNIT.foreign] }, status: 409, error: `These are not in this building: an unknown unit (${UNIT.foreign}).` },
      { why: "a Building already in sales", params: { buildingId: HODAN }, status: 409, error: "This building is already in Real Estate. End that period first." },
      { why: "a Building with no Units", params: { buildingId: EMPTY }, status: 409, error: "This building has no units yet, so there is nothing to put into sales." },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "PATCH /sales/buildings/:buildingId/attachment",
    params: { buildingId: HODAN },
    body: { costMinor: 55_000_000, askingPriceMinor: 90_000_000, ownerPersonId: PERSON.stranger, offerTerms: "Half now" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "SALES_BUILDING_ATTACHMENT", entity_id: HODAN_PERIOD, description: "Building's seller changed to Omar Jama" },
    writes: { sales_building_attachments: "~1" },
    strangers: foreignSays(404, "Building not found"),
    saved({ changes }) {
      const [{ before, after }] = changes.sales_building_attachments.changed;
      expect(after).toMatchObject({ id: HODAN_PERIOD, cost_minor: 55_000_000, asking_price_minor: 90_000_000, owner_person_id: PERSON.stranger, offer_terms: "Half now", currency: "USD", effective_to: null });
      expect(changes.audit_log.added[0].old_data).toMatchObject({ costMinor: before.cost_minor, ownerPersonId: PERSON.seller });
    },
    refuses: [
      { why: "nothing to change", body: {}, status: 400, error: /At least one field is required/ },
      { why: "a currency", body: { currency: "EUR" }, status: 400, error: /currency/ },
      { why: "another Company's Person as the seller", body: { ownerPersonId: PERSON.foreignSeller }, status: 409, error: /^That seller is not on this company's records\./ },
      { why: "a Building not in sales", params: { buildingId: BAKARA }, status: 409, error: "This building is not in Real Estate." },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  // ------------------------------------------------------------------ listings
  {
    route: "POST /sales/listings",
    body: NEW_LISTING,
    status: 201,
    audit: { action: "CREATE", entity_type: "SALES_LISTING", description: "Listing created" },
    writes: { sales_listings: "+1" },
    strangers: foreignSays(409, "This unit is not in sales inventory. Add it to sales inventory first."),
    saved({ changes, answer }) {
      expect(changes.sales_listings.added[0]).toMatchObject({ id: answer.body?.data.id, company_id: C, unit_id: UNIT.free, sales_inventory_item_id: ITEM.free, asking_price_minor: 12_500_050, currency: "USD", state: "LISTED", notes: "Corner flat", created_by_user_id: ADMIN.id });
      expect(changes.sales_listings.added[0].listed_at).not.toBeNull();
      expect(answer.body?.data).toMatchObject({ possession: "VACANT_POSSESSION", tenancyEndsOn: null });
    },
    refuses: [
      { why: "no Unit", body: { ...NEW_LISTING, unitId: undefined }, status: 400, error: /^\{"unitId":/ },
      { why: "a price with half a cent", body: { ...NEW_LISTING, askingPriceMinor: 100.5 }, status: 400, error: '{"askingPriceMinor":["The asking price must be a whole number of cents"]}' },
      { why: "a price of nothing", body: { ...NEW_LISTING, askingPriceMinor: 0 }, status: 400, error: /^\{"askingPriceMinor":/ },
      { why: "a state only a deal gives", body: { ...NEW_LISTING, state: "SOLD" }, status: 400, error: /^\{"state":/ },
      { why: "a Unit that has an open listing", body: { ...NEW_LISTING, unitId: UNIT.draft }, status: 409, error: "This unit already has an open listing." },
      { why: "a Unit not in sales", body: { ...NEW_LISTING, unitId: UNIT.none }, status: 409, error: "This unit is not in sales inventory. Add it to sales inventory first." },
      { why: "another Company's Unit", body: { ...NEW_LISTING, unitId: UNIT.foreign }, status: 409, error: "This unit is not in sales inventory. Add it to sales inventory first." },
    ],
  },
  {
    route: "PATCH /sales/listings/:listingId",
    params: { listingId: LISTING.draft },
    body: { askingPriceMinor: 9_750_000, availableFrom: null, notes: "Price raised" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "SALES_LISTING", entity_id: LISTING.draft, description: "Listing updated" },
    writes: { sales_listings: "~1" },
    saved({ changes, answer }) {
      expect(changes.sales_listings.changed[0].after).toMatchObject({ id: LISTING.draft, asking_price_minor: 9_750_000, available_from: null, notes: "Price raised", state: "DRAFT" });
      expect(answer.body?.data).toMatchObject({ possession: "SUBJECT_TO_TENANCY", tenancyEndsOn: "2027-10-31T00:00:00.000Z" });
    },
    refuses: [
      { why: "nothing to change", body: {}, status: 400, error: /At least one field is required/ },
      { why: "a field that is none", body: { state: "SOLD" }, status: 400, error: /state/ },
      { why: "the price while a deal holds it", params: { listingId: LISTING.reserved }, status: 409, error: "The asking price cannot change while an offer is being considered. Let the offer close or fall through first." },
      { why: "the price of a Unit sold", params: { listingId: LISTING.sold }, status: 409, error: "The asking price cannot change once the unit is sold." },
      { why: "another Company's listing", params: { listingId: LISTING.foreign }, status: 404, error: "Listing not found" },
      { why: "a listing that is none", params: { listingId: NONE }, status: 404, error: "Listing not found" },
    ],
  },
  {
    route: "POST /sales/listings/:listingId/state",
    params: { listingId: LISTING.draft },
    body: { to: "LISTED" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "SALES_LISTING", entity_id: LISTING.draft, description: "Listing listed" },
    writes: { sales_listings: "~1" },
    saved({ changes }) {
      const [{ before, after }] = changes.sales_listings.changed;
      expect([before.state, before.listed_at, after.state]).toEqual(["DRAFT", null, "LISTED"]);
      expect(after.listed_at).toBe(after.state_changed_at);
    },
    refuses: [
      { why: "a state only a deal gives", body: { to: "SOLD" }, status: 400, error: /^\{"to":/ },
      { why: "one already listed", params: { listingId: LISTING.listed }, status: 409, error: "A listing cannot move from Listed to Listed." },
      { why: "one a deal holds", params: { listingId: LISTING.reserved }, body: { to: "WITHDRAWN" }, status: 409, error: "A listing cannot move from Under offer to Withdrawn." },
      { why: "one a deal holds, back on the market", params: { listingId: LISTING.reserved }, status: 409, error: "A listing cannot move from Under offer to Listed. Only a deal can make that change." },
      { why: "one sold", params: { listingId: LISTING.sold }, status: 409, error: "A listing cannot move from Sold to Listed." },
      { why: "another Company's listing", params: { listingId: LISTING.foreign }, status: 404, error: "Listing not found" },
    ],
  },
  // ------------------------------------------------------------------ a deal's offer
  {
    route: "POST /sales/deals",
    body: NEW_OFFER,
    status: 201,
    audit: [],
    writes: { sales_deals: "+1", sales_deal_events: "+1" },
    saved({ changes, answer }) {
      const [deal] = changes.sales_deals.added;
      expect(deal).toMatchObject({ id: answer.body?.data.id, company_id: C, listing_id: LISTING.listed, unit_id: UNIT.listed, buyer_person_id: PERSON.buyer, seller_person_id: PERSON.seller, state: "OFFER", offer_price_minor: 9_800_000, agreed_price_minor: null, deposit_minor: 0, currency: "USD", version: 0, created_by_id: ADMIN.id });
      expect(changes.sales_deal_events.added[0]).toMatchObject({ deal_id: deal.id, kind: "TRANSITION", from_state: "LISTED", to_state: "OFFER", by_user_id: ADMIN.id, note: "By phone", facts: { effect: "NONE", offerPriceMinor: 9_800_000, askingPriceMinor: 10_000_000 } });
      expect(String(changes.sales_deal_events.added[0].occurred_at)).toMatch(/^2026-12-08/);
    },
    refuses: [
      { why: "no listing", body: { ...NEW_OFFER, listingId: undefined }, status: 400, error: "Choose the listing" },
      { why: "no buyer", body: { ...NEW_OFFER, buyerPersonId: undefined }, status: 400, error: "Choose the buyer" },
      { why: "a price that is none", body: { ...NEW_OFFER, offerPriceMinor: 10.5 }, status: 400, error: "The offer price must be a whole, positive amount in minor units (cents)" },
      { why: "the buyer as the seller", body: { ...NEW_OFFER, sellerPersonId: PERSON.buyer }, status: 400, error: "The buyer and the seller cannot be the same person" },
      { why: "no seller, and no Owner on record", body: { ...NEW_OFFER, sellerPersonId: undefined }, status: 400, error: "Name the seller: the unit does not have exactly one owner on record" },
      { why: "a date to come", body: { ...NEW_OFFER, occurredAt: "2026-12-20" }, status: 400, error: "A deal change cannot be dated in the future" },
      { why: "another Company's buyer", body: { ...NEW_OFFER, buyerPersonId: PERSON.foreignBuyer }, status: 400, error: "The buyer was not found" },
      { why: "another Company's seller", body: { ...NEW_OFFER, sellerPersonId: PERSON.foreignSeller }, status: 400, error: "The seller was not found" },
      { why: "another Company's listing", body: { ...NEW_OFFER, listingId: LISTING.foreign }, status: 404, error: "Listing not found" },
    ],
    strangers: foreignSays(404, "Listing not found"),
  },
  // ------------------------------------------------------------------ the deposit, and the end of a deal
  {
    route: "POST /sales/deals/:dealId/reserve",
    params: { dealId: DEAL.offer },
    body: RESERVE,
    status: 200,
    money: true,
    audit: [],
    writes: { sales_deals: "~1", sales_deal_events: "+1", sales_listings: "~1", ...CASH_MOVED },
    strangers: NO_DEAL,
    async saved({ changes, app }) {
      expect(changes.sales_deals.changed[0].after).toMatchObject({ id: DEAL.offer, state: "RESERVATION", deposit_minor: 450_000, agreed_price_minor: 8_950_000, deposit_account_id: CASH.till, deposit_outcome: null, version: 1 });
      expect(changes.sales_listings.changed[0].after).toMatchObject({ id: LISTING.offer, state: "UNDER_OFFER" });
      expect(changes.account_transaction.added[0]).toMatchObject({ company_id: C, account_id: CASH.till, type: "CREDIT", reference_id: DEAL.offer });
      expect(changes.sales_deal_events.added[0]).toMatchObject({ from_state: "OFFER", to_state: "RESERVATION", by_user_id: ADMIN.id, note: "Paid at the office", facts: { effect: "RECEIVE", amountMinor: 450_000, accountId: CASH.till, listingMove: "UNDER_OFFER" } });
      expect(await booked(app, changes)).toEqual({ SALES_DEPOSIT_RECEIVED: ["2050 -4500", "Cash & Bank 4500"] });
      expect(depositFaults(await app.rows())).toEqual([]);
    },
    refuses: [
      { why: "no Account", body: { ...RESERVE, moneyAccountId: undefined }, status: 400, error: "Choose the Cash & Bank Account the deposit is paid into" },
      { why: "another Company's Account", body: { ...RESERVE, moneyAccountId: CASH.foreign }, status: 400, error: "Cash & Bank Account not found or inactive" },
      { why: "a deposit of nothing", body: { ...RESERVE, depositMinor: 0 }, status: 400, error: "The deposit must be a whole, positive amount in minor units (cents)" },
      { why: "a deposit with half a cent", body: { ...RESERVE, depositMinor: 100.5 }, status: 400, error: "The deposit must be a whole, positive amount in minor units (cents)" },
      { why: "a deposit above the price", body: { ...RESERVE, depositMinor: 8_950_001 }, status: 400, error: "The deposit cannot be more than the agreed price" },
      { why: "a payment method that is none", body: { ...RESERVE, paymentMethodId: NONE }, status: 400, error: "Payment method not found" },
      { why: "a day to come", body: { ...RESERVE, occurredAt: "2026-12-20" }, status: 400, error: "A deal change cannot be dated in the future" },
      { why: "a day before its last step", body: { ...RESERVE, occurredAt: "2026-10-31" }, status: 400, error: "A deal change cannot be dated before the deal's previous change" },
      { why: "a deal reserved already", params: { dealId: DEAL.reserved }, status: 409, error: "A deal in reservation cannot move to reservation" },
      { why: "a deal closed", params: { dealId: DEAL.sold }, status: 409, error: "The deal is closed and can no longer change" },
      { why: "another Company's deal", params: { dealId: DEAL.foreign }, status: 404, error: "Deal not found" },
    ],
  },
  {
    route: "POST /sales/deals/:dealId/withdraw",
    params: { dealId: DEAL.reserved },
    body: { occurredAt: "2026-12-05", note: "The buyer went home" },
    status: 200,
    money: true,
    audit: [],
    writes: { sales_deals: "~1", sales_deal_events: "+1", sales_listings: "~1", ...CASH_MOVED },
    strangers: NO_DEAL,
    async saved({ changes, app }) {
      expect(changes.sales_deals.changed[0].after).toMatchObject({ id: DEAL.reserved, state: "WITHDRAWN", deposit_minor: 500_000, deposit_outcome: "REFUNDED", deposit_settled_account_id: CASH.bank });
      expect(changes.sales_listings.changed[0].after).toMatchObject({ id: LISTING.reserved, state: "LISTED" });
      expect(changes.account_transaction.added[0]).toMatchObject({ company_id: C, account_id: CASH.bank, type: "DEBIT", reference_id: DEAL.reserved });
      expect(await booked(app, changes)).toEqual({ SALES_DEPOSIT_REFUND: ["2050 5000", "Cash & Bank -5000"] });
      expect(depositFaults(await app.rows())).toEqual([]);
    },
    refuses: [
      { why: "a refund from an Account that has not the money", body: { refundAccountId: CASH.till }, status: 400, error: "Insufficient balance in Office cash" },
      { why: "a refund from another Company's Account", body: { refundAccountId: CASH.foreign }, status: 400, error: "Cash & Bank Account not found" },
      { why: "a deal in closing", params: { dealId: DEAL.closing }, status: 409, error: "A deal in closing cannot move to withdrawn" },
      { why: "a deal closed", params: { dealId: DEAL.sold }, status: 409, error: "The deal is closed and can no longer change" },
      { why: "another Company's deal", params: { dealId: DEAL.foreign }, status: 404, error: "Deal not found" },
    ],
  },
  {
    route: "POST /sales/deals/:dealId/fall-through",
    params: { dealId: DEAL.closing },
    body: { refundAccountId: CASH.bank, occurredAt: "2026-12-05", note: "The bank refused the loan" },
    status: 200,
    money: true,
    audit: [],
    writes: { sales_deals: "~1", sales_deal_events: "+1", sales_listings: "~1", ...CASH_MOVED },
    strangers: NO_DEAL,
    async saved({ changes, app }) {
      expect(changes.sales_deals.changed[0].after).toMatchObject({ id: DEAL.closing, state: "FALLEN_THROUGH", deposit_outcome: "REFUNDED", deposit_settled_account_id: CASH.bank });
      expect(changes.sales_listings.changed[0].after).toMatchObject({ id: LISTING.closing, state: "LISTED" });
      expect(await booked(app, changes)).toEqual({ SALES_DEPOSIT_REFUND: ["2050 8000", "Cash & Bank -8000"] });
      expect(depositFaults(await app.rows())).toEqual([]);
    },
    refuses: [
      { why: "an offer, which holds nothing", params: { dealId: DEAL.offer }, status: 409, error: "A deal in offer cannot move to fallen through" },
      { why: "a refund from an Account that has not the money", body: { refundAccountId: CASH.till }, status: 400, error: "Insufficient balance in Office cash" },
      { why: "another Company's deal", params: { dealId: DEAL.foreign }, status: 404, error: "Deal not found" },
    ],
  },
  {
    route: "POST /sales/deals/:dealId/forfeit",
    params: { dealId: DEAL.reserved },
    body: { occurredAt: "2026-12-05", note: "The buyer never came back" },
    status: 200,
    money: true,
    audit: [],
    // The money stays where it is: what was the buyer's is owed to the seller.
    writes: { sales_deals: "~1", sales_deal_events: "+1", sales_listings: "~1", journal_entry: "+1", journal_line: "+2" },
    strangers: NO_DEAL,
    async saved({ changes, app }) {
      expect(changes.sales_deals.changed[0].after).toMatchObject({ id: DEAL.reserved, state: "FORFEITED", deposit_outcome: "FORFEITED", deposit_settled_account_id: null });
      expect(await booked(app, changes)).toEqual({ SALES_DEPOSIT_FORFEIT: ["2050 5000", "2060 -5000"] });
      expect(depositFaults(await app.rows())).toEqual([]);
    },
    refuses: [
      { why: "an offer, which holds nothing", params: { dealId: DEAL.offer }, status: 409, error: "A deal in offer cannot move to forfeited" },
      { why: "a deal closed", params: { dealId: DEAL.sold }, status: 409, error: "The deal is closed and can no longer change" },
      { why: "another Company's deal", params: { dealId: DEAL.foreign }, status: 404, error: "Deal not found" },
    ],
  },
  {
    route: "POST /sales/deals/:dealId/start-closing",
    params: { dealId: DEAL.reserved },
    body: { occurredAt: "2026-12-05" },
    status: 200,
    audit: [],
    writes: { sales_deals: "~1", sales_deal_events: "+1" },
    strangers: NO_DEAL,
    saved({ changes }) {
      expect(changes.sales_deals.changed[0].after).toMatchObject({ id: DEAL.reserved, state: "CLOSING", deposit_minor: 500_000, deposit_outcome: null });
      expect(changes.sales_deal_events.added[0]).toMatchObject({ from_state: "RESERVATION", to_state: "CLOSING", by_user_id: ADMIN.id, facts: { effect: "NONE" } });
    },
    refuses: [
      { why: "an offer", params: { dealId: DEAL.offer }, status: 409, error: "A deal in offer cannot move to closing" },
      { why: "one in closing already", params: { dealId: DEAL.closing }, status: 409, error: "A deal in closing cannot move to closing" },
      { why: "another Company's deal", params: { dealId: DEAL.foreign }, status: 404, error: "Deal not found" },
    ],
  },
  {
    route: "POST /sales/deals/:dealId/deposit-correction",
    params: { dealId: DEAL.reserved },
    body: CORRECTION,
    status: 200,
    money: true,
    audit: [],
    writes: { sales_deals: "~1", sales_deal_events: "+1", ...CASH_MOVED },
    strangers: NO_DEAL,
    async saved({ changes, app }) {
      expect(changes.sales_deals.changed[0].after).toMatchObject({ id: DEAL.reserved, state: "RESERVATION", deposit_minor: 600_000, deposit_account_id: CASH.bank });
      expect(changes.sales_deal_events.added[0]).toMatchObject({ kind: "DEPOSIT_CORRECTED", by_user_id: ADMIN.id, note: CORRECTION.note, facts: { effect: "CORRECT_UP", fromMinor: 500_000, toMinor: 600_000, differenceMinor: 100_000 } });
      expect(await booked(app, changes)).toEqual({ SALES_DEPOSIT_CORRECTION: ["2050 -1000", "Cash & Bank 1000"] });
      expect(depositFaults(await app.rows())).toEqual([]);
    },
    refuses: [
      { why: "no reason", body: { depositMinor: 600_000 }, status: 400, error: "Say why the deposit is corrected (at least 10 characters)" },
      { why: "the amount recorded already", body: { ...CORRECTION, depositMinor: 500_000 }, status: 400, error: "The corrected deposit is the amount already recorded" },
      { why: "more than the price", body: { ...CORRECTION, depositMinor: 9_100_001 }, status: 400, error: "The deposit cannot be more than the agreed price" },
      { why: "a deal held as a possible double sale", params: { dealId: DEAL.held }, status: 400, error: /^The deal is held as a possible double sale \(hold .+\): its deposit cannot be corrected until the hold is cleared$/ },
      { why: "a deal closed", params: { dealId: DEAL.sold }, status: 400, error: "The deal is closed: its deposit can no longer be corrected" },
      { why: "an offer, which holds nothing", params: { dealId: DEAL.offer }, status: 400, error: "The deal is offer and holds no deposit to correct" },
      { why: "another Company's deal", params: { dealId: DEAL.foreign }, status: 404, error: "Deal not found" },
    ],
  },
  {
    route: "POST /sales/deals/:dealId/documents",
    params: { dealId: DEAL.closing },
    body: new Upload({ kind: "SALE_AGREEMENT", name: "Signed agreement" }, SIGNED),
    status: 201,
    audit: [],
    writes: { document: "+1", sales_deal_documents: "+1" },
    strangers: NO_DEAL,
    saved({ changes, app }) {
      const [doc] = changes.document.added;
      expect(doc).toMatchObject({ company_id: C, unit_id: UNIT.closing, building_id: HODAN, name: "Signed agreement", file_name: "agreement.pdf", type: "SALES_SALE_AGREEMENT", visibility: "PRIVATE", uploaded_by_id: ADMIN.id });
      expect(changes.sales_deal_documents.added[0]).toMatchObject({ company_id: C, deal_id: DEAL.closing, document_id: doc.id, kind: "SALE_AGREEMENT", by_user_id: ADMIN.id });
      expect(app.stored.map((s) => s.bytes.toString())).toEqual([SIGNED.bytes.toString()]);
      expect(doc.url).toContain(app.stored[0].path);
    },
    refuses: [
      { why: "no file", body: new Upload({ kind: "SALE_AGREEMENT" }), status: 400, error: "Attach the signed paper as `file`" },
      { why: "a kind that is none", body: new Upload({ kind: "nonsense" }, SIGNED), status: 400, error: /^The paper kind must be one of OFFER_LETTER, / },
      { why: "another Company's deal", params: { dealId: DEAL.foreign }, status: 404, error: "Deal not found" },
    ],
  },
  // ------------------------------------------------------------------ the double-sale check and its holds
  {
    route: "POST /sales/title/deals/:dealId/double-sale",
    params: { dealId: DEAL.bare },
    status: 409,
    audit: [],
    writes: { sales_title_holds: "+1", core_unit_events: "+1" },
    strangers: foreignSays(404, "Deal not found"),
    saved({ changes, answer }) {
      const [hold] = changes.sales_title_holds.added;
      expect(hold).toMatchObject({ company_id: C, deal_id: DEAL.bare, unit_id: UNIT.bare, status: "OPEN", match_kinds: ["NO_TITLE_CHAIN"], raised_by_user_id: ADMIN.id, resolution: null });
      expect(answer.body).toMatchObject({ success: false, code: "DOUBLE_SALE_BLOCKED", data: { hold: { id: hold.id }, holds: [{ id: hold.id }] } });
      expect(changes.core_unit_events.added[0]).toMatchObject({ type: "DOUBLE_SALE_HOLD_RAISED", unit_id: UNIT.bare, source_ref: hold.id, authorised_by_person_id: PERSON.ahmed });
    },
    refuses: [
      { why: "another Company's deal", params: { dealId: DEAL.foreign }, status: 404, error: "Deal not found" },
      { why: "a deal that is none", params: { dealId: "nonsense" }, status: 404, error: "Deal not found" },
    ],
  },
  {
    route: "POST /sales/title/holds/:holdId/resolve",
    params: madeHold("hold"),
    actor: SECOND_ADMIN,
    body: CLEARED,
    status: 200,
    audit: [],
    writes: { sales_title_holds: "~1", core_unit_events: "+1" },
    strangers: foreignSays(404, "Hold not found"),
    saved({ changes }) {
      expect(changes.sales_title_holds.changed[0].after).toMatchObject({ id: made.hold, status: "RESOLVED", resolution: "CLEARED", resolution_note: NOTE, resolved_by_user_id: SECOND_ADMIN.id, resolved_by_person_id: PERSON.sahra });
      expect(changes.core_unit_events.added[0]).toMatchObject({ type: "DOUBLE_SALE_HOLD_RESOLVED", unit_id: UNIT.held, source_ref: made.hold, authorised_by_person_id: PERSON.sahra });
    },
    refuses: [
      { why: "no outcome", body: { ...CLEARED, outcome: undefined }, status: 400, error: /^\{"outcome":/ },
      { why: "a note too short", body: { ...CLEARED, note: "fine" }, status: 400, error: "A resolution needs a note of at least 20 characters saying what the parties established" },
      { why: "a day to come", body: { ...CLEARED, resolvedOn: "2026-12-20" }, status: 400, error: "A resolution cannot be dated in the future" },
      { why: "a day before it was raised", body: { ...CLEARED, resolvedOn: "2026-11-01" }, status: 400, error: "A hold cannot be resolved before it was raised" },
      { why: "a Person named as the resolver", body: { ...CLEARED, resolvedByPersonId: PERSON.seller }, status: 400, error: "{}" },
      { why: "one resolved already", params: madeHold("oldHold"), status: 409, error: /is already resolved \(UPHELD\) and cannot be resolved again$/ },
      { why: "another Company's hold", params: madeHold("foreignHold"), status: 404, error: "Hold not found" },
    ],
  },
  // ------------------------------------------------------------------ a Building taken out of sales
  {
    route: "POST /sales/buildings/:buildingId/attachment/end",
    params: { buildingId: DAYAX },
    body: { effectiveTo: "2026-12-01" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "SALES_BUILDING_ATTACHMENT", entity_id: DAYAX_PERIOD, user_id: ADMIN.id, description: "Building taken out of sales" },
    writes: { sales_building_attachments: "~1", sales_inventory_items: "~2", core_unit_events: "+2" },
    strangers: NO_BUILDING,
    saved({ changes, answer }) {
      const ended = { effective_to: expect.stringMatching(/^2026-12-01/), detached_by_user_id: ADMIN.id };
      expect(changes.sales_building_attachments.changed[0]).toMatchObject({ before: { effective_to: null, open_slot: "OPEN" }, after: { id: DAYAX_PERIOD, open_slot: DAYAX_PERIOD, ...ended } });
      expect(unitIds(changes.sales_inventory_items.changed.map((c) => c.after))).toEqual(unitsOf(["e1", "e2"])); // E3 was never in
      for (const { after } of changes.sales_inventory_items.changed) expect(after).toMatchObject(ended);
      expect(unitIds(changes.core_unit_events.added)).toEqual(unitsOf(["e1", "e2"]));
      expect(answer.body?.data).toMatchObject({ attachment: { id: DAYAX_PERIOD, effectiveTo: "2026-12-01T00:00:00.000Z" }, detachedUnitIds: [UNIT.e1, UNIT.e2] });
    },
    refuses: [
      { why: "no day", body: {}, status: 400, error: /^\{"effectiveTo":/ },
      { why: "a day that is none", body: { effectiveTo: "2026-02-30" }, status: 400, error: '{"effectiveTo":["That is not a real date"]}' },
      { why: "a day before it began", body: { effectiveTo: "2026-09-30" }, status: 409, error: "A period in Real Estate cannot end before it began." },
      { why: "Units with a listing, a deal or a hold still open", params: { buildingId: HODAN }, status: 409, error: /^These units still have open sales business: 102 \(open listing\); 103 \(open listing\); 104 \(open listing, unfinished deal\); .*108 \(open listing, unfinished deal, unresolved double-sale hold\).*Withdraw the listing, finish the deal or resolve the hold first\.$/ },
      { why: "a day before its last sale closed", params: { buildingId: HODAN }, body: { effectiveTo: "2026-11-06" }, status: 409, error: "A sale in this building closed on 2026-11-07 (unit 109). The building's sales period cannot end before that date: choose 2026-11-07 or later." },
      { why: "a Building not in sales", params: { buildingId: BAKARA }, status: 409, error: "This building is not in Real Estate." },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  // ------------------------------------------------------------------ the title of a whole Building
  {
    route: "POST /sales/buildings/:buildingId/title-chain",
    params: { buildingId: HODAN },
    body: BUILDING_CHAIN,
    status: 201,
    audit: [],
    // The six Units that had no chain; Hawa is recorded once for all of them.
    writes: { sales_title_chains: "+6", sales_title_links: "+12", core_persons: "+1", core_unit_events: "+18" },
    strangers: NO_BUILDING,
    saved({ changes, answer }) {
      const [hawa] = changes.core_persons.added;
      expect(hawa).toMatchObject({ company_id: C, name: "Hawa Elmi", id_type: "NATIONAL_ID", national_id: "SO-2001", origin: "RECORDED", is_company_self: false });
      expect(unitIds(changes.sales_title_chains.added)).toEqual(unitsOf(UNTITLED));
      for (const chain of changes.sales_title_chains.added) {
        expect(chain).toMatchObject({ company_id: C, plot_number: "HT-0", parcel_number: "P-1", latitude: 2.0412, longitude: 45.3421, coordinate_decimals: 4, address_id: null, created_by_user_id: ADMIN.id });
        const links = changes.sales_title_links.added.filter((l) => l.title_chain_id === chain.id).sort((a, b) => Number(a.sequence) - Number(b.sequence));
        expect(links).toMatchObject([
          { company_id: C, sequence: 1, owner_person_id: hawa.id, acquired_on: "1998-02-01T00:00:00", relinquished_on: "2015-02-28T00:00:00", acquired_by: "PURCHASE", recorded_by_user_id: ADMIN.id },
          { company_id: C, sequence: 2, owner_person_id: PERSON.seller, acquired_on: "2015-02-28T00:00:00", relinquished_on: null },
        ]);
      }
      expect(answer.body?.data.created.map((c: { chainId: string }) => c.chainId).sort()).toEqual(changes.sales_title_chains.added.map((c) => c.id).sort());
      expect(unitIds(answer.body?.data.skipped)).toEqual(unitsOf(TITLED));
      expect(answer.body?.data.skipped[0]).toEqual({ unitId: UNIT.listed, reason: "Unit 103 already has a title chain." });
    },
    refuses: [
      { why: "a latitude that is none", body: { ...BUILDING_CHAIN, latitude: 91 }, status: 400, error: /^\{"latitude":/ },
      { why: "a latitude alone", body: { ...BUILDING_CHAIN, longitude: undefined }, status: 400, error: "Latitude and longitude must be given together" },
      { why: "an owner with no name", body: { ...BUILDING_CHAIN, links: [{ owner: { identity: { name: " " } } }] }, status: 400, error: /^\{"links":/ },
      { why: "an owner who gave it up before he had it", body: { ...BUILDING_CHAIN, links: [{ owner: HAWA, acquiredOn: "2015-01-01", relinquishedOn: "2014-01-01" }] }, status: 400, error: "An owner cannot give up title before acquiring it" },
      { why: "another Company's Person, after an owner of its own", body: { ...BUILDING_CHAIN, links: [BUILDING_CHAIN.links[0], { owner: { personId: PERSON.foreignSeller } }] }, status: 404, error: "Person not found in this Company" },
      { why: "a Building with no Units", params: { buildingId: EMPTY }, status: 409, error: "This building has no units yet, so there is no title chain to write." },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "POST /sales/buildings/:buildingId/title-chain/evidence",
    params: { buildingId: HODAN },
    body: WITNESSED,
    status: 201,
    audit: [],
    writes: { sales_title_evidence: "+5", core_persons: "+1", core_unit_events: "+5" },
    strangers: NO_BUILDING,
    saved({ changes, answer }) {
      const [witness] = changes.core_persons.added;
      expect(witness).toMatchObject({ company_id: C, name: "Cali Dhuux", national_id: "SO-2002" });
      expect(changes.sales_title_evidence.added.map((e) => [e.title_chain_id, e.title_link_id]).sort()).toEqual(TITLED.map((k) => [CHAIN[k], LINK[k]]).sort());
      for (const e of changes.sales_title_evidence.added) expect(e).toMatchObject({ company_id: C, kind: "WITNESS", person_id: witness.id, document_id: PAPER, issued_on: "2026-11-20T00:00:00", reference: "W-1", note: "Saw the deed signed", recorded_by_user_id: ADMIN.id });
      expect(answer.body?.data.attached.sort()).toEqual(TITLED.map((k) => CHAIN[k]).sort());
      expect(unitIds(answer.body?.data.skipped)).toEqual(unitsOf(UNTITLED));
      expect(answer.body?.data.skipped[0]).toEqual({ chainId: null, unitId: UNIT.free, reason: "Unit 101 has no title chain yet." });
    },
    refuses: [
      { why: "no document", body: { ...WITNESSED, documentId: undefined }, status: 400, error: /^\{"documentId":/ },
      { why: "a kind that is none", body: { ...WITNESSED, kind: "RUMOUR" }, status: 400, error: /^\{"kind":/ },
      { why: "a witness who is nobody", body: { ...WITNESSED, person: undefined }, status: 400, error: "A witness must be a Person" },
      { why: "a witness of no transfer", body: { ...WITNESSED, linkSequence: undefined }, status: 400, error: "A witness witnesses a transfer: give the title link" },
      { why: "a day to come", body: { ...WITNESSED, issuedOn: "2026-12-20" }, status: 400, error: "Evidence cannot be dated in the future" },
      { why: "a document anyone can read", body: { ...WITNESSED, documentId: LOOSE.open }, status: 422, error: /^This document is stored public-read, so it cannot be used as title evidence\./ },
      { why: "another Company's document", body: { ...WITNESSED, documentId: LOOSE.foreign }, status: 404, error: "Document not found in this Company" },
      { why: "another Company's Person", body: { ...WITNESSED, person: { personId: PERSON.foreignBuyer } }, status: 404, error: "Person not found in this Company" },
      { why: "a Building with no Units", params: { buildingId: EMPTY }, status: 409, error: "This building has no units yet, so there is no title chain to write." },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  // ------------------------------------------------------------------ the title of one Unit
  {
    route: "POST /sales/title/units/:unitId/chain",
    params: { unitId: UNIT.free },
    body: NEW_CHAIN,
    status: 201,
    audit: [],
    writes: { sales_title_chains: "+1", core_addresses: "+1", core_unit_events: "+1" },
    strangers: NO_UNIT,
    saved({ changes, answer }) {
      const [chain] = changes.sales_title_chains.added;
      const [address] = changes.core_addresses.added;
      expect(address).toMatchObject({ company_id: C, line: "Maka al-Mukarama 12", city: "Mogadishu" });
      expect(chain).toMatchObject({ company_id: C, unit_id: UNIT.free, address_id: address.id, plot_number: "HT-101", parcel_number: "P-7", plot_description: "Corner plot", latitude: 2.0412, longitude: 45.3421, coordinate_accuracy_m: 5, coordinate_decimals: 4, created_by_user_id: ADMIN.id });
      expect(changes.core_unit_events.added[0]).toMatchObject({ company_id: C, unit_id: UNIT.free, type: "TITLE_EVIDENCE_RECORDED", source_ref: chain.id, authorised_by_person_id: PERSON.ahmed, summary: { facts: { kind: "CHAIN_OPENED", plotNumber: "HT-101" } } });
      expect(answer.body?.data).toMatchObject({ chain: { id: chain.id, unitId: UNIT.free, plotNumber: "HT-101" }, unit: { unitNumber: "101" }, address: { id: address.id }, links: [], evidence: [] });
      expect(answer.body?.data.completeness).toBeDefined();
    },
    refuses: [
      { why: "a longitude that is none", body: { ...NEW_CHAIN, longitude: 181 }, status: 400, error: /^\{"longitude":/ },
      { why: "a longitude alone", body: { ...NEW_CHAIN, latitude: undefined }, status: 400, error: "Latitude and longitude must be given together" },
      { why: "a Unit that has a chain", params: { unitId: UNIT.listed }, status: 409, error: `This Unit already has a title chain (${CHAIN.listed})` },
      { why: "another Company's address", body: { ...NEW_CHAIN, address: undefined, addressId: ADDRESS.foreign }, status: 404, error: "Address not found in this Company" },
      { why: "another Company's Unit", params: { unitId: UNIT.foreign }, status: 404, error: "Unit not found" },
      { why: "a Unit that is none", params: { unitId: NONE }, status: 404, error: "Unit not found" },
    ],
  },
  {
    route: "PATCH /sales/title/chains/:chainId",
    params: { chainId: CHAIN.listed },
    body: { ...NEW_CHAIN, plotNumber: "HT-103B" },
    status: 200,
    audit: [],
    writes: { sales_title_chains: "~1", core_addresses: "+1", core_unit_events: "+1" },
    strangers: NO_CHAIN,
    saved({ changes, answer }) {
      const [address] = changes.core_addresses.added;
      expect(address).toMatchObject({ company_id: C, line: "Maka al-Mukarama 12" });
      expect(changes.sales_title_chains.changed[0]).toMatchObject({
        before: { plot_number: "HT-103", parcel_number: null, latitude: null },
        after: { id: CHAIN.listed, unit_id: UNIT.listed, address_id: address.id, plot_number: "HT-103B", parcel_number: "P-7", latitude: 2.0412, longitude: 45.3421, coordinate_decimals: 4 },
      });
      // The Unit's history keeps what it was.
      expect(changes.core_unit_events.added[0]).toMatchObject({ unit_id: UNIT.listed, source_ref: CHAIN.listed, authorised_by_person_id: PERSON.ahmed, summary: { facts: { kind: "CHAIN_LOCATION_CHANGED", before: { plotNumber: "HT-103", latitude: null, addressId: null }, after: { plotNumber: "HT-103B", latitude: 2.0412, addressId: address.id } } } });
      expect(answer.body?.data).toMatchObject({ chain: { id: CHAIN.listed, plotNumber: "HT-103B" }, address: { id: address.id }, links: [{ id: LINK.listed, owner: { id: PERSON.seller, name: "Hodan Yusuf" } }] });
    },
    refuses: [
      { why: "a latitude that is none", body: { latitude: -91, longitude: 45 }, status: 400, error: /^\{"latitude":/ },
      { why: "a latitude alone", body: { latitude: 2.0412 }, status: 400, error: "Latitude and longitude must be given together" },
      { why: "another Company's address", body: { addressId: ADDRESS.foreign }, status: 404, error: "Address not found in this Company" },
      { why: "another Company's chain", params: { chainId: CHAIN.foreignTitled }, status: 404, error: "Title chain not found" },
      { why: "a chain that is none", params: { chainId: NONE }, status: 404, error: "Title chain not found" },
    ],
  },
  {
    route: "POST /sales/title/chains/:chainId/links",
    params: { chainId: CHAIN.listed },
    body: NEW_LINK,
    status: 201,
    audit: [],
    writes: { sales_title_links: "+1", core_persons: "+1", core_unit_events: "+1" },
    strangers: NO_CHAIN,
    saved({ changes, answer }) {
      const [hawa] = changes.core_persons.added;
      const [link] = changes.sales_title_links.added;
      expect(hawa).toMatchObject({ company_id: C, name: "Hawa Elmi", national_id: "SO-2001", phone: "+252615550301" });
      expect(link).toMatchObject({ company_id: C, title_chain_id: CHAIN.listed, sequence: 2, owner_person_id: hawa.id, acquired_on: "2021-06-15T00:00:00", acquired_on_precision: "MONTH", relinquished_on: null, acquired_by: "INHERITANCE", note: "From her father", recorded_by_user_id: ADMIN.id });
      expect(changes.core_unit_events.added[0]).toMatchObject({ unit_id: UNIT.listed, source_ref: link.id, authorised_by_person_id: PERSON.ahmed, summary: { facts: { kind: "LINK_RECORDED", sequence: 2, acquiredBy: "INHERITANCE" } } });
      expect(answer.body?.data).toMatchObject({ id: link.id, titleChainId: CHAIN.listed, sequence: 2, ownerPersonId: hawa.id });
    },
    refuses: [
      { why: "no owner", body: { ...NEW_LINK, owner: undefined }, status: 400, error: /^\{"owner":/ },
      { why: "a Person and the Company at once", body: { ...NEW_LINK, owner: { personId: PERSON.buyer, companySelf: true } }, status: 400, error: /^\{"owner":/ },
      { why: "a way to own that is none", body: { ...NEW_LINK, acquiredBy: "FOUND" }, status: 400, error: /^\{"acquiredBy":/ },
      { why: "one who gave it up before he had it", body: { ...NEW_LINK, relinquishedOn: "2020-01-01" }, status: 400, error: "An owner cannot give up title before acquiring it" },
      { why: "another Company's Person", body: { ...NEW_LINK, owner: { personId: PERSON.foreignSeller } }, status: 404, error: "Person not found in this Company" },
      { why: "another Company's chain", params: { chainId: CHAIN.foreignTitled }, status: 404, error: "Title chain not found" },
      { why: "a chain that is none", params: { chainId: NONE }, status: 404, error: "Title chain not found" },
    ],
  },
  {
    route: "POST /sales/title/chains/:chainId/evidence",
    params: { chainId: CHAIN.listed },
    body: new Upload({ kind: "SALE_DEED", titleLinkId: LINK.listed, issuedOn: "2015-03-01", reference: "D-98", issuer: "Notary Warsame", person: JSON.stringify({ personId: PERSON.stranger }) }, DEED),
    status: 201,
    audit: [],
    writes: { sales_title_evidence: "+1", document: "+1", core_unit_events: "+1" },
    strangers: NO_CHAIN,
    saved({ changes, answer, app }) {
      const [doc] = changes.document.added;
      const [evidence] = changes.sales_title_evidence.added;
      expect(doc).toMatchObject({ company_id: C, unit_id: UNIT.listed, name: "deed-1998.pdf", file_name: "deed-1998.pdf", type: "TITLE_SALE_DEED", visibility: "PRIVATE", file_type: "application/pdf", file_size: DEED.bytes.length, uploaded_by_id: ADMIN.id });
      expect(evidence).toMatchObject({ company_id: C, title_chain_id: CHAIN.listed, title_link_id: LINK.listed, kind: "SALE_DEED", person_id: PERSON.stranger, document_id: doc.id, issued_on: "2015-03-01T00:00:00", reference: "D-98", issuer: "Notary Warsame", recorded_by_user_id: ADMIN.id });
      expect(app.stored.map((s) => s.bytes.toString())).toEqual([DEED.bytes.toString()]);
      expect(doc.url).toContain(app.stored[0].path);
      expect(app.stored[0].path).not.toContain("deed-1998"); // the name of a private paper is not in its key
      expect(changes.core_unit_events.added[0]).toMatchObject({ unit_id: UNIT.listed, source_ref: evidence.id, summary: { facts: { kind: "EVIDENCE_RECORDED", evidenceKind: "SALE_DEED", hasDocument: true } } });
      expect(answer.body?.data).toMatchObject({ id: evidence.id, documentId: doc.id, kind: "SALE_DEED" });
    },
    refuses: [
      { why: "no kind", body: new Upload({}, DEED), status: 400, error: /^\{"kind":/ },
      { why: "a witness who is nobody", body: { kind: "WITNESS", titleLinkId: LINK.listed }, status: 400, error: "A witness must be a Person" },
      { why: "a witness of no transfer", body: { kind: "WITNESS", person: { personId: PERSON.stranger } }, status: 400, error: "A witness witnesses a transfer: give the title link" },
      { why: "a day to come", body: { kind: "TAX_RECEIPT", issuedOn: "2026-12-20" }, status: 400, error: "Evidence cannot be dated in the future" },
      { why: "a transfer of another chain", body: { kind: "SALE_DEED", titleLinkId: LINK.offer }, status: 404, error: "Title link not found on this chain" },
      { why: "a document anyone can read", body: { kind: "SALE_DEED", documentId: LOOSE.open }, status: 422, error: /^This document is stored public-read, so it cannot be used as title evidence\./ },
      { why: "another Company's document", body: { kind: "SALE_DEED", documentId: LOOSE.foreign }, status: 404, error: "Document not found in this Company" },
      { why: "another Company's Person", body: { kind: "ELDERS_APPROVAL", person: { personId: PERSON.foreignBuyer } }, status: 404, error: "Person not found in this Company" },
      { why: "another Company's chain", params: { chainId: CHAIN.foreignTitled }, status: 404, error: "Title chain not found" },
      { why: "a chain that is none", params: { chainId: NONE }, status: 404, error: "Title chain not found" },
    ],
  },
  // ------------------------------------------------------------------ one Unit in sales inventory
  {
    route: "POST /sales/units/:unitId/inventory-item",
    params: { unitId: UNIT.none },
    body: { effectiveFrom: "2026-12-01" },
    status: 201,
    audit: { action: "CREATE", entity_type: "SALES_INVENTORY_ITEM", user_id: ADMIN.id, description: "Unit added to sales inventory" },
    writes: { sales_inventory_items: "+1", core_unit_events: "+1" },
    strangers: NO_UNIT,
    saved({ changes, answer }) {
      const [item] = changes.sales_inventory_items.added;
      expect(item).toMatchObject({ company_id: C, unit_id: UNIT.none, effective_from: "2026-12-01T00:00:00", effective_to: null, attached_by_user_id: ADMIN.id, detached_by_user_id: null });
      expect(changes.core_unit_events.added[0]).toMatchObject({ company_id: C, unit_id: UNIT.none });
      expect(changes.audit_log.added[0].entity_id).toBe(item.id);
      expect(answer.body?.data).toMatchObject({ id: item.id, unitId: UNIT.none, effectiveFrom: "2026-12-01T00:00:00.000Z", effectiveTo: null });
    },
    refuses: [
      { why: "a day that is none", body: { effectiveFrom: "soon" }, status: 400, error: /^\{"effectiveFrom":/ },
      { why: "a Unit in sales already", params: { unitId: UNIT.free }, status: 409, error: /^This unit already holds an active .+ role\. Detach it first\.$/ },
      { why: "another Company's Unit", params: { unitId: UNIT.foreign }, status: 404, error: "Unit not found" },
      { why: "a Unit that is none", params: { unitId: NONE }, status: 404, error: "Unit not found" },
    ],
  },
  {
    route: "POST /sales/units/:unitId/inventory-item/detach",
    params: { unitId: UNIT.free },
    body: { effectiveTo: "2026-12-01" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "SALES_INVENTORY_ITEM", entity_id: ITEM.free, user_id: ADMIN.id, description: "Unit taken out of sales inventory" },
    writes: { sales_inventory_items: "~1", core_unit_events: "+1" },
    strangers: NO_UNIT,
    saved({ changes, answer }) {
      expect(changes.sales_inventory_items.changed[0]).toMatchObject({ before: { effective_to: null }, after: { id: ITEM.free, unit_id: UNIT.free, effective_to: "2026-12-01T00:00:00", detached_by_user_id: ADMIN.id } });
      expect(changes.core_unit_events.added[0]).toMatchObject({ company_id: C, unit_id: UNIT.free });
      expect(answer.body?.data).toMatchObject({ id: ITEM.free, effectiveTo: "2026-12-01T00:00:00.000Z" });
    },
    refuses: [
      { why: "a day that is none", body: { effectiveTo: "soon" }, status: 400, error: /^\{"effectiveTo":/ },
      { why: "a day before it began", body: { effectiveTo: "2026-08-31" }, status: 409, error: /^The .+ role cannot end before it began\.$/ },
      { why: "a Unit with a draft listing", params: { unitId: UNIT.draft }, status: 409, error: "This unit has an open listing. Withdraw it, or close the sale, before taking the unit out of sales inventory." },
      { why: "a Unit under offer", params: { unitId: UNIT.reserved }, status: 409, error: "This unit has an open listing. Withdraw it, or close the sale, before taking the unit out of sales inventory." },
      { why: "a Unit not in sales", params: { unitId: UNIT.none }, status: 409, error: /^This unit holds no .+ role\.$/ },
      { why: "another Company's Unit", params: { unitId: UNIT.foreign }, status: 404, error: "Unit not found" },
    ],
  },
];

// ------------------------------------------------------------------ what takes more than one request

const CHECK = (key: Key) => `/admin/sales/title/deals/${DEAL[key]}/double-sale`;
const RESOLVE = () => `/admin/sales/title/holds/${made.hold}/resolve`;
const also = [
  {
    title: "an id that cannot be decoded: every save answers as Express did, after its guards and before its file is read, and saves nothing",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const paths = adminCases.map((c) => c.route).filter((route) => route.includes(":")).concat("POST /sales/deals/:dealId/close");
      expect(paths).toHaveLength(23);
      for (const route of paths) {
        const [method, to] = [route.split(" ")[0], `/admin${route.split(" ")[1].replace(/:\w+/, "%E0%A4%A")}`];
        const body = /\/documents$|\/chains\/:chainId\/evidence$/.test(route) ? new Upload({ kind: "OTHER" }, SIGNED) : {};
        const asked = async (actor: Actor | null) => {
          const answer = await app.request(actor, method, to, body);
          return [answer.status, said(answer)];
        };
        expect(await asked(ADMIN), route).toEqual([500, "Something went wrong!"]);
        expect(await asked(S_ADMIN), route).toEqual([403, "This needs the Real Estate module."]);
        expect(await asked(null), route).toEqual([401, "Access denied. No token provided."]);
      }
      expect(changesOf(before, await app.rows())).toEqual({});
      // Nor is a paper of a type the upload does not take.
      const exe = await app.request(ADMIN, "POST", `/admin/sales/deals/${DEAL.closing}/documents`, new Upload({ kind: "OTHER" }, { ...SIGNED, name: "a.exe", type: "application/x-msdownload" }));
      expect([exe.status, said(exe)]).toEqual([500, "Something went wrong!"]);
      expect(changesOf(before, await app.rows())).toEqual({});
      expect(app.stored).toEqual([]);
    },
  },
  {
    title: "the Company itself as a holder of a title: its own Person is recorded once, and stays recorded when the request is then refused",
    async run(app: SaveRouteApp) {
      const start = await app.rows();
      const itself = { owner: { companySelf: true } };
      const refused = await app.request(ADMIN, "POST", `/admin/sales/buildings/${BAKARA}/title-chain`, { links: [itself, { owner: { personId: PERSON.foreignSeller } }] });
      expect([refused.status, said(refused)]).toEqual([404, "Person not found in this Company"]);
      const left = changesOf(start, await app.rows());
      expect(Object.keys(left)).toEqual(["core_persons"]); // it is recorded before the transaction the refusal undoes
      const [own] = left.core_persons.added;
      expect(own).toMatchObject({ company_id: C, is_company_self: true, name: "Hamar Homes" });

      const before = await app.rows();
      const link = await app.request(ADMIN, "POST", `/admin/sales/title/chains/${CHAIN.offer}/links`, itself);
      expect([link.status, link.body?.data.ownerPersonId], link.text).toEqual([201, own.id]);
      const whole = await app.request(ADMIN, "POST", `/admin/sales/buildings/${BAKARA}/title-chain`, { links: [itself] });
      expect(whole.status, whole.text).toBe(201);
      const changes = changesOf(before, await app.rows());
      expect(changes.core_persons).toBeUndefined();
      expect(changes.sales_title_links.added.map((l) => l.owner_person_id)).toEqual([own.id, own.id, own.id]);
    },
  },
  {
    title: "the same title chain and the same evidence sent again to a whole Building: every Unit has it already, and nothing is written",
    async run(app: SaveRouteApp) {
      const post = async (to: string, body: unknown) => {
        const answer = await app.request(ADMIN, "POST", `/admin/sales/buildings/${HODAN}/${to}`, body);
        expect(answer.status, answer.text).toBe(201);
        return answer.body?.data;
      };
      const evidence = { kind: "SALE_DEED", documentId: PAPER };
      await post("title-chain", { plotNumber: "HT-0" });
      const second = await post("title-chain/evidence", { ...evidence, linkSequence: 2 });
      expect([second.attached, second.skipped.find((x: { unitId: string }) => x.unitId === UNIT.listed).reason]).toEqual([[], "Unit 103's chain has no owner number 2."]);
      expect((await post("title-chain/evidence", evidence)).attached).toHaveLength(11);
      const before = await app.rows();
      expect(await post("title-chain", { plotNumber: "HT-9" })).toMatchObject({ created: [], skipped: { length: 11 } });
      expect(await post("title-chain/evidence", evidence)).toMatchObject({ attached: [], skipped: { length: 11 } });
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "a title chain's place: a reading outside the Company's country is refused, and an edit that changes nothing writes nothing",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`UPDATE company SET country = 'Somalia' WHERE id = '${C}'`);
      const before = await app.rows();
      const swapped = { latitude: 45.3421, longitude: 2.0412 };
      for (const [method, to] of [["POST", `title/units/${UNIT.free}/chain`], ["PATCH", `title/chains/${CHAIN.listed}`], ["POST", `buildings/${HODAN}/title-chain`]] as const) {
        const refused = await app.request(ADMIN, method, `/admin/sales/${to}`, swapped);
        expect([refused.status, said(refused)], to).toEqual([400, expect.stringMatching(/^Coordinates 45\.3421, 2\.0412 are outside Somalia\./)]);
      }
      const same = await app.request(ADMIN, "PATCH", `/admin/sales/title/chains/${CHAIN.listed}`, { plotNumber: "HT-103" });
      expect([same.status, same.body?.data.chain.plotNumber], same.text).toEqual([200, "HT-103"]);
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "title evidence by a paper the Company has already: no file is stored; a file whose evidence is refused stays in the store with no row",
    async run(app: SaveRouteApp) {
      const post = (body: unknown) => app.request(ADMIN, "POST", `/admin/sales/title/chains/${CHAIN.listed}/evidence`, body);
      const before = await app.rows();
      const answer = await post({ kind: "MUNICIPAL_APPROVAL", documentId: PAPER, issuer: "Hodan district" });
      expect(answer.status, answer.text).toBe(201);
      const changes = changesOf(before, await app.rows());
      expect(Object.keys(changes).sort()).toEqual(["core_unit_events", "sales_title_evidence"]);
      expect(changes.sales_title_evidence.added[0]).toMatchObject({ title_chain_id: CHAIN.listed, title_link_id: null, kind: "MUNICIPAL_APPROVAL", document_id: PAPER, issuer: "Hodan district" });
      expect(app.stored).toEqual([]);

      const then = await app.rows();
      const refused = await post(new Upload({ kind: "WITNESS" }, DEED));
      expect([refused.status, said(refused)]).toEqual([400, "A witness must be a Person"]);
      expect(changesOf(then, await app.rows())).toEqual({});
      expect(app.stored).toHaveLength(1);
      const exe = await post(new Upload({ kind: "OTHER" }, { ...DEED, name: "a.exe", type: "application/x-msdownload" }));
      expect([exe.status, said(exe)]).toEqual([500, "Something went wrong!"]);
      expect(app.stored).toHaveLength(1);
      expect(changesOf(then, await app.rows())).toEqual({});
    },
  },
  {
    title: "a Unit taken out of sales and put back: a new period, which cannot begin inside the old one",
    async run(app: SaveRouteApp) {
      const post = (step: string, body: unknown = {}) => app.request(ADMIN, "POST", `/admin/sales/units/${UNIT.free}/inventory-item${step}`, body);
      expect((await post("/detach", { effectiveTo: "2026-12-05" })).status).toBe(200);
      const before = await app.rows();
      const again = await post("/detach", { effectiveTo: "2026-12-05" });
      expect(again.status, again.text).toBe(409);
      const inside = await post("", { effectiveFrom: "2026-12-04" });
      expect([inside.status, inside.body?.code]).toEqual([409, "ATTACH_INSIDE_PAST_PERIOD"]);
      expect(changesOf(before, await app.rows())).toEqual({});
      const back = await post(""); // no day given: now
      expect(back.status, back.text).toBe(201);
      const changes = changesOf(before, await app.rows());
      expect(changes.sales_inventory_items).toMatchObject({ added: [{ unit_id: UNIT.free, effective_from: "2026-12-10T09:00:00", effective_to: null }], changed: [] });
    },
  },
  {
    // As it is today: no index holds one open period for each Unit, so both are saved.
    title: "a Unit put into sales twice at once: two open periods; taken out twice at once: one period ended, and its history told twice",
    async run(app: SaveRouteApp) {
      const twice = async (unitId: string, step: string, body: unknown) => {
        const before = await app.rows();
        const { waited, answers } = await app.atOnce("sales_inventory_items", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/sales/units/${unitId}/inventory-item${step}`, body)));
        return { waited, statuses: answers.map((a) => a.status).sort(), changes: changesOf(before, await app.rows()) };
      };
      const attached = await twice(UNIT.none, "", { effectiveFrom: "2026-12-01" });
      expect([attached.waited, attached.statuses]).toEqual([2, [201, 201]]);
      expect(attached.changes.sales_inventory_items.added.map((i) => [i.unit_id, i.effective_to])).toEqual([[UNIT.none, null], [UNIT.none, null]]);
      const detached = await twice(UNIT.free, "/detach", { effectiveTo: "2026-12-01" });
      expect([detached.waited, detached.statuses]).toEqual([2, [200, 200]]);
      expect(detached.changes.sales_inventory_items.changed.map((c) => c.after.id)).toEqual([ITEM.free]);
      expect([detached.changes.core_unit_events.added.length, detached.changes.audit_log.added.length]).toEqual([2, 2]);
    },
  },
  {
    // As it is today: the indexes keep the rows right, and the second is answered 500, not 409.
    title: "a title chain, or its next owner, sent twice at once: one is saved, and the other fails",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      for (const [table, to, body, says] of [
        ["sales_title_chains", `units/${UNIT.free}/chain`, { plotNumber: "HT-101" }, "Failed to create the title chain"],
        ["sales_title_links", `chains/${CHAIN.listed}/links`, { owner: { personId: PERSON.buyer } }, "Failed to add the owner to the title chain"],
      ] as const) {
        const { waited, answers } = await app.atOnce(table, [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/sales/title/${to}`, body)));
        expect([waited, answers.map((a) => a.status).sort()], to).toEqual([2, [201, 500]]);
        expect(said(answers.find((a) => a.status === 500)!)).toBe(says);
      }
      const changes = changesOf(before, await app.rows());
      expect([changes.sales_title_chains.added.length, changes.sales_title_links.added.length, changes.core_unit_events.added.length]).toEqual([1, 1, 2]);
    },
  },
  {
    title: "a Building taken out of sales twice at once: ended once",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const { waited, answers } = await app.atOnce("sales_building_attachments", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/sales/buildings/${DAYAX}/attachment/end`, { effectiveTo: "2026-12-01" })));
      expect([waited, answers.map((a) => a.status).sort()]).toEqual([2, [200, 409]]);
      expect(said(answers.find((a) => a.status === 409)!)).toBe("This building's period in Real Estate has already ended.");
      const changes = changesOf(before, await app.rows());
      expect([changes.sales_inventory_items.changed.length, changes.core_unit_events.added.length, changes.audit_log.added.length]).toEqual([2, 2, 1]);
    },
  },
  {
    title: "a Building the Company sells for itself: the Company's own Person is recorded once, whoever asks again",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const answer = await app.request(ADMIN, "POST", `/admin/sales/buildings/${BAKARA}/attachment`, { ...NEW_PERIOD, ownerPersonId: undefined, companyOwnsIt: true, unitIds: [UNIT.b1] });
      expect(answer.status, answer.text).toBe(201);
      const again = await app.request(ADMIN, "PATCH", `/admin/sales/buildings/${HODAN}/attachment`, { companyOwnsIt: true });
      expect(again.status, again.text).toBe(200);
      const changes = changesOf(before, await app.rows());
      expect(changes.core_persons.added).toHaveLength(1);
      const [own] = changes.core_persons.added;
      expect(own).toMatchObject({ company_id: C, is_company_self: true, name: "Hamar Homes" });
      expect([changes.sales_building_attachments.added[0].owner_person_id, changes.sales_building_attachments.changed[0].after.owner_person_id]).toEqual([own.id, own.id]);
      expect(changes.sales_inventory_items.added.map((i) => i.unit_id)).toEqual([UNIT.b1]);
    },
  },
  {
    title: "a listing taken off the market and put back: the day it was first listed stays, and a second open listing of the Unit is refused",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const move = (key: Key, to: string) => app.request(ADMIN, "POST", `/admin/sales/listings/${LISTING[key]}/state`, { to });
      expect((await move("listed", "WITHDRAWN")).status).toBe(200);
      const next = await app.request(ADMIN, "POST", "/admin/sales/listings", { unitId: UNIT.listed, askingPriceMinor: 100 });
      expect(next.status, next.text).toBe(201);
      const refused = await move("listed", "LISTED");
      expect([refused.status, said(refused)]).toEqual([409, "This unit already has another open listing."]);
      expect((await move("back", "LISTED")).status).toBe(200);
      const changes = changesOf(before, await app.rows());
      expect(Object.keys(changes).sort()).toEqual(["audit_log", "sales_listings"]);
      expect(changes.audit_log.added).toHaveLength(3); // withdrawn, the new one, put back: the refused one left none
      expect(changes.sales_listings.added.map((l) => l.id)).toEqual([next.body?.data.id]);
      expect(changes.sales_listings.changed.map((l) => [l.after.id, l.after.state]).sort()).toEqual([[LISTING.listed, "WITHDRAWN"], [LISTING.back, "LISTED"]].sort());
      const back = changes.sales_listings.changed.find((l) => l.after.id === LISTING.back)!;
      expect(back.after.listed_at).toBe(back.before.listed_at);
      expect(back.after.listed_at).not.toBe(back.after.state_changed_at);
    },
  },
  {
    title: "the double-sale check again: clear answers 200 and writes nothing; the same matches never raise a second hold",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const clear = await app.request(ADMIN, "POST", CHECK("offer"));
      expect(clear.status, clear.text).toBe(200);
      expect(clear.body?.data).toEqual({ dealId: DEAL.offer, matches: [], clearedBy: [] });
      const held = await app.request(ADMIN, "POST", CHECK("held"));
      expect([held.status, held.body?.data.hold.id]).toEqual([409, made.hold]);
      expect(changesOf(before, await app.rows())).toEqual({});
      const cleared = await app.request(SECOND_ADMIN, "POST", RESOLVE(), CLEARED);
      expect(cleared.status, cleared.text).toBe(200);
      const then = await app.rows();
      const passed = await app.request(ADMIN, "POST", CHECK("held"));
      expect(passed.status, passed.text).toBe(200);
      expect(passed.body?.data.clearedBy.map((h: { id: string }) => h.id)).toEqual([made.hold]);
      expect(changesOf(then, await app.rows())).toEqual({});
    },
  },
  {
    title: "a hold is not cleared by who worked on the deal, nor by a login with no Person; either may uphold it, and it stays held",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const own = await app.request(ADMIN, "POST", RESOLVE(), CLEARED);
      expect([own.status, own.body?.code, said(own)]).toEqual([403, "HOLD_SELF_CLEARANCE_REFUSED", expect.stringMatching(/cannot be cleared by a user who raised or worked on deal/)]);
      const nobody = await app.request(THIRD_ADMIN, "POST", RESOLVE(), CLEARED);
      expect([nobody.status, nobody.body?.code, said(nobody)]).toEqual([403, "HOLD_SELF_CLEARANCE_REFUSED", expect.stringMatching(/this login has none\.$/)]);
      expect(changesOf(before, await app.rows())).toEqual({});
      const upheld = await app.request(ADMIN, "POST", RESOLVE(), { ...CLEARED, outcome: "UPHELD" });
      expect([upheld.status, upheld.body?.data.resolution]).toEqual([200, "UPHELD"]);
      const then = await app.rows();
      expect((await app.request(SECOND_ADMIN, "POST", RESOLVE(), CLEARED)).status).toBe(409);
      expect((await app.request(ADMIN, "POST", CHECK("held"))).status).toBe(409);
      expect(changesOf(then, await app.rows())).toEqual({});
    },
  },
  {
    title: "a deposit asked for twice at once is taken once, and of two buyers' deals on one listing only one is reserved",
    async run(app: SaveRouteApp) {
      const reserve = (deal: string) => () => app.request(ADMIN, "POST", `/admin/sales/deals/${deal}/reserve`, RESERVE);
      const { waited, answers: twice } = await app.atOnce("sales_deals", [reserve(DEAL.offer), reserve(DEAL.offer)]);
      expect([waited, twice.map((a) => a.status).sort()], twice.map((a) => a.text).join("\n")).toEqual([2, [200, 409]]);
      const offers = [];
      for (const buyerPersonId of [PERSON.buyer, PERSON.second]) offers.push(await app.request(ADMIN, "POST", "/admin/sales/deals", { ...NEW_OFFER, buyerPersonId, occurredAt: "2026-12-01" }));
      expect(offers.map((a) => a.status)).toEqual([201, 201]);
      const { waited: waiting, answers: both } = await app.atOnce("sales_listings", offers.map((o) => reserve(o.body?.data.id)));
      expect([waiting, both.filter((a) => a.status === 200).length], both.map((a) => a.text).join("\n")).toEqual([2, 1]);
      const rows = await app.rows();
      expect(rows.sales_deals.filter((d) => d.listing_id === LISTING.listed).map((d) => [d.state, d.deposit_minor]).sort()).toEqual([["OFFER", 0], ["RESERVATION", 450_000]]);
      expect(Number(rows.account.find((a) => a.id === CASH.till)!.balance)).toBe(9000);
      expect(depositFaults(rows)).toEqual([]);
    },
  },
  {
    title: "an offer withdrawn moves no money and leaves its listing on the market",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const answer = await app.request(ADMIN, "POST", `/admin/sales/deals/${DEAL.offer}/withdraw`);
      expect(answer.status, answer.text).toBe(200);
      const changes = changesOf(before, await app.rows());
      expect(Object.keys(changes).sort()).toEqual(["sales_deal_events", "sales_deals"]);
      expect(changes.sales_deals.changed[0].after).toMatchObject({ state: "WITHDRAWN", deposit_outcome: null });
    },
  },
  {
    title: "a deal held as a possible double sale is neither forfeited nor closed, and no money moves; falling through refunds the buyer",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      for (const [step, kind] of [["forfeit", "FORFEIT_BLOCKED"], ["close", "CLOSE_BLOCKED"]] as const) {
        const start = await app.rows();
        const answer = await app.request(ADMIN, "POST", `/admin/sales/deals/${DEAL.held}/${step}`);
        expect(answer.status, answer.text).toBe(409);
        const changes = changesOf(start, await app.rows());
        expect(Object.keys(changes), step).toEqual(["sales_deal_events"]);
        expect(changes.sales_deal_events.added).toMatchObject([{ deal_id: DEAL.held, kind, from_state: "CLOSING", to_state: "CLOSING", facts: { holdId: made.hold }, by_user_id: ADMIN.id }]);
        if (step === "close") expect(answer.body?.data).toMatchObject({ deal: { id: DEAL.held, state: "CLOSING" }, hold: { id: made.hold } });
      }
      const refunded = await app.request(ADMIN, "POST", `/admin/sales/deals/${DEAL.held}/fall-through`);
      expect(refunded.status, refunded.text).toBe(200);
      const rows = await app.rows();
      expect(await booked(app, changesOf(before, rows))).toEqual({ SALES_DEPOSIT_REFUND: ["2050 3000", "Cash & Bank -3000"] });
      expect(depositFaults(rows)).toEqual([]);
    },
  },
  {
    title: "a deposit corrected down: refused when its Account has not the money, and with the shortfall acknowledged an alarm says so",
    async run(app: SaveRouteApp) {
      const post = (deal: string, step: string, body: unknown) => app.request(ADMIN, "POST", `/admin/sales/deals/${deal}/${step}`, body);
      expect((await post(DEAL.offer, "reserve", RESERVE)).status).toBe(200); // 4,500 into the till
      expect((await post(DEAL.held, "fall-through", { refundAccountId: CASH.till })).status).toBe(200); // 3,000 out of it
      const before = await app.rows();
      const down = { depositMinor: 100_000, note: "Typed 4,500 for 1,000" };
      const refused = await post(DEAL.offer, "deposit-correction", down);
      expect(refused.status, refused.text).toBe(400);
      expect(changesOf(before, await app.rows())).toEqual({});
      const answer = await post(DEAL.offer, "deposit-correction", { ...down, acknowledgeShortfall: true });
      expect(answer.status, answer.text).toBe(200);
      const rows = await app.rows();
      const changes = changesOf(before, rows);
      expect(await booked(app, changes)).toEqual({ SALES_DEPOSIT_CORRECTION: ["2050 3500", "Cash & Bank -3500"] });
      expect(Number(rows.account.find((a) => a.id === CASH.till)!.balance)).toBe(-2000);
      expect(changes.posting_failure.added).toMatchObject([{ company_id: C, operation: "SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED", source_id: DEAL.offer }]);
      expect(changes.sales_deal_events.added[0].facts).toMatchObject({ effect: "CORRECT_DOWN", acknowledgeShortfall: { byUserId: ADMIN.id, accountId: CASH.till, balanceAfterMinor: -200_000, shortfallMinor: 200_000 } });
      expect(depositFaults(rows)).toEqual([]);
    },
  },
  {
    // The rows a close saves are proved by src/business/assoc/save-routes/assoc-title-save-routes.postgres.test.ts.
    title: "a close: refused to who may not ask it, done once, and after a hold is cleared by another administrator",
    async run(app: SaveRouteApp) {
      const close = (deal: string, actor: Actor | null = ADMIN) => app.request(actor, "POST", `/admin/sales/deals/${deal}/close`, { occurredAt: "2026-12-06" });
      const before = await app.rows();
      for (const [actor, status, error] of [
        [D_ADMIN, 404, "Deal not found"],
        [S_ADMIN, 403, "This needs the Real Estate module."],
        [MANAGER, 403, "Access denied. Insufficient permissions."],
        [TENANT_USER, 403, "Access denied. Insufficient permissions."],
        [null, 401, "Access denied. No token provided."],
      ] as const) {
        const refused = await close(DEAL.closing, actor);
        expect([refused.status, said(refused)], actor?.name).toEqual([status, error]);
      }
      const early = await close(DEAL.reserved);
      expect([early.status, said(early)]).toEqual([409, "A deal in reservation cannot move to closed"]);
      expect(changesOf(before, await app.rows())).toEqual({});

      const { waited, answers: both } = await app.atOnce("sales_deals", [() => close(DEAL.closing), () => close(DEAL.closing)]);
      expect([waited, both.map((a) => a.status).sort()], both.map((a) => a.text).join("\n")).toEqual([2, [200, 409]]);
      const once = changesOf(before, await app.rows());
      expect(once.sales_listings.changed.map((l) => [l.after.id, l.after.state])).toEqual([[LISTING.closing, "SOLD"]]);
      expect(once.sales_title_links.added).toMatchObject([{ title_chain_id: CHAIN.closing, sequence: 2, owner_person_id: PERSON.buyer }]);
      expect(await booked(app, once)).toEqual({ SALES_DEPOSIT_APPLIED: ["2050 8000", "2060 -8000"] });

      expect((await app.request(SECOND_ADMIN, "POST", RESOLVE(), CLEARED)).status).toBe(200);
      const cleared = await close(DEAL.held);
      expect(cleared.status, cleared.text).toBe(200);
      expect(depositFaults(await app.rows())).toEqual([]);
    },
  },
];

// ------------------------------------------------------------------ the reads

const ASKERS: ReadAsk[] = [
  { why: FOREIGN_ADMIN, actor: D_ADMIN },
  { why: NO_SALES_ADMIN, actor: S_ADMIN },
  { why: "wrong role: the Building's manager", actor: MANAGER },
  { why: "wrong role: a tenant", actor: TENANT_USER },
  { why: "nobody signed in", actor: null },
];
/** A read as the Company's admin, as each of those who may not, and `more`. */
const read = (to: string, more: ReadAsk[], params?: Record<string, string>): ReadRouteCase => ({
  route: `GET /sales${to}`,
  mounts: ["admin"],
  asks: [...[{ why: "the Company's own" }, ...ASKERS].map((a) => ({ ...a, params })), ...more],
});
const NOT_ONE = (param: string, foreign: string): ReadAsk[] => [
  { why: "another Company's", params: { [param]: foreign } },
  { why: "one that is none", params: { [param]: NONE } },
  { why: "bad input: an id that is none", params: { [param]: "nonsense" } },
  { why: "bad input: an id that cannot be decoded", params: { [param]: "%E0%A4%A" } },
];
const reads: ReadRouteCase[] = [
  read("/listings", [
    { why: "one state", query: "state=LISTED" },
    { why: "the open ones", query: "open=true" },
    { why: "open=false leaves none out", query: "open=false" },
    { why: "one Unit's", query: `unitId=${UNIT.draft}` },
    { why: "another Company's Unit's", query: `unitId=${UNIT.foreign}` },
    { why: "three a page, the second page", query: "page=2&limit=3" },
    { why: "bad input: a state that is none", query: "state=nonsense" },
    { why: "bad input: more a page than allowed", query: "limit=101" },
  ]),
  read("/listings/:listingId", [{ why: "one that is let", params: { listingId: LISTING.draft } }, { why: "one sold", params: { listingId: LISTING.sold } }, ...NOT_ONE("listingId", LISTING.foreign)], { listingId: LISTING.listed }),
  read("/deals", [
    { why: "one state", query: "state=CLOSING" },
    { why: "one listing's", query: `listingId=${LISTING.offer}` },
    { why: "one Unit's", query: `unitId=${UNIT.sold}` },
    { why: "another Company's listing's", query: `listingId=${LISTING.foreign}` },
    { why: "bad input: a state that is none", query: "state=nonsense" },
  ]),
  read("/deals/:dealId", [{ why: "one with a deposit held", params: { dealId: DEAL.closing } }, { why: "one closed, with its paper", params: { dealId: DEAL.sold } }, ...NOT_ONE("dealId", DEAL.foreign)], { dealId: DEAL.offer }),
  read("/title/deals/:dealId/double-sale", [{ why: "one that matches nothing", params: { dealId: DEAL.offer } }, { why: "one with no title chain", params: { dealId: DEAL.bare } }, ...NOT_ONE("dealId", DEAL.foreign)], { dealId: DEAL.held }),
  read("/title/holds", [
    { why: "the open ones", query: "status=OPEN" },
    { why: "one Unit's", query: `unitId=${UNIT.sold}` },
    { why: "one deal's", query: `dealId=${DEAL.held}` },
    { why: "another Company's deal's", query: `dealId=${DEAL.foreign}` },
    { why: "bad input: a status that is none", query: "status=nonsense" },
  ]),
  read("/title/holds/:holdId", [{ why: "one upheld", params: madeHold("oldHold") }, ...NOT_ONE("holdId", "").slice(1), { why: "another Company's", params: madeHold("foreignHold") }], madeHold("hold")),
  read("/title/holds/:holdId/print", [
    { why: "with its record", params: madeHold("hold"), query: "format=json" },
    { why: "one upheld", params: madeHold("oldHold") },
    ...NOT_ONE("holdId", "").slice(1),
    { why: "another Company's", params: madeHold("foreignHold") },
  ], madeHold("hold")),
];
const BEFORE = "Moved before this group had a test: its answers are in src/gateway/";

proveSaveRoutes({
  name: "sales",
  group: /^\S+ \/api\/v1\/admin\/sales(\/|$)/,
  mounts: {
    admin: {
      actor: ADMIN,
      strangers: [
        { who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Listing not found" },
        { who: NO_SALES_ADMIN, actor: S_ADMIN, status: 403, error: "This needs the Real Estate module." },
        { who: "the Building's manager", actor: MANAGER, status: 403, error: "Access denied. Insufficient permissions." },
        { who: "a tenant", actor: TENANT_USER, status: 403, error: "Access denied. Insufficient permissions." },
        { who: "a property owner", actor: OWNER_USER, status: 403, error: "Access denied. Insufficient permissions." },
        { who: "the admin of a Company that may read and not write", actor: R_ADMIN, status: 403, error: READ_ONLY },
        { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." },
      ],
    },
  },
  seed,
  cases: adminCases.map((c) => ({ ...c, mounts: ["admin"] })),
  also,
  named: { "POST /api/v1/admin/sales/deals/:dealId/close": "The rows it saves: assoc-title-save-routes.postgres.test.ts. Who may not, twice at once and a held deal: `also`, above." },
  reads: {
    recording: path.join(__dirname, "__recordings__", "sales-reads.json"),
    cases: reads,
    named: Object.fromEntries([
      ["buildings/:buildingId/attachments", "business-doors-handover.test.ts"],
      ...["units/:unitId/inventory-items", "title/rules", "title/units/:unitId/chain", "title/chains/:chainId", "title/chains/:chainId/completeness"].map((p) => [p, "sales-title-handover.test.ts"]),
    ].map(([p, file]) => [`GET /api/v1/admin/sales/${p}`, `${BEFORE}${file}.`])),
  },
});
