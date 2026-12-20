/**
 * APPENDED STEP O1/H1 (issue #207, P3 M05; plan 02 section 3, M05's "add" column): AN OWNERSHIP EDITED AND DELETED,
 * AND THE HANDOVER OF A LET UNIT - against the books the core scenario (stages 00-05) left, on the demo company, at the
 * frozen "today" of 2025-03-18.
 *
 * O1, the ownership writes the core scenario does not make (it opens three Ownerships, S01-S03, and sets one Unit's fee
 * terms, S04):
 *   1. an Ownership's end date is set (PUT /ownerships/:ownershipId): Khadija's Hodan Towers 201 (S01) ends on
 *      2025-03-31 - the Mandate follows it in the same transaction; an empty edit is refused (400);
 *   2. an Ownership is deleted (DELETE /ownerships/:ownershipId): Abdikarim's Bakara Plaza G04 (S03) - its Mandate
 *      closes; deleting it again answers 404;
 *   3. the Unit it left is assigned again (PUT /units/:unitId/assignment): Bakara Plaza G04 to Nimco from 2025-03-10;
 *   4. two Units are bulk-assigned to one Owner (POST /owners/:ownerId/ownerships/bulk): Hodan Towers 404 and Bakara
 *      Plaza 104 to Abdikarim from 2025-03-12, first refused without confirmReassign (409 UNITS_ALREADY_OWNED), then
 *      confirmed - each Unit's Mandate closes with its fee terms frozen, a new one opens;
 *   5. an owner login is made and given a Unit (POST /units/:unitId/owners/bootstrap): Waberi Heights 304;
 *   6. a Unit's fee terms are set on its new Mandate (PUT /units/:unitId/fee-settings): Hodan Towers 404.
 * H1, the handover of a let Unit (POST /units/:unitId/handover, to pm): Waberi Heights 101 - let to Zamzam Abdullahi
 *   Omar since January, every Invoice paid - is sold. The sale is set up through the database as sales would have left
 *   it (the Unit taken into sales on 2025-03-01, a Listing, a CLOSED Deal to Sahra Ali Duale, the Owner O1 bootstrapped), then handed over on
 *   2025-03-15: the seller's Ownership ends, the buyer's begins, the Mandate moves to the buyer (#210) and the Lease goes on. A second handover of
 *   the same sale is refused (NOT_IN_SALES).
 *
 * Then what the Units look like after (rows-after.json: every Ownership, Management Mandate and fee row of the Company,
 * by natural keys) and the books after. Every call goes through ../handlers/ownership.ts (Express at the pin; the
 * NestJS controllers once the slice re-points ../ownership-writes.ts), as the demo admin.
 */
import type { Handler } from "../handlers/handler";
import { ownershipWriteHandlers, unitFeeSettingsHandlers } from "../handlers/ownership";
import type { Call } from "../scenario";
import type { ExtensionContext, ExtensionOutput } from "./index";

const STEP = "O1 ownership edit and delete; H1 handover of a let unit";

export async function run(ctx: ExtensionContext): Promise<ExtensionOutput[]> {
  const h = await ownershipWriteHandlers();
  const fees = await unitFeeSettingsHandlers();
  const { call, ok, db, company } = ctx;
  const C = company.id;
  const transcript: Array<{ step: string; request: unknown; response: Call }> = [];
  const record = (step: string, request: unknown, response: Call) => {
    transcript.push({ step, request, response });
    return response;
  };
  const expect = (c: Call, status: number, what: string) => {
    if (c.status !== status) throw new Error(`${STEP}: ${what} answered ${c.status}, not ${status}: ${JSON.stringify(c.body)}`);
    return c;
  };
  const unitId = async (building: string, unitNumber: string) => {
    const u = await db.unit.findFirst({ where: { companyId: C, unitNumber, isDeleted: false, building: { name: building } }, select: { id: true } });
    if (!u) throw new Error(`${STEP}: no unit ${building}|${unitNumber}`);
    return u.id;
  };
  const ownerId = async (first: string) => {
    const u = await db.user.findFirst({ where: { companyId: C, email: `${first}.owner@hamarhomes.test` }, select: { id: true } });
    if (!u) throw new Error(`${STEP}: no owner ${first}`);
    return u.id;
  };
  const activeOwnership = async (unit: string) => {
    const o = await db.ownership.findFirst({ where: { companyId: C, unitId: unit, isActive: true, isDeleted: false }, select: { id: true } });
    if (!o) throw new Error(`${STEP}: no active Ownership on ${unit}`);
    return o.id;
  };

  // ---------------------------------------------------------------------------------------------- O1
  const hodan201 = await unitId("Hodan Towers", "201");
  const own201 = await activeOwnership(hodan201);
  expect(record("an empty edit of an Ownership: refused", { ownershipId: "Hodan Towers|201 (Khadija)", body: {} },
    await call(h.updateOwnership, { params: { ownershipId: own201 }, body: {} })), 400, "an empty Ownership edit");
  const endBody = { endDate: "2025-03-31" };
  ok(record("end Khadija's Ownership of Hodan Towers 201 on 2025-03-31", { ownershipId: "Hodan Towers|201 (Khadija)", body: endBody },
    await call(h.updateOwnership, { params: { ownershipId: own201 }, body: endBody })), "O1 end an Ownership");

  const g04 = await unitId("Bakara Plaza", "G04");
  const ownG04 = await activeOwnership(g04);
  ok(record("delete Abdikarim's Ownership of Bakara Plaza G04", { ownershipId: "Bakara Plaza|G04 (Abdikarim)" },
    await call(h.deleteOwnership, { params: { ownershipId: ownG04 } })), "O1 delete an Ownership");
  expect(record("delete it again: not found", { ownershipId: "Bakara Plaza|G04 (Abdikarim)" },
    await call(h.deleteOwnership, { params: { ownershipId: ownG04 } })), 404, "deleting a deleted Ownership");

  const nimco = await ownerId("nimco");
  const assignBody = { ownerId: nimco, startDate: "2025-03-10" };
  ok(record("assign Bakara Plaza G04 to Nimco from 2025-03-10", { unitId: "Bakara Plaza|G04", body: { ...assignBody, ownerId: "nimco" } },
    await call(h.upsertUnitAssignment, { params: { unitId: g04 }, body: assignBody })), "O1 assign a Unit");

  const abdikarim = await ownerId("abdikarim");
  const hodan404 = await unitId("Hodan Towers", "404");
  const bakara104 = await unitId("Bakara Plaza", "104");
  const bulkBody = { unitIds: [hodan404, bakara104], startDate: "2025-03-12" };
  const shown = { unitIds: ["Hodan Towers|404", "Bakara Plaza|104"], startDate: "2025-03-12" };
  expect(record("bulk-assign two owned Units to Abdikarim without confirmReassign: refused", { ownerId: "abdikarim", body: shown },
    await call(h.bulkAssignUnitsToOwner, { params: { ownerId: abdikarim }, body: bulkBody })), 409, "a bulk assignment of owned Units");
  ok(record("bulk-assign them, confirmed", { ownerId: "abdikarim", body: { ...shown, confirmReassign: true } },
    await call(h.bulkAssignUnitsToOwner, { params: { ownerId: abdikarim }, body: { ...bulkBody, confirmReassign: true } })), "O1 bulk assignment");

  const waberi304 = await unitId("Waberi Heights", "304");
  const bootBody = { name: "Sahra Ali Duale", email: "sahra.owner@hamarhomes.test", password: "O1-bootstrap-pass", phone: "+252610000304", startDate: "2025-03-14" };
  ok(record("make an owner login and give it Waberi Heights 304", { unitId: "Waberi Heights|304", body: { ...bootBody, password: "<8+ characters>" } },
    await call(h.bootstrapOwnerForUnit, { params: { unitId: waberi304 }, body: bootBody })), "O1 owner bootstrap");

  const feeBody = { serviceFeeType: "FIXED", serviceFeeValue: 30.5, additionalFees: [{ name: "Security", type: "PERCENTAGE", value: 1.75 }] };
  ok(record("set Hodan Towers 404's fee terms on its new Mandate", { unitId: "Hodan Towers|404", body: feeBody },
    await call(fees.upsertUnitFeeSettings as Handler, { params: { unitId: hodan404 }, body: feeBody })), "O1 fee terms");

  // ---------------------------------------------------------------------------------------------- H1
  const waberi101 = await unitId("Waberi Heights", "101");
  const seller = await db.ownership.findFirst({ where: { companyId: C, unitId: waberi101, isActive: true, isDeleted: false }, select: { personId: true } });
  // The buyer: Sahra Ali Duale, bootstrapped by O1 - a Person with an owner login (the handover refuses a buyer without one:
  // BUYER_HAS_NO_OWNER_LOGIN, temporary gate R6-I-2).
  const sahraLogin = await db.user.findFirst({ where: { companyId: C, email: "sahra.owner@hamarhomes.test" }, select: { id: true } });
  const buyer = (await db.person.findFirst({ where: { companyId: C, userId: sahraLogin?.id ?? "-" }, select: { id: true } }))!;
  if (!buyer) throw new Error(`${STEP}: the bootstrapped owner has no Person`);
  const item = await db.salesInventoryItem.create({ data: { companyId: C, unitId: waberi101, effectiveFrom: new Date("2025-03-01T00:00:00.000Z") } });
  const listing = await db.listing.create({ data: { companyId: C, salesInventoryItemId: item.id, unitId: waberi101, state: "SOLD", stateChangedAt: new Date("2025-03-14T00:00:00.000Z"), askingPriceMinor: 9_500_000, currency: "USD" } as never });
  const deal = await db.deal.create({
    data: {
      companyId: C, listingId: listing.id, unitId: waberi101, buyerPersonId: buyer.id, sellerPersonId: seller?.personId ?? null, state: "CLOSED",
      offerPriceMinor: 9_000_000, agreedPriceMinor: 9_000_000, currency: "USD", stateChangedAt: new Date("2025-03-14T00:00:00.000Z"),
    } as never,
  });
  const handoverBody = { saleRef: deal.id, to: "pm", transferDate: "2025-03-15", buyers: [{ personId: buyer.id }] };
  const handoverShown = { saleRef: "<the CLOSED Deal on Waberi Heights|101>", to: "pm", transferDate: "2025-03-15", buyers: [{ personId: "Sahra Ali Duale" }] };
  ok(record("hand Waberi Heights 101 (let) over to its buyer, into Property Management", { unitId: "Waberi Heights|101", body: handoverShown },
    await call(h.unitHandover, { params: { unitId: waberi101 }, body: handoverBody })), "H1 handover");
  const again = record("hand it over again: refused", { unitId: "Waberi Heights|101", body: handoverShown },
    await call(h.unitHandover, { params: { unitId: waberi101 }, body: handoverBody }));
  if (again.status < 400) throw new Error(`${STEP}: a second handover of one sale answered ${again.status}`);

  return [
    {
      file: "transcript.json",
      endpoint: "PUT/DELETE /ownerships/:ownershipId; PUT /units/:unitId/assignment; POST /owners/:ownerId/ownerships/bulk; POST /units/:unitId/owners/bootstrap; PUT /units/:unitId/fee-settings; POST /units/:unitId/handover",
      screen: "Unit: Owner, Ownerships, fee settings; Owner: assign Units; sales: hand a sold Unit over",
      value: transcript,
    },
    { file: "rows-after.json", endpoint: "(database read) every Ownership, Management Mandate and fee row of the Company, by natural keys", screen: "none (the rows the Owner Invoice bills from)", value: await rowsAfter(ctx) },
    { file: "books-after.json", endpoint: "GET /accounting/trial-balance?asOf=2025-03-31; journal lines; GET /financial/accounts(/:accountId)", screen: "Accounting: trial balance; Cash & Bank", value: await ctx.booksAfter() },
  ];
}

/** Ownerships, Mandates and fee rows, each by its Unit and owner's e-mail, never an id; sorted. */
async function rowsAfter(ctx: ExtensionContext) {
  const { db, company } = ctx;
  const C = company.id;
  const [units, users, persons, ownerships, mandates, feeRows] = await Promise.all([
    db.unit.findMany({ where: { companyId: C }, select: { id: true, unitNumber: true, building: { select: { name: true } } } }),
    db.user.findMany({ where: { companyId: C }, select: { id: true, email: true } }),
    db.person.findMany({ where: { companyId: C }, select: { id: true, name: true } }),
    db.ownership.findMany({ where: { companyId: C } }),
    db.managementMandate.findMany({ where: { companyId: C } }),
    db.unitFeeSettings.findMany({ where: { companyId: C } }),
  ]);
  const unit = new Map(units.map((u) => [u.id, `${u.building?.name ?? ""}|${u.unitNumber}`]));
  const email = new Map(users.map((u) => [u.id, u.email]));
  const person = new Map(persons.map((p) => [p.id, p.name]));
  const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
  const ownershipKey = new Map(ownerships.map((o) => [o.id, `${unit.get(o.unitId)} ${email.get(o.ownerId) ?? o.ownerId} from ${day(o.startDate)}${o.isDeleted ? " (deleted)" : ""}`]));
  const byKey = <T extends { key: string }>(rows: T[]) => rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return {
    ownerships: byKey(ownerships.map((o) => ({
      key: ownershipKey.get(o.id)!, unit: unit.get(o.unitId), owner: email.get(o.ownerId) ?? null, person: o.personId ? person.get(o.personId) ?? null : null,
      startDate: day(o.startDate), endDate: day(o.endDate), isActive: o.isActive, isDeleted: o.isDeleted, occupancyType: o.occupancyType ?? null,
      ownerShare: (o as { ownerShare?: number | null }).ownerShare ?? null,
    }))),
    mandates: byKey(mandates.map((m) => ({
      key: `${unit.get(m.unitId)} from ${day(m.startDate)} ${m.ownershipId ? ownershipKey.get(m.ownershipId) ?? "?" : "(no ownership)"}`,
      unit: unit.get(m.unitId), ownership: m.ownershipId ? ownershipKey.get(m.ownershipId) ?? null : null,
      representative: m.representativeOwnerUserId ? email.get(m.representativeOwnerUserId) ?? null : null,
      startDate: day(m.startDate), endDate: day(m.endDate), isActive: m.isActive, isDeleted: m.isDeleted, origin: m.origin,
      feesAreAssumed: m.feesAreAssumed, periodApportionment: m.periodApportionment ?? null, closedFeeTerms: m.closedFeeTerms ?? null,
    }))),
    feeRows: byKey(feeRows.map((f) => ({
      key: `${unit.get(f.unitId)}${f.isDeleted ? " (deleted)" : ""}${f.mandateId ? "" : " (no mandate)"}`, // no id in the key, on either engine
      unit: unit.get(f.unitId), serviceFeeType: f.serviceFeeType, serviceFeeValue: f.serviceFeeValue, additionalFees: f.additionalFees ?? null, isDeleted: f.isDeleted,
      mandate: f.mandateId ? (() => { const m = mandates.find((x) => x.id === f.mandateId); return m ? `${unit.get(m.unitId)} from ${day(m.startDate)}` : "?"; })() : null,
    }))),
  };
}
