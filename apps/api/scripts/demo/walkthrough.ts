/**
 * `npm run demo:walkthrough`: the association and real-estate flows, run through the HTTP API of a
 * running demo (`npm run demo:start`), narrated in plain words. Run it once after each
 * `npm run demo:reset`: it records this month's association cycle and sells two more plots, and a
 * second run would find them already done.
 *
 * It reads only .demo/refs.json (ids the seed left behind) and talks to the API as the Company's
 * admin, as the second admin, and never to the database directly.
 */
import fs from "fs";
import { applyDemoEnv, DEMO_REFS_FILE, demoApiBase, demoApiHealth, type DemoRefs } from "./env";

applyDemoEnv("serve");

const API = demoApiBase();
const money = (minor: number) => `$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// The demo Company's own calendar day (Brief 15: the Company's time zone decides the day, never the server's UTC).
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Mogadishu" }).format(new Date());

let stepNo = 0;
function step(title: string) {
  stepNo += 1;
  console.log(`\n${stepNo}. ${title}`);
}
const say = (text: string) => console.log(`   ${text}`);
const detail = (text: string) => console.log(`      ${text}`);

class Stopped extends Error {}

type Json = Record<string, any>;
type Reply = { status: number; body: Json };

async function call(token: string | null, method: string, path: string, body?: unknown, form?: FormData): Promise<Reply> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !form) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API}${path}`, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const text = await res.text();
  let parsed: Json;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  if (res.status === 429) throw new Stopped("The API's rate limit answered 429. Wait fifteen minutes, or reset the demo, and run the walkthrough again.");
  return { status: res.status, body: parsed };
}

/** The reply must be a success; otherwise stop with the API's own words. */
function ok(r: Reply, what: string): Json {
  if (r.status >= 200 && r.status < 300 && r.body?.success !== false) return r.body?.data ?? r.body;
  const err = r.body?.error ?? r.body?.message ?? JSON.stringify(r.body);
  const msg = typeof err === "string" ? err : JSON.stringify(err);
  throw new Stopped(`${what}: the API answered ${r.status}${r.body?.code ? ` ${r.body.code}` : ""}: ${msg}`);
}

/** The reply must be a refusal (4xx); return it so the refusal can be shown. */
function refused(r: Reply, what: string): Json {
  if (r.status >= 400 && r.status < 500) return r.body;
  throw new Stopped(`${what}: expected a refusal, but the API answered ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`);
}

async function login(email: string, password: string): Promise<string> {
  const r = await call(null, "POST", "/auth/login", { email, password });
  const data = ok(r, `Logging in as ${email}`);
  if (!data.token) throw new Stopped(`Logging in as ${email}: no token in the reply`);
  return data.token as string;
}

function paper(name: string, text: string): [Blob, string] {
  return [new Blob([`%PDF-1.4\n% Sukaan demo paper (invented): ${text}\n%%EOF\n`], { type: "application/pdf" }), name];
}

const words = (kind: string) => kind.toLowerCase().replace(/_/g, " ");
const HOLD_WORDS: Record<string, string> = {
  SAME_PLOT: "the same plot number or parcel is already on another title chain",
  SAME_COORDINATES: "another title chain places its plot within 15 metres of this one",
  SAME_ADDRESS: "another title chain names the same address",
  SAME_UNIT: "the same unit is in another live sale",
  SHARED_OWNER: "an owner appears on both chains",
  NO_TITLE_CHAIN: "the unit has no usable title chain",
  SELLER_NOT_TITLE_HOLDER: "the seller is not the chain's current owner",
  SAME_UNIT_NUMBER: "another unit in the same building has the same number",
};

async function main() {
  if (!fs.existsSync(DEMO_REFS_FILE)) throw new Stopped("No seeded demo found. Run `npm run demo:reset` first, then `npm run demo:start`, then this.");
  const refs = JSON.parse(fs.readFileSync(DEMO_REFS_FILE, "utf8")) as DemoRefs;
  try {
    const h = await fetch(demoApiHealth());
    if (!h.ok) throw new Error(String(h.status));
  } catch {
    throw new Stopped(`The demo API is not answering at ${API}. Start it with \`npm run demo:start\` in another window, then run this again.`);
  }

  console.log("Sukaan demo walkthrough");
  console.log(`API ${API}; seeded ${refs.seededAt.slice(0, 16).replace("T", " ")} UTC`);
  // DEMO_WALKTHROUGH_FROM=hold skips to the refused double sale (for a run that stopped part-way).
  const fromHold = process.env.DEMO_WALKTHROUGH_FROM === "hold";
  if (fromHold) console.log("(starting at the refused double sale; the association and the first sale are skipped)");

  // ------------------------------------------------------------------ logins
  step("Two people log in");
  const admin = await login(refs.logins.admin, refs.logins.password);
  say(`Ahmed, the Company's administrator, signs in (${refs.logins.admin}).`);
  const second = await login(refs.logins.secondAdmin, refs.logins.password);
  say(`Yusuf, a second administrator who never touches a deal, signs in too (${refs.logins.secondAdmin}). He is here for the very end.`);

  // ------------------------------------------------------------------ association
  const assoc = refs.association;
  const P = refs.plots.forWalkthrough;
  if (!fromHold) {
  const A = `/admin/assoc/associations/${assoc.id}`;
  const S = `/admin/associations/${assoc.id}`;
  const monthName = new Date(`${refs.months.current}T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

  step(`Association Management: ${assoc.name}, ${monthName}`);
  const view = ok(await call(admin, "GET", `/admin/associations/${assoc.id}`), "Reading the association");
  const units: Json[] = Array.isArray(view.units) ? view.units : [];
  const ownerName = new Map<string, string>();
  for (const u of units) for (const o of Array.isArray(u.owners) ? u.owners : []) if (o.personId && o.name) ownerName.set(String(o.personId), String(o.name));
  say(`The association exists with ${units.length} flats belonging to ${ownerName.size} different Owners; the quotas in force sum to ${view.quotaSum ?? "?"} basis points. Last month's budget, levies, a part payment, a statement and a reconciliation were recorded by the seed; now we do this month over the API.`);
  for (const u of units) detail(`flat ${u.unitNumber}: ${u.quotaBasisPoints} bp, owner ${(u.owners ?? []).map((o: Json) => o.name).join(", ") || "?"}`);

  const budgetMinor = 250_000;
  const budget = ok(await call(admin, "POST", `${A}/budgets`, { periodStart: refs.months.current, totalMinor: budgetMinor, memo: "Cleaning, security, generator fuel, lift service" }), "Creating this month's budget");
  say(`A budget of ${money(budgetMinor)} is created for ${monthName}. A budget is written once and never edited; a second one for the same month would be refused.`);
  detail(`budget ${budget.id ?? ""} ${budget.periodStart ? `from ${String(budget.periodStart).slice(0, 10)}` : ""} ${budget.periodEnd ? `to ${String(budget.periodEnd).slice(0, 10)}` : ""}`.trim());

  const run = ok(await call(admin, "POST", `${A}/levy-runs`, { periodStart: refs.months.current }), "Running the levies");
  const levies: Json[] = Array.isArray(run.levies) ? run.levies : [];
  const total = levies.reduce((s, l) => s + (Number(l.amountMinor) || 0), 0);
  say(`The levy run (${run.status ?? "done"}) issues ${levies.length} levies totalling ${money(total)}: the budget apportioned to each flat by its quota, then to each flat's Owner by their share. Running it again for the same month would issue nothing.`);
  const byOwner = new Map<string, { n: number; minor: number }>();
  for (const l of levies) {
    const k = ownerName.get(String(l.personId)) ?? l.personId ?? "owner";
    const cur = byOwner.get(k) ?? { n: 0, minor: 0 };
    byOwner.set(k, { n: cur.n + 1, minor: cur.minor + (Number(l.amountMinor) || 0) });
  }
  for (const [k, v] of byOwner) detail(`${k}: ${v.n} ${v.n === 1 ? "levy" : "levies"}, ${money(v.minor)}`);
  if (levies[0]?.levyNumber) detail(`numbered ${levies[0].levyNumber} to ${levies[levies.length - 1].levyNumber}; due ${String(run.run?.dueDate ?? levies[0].dueDate ?? "").slice(0, 10)}`);

  const payMinor = 20_000;
  const payment = ok(
    await call(admin, "POST", `${S}/levy-payments`, { personId: assoc.payingOwnerPersonId, amountMinor: payMinor, paidAt: new Date().toISOString(), paymentMethodId: refs.money.bankMethodId, notes: "Part payment by bank transfer" }),
    "Recording a levy payment",
  );
  const pay = payment.payment ?? payment;
  const allocations: Json[] = Array.isArray(payment.allocations) ? payment.allocations : [];
  say(`${assoc.payingOwnerName} pays ${money(payMinor)} towards his levies. It lands only in the association's own bank account and is applied oldest due first${allocations.length ? ` (${allocations.length} levies touched)` : ""}; the fit is "${String(payment.fit ?? "recorded").toLowerCase()}". A payment above what he owes would have been refused.`);
  if (pay.receiptNumber) detail(`receipt ${pay.receiptNumber}; owed before ${payment.owedBeforeMinor !== undefined ? money(payment.owedBeforeMinor) : "(see statement)"}`);

  const stmt = ok(await call(admin, "GET", `${S}/owners/${assoc.payingOwnerPersonId}/statement?from=${refs.months.last}&to=${today()}`), "Reading the owner statement");
  const lines: Json[] = Array.isArray(stmt.lines) ? stmt.lines : [];
  say(`His owner statement from ${refs.months.last} to today has ${lines.length} lines: levies charged, payments with the order they were applied in, and the running balance. Arrears ${stmt.arrears?.totalMinor !== undefined ? money(stmt.arrears.totalMinor) : "?"}, credit ${stmt.creditMinor !== undefined ? money(stmt.creditMinor) : "?"}; the closing balance ties to the documents: ${stmt.ties}.`);
  for (const l of lines.slice(-6)) detail(`${String(l.date ?? "").slice(0, 10)}  ${l.description ?? ""}  ${l.debitMinor ? `charged ${money(l.debitMinor)}` : ""}${l.creditMinor ? `paid ${money(l.creditMinor)}` : ""}  balance ${l.balanceMinor !== undefined ? money(l.balanceMinor) : ""}`);

  const recon = ok(await call(admin, "POST", `${S}/reconciliations`, { periodStart: refs.months.current, periodEnd: refs.months.currentEnd }), "Running the reconciliation");
  const result = recon.result ?? recon;
  const row = recon.row ?? recon;
  say(`The three-way reconciliation for ${monthName} is ${result.status ?? row.status}: bank ${money(result.bankMinor ?? row.bankMinor ?? 0)} = fund ${money(result.fundMinor ?? row.fundMinor ?? 0)} minus what owners still owe ${money(result.arrearsMinor ?? row.arrearsMinor ?? 0)} plus owner credit ${money(result.ownerCreditMinor ?? row.ownerCreditMinor ?? 0)}; difference ${money(result.differenceMinor ?? row.differenceMinor ?? 0)}.`);
  const checks: Json[] = Array.isArray(row.checks) ? row.checks : Array.isArray(result.checks) ? result.checks : [];
  for (const c of checks) detail(`${c.ok ? "ok    " : "NOT OK"} ${c.line ?? c.check}`);

  // ------------------------------------------------------------------ real estate: a sale that closes
  step(`Real Estate: ${P.unitNumber}, Jazeera Beach, is sold and handed over`);
  const chain = ok(await call(admin, "GET", `/admin/sales/title/units/${P.unitId}/chain`), "Reading the title chain");
  const score = chain.completeness ?? {};
  say(`${P.unitNumber} has a title chain scored ${score.score ?? "?"}/100 (${words(String(score.grade ?? ""))}): a prior owner, the seller ${P.sellerName} as current owner, a sale deed, two identified witnesses with their identity papers, elders' and municipal approvals, a tax receipt, and coordinates recorded to 4 decimals.`);
  const links: Json[] = Array.isArray(chain.links) ? chain.links : [];
  for (const l of links) detail(`owner ${l.sequence}: ${l.owner?.name ?? l.ownerName ?? "?"} from ${String(l.acquiredOn ?? "?").slice(0, 10)}${l.relinquishedOn ? ` to ${String(l.relinquishedOn).slice(0, 10)}` : " (current)"}`);

  // The role starts on a day (last month's first day): a role attached "now" could not be ended at today's midnight by the handover.
  ok(await call(admin, "POST", `/admin/sales/units/${P.unitId}/inventory-item`, { effectiveFrom: refs.months.last }), "Putting the plot into sales inventory");
  const asking = 9_000_000;
  const listing = ok(await call(admin, "POST", "/admin/sales/listings", { unitId: P.unitId, askingPriceMinor: asking, state: "LISTED", notes: "Beach-side plot, second row" }), "Creating the listing");
  say(`The plot goes into sales inventory and is listed at ${money(asking)} (state ${listing.state}). The listing shows whether the plot is let, without any tenant's name: ${listing.possession ?? (listing.subjectToTenancy === false ? "vacant possession" : "see listing")}.`);

  const offer = 8_700_000;
  const deal = ok(await call(admin, "POST", "/admin/sales/deals", { listingId: listing.id, buyerPersonId: P.buyerPersonId, offerPriceMinor: offer }), "Recording the offer");
  say(`${P.buyerName} offers ${money(offer)}. A deal opens in state ${deal.state}; the seller defaults to the plot's one recorded owner, ${P.sellerName}. The listing is now under offer and its asking price is frozen.`);

  const deposit = 600_000;
  const reserved = ok(await call(admin, "POST", `/admin/sales/deals/${deal.id}/reserve`, { depositMinor: deposit, moneyAccountId: refs.money.depositAccountId, paymentMethodId: refs.money.bankMethodId }), "Taking the deposit");
  say(`A deposit of ${money(deposit)} is received into ${refs.money.depositAccountName}; the deal is ${reserved.state}. The deposit is held for the buyer, never the Company's income: it will be applied to the price, refunded, or forfeited to the seller.`);

  const closing = ok(await call(admin, "POST", `/admin/sales/deals/${deal.id}/start-closing`, {}), "Starting the closing");
  say(`Closing starts (state ${closing.state}).`);
  const closed = ok(await call(admin, "POST", `/admin/sales/deals/${deal.id}/close`, {}), "Closing the sale");
  say(`The double-sale check runs against every other title chain of the Company and finds nothing. The sale is ${closed.state}: the deposit is applied to the price, the seller's link on the title chain is end-dated today, and ${P.buyerName} is appended as the current owner.`);
  const after = ok(await call(admin, "GET", `/admin/sales/title/units/${P.unitId}/chain`), "Re-reading the title chain");
  const last = (Array.isArray(after.links) ? after.links : []).slice(-1)[0];
  if (last) detail(`chain now ends with ${last.owner?.name ?? last.ownerName ?? "the buyer"} from ${String(last.acquiredOn ?? "").slice(0, 10)}`);

  const handover = ok(await call(admin, "POST", `/admin/units/${P.unitId}/handover`, { saleRef: deal.id, to: "pm", transferDate: today() }), "Handing the plot over to Property Management");
  say(`The plot is handed over into Property Management as of ${String(handover.transferDate ?? today()).slice(0, 10)}, in one transaction: the sales role is ${words(handover.detached?.outcome ?? "detached")}, the seller's Ownership ends and the buyer's begins, and a Property Management role is ${words(handover.attached?.outcome ?? "attached")}. A disclosure is recorded to both parties (subject to a tenancy: ${handover.disclosure?.tenancy?.subjectToTenancy ?? false}). Had the buyer had no owner login, or any pre-transfer rent been open, this would have been refused instead.`);

  const history = ok(await call(admin, "GET", `/admin/units/${P.unitId}/history`), "Reading the unit's history");
  const events: Json[] = Array.isArray(history.events) ? history.events : Array.isArray(history) ? history : [];
  say(`The unit's history now tells the whole story in one place, whichever line wrote each line${events.length ? ` (${events.length} entries)` : ""}:`);
  for (const e of events.slice(-8)) detail(`${String(e.occurredOn ?? e.date ?? "").slice(0, 10)}  [${e.module ?? "core"}]  ${e.text ?? e.type ?? ""}`);

  }

  // ------------------------------------------------------------------ real estate: the double sale, refused
  const H = refs.plots.forHold;
  step(`Real Estate: ${H.unitNumber}, a second record of the same land, is sold again and refused`);
  say(`A different seller, ${H.sellerName}, holds papers for "${H.unitNumber}": plot ${H.plotNumber}, parcel ${H.parcelNumber}, eleven metres from ${P.unitNumber}. Ahmed records that title chain in full, with the same care as the first.`);
  const existing = await call(admin, "GET", `/admin/sales/title/units/${H.unitId}/chain`);
  const hChainView = existing.status === 200 ? existing.body.data : ok(
    await call(admin, "POST", `/admin/sales/title/units/${H.unitId}/chain`, {
      plotNumber: H.plotNumber,
      parcelNumber: H.parcelNumber,
      plotDescription: "Plot 15, Jazeera Road, block 3, second row",
      latitude: H.latitude,
      longitude: H.longitude,
      coordinateAccuracyM: 5,
      coordinateDecimals: 4,
      address: { line: "Plot 15, Jazeera Road", street: "Jazeera Road", locality: "Jazeera, Wadajir", city: "Mogadishu", state: "Banadir", country: "Somalia" },
    }),
    "Opening the second title chain",
  );
  const hChain = { id: String(hChainView.chain?.id ?? hChainView.id) };
  const prior = ok(
    await call(admin, "POST", `/admin/sales/title/chains/${hChain.id}/links`, { owner: { identity: { name: "Liibaan Cumar Faarax", idType: "NATIONAL_ID", nationalId: "SOM-ID-7281-4460" } }, acquiredOn: "2010-05-20", relinquishedOn: "2018-02-11", acquiredBy: "ALLOCATION" }),
    "Recording the prior owner",
  );
  const sellerLink = ok(await call(admin, "POST", `/admin/sales/title/chains/${hChain.id}/links`, { owner: { personId: H.sellerPersonId }, acquiredOn: "2018-02-11", acquiredBy: "PURCHASE" }), "Recording the seller as current owner");
  detail(`prior owner link ${prior.sequence}, seller link ${sellerLink.sequence}`);

  async function evidence(fields: Record<string, string>, file: [Blob, string], what: string) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append("file", file[0], file[1]);
    return ok(await call(admin, "POST", `/admin/sales/title/chains/${hChain.id}/evidence`, undefined, fd), what);
  }
  await evidence({ kind: "SALE_DEED", titleLinkId: sellerLink.id, issuedOn: "2018-02-11", reference: `Deed ${H.parcelNumber}/2018` }, paper("sale-deed-15A.pdf", "sale deed"), "Uploading the sale deed");
  for (const w of [
    { name: "Saciid Maxamed Guhaad", nationalId: "SOM-ID-6617-0094" },
    { name: "Hibo Cali Jaamac", nationalId: "SOM-ID-4482-7731" },
  ]) {
    await evidence({ kind: "WITNESS", titleLinkId: sellerLink.id, person: JSON.stringify({ identity: { name: w.name, idType: "NATIONAL_ID", nationalId: w.nationalId } }) }, paper(`witness-${w.nationalId}.pdf`, "identity card of a witness"), `Uploading ${w.name}'s identity paper`);
  }
  await evidence({ kind: "ELDERS_APPROVAL", titleLinkId: sellerLink.id, issuedOn: "2018-02-11", issuer: "Jazeera elders' council" }, paper("elders-15A.pdf", "elders' approval"), "Uploading the elders' approval");
  await evidence({ kind: "MUNICIPAL_APPROVAL", titleLinkId: sellerLink.id, issuedOn: "2018-02-11", issuer: "Wadajir district office" }, paper("municipal-15A.pdf", "district approval"), "Uploading the municipal approval");
  await evidence({ kind: "TAX_RECEIPT", issuedOn: refs.months.last, issuer: "Banadir regional administration", reference: `PT-${H.parcelNumber}` }, paper("tax-15A.pdf", "property tax receipt"), "Uploading the tax receipt");
  await evidence({ kind: "COORDINATE_SURVEY", issuedOn: refs.months.last, issuer: "Licensed surveyor", note: `${H.latitude}, ${H.longitude} to 4 decimals, accuracy 5 m` }, paper("survey-15A.pdf", "coordinate survey"), "Uploading the survey");
  const hScore = ok(await call(admin, "GET", `/admin/sales/title/chains/${hChain.id}/completeness`), "Scoring the second chain");
  say(`Seven papers are uploaded (to the demo's local folder, standing in for cloud storage) and the chain scores ${hScore.score ?? hScore.completeness?.score ?? "?"}/100: on paper this sale looks as good as the first.`);

  ok(await call(admin, "POST", `/admin/sales/units/${H.unitId}/inventory-item`, { effectiveFrom: refs.months.last }), "Putting the second plot into sales inventory");
  const hListing = ok(await call(admin, "POST", "/admin/sales/listings", { unitId: H.unitId, askingPriceMinor: 8_400_000, state: "LISTED" }), "Listing the second plot");
  const hDeal = ok(await call(admin, "POST", "/admin/sales/deals", { listingId: hListing.id, buyerPersonId: H.buyerPersonId, offerPriceMinor: 8_100_000 }), "Recording the second offer");
  ok(await call(admin, "POST", `/admin/sales/deals/${hDeal.id}/reserve`, { depositMinor: 500_000, moneyAccountId: refs.money.depositAccountId, paymentMethodId: refs.money.bankMethodId }), "Taking the second deposit");
  ok(await call(admin, "POST", `/admin/sales/deals/${hDeal.id}/start-closing`, {}), "Starting the second closing");
  say(`${H.buyerName} offers ${money(8_100_000)} against an asking price of ${money(8_400_000)}, pays a ${money(500_000)} deposit, and the closing starts.`);

  const blocked = refused(await call(admin, "POST", `/admin/sales/deals/${hDeal.id}/close`, {}), "Closing the second sale");
  const hold = blocked.data?.hold ?? blocked.hold ?? {};
  const kinds: string[] = [...new Set<string>((Array.isArray(hold.matches) ? hold.matches : []).map((m: Json) => String(m.kind)))];
  say(`THE CLOSE IS REFUSED. The double-sale check compared this chain with every other chain of the Company and raised a hold. The deal stays in closing; nothing was transferred and no money moved.`);
  for (const k of kinds) detail(`${k}: ${HOLD_WORDS[k] ?? words(k)}`);
  if (hold.id) {
    const printed = await call(admin, "GET", `/admin/sales/title/holds/${hold.id}/print`);
    const text = typeof printed.body?.data === "string" ? printed.body.data : typeof printed.body?.data?.text === "string" ? printed.body.data.text : typeof printed.body?.raw === "string" ? printed.body.raw : null;
    if (text) {
      say("The hold is a self-contained printable record. Its first lines:");
      for (const l of text.split("\n").slice(0, 14)) detail(l);
    }
  }

  step("Who may lift the hold");
  const self = refused(
    await call(admin, "POST", `/admin/sales/title/holds/${hold.id}/resolve`, { outcome: "CLEARED", note: "Checked the papers with both sellers; the plots are different.", resolvedOn: today() }),
    "Ahmed trying to clear his own hold",
  );
  say(`Ahmed, who opened the deal and moved it, tries to clear the hold. REFUSED: ${self.error ?? self.message ?? "nobody clears their own hold"}`);
  const upheld = ok(
    await call(second, "POST", `/admin/sales/title/holds/${hold.id}/resolve`, { outcome: "UPHELD", note: "Both deeds name plot JZ-15 and the surveys put them eleven metres apart: this is one piece of land sold twice. Sale refused; referred to the elders' council.", resolvedOn: today() }),
    "Yusuf upholding the hold",
  );
  say(`Yusuf, who never touched the deal, reviews the record and UPHOLDS the hold (${upheld.resolution ?? "UPHELD"}, ${String(upheld.resolvedOn ?? today()).slice(0, 10)}). Had he found the plots were genuinely different, he could have cleared exactly the keys that matched instead.`);
  const again = refused(await call(admin, "POST", `/admin/sales/deals/${hDeal.id}/close`, {}), "Closing the second sale after the upheld hold");
  say(`Ahmed tries to close once more. Still refused: an upheld hold blocks that deal for good, and there is no "proceed anyway".`);
  detail(String(again.error ?? "").slice(0, 200));

  console.log("\nDone. Everything above is now in the demo database; `npm run demo:reset` starts it over.");
}

main().catch((err) => {
  if (err instanceof Stopped) {
    console.error(`\nStopped: ${err.message}`);
    console.error("If the walkthrough has already run since the last reset, run `npm run demo:reset` (with the API stopped) and start again.");
  } else {
    console.error("\nWalkthrough failed:", err);
  }
  process.exit(1);
});
