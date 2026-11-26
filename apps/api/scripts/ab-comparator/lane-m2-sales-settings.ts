/*
 * THE COMPARATOR LANE OF M2 WORKER `m2-sales-settings` (26 November 2026).
 *
 * Two groups, 28 read routes: admin/sales (14) and admin/settings (14).
 *
 * WHAT THIS LANE COMPARES, AND WHAT IT HAD TO BUILD FIRST. `admin/sales` is Real Estate sales -
 * Buildings and Units offered for sale, Listings, Deals with their holding deposits, title chains
 * and double-sale holds - NOT the shop (that is `admin/pos`). The source every earlier lane copied
 * holds NO sales rows and a suspended sales Entitlement, so this lane's MongoDB side is that source
 * PLUS what the old system's own write routes wrote when scripts/m2/seed-sales-settings.mjs drove
 * them (see scripts/postgres-boot/lane-m2-sales-settings.ts). The plan below is built from those
 * rows, every one of them, never from a chosen sample.
 *
 * THE PRINCIPAL. Every request is made as the Company's own ADMIN user (the first ADMIN by email),
 * resolved per side, because layer 2 of the sales module switch (`userMayEnter`) reads the USER,
 * and the harness's default `harness-user` is nobody's row on either side.
 *
 * WHERE MONEY IS IN THIS LANE, written down because it is easy to miss:
 *   - Listing.askingPriceMinor, Deal.offerPriceMinor / agreedPriceMinor / depositMinor and
 *     SalesBuildingAttachment.costMinor / askingPriceMinor are money as INTEGER MINOR UNITS. They
 *     are not Floats, carry no MONEY-VERDICTS verdict, and the derived money map cannot find them
 *     by verdict. They are tagged by hand in rules-sales-settings.ts, each with its column.
 *   - `askingPrice` on every listing is money as TEXT: `formatMoney(askingPriceMinor / 100)`.
 *   - A double-sale hold's `record` and its printed text carry sentences about a sale.
 *
 * NOT REACHED BY ANY ROW, and said here so that an empty answer reads as declared:
 *   - `sales_deal_documents` is empty: attaching a signed paper is a multipart upload to object
 *     storage, which the seed cannot do. `GET /deals/:dealId` therefore answers `papers: []`.
 *   - No Deal is CLOSED: both checks that would have closed one raised a double-sale hold, which
 *     is the fixture's two holds.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { SALES_SETTINGS_MONEY_POINTERS, SALES_SETTINGS_RULES } from "./rules-sales-settings";

const id = (v: unknown) => String(v);

export const m2SalesSettings: Lane = {
  name: "m2-sales-settings",
  /*
   * The models the comparator RESOLVES IDS THROUGH: every model a template names plus every model a
   * `resolve-id` rule names. The whole 74-table starting point is asserted separately, by
   * scripts/m2/run-sales-settings.sh, with counts and checksums computed inside PostgreSQL.
   */
  fixtureModels: [
    "Company",
    "User",
    "Person",
    "Building",
    "Unit",
    "Property",
    "Address",
    "Account",
    "PaymentMethod",
    "Document",
    "SalesBuildingAttachment",
    "SalesInventoryItem",
    "Listing",
    "Deal",
    "DealEvent",
    "TitleChain",
    "TitleLink",
    "TitleEvidence",
    "DoubleSaleHold",
    "EmailTemplate",
    "CompanySettings",
    "CompanySmsSettings",
    "CompanyPdfSettings",
    "ScheduledDemoMessage",
  ],
  // A model whose MongoDB collection is not its model name (`@@map`).
  mongoCollections: {
    Person: "core_persons",
    Property: "core_properties",
    Address: "core_addresses",
    SalesBuildingAttachment: "sales_building_attachments",
    SalesInventoryItem: "sales_inventory_items",
    Listing: "sales_listings",
    Deal: "sales_deals",
    DealEvent: "sales_deal_events",
    TitleChain: "sales_title_chains",
    TitleLink: "sales_title_links",
    TitleEvidence: "sales_title_evidence",
    DoubleSaleHold: "sales_title_holds",
    EmailTemplate: "email_templates",
  },
  rules: SALES_SETTINGS_RULES,
  moneyPointers: SALES_SETTINGS_MONEY_POINTERS,
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const coll = (name: string) => ctx.db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const admin = users.find((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admin) throw new Error("the fixture holds no ADMIN user, so no request of this lane can be made as anybody");
    const as: Principal = { userMongoId: id(admin._id), role: "ADMIN" };

    const listings = await coll("sales_listings");
    const deals = await coll("sales_deals");
    const chains = await coll("sales_title_chains");
    const holds = await coll("sales_title_holds");
    const items = await coll("sales_inventory_items");
    const templates = await coll("email_templates");

    const S = "/api/v1/admin/sales";
    const T = `${S}/title`;
    const ST = "/api/v1/admin/settings";
    const push = (route: string, name: string, template: string, reason: string) => out.push({ route, name, template, reason, as });
    const unitNo = (unitId: unknown) => String(ctx.units.find((u) => id(u._id) === id(unitId))?.unitNumber ?? id(unitId).slice(-6));
    const buildingOf = (unitId: unknown) => {
      const u = ctx.units.find((x) => id(x._id) === id(unitId));
      const b = u ? ctx.buildings.find((x) => id(x._id) === id(u.buildingId)) : undefined;
      return b ? String(b.name) : "?";
    };
    const where = (unitId: unknown) => `${buildingOf(unitId)} ${unitNo(unitId)}`;
    // An id that is well-formed on its own side and is nobody's row: the not-found answer, which
    // both sides must still agree on. It is a real Company's id used where another kind is asked.
    const NOBODY = `{Company:${id(ctx.companies[0]._id)}}`;

    // ============================== admin/sales (14) ==========================================
    // ---- listings ------------------------------------------------------------------------
    push(`${S}/listings`, "listings, default", `${S}/listings`, "The list read, default paging: every Listing of the Company, newest first.");
    for (const state of [...new Set(listings.map((l) => String(l.state)))].sort()) {
      push(`${S}/listings`, `listings in state ${state}`, `${S}/listings?state=${state}`, "One request per state the fixture actually holds, so a filter that translated differently has every value to differ on.");
    }
    push(`${S}/listings`, "listings, open=true", `${S}/listings?open=true`, "The open filter: the states a Listing can still be sold from.");
    push(`${S}/listings`, "listings, open=false", `${S}/listings?open=false`, "The complement of the open filter.");
    push(`${S}/listings`, "listings, page 1 limit 3", `${S}/listings?page=1&limit=3`, "Paging: skip/take are translated by the database, and the page boundary is where an unstable order shows.");
    push(`${S}/listings`, "listings, page 2 limit 3", `${S}/listings?page=2&limit=3`, "The second page of the same read: with page 1 it must partition the list.");
    push(`${S}/listings`, "listings, page 3 limit 3", `${S}/listings?page=3&limit=3`, "The last page of the same read.");
    for (const unitId of [...new Set(listings.map((l) => id(l.unitId)))]) {
      push(`${S}/listings`, `listings of ${where(unitId)}`, `${S}/listings?unitId={Unit:${unitId}}`, "The by-unit filter, for every Unit that has a Listing: the filter value is an id, which differs between the sides.");
    }
    for (const l of listings) {
      push(`${S}/listings/:listingId`, `listing of ${where(l.unitId)} (${String(l.state)}) ${id(l._id).slice(-6)}`, `${S}/listings/{Listing:${id(l._id)}}`, "Every Listing in the fixture, one request each: the single-record read with its asking price as minor units AND as formatted text, and its possession state.");
    }
    push(`${S}/listings/:listingId`, "a listing that does not exist", `${S}/listings/${NOBODY}`, "The not-found answer of the single-record read.");

    // ---- sales inventory and building attachments -----------------------------------------
    for (const unitId of [...new Set(items.map((i) => id(i.unitId)))]) {
      push(`${S}/units/:unitId/inventory-items`, `inventory periods of ${where(unitId)}`, `${S}/units/{Unit:${unitId}}/inventory-items`, "Every Unit that has ever been in sales inventory: its periods, closed ones included.");
    }
    const neverInSales = ctx.units.find((u) => !items.some((i) => id(i.unitId) === id(u._id)));
    if (neverInSales) {
      push(`${S}/units/:unitId/inventory-items`, `inventory periods of ${where(neverInSales._id)} (never in sales)`, `${S}/units/{Unit:${id(neverInSales._id)}}/inventory-items`, "A real Unit with no sales period: the empty answer of this read, asked on purpose.");
    }
    for (const b of ctx.buildings) {
      push(`${S}/buildings/:buildingId/attachments`, `sales attachments of ${String(b.name)}`, `${S}/buildings/{Building:${id(b._id)}}/attachments`, "Every Building, attached to sales or not: the Building-level periods with their cost and asking price.");
    }

    // ---- deals -----------------------------------------------------------------------------
    push(`${S}/deals`, "deals, default", `${S}/deals`, "The list read: every Deal of the Company.");
    for (const state of [...new Set(deals.map((d) => String(d.state)))].sort()) {
      push(`${S}/deals`, `deals in state ${state}`, `${S}/deals?state=${state}`, "One request per Deal state the fixture actually holds.");
    }
    for (const d of deals) {
      push(`${S}/deals`, `deals on the listing of ${where(d.unitId)} ${id(d._id).slice(-6)}`, `${S}/deals?listingId={Listing:${id(d.listingId)}}`, "The by-listing filter, for every Listing that has a Deal.");
      push(`${S}/deals`, `deals on unit ${where(d.unitId)} ${id(d._id).slice(-6)}`, `${S}/deals?unitId={Unit:${id(d.unitId)}}`, "The by-unit filter, for every Unit that has a Deal.");
      push(`${S}/deals/:dealId`, `deal on ${where(d.unitId)} (${String(d.state)}) ${id(d._id).slice(-6)}`, `${S}/deals/{Deal:${id(d._id)}}`, "Every Deal in the fixture, one request each: the Deal with its events and papers - the offer, the agreed price and the holding deposit are all here.");
      push(`${T}/deals/:dealId/double-sale`, `double-sale preview of the deal on ${where(d.unitId)} ${id(d._id).slice(-6)}`, `${T}/deals/{Deal:${id(d._id)}}/double-sale`, "What a close would match, for every Deal: the matching rules run over title chains, sellers and other Deals without raising a hold.");
    }
    push(`${S}/deals/:dealId`, "a deal that does not exist", `${S}/deals/${NOBODY}`, "The not-found answer of the single-record read.");

    // ---- title ----------------------------------------------------------------------------
    push(`${T}/rules`, "title rules", `${T}/rules`, "The completeness weights and match thresholds: constants, read from no table. Compared because it is one of the 14; it proves the route is mounted and nothing about the port.");
    for (const c of chains) {
      push(`${T}/units/:unitId/chain`, `title chain of ${where(c.unitId)}`, `${T}/units/{Unit:${id(c.unitId)}}/chain`, "The chain read by its Unit, for every Unit that has one: plot, owners in sequence, evidence, completeness score.");
      push(`${T}/chains/:chainId`, `title chain ${where(c.unitId)} by id`, `${T}/chains/{TitleChain:${id(c._id)}}`, "The same chain read by its own id.");
      push(`${T}/chains/:chainId/completeness`, `completeness of the chain of ${where(c.unitId)}`, `${T}/chains/{TitleChain:${id(c._id)}}/completeness`, "The completeness score alone: arithmetic over the chain's links and evidence.");
    }
    const noChain = ctx.units.find((u) => !chains.some((c) => id(c.unitId) === id(u._id)));
    if (noChain) {
      push(`${T}/units/:unitId/chain`, `title chain of ${where(noChain._id)} (none recorded)`, `${T}/units/{Unit:${id(noChain._id)}}/chain`, "A real Unit with no title chain: the answer for nothing-recorded.");
    }
    push(`${T}/chains/:chainId`, "a title chain that does not exist", `${T}/chains/${NOBODY}`, "The not-found answer.");
    push(`${T}/chains/:chainId/completeness`, "completeness of a chain that does not exist", `${T}/chains/${NOBODY}/completeness`, "The not-found answer.");

    push(`${T}/holds`, "holds, default", `${T}/holds`, "Every double-sale hold of the Company, newest first.");
    for (const status of [...new Set(holds.map((h) => String(h.status)))].sort()) {
      push(`${T}/holds`, `holds with status ${status}`, `${T}/holds?status=${status}`, "One request per hold status the fixture actually holds.");
    }
    for (const h of holds) {
      const tag = `${where(h.unitId)} (${String(h.status)}) ${id(h._id).slice(-6)}`;
      push(`${T}/holds`, `holds on unit of ${tag}`, `${T}/holds?unitId={Unit:${id(h.unitId)}}`, "The by-unit filter, for every Unit with a hold.");
      push(`${T}/holds`, `holds on deal of ${tag}`, `${T}/holds?dealId={Deal:${id(h.dealId)}}`, "The by-deal filter, for every Deal with a hold.");
      push(`${T}/holds/:holdId`, `hold ${tag}`, `${T}/holds/{DoubleSaleHold:${id(h._id)}}`, "Every hold, one request each: the stored record of what matched.");
      push(`${T}/holds/:holdId/print`, `hold ${tag}, printed`, `${T}/holds/{DoubleSaleHold:${id(h._id)}}/print`, "The plain-text paper of the hold: sentences, compared as text.");
      push(`${T}/holds/:holdId/print`, `hold ${tag}, printed as json`, `${T}/holds/{DoubleSaleHold:${id(h._id)}}/print?format=json`, "The same paper as { text, record }.");
    }
    push(`${T}/holds/:holdId`, "a hold that does not exist", `${T}/holds/${NOBODY}`, "The not-found answer.");
    push(`${T}/holds/:holdId/print`, "printing a hold that does not exist", `${T}/holds/${NOBODY}/print`, "The not-found answer.");

    // ============================== admin/settings (14) =======================================
    const settings: Array<[string, string, string]> = [
      ["/company-profile", "company profile", "The Company row as the settings screen shows it."],
      ["/company-profile/timezones", "time zone options", "The time zone list: computed from the runtime's zone database, read from no table."],
      ["/notifications", "notification settings", "CompanySettings' notification switches, with the handler's defaults where no row field is set."],
      ["/email", "email settings", "The email provider settings; secrets are masked by the handler."],
      ["/email-templates", "email templates", "The Company's templates plus the platform defaults."],
      ["/automation", "automation settings", "The scheduler's settings for this Company."],
      ["/lease-terms", "lease terms settings", "The lease terms defaults: late fee and grace values are money and day counts."],
      ["/sms", "sms settings", "The SMS provider settings; CompanySmsSettings holds a row in this fixture."],
      ["/whatsapp", "whatsapp settings", "The WhatsApp settings; no row in this fixture, so the handler's answer for nothing-saved."],
      ["/pdf", "pdf settings", "The document settings built from the Company row where no CompanyPdfSettings row exists, plus the effective context."],
      ["/pdf/context", "pdf context", "The effective document context alone."],
      ["/waafipay", "waafipay settings", "The payment gateway settings; no row in this fixture."],
      ["/job-demo", "job demo list", "The scheduled demo messages; none in this fixture."],
    ];
    for (const [path, name, reason] of settings) push(`${ST}${path}`, name, `${ST}${path}`, reason);
    for (const t of templates) {
      push(`${ST}/email-templates/:id`, `email template ${String(t.name)} ${id(t._id).slice(-6)}`, `${ST}/email-templates/{EmailTemplate:${id(t._id)}}`, "Every template in the fixture, one request each: subject and HTML body, where templated money text would be.");
    }
    push(`${ST}/email-templates/:id`, "an email template that does not exist", `${ST}/email-templates/${NOBODY}`, "The not-found answer.");

    return out;
  },
};
