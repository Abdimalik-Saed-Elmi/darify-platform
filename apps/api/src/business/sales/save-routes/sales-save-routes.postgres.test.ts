/**
 * THE SAVE ROUTES AND THE READS OF REAL ESTATE SALES, ON A REAL POSTGRESQL: a Building put into sales, the listings, the deals
 * and the double-sale holds.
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
import { changesOf, day, proveSaveRoutes, said, type Actor, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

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
const login = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa300 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = login(1, "Ahmed", "ADMIN", C); // opened every deal
const SECOND_ADMIN = login(2, "Sahra", "ADMIN", C); // worked on none of them
const THIRD_ADMIN = login(3, "Nuur", "ADMIN", C); // a login with no Person
const MANAGER = login(4, "Hassan", "MANAGER", C); // of HODAN
const TENANT_USER = login(5, "Amina", "TENANT", C);
const D_ADMIN = login(6, "Farah", "ADMIN", D);
const S_ADMIN = login(7, "Jama", "ADMIN", S);

const HODAN = hexId(0xb31); // in sales
const BAKARA = hexId(0xb32); // not in sales yet
const EMPTY = hexId(0xb33); // no Units
const D_BUILDING = hexId(0xb34);
const HODAN_PERIOD = hexId(0xb41);
const PERSON = {
  seller: hexId(0x3301), buyer: hexId(0x3302), second: hexId(0x3303), stranger: hexId(0x3304), ahmed: hexId(0x3305), sahra: hexId(0x3306),
  foreignSeller: hexId(0x3307), foreignBuyer: hexId(0x3308),
};

/** One Unit for each state a sale can be in, so that no deal is another's double sale. */
const NUMBERS = { free: "101", draft: "102", listed: "103", offer: "104", reserved: "105", closing: "106", bare: "107", held: "108", sold: "109", back: "110", none: "111", b1: "B1", b2: "B2", foreign: "201" } as const;
type Key = keyof typeof NUMBERS;
const KEYS = Object.keys(NUMBERS) as Key[];
const ids = (from: number) => Object.fromEntries(KEYS.map((k, i) => [k, hexId(from + i)])) as Record<Key, string>;
const UNIT = ids(0x1301);
const ITEM = ids(0x1401);
const LISTING = ids(0x1501);
const DEAL = ids(0x1601);
const CHAIN = ids(0x1701);
const LINK = ids(0x1801);
const companyOf = (k: Key) => (k === "foreign" ? D : C);
const buildingOf = (k: Key) => (k === "foreign" ? D_BUILDING : k === "b1" || k === "b2" ? BAKARA : HODAN);
const CASH = { bank: hexId(0x8311), till: hexId(0x8312) };
const PAPER = hexId(0x8411);
const made = { hold: "", oldHold: "", foreignHold: "" };
const madeHold = (of: keyof typeof made) => ({ get holdId() { return made[of]; } }) as Record<string, string>;

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"], [S, "Jazeera Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "sales", source: "plan", status: id === S ? "suspended" : "active", starts_on: day("2026-01-01"), ...at });
  }
  for (const u of [ADMIN, SECOND_ADMIN, THIRD_ADMIN, MANAGER, TENANT_USER, D_ADMIN, S_ADMIN]) {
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
  for (const [id, company_id, name] of [[HODAN, C, "Hodan Towers"], [BAKARA, C, "Bakara Plaza"], [EMPTY, C, "Empty Plot"], [D_BUILDING, D, "Lido House"]]) await add("building", { id, company_id, name, ...at });
  await add("staff_assignment", { id: HODAN, company_id: C, user_id: MANAGER.id, building_id: HODAN, role: "MANAGER", is_active: true, ...at });
  await add("sales_building_attachments", {
    id: HODAN_PERIOD, company_id: C, building_id: HODAN, effective_from: day("2026-09-01"), open_slot: "OPEN", sell_mode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", cost_minor: 50_000_000, currency: "USD",
    owner_person_id: PERSON.seller, owner_origin: "RECORDED", attached_by_user_id: ADMIN.id, ...at,
  });
  for (const key of KEYS) {
    await add("unit", { id: UNIT[key], company_id: companyOf(key), building_id: buildingOf(key), unit_number: NUMBERS[key], floor_number: 1, ...at });
    if (key === "none" || key === "b1" || key === "b2") continue;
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
  await add("sales_deal_documents", { id: PAPER, company_id: C, deal_id: DEAL.sold, document_id: PAPER, kind: "TRANSFER_DEED", by_user_id: ADMIN.id, attached_at: day("2026-11-09") });

  for (const [id, name, type] of [[CASH.bank, "Main bank", "BANK"], [CASH.till, "Office cash", "CASH"]]) await add("account", { id, company_id: C, name, type, balance: 0, ...at });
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
const NOTE = "The parties showed the deed: Omar sold it to Hodan in May";
const CLEARED = { outcome: "CLEARED", note: NOTE, resolvedOn: "2026-12-05" };
const NEW_PERIOD = { effectiveFrom: "2026-12-01", ownerPersonId: PERSON.seller, sellMode: "UNIT_BY_UNIT", capacity: "AGENT", costMinor: 40_000_000, askingPriceMinor: 60_000_000, description: "Two flats" };
const NEW_LISTING = { unitId: UNIT.free, askingPriceMinor: 12_500_050, availableFrom: "2027-01-01", notes: "Corner flat", state: "LISTED" };
const NEW_OFFER = { listingId: LISTING.listed, buyerPersonId: PERSON.buyer, sellerPersonId: PERSON.seller, offerPriceMinor: 9_800_000, occurredAt: "2026-12-08", note: "By phone" };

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
];

// ------------------------------------------------------------------ what takes more than one request

const CHECK = (key: Key) => `/admin/sales/title/deals/${DEAL[key]}/double-sale`;
const RESOLVE = () => `/admin/sales/title/holds/${made.hold}/resolve`;
const also = [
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
      const move = (key: Key, to: string) => app.request(ADMIN, "POST", `/admin/sales/listings/${LISTING[key]}/state`, { to });
      expect((await move("listed", "WITHDRAWN")).status).toBe(200);
      const next = await app.request(ADMIN, "POST", "/admin/sales/listings", { unitId: UNIT.listed, askingPriceMinor: 100 });
      expect(next.status, next.text).toBe(201);
      const refused = await move("listed", "LISTED");
      expect([refused.status, said(refused)]).toEqual([409, "This unit already has another open listing."]);
      expect((await move("back", "LISTED")).status).toBe(200);
      const back = (await app.rows()).sales_listings.find((l) => l.id === LISTING.back)!;
      expect(back.state).toBe("LISTED");
      expect(back.listed_at).not.toBe(back.state_changed_at);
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
      const passed = await app.request(ADMIN, "POST", CHECK("held"));
      expect(passed.status, passed.text).toBe(200);
      expect(passed.body?.data.clearedBy.map((h: { id: string }) => h.id)).toEqual([made.hold]);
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
      expect((await app.request(SECOND_ADMIN, "POST", RESOLVE(), CLEARED)).status).toBe(409);
      expect((await app.request(ADMIN, "POST", CHECK("held"))).status).toBe(409);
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

const DEPOSITS = "Takes, holds or gives back a buyer's deposit, or ends the deal: proved and moved with the deposits.";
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
        { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." },
      ],
    },
  },
  seed,
  cases: adminCases.map((c) => ({ ...c, mounts: ["admin"] })),
  also,
  named: Object.fromEntries(["reserve", "withdraw", "fall-through", "forfeit", "start-closing", "close", "deposit-correction", "documents"].map((p) => [`POST /api/v1/admin/sales/deals/:dealId/${p}`, DEPOSITS])),
  reads: {
    recording: path.join(__dirname, "__recordings__", "sales-reads.json"),
    cases: reads,
    named: Object.fromEntries([
      ["buildings/:buildingId/attachments", "business-doors-handover.test.ts"],
      ...["units/:unitId/inventory-items", "title/rules", "title/units/:unitId/chain", "title/chains/:chainId", "title/chains/:chainId/completeness"].map((p) => [p, "sales-title-handover.test.ts"]),
    ].map(([p, file]) => [`GET /api/v1/admin/sales/${p}`, `${BEFORE}${file}.`])),
  },
});
