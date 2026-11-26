#!/usr/bin/env node
/*
 * M2 (worker `m2-sales-settings`) - BUILD THE SALES FIXTURE WITH THE OLD SYSTEM'S OWN WRITE ROUTES.
 *
 * WHY. The source every earlier lane copied (`sukaan_b23_test`) holds ZERO rows in all ten
 * `sales_*` collections and its `sales` Entitlement is `suspended`. Compared as it stands, this
 * lane's 14 sales routes would be one module refusal compared 14 times - identical, and proving
 * nothing. So the lane's source is `m2ss_source`: a document copy of `sukaan_b23_test` on this
 * lane's own mongod, PLUS what this script causes the application to write.
 *
 * HOW, and the rule it keeps. NOTHING IS INSERTED INTO A COLLECTION BY THIS SCRIPT. Every step is
 * an HTTP request to the application's own router, served by the MongoDB-only harness lane
 * `m2-sales-settings-seed` (scripts/postgres-boot/lane-m2-sales-settings.ts), so every row was
 * validated, numbered, audited and - where it is money - POSTED by the code that does that in
 * production. The fixture is therefore what the old system would have held, not what a migration
 * author imagined it holds.
 *
 * It is NOT idempotent and is not meant to be: it is run ONCE against a fresh copy, and the
 * resulting database is the source of record for the lane (its counts are in the migration
 * report's `sourceCounts`). Re-running it against a seeded database fails on the first conflict.
 *
 *   node scripts/m2/seed-sales-settings.mjs --base=http://127.0.0.1:4731 --log=<path.json>
 *
 * Exit 0 = every step answered the status it declares. Exit 1 = a step did not, and it is named.
 * A step that EXPECTS a refusal (409) says so: a refusal the fixture needs is a result, not an error.
 */
import fs from "node:fs";

const argv = process.argv.slice(2);
const flag = (n) => (argv.find((a) => a.startsWith(`--${n}=`)) || "").split("=").slice(1).join("=");
const BASE = flag("base") || "http://127.0.0.1:4731";
const LOG = flag("log") || null;
const ONLY_FROM = Number(flag("from") || 0);

const COMPANY = "6afd5935cb73743928a01de2"; // Hamar Homes
const ADMIN = "6afd5935cb73743928a01de5"; //   ahmed@gmail.com, ADMIN
const GLOBAL = "6afd58db6fda605c2360ae68"; //  global@gmail.com, GLOBAL_ADMIN

// The fixture's own rows, by the names a person can check them under.
const B = { waberi: "6afd5936cb73743928a01e30", bakara: "6afd5936cb73743928a01e2f", hodan: "6afd5936cb73743928a01e2e" };
const U = {
  wh203: "6afd5939cb73743928a01efa",
  wh204: "6afd5939cb73743928a01f01",
  wh303: "6afd5939cb73743928a01f13",
  wh304: "6afd5939cb73743928a01f19",
  wh305: "6afd598fcb73743928a02bad",
  wh306: "6afd598fcb73743928a02bb3",
  bp104: "6afd5938cb73743928a01eb7",
  bp204: "6afd5938cb73743928a01ed0",
  ht404: "6afd5938cb73743928a01e8d",
};
const P = {
  abdirahman: "6afd5936cb73743928a01e33",
  fadumo: "6afd5937cb73743928a01e7c",
  nimco: "6afd5938cb73743928a01e95",
  mohamed: "6afd5938cb73743928a01ea6",
  abdikarim: "6afd5938cb73743928a01ebf",
  khadija: "6afd5939cb73743928a01efc",
};
const ACCOUNT = { salaam: "6afd5936cb73743928a01e0d", premier: "6afd5936cb73743928a01e10", cash: "6afd5936cb73743928a01e13", evc: "6afd5936cb73743928a01e16" };
const METHOD = { cash: "6afd5936cb73743928a01e19", evc: "6afd5936cb73743928a01e1a", bank: "6afd5936cb73743928a01e1b" };

const steps = [];
let n = 0;
async function call(label, method, path, body, { as = "ADMIN", expect = [200, 201] } = {}) {
  n += 1;
  if (n < ONLY_FROM) return null;
  const headers = {
    "content-type": "application/json",
    "x-harness-user-id": as === "GLOBAL_ADMIN" ? GLOBAL : ADMIN,
    "x-harness-user-role": as,
    ...(as === "GLOBAL_ADMIN" ? {} : { "x-harness-company-id": COMPANY }),
  };
  const res = await fetch(BASE + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* a non-JSON answer is recorded as text */
  }
  const ok = expect.includes(res.status);
  steps.push({ n, label, method, path, body: body ?? null, status: res.status, expected: expect, ok, answer: json ?? text.slice(0, 2000) });
  process.stderr.write(`${ok ? "ok  " : "FAIL"} ${String(n).padStart(2)} ${method} ${path} -> ${res.status}  ${label}\n`);
  if (!ok) {
    process.stderr.write(`     ${text.slice(0, 1200)}\n`);
    finish(1);
  }
  return json;
}
function finish(code) {
  if (LOG) fs.writeFileSync(LOG, JSON.stringify({ gate: "m2-sales-settings-seed", base: BASE, verdict: code === 0 ? "PASS" : "FAIL", steps }, null, 1) + "\n");
  process.exit(code);
}

const S = "/api/v1/admin/sales";

// ---- 0. the Module, turned on by the platform's own route (an EntitlementChange row is written) ----
await call("sales entitlement: suspended -> active", "PUT", `/api/v1/global/entitlements/companies/${COMPANY}/sales`,
  { status: "active", source: "manual_override", reason: "M2 lane m2-sales-settings: the fixture needs the Real Estate module in use so its 14 read routes answer over rows" },
  { as: "GLOBAL_ADMIN" });

// ---- 1. a Building offered for sale UNIT BY UNIT, the Company as principal ----------------------
await call("Waberi Heights attached to sales, six unlet flats", "POST", `${S}/buildings/${B.waberi}/attachment`, {
  effectiveFrom: "2026-10-01",
  sellMode: "UNIT_BY_UNIT",
  capacity: "PRINCIPAL",
  companyOwnsIt: true,
  costMinor: 45000000,
  askingPriceMinor: 61250050,
  offerTerms: "Cash or bank transfer; 10% holding deposit",
  description: "Waberi Heights: six upper-floor flats offered for sale",
  viewingArrangements: "By appointment, Saturday to Thursday",
  unitIds: [U.wh203, U.wh204, U.wh303, U.wh304, U.wh305, U.wh306],
});
await call("Waberi Heights attachment amended: the asking price moved", "PATCH", `${S}/buildings/${B.waberi}/attachment`, { askingPriceMinor: 60999999 });

// ---- 2. single Units in two other Buildings, one period CLOSED again ----------------------------
await call("Bakara 104 into sales inventory", "POST", `${S}/units/${U.bp104}/inventory-item`, { effectiveFrom: "2026-10-05T00:00:00.000Z" });
await call("Bakara 204 into sales inventory", "POST", `${S}/units/${U.bp204}/inventory-item`, { effectiveFrom: "2026-10-06T00:00:00.000Z" });
await call("Bakara 204 taken out again (a closed period)", "POST", `${S}/units/${U.bp204}/inventory-item/detach`, { effectiveTo: "2026-10-20T00:00:00.000Z" });
await call("Bakara 204 into sales inventory a second time", "POST", `${S}/units/${U.bp204}/inventory-item`, { effectiveFrom: "2026-11-01T00:00:00.000Z" });

// ---- 3. Listings: the asking prices are chosen so that no two are equal and none is round -------
const listing = {};
const mk = async (key, unitId, askingPriceMinor, extra = {}) => {
  const r = await call(`listing ${key}`, "POST", `${S}/listings`, { unitId, askingPriceMinor, ...extra });
  listing[key] = r.data.id;
};
await mk("wh203", U.wh203, 9850075, { state: "LISTED", availableFrom: "2026-10-10T00:00:00.000Z", notes: "Corner flat, sea view" });
await mk("wh204", U.wh204, 10125010, { state: "LISTED", notes: "Second floor, two bedrooms" });
await mk("wh303", U.wh303, 11200001, { state: "LISTED", availableFrom: "2026-11-01T00:00:00.000Z" });
await mk("wh304", U.wh304, 11499999, { state: "LISTED" });
await mk("wh305", U.wh305, 12075033, { state: "DRAFT", notes: "Draft: awaiting photographs" });
await mk("wh306", U.wh306, 12300000, { state: "LISTED" });
await mk("bp104", U.bp104, 7450020, { state: "LISTED", notes: "Shop-front unit, Bakara Plaza" });
await mk("bp204", U.bp204, 7999990, { state: "DRAFT" });
await call("listing wh306: the price is corrected", "PATCH", `${S}/listings/${listing.wh306}`, { askingPriceMinor: 12345678, notes: "Top floor, re-priced" });
await call("listing bp204: DRAFT -> LISTED", "POST", `${S}/listings/${listing.bp204}/state`, { to: "LISTED" });
await call("listing wh306: LISTED -> WITHDRAWN", "POST", `${S}/listings/${listing.wh306}/state`, { to: "WITHDRAWN" });

// ---- 4. Title chains: the plot, who held it, and the papers behind each transfer ---------------
const T = `${S}/title`;
const chain = {};
const mkChain = async (key, unitId, body) => {
  const r = await call(`title chain ${key}`, "POST", `${T}/units/${unitId}/chain`, body);
  chain[key] = r.data.chain.id;
  return r;
};
await mkChain("wh203", U.wh203, { plotNumber: "WBR-203", parcelNumber: "P-11873", plotDescription: "Second floor, east corner, Waberi Heights", latitude: 2.03711, longitude: 45.33412, coordinateAccuracyM: 8.5, address: { locality: "Waberi", street: "Jidka Sodonka", city: "Mogadishu", state: "Banaadir", country: "Somalia" } });
await mkChain("wh204", U.wh204, { plotNumber: "WBR-204", parcelNumber: "P-11874", latitude: 2.03712, longitude: 45.33415, coordinateAccuracyM: 12 });
await mkChain("wh303", U.wh303, { plotNumber: "WBR-303", plotDescription: "Third floor, no survey reading on file" });
await mkChain("bp104", U.bp104, { plotNumber: "BKR-104", parcelNumber: "P-20417", latitude: 2.04388, longitude: 45.31807, coordinateAccuracyM: 5.25 });

const link = {};
const mkLink = async (key, chainKey, body) => {
  const r = await call(`title link ${key}`, "POST", `${T}/chains/${chain[chainKey]}/links`, body);
  link[key] = r.data.id;
};
await mkLink("wh203a", "wh203", { owner: { identity: { name: "Xaaji Cumar Maxamed Jaamac", phone: "+252615550101", nationalId: "SO-1962-004417", nationality: "Somali" } }, acquiredOn: "1998-01-01", acquiredOnPrecision: "YEAR", relinquishedOn: "2014-06-01", relinquishedOnPrecision: "MONTH", acquiredBy: "ALLOCATION", note: "Original allocation, municipal register 1998" });
await mkLink("wh203b", "wh203", { owner: { personId: P.mohamed }, acquiredOn: "2014-06-15", acquiredOnPrecision: "DAY", relinquishedOn: "2026-03-02", relinquishedOnPrecision: "DAY", acquiredBy: "PURCHASE" });
await mkLink("wh203c", "wh203", { owner: { companySelf: true }, acquiredOn: "2026-03-02", acquiredOnPrecision: "DAY", acquiredBy: "PURCHASE", note: "Bought by the company for resale" });
await mkLink("wh204a", "wh204", { owner: { personId: P.khadija }, acquiredOn: "2009-01-01", acquiredOnPrecision: "YEAR", relinquishedOn: "2026-02-10", acquiredBy: "INHERITANCE" });
await mkLink("wh204b", "wh204", { owner: { companySelf: true }, acquiredOn: "2026-02-10", acquiredBy: "PURCHASE" });
await mkLink("bp104a", "bp104", { owner: { companySelf: true }, acquiredOn: "2021-09-01", acquiredOnPrecision: "MONTH", acquiredBy: "PURCHASE" });

const ev = async (label, chainKey, body) => call(`title evidence ${label}`, "POST", `${T}/chains/${chain[chainKey]}/evidence`, body);
await ev("wh203 witness to the 2014 sale", "wh203", { titleLinkId: link.wh203b, kind: "WITNESS", person: { identity: { name: "Sheekh Axmed Nuur Cali", phone: "+252615550144" } }, issuedOn: "2014-06-15", note: "Witnessed the sale deed being signed" });
await ev("wh203 elders' approval", "wh203", { titleLinkId: link.wh203b, kind: "ELDERS_APPROVAL", person: { personId: P.abdikarim }, issuedOn: "2014-06-10", reference: "ELD/2014/77", issuer: "Guddiga Odayaasha Waaberi" });
await ev("wh203 tax receipt", "wh203", { titleLinkId: link.wh203c, kind: "TAX_RECEIPT", issuedOn: "2026-03-05", reference: "TR-2026-000913", issuer: "Banaadir Regional Administration", note: "Transfer tax paid: USD 1,275.50" });
await ev("wh203 coordinate survey", "wh203", { kind: "COORDINATE_SURVEY", issuedOn: "2026-03-01", reference: "SRV-4471", issuer: "Hodan Survey Office" });
await ev("wh204 municipal approval", "wh204", { titleLinkId: link.wh204b, kind: "MUNICIPAL_APPROVAL", issuedOn: "2026-02-12", reference: "MUN/26/0412", issuer: "Dowladda Hoose ee Xamar" });
await ev("bp104 witness", "bp104", { titleLinkId: link.bp104a, kind: "WITNESS", person: { personId: P.fadumo }, issuedOn: "2021-09-03" });

// ---- 5. Deals: every state the read routes can show, and every way a holding deposit moves -----
//
//   openOffer    OFFER                       no money
//   reserved     RESERVATION                 deposit IN  (bank)            + a double-sale hold, UPHELD
//   withdrawn    WITHDRAWN                   deposit IN, then REFUNDED     (cash box)
//   fellThrough  FALLEN_THROUGH              deposit IN, then REFUNDED     (bank)
//   forfeited    (forfeit)                   deposit IN, then FORFEITED    (bank)
//   closing      CLOSING                     deposit IN  (mobile money)    + a double-sale hold, OPEN
//
// The deposits are chosen so that none is round and no two are equal: 9,700.25 / 5,001.10 /
// 2,222.22 / 1,234.56 / 7,400.33. A total that is right only by coincidence of equal amounts is not right.
const D = `${S}/deals`;
const deal = {};
const offer = async (key, listingKey, buyerPersonId, offerPriceMinor, occurredAt, note) => {
  const r = await call(`offer ${key}`, "POST", D, { listingId: listing[listingKey], buyerPersonId, offerPriceMinor, occurredAt, ...(note ? { note } : {}) });
  deal[key] = r.data.id;
};
await offer("openOffer", "wh304", P.nimco, 11000000, "2026-11-02", "Opening offer, below asking");

await offer("reserved", "wh203", P.abdirahman, 9700000, "2026-11-03", "Offer made in person at the site office");
await call("deal reserved: holding deposit 9,700.25 into Salaam Bank", "POST", `${D}/${deal.reserved}/reserve`, { depositMinor: 970025, moneyAccountId: ACCOUNT.salaam, paymentMethodId: METHOD.bank, agreedPriceMinor: 9750050, occurredAt: "2026-11-05" });

await offer("withdrawn", "wh204", P.fadumo, 10000000, "2026-11-04");
await call("deal withdrawn: reserved first, deposit 5,001.10 in cash", "POST", `${D}/${deal.withdrawn}/reserve`, { depositMinor: 500110, moneyAccountId: ACCOUNT.cash, paymentMethodId: METHOD.cash, agreedPriceMinor: 10050000, occurredAt: "2026-11-06" });
await call("deal withdrawn: the buyer withdraws, deposit refunded from the cash box", "POST", `${D}/${deal.withdrawn}/withdraw`, { refundAccountId: ACCOUNT.cash, occurredAt: "2026-11-09", note: "Buyer withdrew before signing" });

await offer("fellThrough", "wh303", P.nimco, 11100000, "2026-11-07");
await call("deal fellThrough: reserved, deposit 2,222.22 into Salaam Bank", "POST", `${D}/${deal.fellThrough}/reserve`, { depositMinor: 222222, moneyAccountId: ACCOUNT.salaam, paymentMethodId: METHOD.bank, agreedPriceMinor: 11150000, occurredAt: "2026-11-08" });
await call("deal fellThrough: falls through, deposit refunded from Salaam Bank", "POST", `${D}/${deal.fellThrough}/fall-through`, { refundAccountId: ACCOUNT.salaam, occurredAt: "2026-11-10", note: "Financing refused" });

await offer("forfeited", "bp204", P.abdirahman, 7900000, "2026-11-08");
await call("deal forfeited: reserved, deposit 1,234.56 into Premier Bank", "POST", `${D}/${deal.forfeited}/reserve`, { depositMinor: 123456, moneyAccountId: ACCOUNT.premier, paymentMethodId: METHOD.bank, agreedPriceMinor: 7950000, occurredAt: "2026-11-09" });
await call("deal forfeited: the buyer defaults, the deposit is kept", "POST", `${D}/${deal.forfeited}/forfeit`, { occurredAt: "2026-11-15", note: "Buyer missed the completion date twice" });

await offer("closing", "bp104", P.abdikarim, 7400000, "2026-11-08", "Full asking, less 500.20");
await call("deal closing: reserved, deposit 7,400.33 by EVC", "POST", `${D}/${deal.closing}/reserve`, { depositMinor: 740033, moneyAccountId: ACCOUNT.evc, paymentMethodId: METHOD.evc, agreedPriceMinor: 7399980, occurredAt: "2026-11-11" });
await call("deal closing: start closing", "POST", `${D}/${deal.closing}/start-closing`, { occurredAt: "2026-11-14" });

// ---- 6. Double-sale holds. A 409 here is the RESULT: the check refused the sale and wrote a hold.
//         A hold may be CLEARED only by a login linked to a Person record, and the Company ADMIN has none
//         (HOLD_SELF_CLEARANCE_REFUSED, measured), so the resolved hold is UPHELD. `resolvedOn` is
//         TODAY: a hold cannot be resolved before the day it was raised, and it is raised now.
const TODAY = new Date().toISOString().slice(0, 10);
const h1 = await call("double-sale check on deal reserved: REFUSED, a hold is raised", "POST", `${T}/deals/${deal.reserved}/double-sale`, undefined, { expect: [409] });
await call("that hold is resolved UPHELD", "POST", `${T}/holds/${h1.data.hold.id}/resolve`, { outcome: "UPHELD", note: "The seller could not show authority to sell unit 203; the sale stays refused until the company signs.", resolvedOn: TODAY });
await call("double-sale check on deal closing: REFUSED, a hold is raised and left OPEN", "POST", `${T}/deals/${deal.closing}/double-sale`, undefined, { expect: [409] });

// ---- 7. Settings, through their own write routes. The money in these is TEXT: a bank line with a
//         late fee in it, a template body with a fee in it, a scheduled message with a rent in it.
const ST = "/api/v1/admin/settings";
await call("pdf settings saved (a CompanyPdfSettings row now exists)", "PUT", `${ST}/pdf`, { pdfBrandColor: "#0e7490", pdfAccentColor: "#7c3aed", pdfFooterText: "Hamar Homes - thank you for your payment", pdfBankDetails: "Salaam Bank, A/C 0012-334455-01, USD. Late fee after the 5th: $25.00", pdfShowBankDetails: true, pdfTaxId: "TIN-778-201", pdfShowTaxId: true, pdfSubtitle: "Property management and sales" });
await call("automation settings changed", "PUT", `${ST}/automation`, { rentReminderDays: [10, 5, 2], maintenanceIdleHours: 36, invoiceDueDay: 7 });
await call("lease terms changed", "PUT", `${ST}/lease-terms`, { minimumLeaseLength: 3, minimumLeaseUnit: "MONTHS" });
await call("notification settings changed", "PUT", `${ST}/notifications`, { maintenanceAlertsEnabled: false });
await call("a demo message scheduled for 2027", "POST", `${ST}/job-demo`, { scheduledAt: "2027-01-15T09:00:00.000Z", emailTo: "ahmed@gmail.com", whatsappTo: "+252616666886", message: "Rent of $450.00 is due on the 5th" });
await call("a company email template created", "POST", `${ST}/email-templates`, { name: "Deposit received", type: "RECEIPT", subject: "We received your deposit of {{amount}}", htmlBody: "<p>Dear {{tenantName}}, we received {{amount}} on {{date}}. A late fee of $25.00 applies after the 5th.</p>" });

finish(0);
