/** The steps of the Dayax Apartments click-through, one function per step (see dayax-click.cjs). */
const { step, note, defect, workaround, fixtures, BUILDING, FLATS, BUYER_NAME, BUYER_LOGIN, DATES, ADMIN, SECOND_ADMIN, MANAGER, A, L } = require("./dayax-click.cjs");
const { sleep, state, go, clickText, fill, fillLabel, chooseSelect, chooseSearchable, searchableOptions, pickDate, dateByLabel, waitToast, toasts, shot, bodyText, has, api, waitForText, fieldByLabel, findByText } = L;

const S = () => state.data;
const wizardStep = async (page, title) => {
  await clickText(page, title, { tags: "nav[aria-label='Form steps'] button", exact: false });
  await sleep(500);
};
const sayToasts = async (page, timeout) => {
  const t = await waitToast(page, timeout);
  if (t.length) note(`shown: ${t.join(" || ")}`);
  return t;
};

// =================================================================== JANUARY 2026
step(1, "register-building", "January: register Dayax Apartments once, with photographs, and tick Real Estate", async (page) => {
  const f = fixtures();
  await go(page, `${A}/buildings/new`, "Building Name");
  await fill(page, "#name", BUILDING.name);
  await fill(page, "#code", BUILDING.code);
  // Building type: the screen offers Residential / Commercial / Mixed use; there is no "apartment block".
  const kinds = await (async () => {
    await (await page.$("#buildingKind")).click();
    await page.waitForSelector("[role=option]");
    const o = await page.evaluate(() => [...document.querySelectorAll("[role=option]")].map((x) => x.innerText.trim()));
    await clickText(page, "Residential", { tags: "[role=option]" });
    return o;
  })();
  note(`Building Type offers: ${kinds.join(", ")} (no "apartment block"; Residential chosen)`);
  const cover = await page.$("input[type=file]");
  if (cover) await cover.uploadFile(f["dayax-front.png"]);
  await wizardStep(page, "Location");
  await fill(page, "#location", BUILDING.location);
  await fill(page, "#streetAddress", "Hodan Road");
  await fill(page, "#city", BUILDING.city);
  await wizardStep(page, "Details");
  await fill(page, "#floors", String(BUILDING.floors));
  await fill(page, "#totalUnits", String(BUILDING.units));
  await wizardStep(page, "Gallery");
  const gallery = await page.$("input[type=file]");
  if (gallery) await gallery.uploadFile(f["dayax-front.png"], f["dayax-lobby.png"]);
  else defect("the Gallery step shows no file field for the photographs");
  await sleep(500);
  await wizardStep(page, "Auto");
  const autoOn = await page.$eval("#autoGen", (e) => e.getAttribute("aria-checked") === "true");
  if (!autoOn) await page.click("#autoGen");
  await sleep(500);
  for (let floor = 1; floor <= BUILDING.floors; floor++) {
    const el = await page.$(`#floor-${floor}-units`);
    if (el) await fill(page, el, "2");
  }
  await shot(page, "01a-auto-generate-units");
  await wizardStep(page, "Businesses");
  await waitForText(page, "Tick each business this building is in");
  await page.click("#biz-sales");
  await pickDate(page, "#sales-from", DATES.registered);
  await chooseSelect(page, "#sales-mode", "Unit by unit");
  await chooseSelect(page, "#sales-capacity", "Sukaan is the owner (principal)");
  await fill(page, "#sales-cost", "400000");
  const assocDisabled = await page.$eval("#biz-assoc", (e) => e.disabled);
  note(`on a new building the Association tick is ${assocDisabled ? "disabled" : "enabled"}; hint: "Available once the building is saved and has units."`);
  const titleDisabled = await (await findByText(page, "Record the title chain for this building")).evaluate((e) => e.disabled);
  note(`"Record the title chain for this building" is ${titleDisabled ? "disabled until the building is saved" : "enabled"}`);
  await shot(page, "01b-businesses-step-real-estate");
  await clickText(page, "Save & Finish");
  await sayToasts(page, 20000);
  await page.waitForFunction(() => /\/buildings(\/[0-9a-f]{24})?$/.test(location.pathname) && !/new$/.test(location.pathname), { timeout: 60000 }).catch(() => {});
  await sleep(2500);
  // Find the building as the list shows it.
  await go(page, `${A}/buildings`, BUILDING.name);
  const href = await page.evaluate((name) => {
    const a = [...document.querySelectorAll("a[href*='/buildings/']")].find((x) => /[0-9a-f]{24}/.test(x.getAttribute("href")) && (x.closest("tr, li, article, div")?.innerText || "").includes(name));
    return a ? a.getAttribute("href") : null;
  }, BUILDING.name);
  let id = href && (href.match(/[0-9a-f]{24}/) || [])[0];
  if (!id) {
    const r = await api(ADMIN, "GET", "/admin/buildings?limit=100");
    const list = r.data?.buildings || r.data?.items || r.data || [];
    id = (Array.isArray(list) ? list : []).find((b) => b.name === BUILDING.name)?.id;
    note("the building's link was not found on the list by its row; its id was read from the list API");
  }
  if (!id) throw new Error("the building was not saved");
  S().buildingId = id;
  await go(page, `${A}/buildings/${id}`, BUILDING.name);
  await sleep(2500);
  const text = await bodyText(page);
  note(`building page: ${/Businesses/.test(text) ? "has a Businesses section" : "NO Businesses section"}; ${/Real Estate/.test(text) ? "Real Estate row present" : "no Real Estate row"}`);
  const row = text.split("\n").filter((l) => /Real Estate|since|Since|Active|unit/.test(l)).slice(0, 12).join(" | ");
  note(`rows: ${row}`);
});

const D = "[role=dialog]";
const inDialog = (page, label, nth = 0, control) => fieldByLabel(page, label, { within: D, nth, ...(control ? { control } : {}) });
const COMBO = "button[role=combobox]";
const DATEBTN = "button[aria-haspopup=dialog]";

async function openBusinessesStep(page) {
  await go(page, `${A}/buildings/${S().buildingId}/edit`, "Building Name");
  await wizardStep(page, "Businesses");
  await waitForText(page, "Tick each business this building is in");
  await sleep(2500);
}

step(2, "title-chain", "January: the title documents and the title chain, entered once for the building", async (page) => {
  const f = fixtures();
  await openBusinessesStep(page);
  await clickText(page, "Record the title chain for this building");
  await page.waitForSelector(D, { visible: true });
  await fill(page, await inDialog(page, "Plot number"), "HW-0412");
  await fill(page, await inDialog(page, "Parcel number"), "PCL-7741");
  await fill(page, await inDialog(page, "Description", 0, "textarea"), "Dayax Apartments, Hodan Road, Hamar Weyne: a five-floor block of ten flats");
  await fill(page, await inDialog(page, "Latitude"), "2.0371");
  await fill(page, await inDialog(page, "Longitude"), "45.3438");
  await fill(page, await inDialog(page, "Accuracy (metres, optional)"), "5");
  // Owner 1: the prior owner. Owner 2: the company itself, which the dialog can only take as a typed name and ID number.
  const owners = [
    { name: "Maxamed Cabdi Jaamac", nationalId: "DX-0001", acquiredOn: "2015-05-04", relinquishedOn: "2026-01-10", by: "Allocation" },
    { name: "Hamar Homes", nationalId: "REG-HH-2020", acquiredOn: "2026-01-10", relinquishedOn: null, by: "Purchase" },
  ];
  for (let i = 0; i < owners.length; i++) {
    const o = owners[i];
    await clickText(page, "Add an owner");
    await sleep(300);
    await fill(page, await inDialog(page, "Name", i), o.name);
    await fill(page, await inDialog(page, "National ID", i), o.nationalId);
    await pickDate(page, await inDialog(page, "Acquired on", i, DATEBTN), o.acquiredOn);
    if (o.relinquishedOn) await pickDate(page, await inDialog(page, "Relinquished on", i, DATEBTN), o.relinquishedOn);
    await chooseSelect(page, await inDialog(page, "Acquired by", i, COMBO), o.by);
  }
  const ownerControls = await page.evaluate(() => [...document.querySelectorAll("[role=dialog] label")].map((l) => l.innerText.trim()).filter((v, i, a) => a.indexOf(v) === i));
  note(`the dialog's fields: ${ownerControls.join(", ")}`);
  note("an owner is a typed Name and National ID only: there is no picker that names the Company itself (or any existing Person) as an owner");
  const input = await page.$(`${D} input[type=file]`);
  await input.uploadFile(f["sale-deed-dayax.pdf"], f["witness-1.pdf"], f["witness-2.pdf"], f["district-approval.pdf"], f["tax-receipt.pdf"]);
  await sleep(800);
  const papers = [
    { kind: "Sale deed", to: "To owner 2", issuedOn: "2026-01-10", reference: "Deed PCL-7741/2026", issuer: "Notary, Hamar Weyne" },
    { kind: "Witness", to: "To owner 2", witness: "Xasan Cali Faarax" },
    { kind: "Witness", to: "To owner 2", witness: "Maryan Axmed Nuur" },
    { kind: "Municipal approval", to: "To owner 2", issuedOn: "2026-01-12", issuer: "Hamar Weyne district office" },
    { kind: "Tax receipt", to: null, issuedOn: "2026-01-12", reference: "PT-PCL-7741", issuer: "Banadir regional administration" },
  ];
  let w = 0;
  for (let i = 0; i < papers.length; i++) {
    const p = papers[i];
    await chooseSelect(page, await inDialog(page, "Type", i, COMBO), p.kind);
    if (p.to) {
      const trigger = await inDialog(page, "Transfer it belongs to", i, COMBO);
      await trigger.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await trigger.click();
      await page.waitForSelector("[role=option]", { visible: true });
      await clickText(page, p.to, { tags: "[role=option]", exact: false });
      await sleep(250);
    }
    if (p.issuedOn) await pickDate(page, await inDialog(page, "Issued on", i, DATEBTN), p.issuedOn);
    if (p.witness) await fill(page, await inDialog(page, "Witness name", w++), p.witness);
    if (p.reference) await fill(page, await inDialog(page, "Reference", i), p.reference);
    if (p.issuer) await fill(page, await inDialog(page, "Issued by", i), p.issuer);
  }
  await shot(page, "02a-title-chain-dialog");
  await clickText(page, "Save", { within: D });
  const t = await sayToasts(page, 60000);
  if (!t.some((x) => /Title chain recorded/.test(x))) defect(`the title chain was not confirmed as recorded; shown: ${t.join(" || ") || "nothing"}`);
  await sleep(1500);
  // What the Titles screen now says about one flat.
  await go(page, `${A}/real-estate/titles`, "Titles");
  await sleep(3000);
  const list = await bodyText(page);
  const lines = list.split("\n").filter((l) => /Dayax|\/100|%/.test(l)).slice(0, 8);
  note(`Titles list: ${lines.join(" | ")}`);
});

/** The ten flats' ids, read once from the units list (bookkeeping only: the ids are what the screens' links carry). */
async function units() {
  if (S().units && Object.keys(S().units).length === 10) return S().units;
  const r = await api(ADMIN, "GET", `/admin/units?limit=100&buildingId=${S().buildingId}`);
  const arr = Array.isArray(r.data) ? r.data : Object.values(r.data || {}).find(Array.isArray) || [];
  S().units = Object.fromEntries(arr.filter((u) => (u.building?.id || u.buildingId) === S().buildingId).map((u) => [u.unitNumber, u.id]));
  state.save();
  return S().units;
}
const money = (n) => `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lines = (text, re, max = 20) => text.split("\n").map((l) => l.trim()).filter((l) => re.test(l)).slice(0, max);

step(3, "titles-screen", "January: the Titles screen shows the chain on every flat", async (page) => {
  const u = await units();
  note(`the ten flats were auto-generated as: ${Object.keys(u).join(", ")}`);
  await go(page, `${A}/real-estate/titles/${u["UNIT 1"]}`);
  await sleep(4000);
  const text = await bodyText(page);
  note(`UNIT 1 title page: ${lines(text, /Maxamed Cabdi|Hamar Homes|\/ ?100|Score|score|Complete|complete|Sale deed|Witness|Municipal|Tax receipt|HW-0412|urrent owner/, 24).join(" | ")}`);
  if (!/Hamar Homes/.test(text)) defect("the unit's title page does not show the chain entered on the building");
  for (const k of ["Sale deed", "Witness", "Municipal approval", "Tax receipt"]) if (!text.includes(k)) defect(`the unit's title page shows no "${k}" evidence`);
  await shot(page, "03a-title-unit-1");
  await go(page, `${A}/real-estate/titles/${u["UNIT 10"]}`);
  await sleep(4000);
  const t10 = await bodyText(page);
  if (!/Hamar Homes/.test(t10)) defect("UNIT 10's title page does not show the chain entered on the building");
  for (const k of ["Sale deed", "Witness", "Municipal approval", "Tax receipt"]) if (!t10.includes(k)) defect(`UNIT 10's title page shows no "${k}" evidence (the paper was uploaded once for the building)`);
  note(`UNIT 10 title page: ${lines(t10, /\/ ?100|Score|Complete/, 4).join(" | ")}`);
});

step(4, "listings", "March: the ten flats are listed, each at its price", async (page) => {
  S().listings = S().listings || {};
  for (const f of FLATS) {
    if (S().listings[f.unit]) continue;
    await go(page, `${A}/real-estate/listings/new`, "New Listing");
    await sleep(1500);
    const trigger = await findByText(page, "Select unit", { tags: "button[role=combobox]", exact: false });
    await chooseSearchable(page, trigger, `${BUILDING.name} · ${f.unit}`, `${BUILDING.name} · ${f.unit}`);
    await sleep(1200);
    if (await has(page, "This unit is not in sales inventory yet.")) defect(`${f.unit}: "This unit is not in sales inventory yet." although Real Estate was ticked on the building`);
    await fill(page, "input[placeholder='0.00']", String(f.price));
    await pickDate(page, "#listing-available", "2026-03-01");
    await chooseSelect(page, await fieldByLabel(page, "Start as", { control: "button[role=combobox]" }), "Listed");
    if (f.unit === "UNIT 1") await shot(page, "04a-new-listing-unit-1");
    await clickText(page, "Save listing");
    const t = await waitToast(page, 20000);
    await page.waitForFunction(() => /listings\/[0-9a-f]{24}$/.test(location.pathname), { timeout: 30000 }).catch(() => {});
    const id = (page.url().match(/listings\/([0-9a-f]{24})/) || [])[1];
    if (!id) {
      defect(`${f.unit}: the listing was not saved; shown: ${t.join(" || ") || "nothing"}`);
      continue;
    }
    S().listings[f.unit] = id;
    state.save();
    note(`${f.unit} listed at ${money(f.price)} (${t.join(" || ")})`);
  }
  await go(page, `${A}/real-estate/listings`, "Listings");
  await sleep(3000);
});

step(5, "offers", "March: each buyer's offer on a flat, with Sukaan (the company) as the seller", async (page) => {
  const u = await units();
  S().deals = S().deals || {};
  // --- what the New Offer screen lets a person choose, on flat 1
  await go(page, `${A}/real-estate/deals/new`, "New Offer");
  await sleep(2500);
  const form = await L.controls(page);
  note(`New Offer fields: ${form.labels.join(", ")} (no date field: an offer is dated the day it is typed)`);
  const listingTrigger = await findByText(page, "Select listed unit", { tags: "button[role=combobox]", exact: false });
  let listingOptions = [];
  try {
    listingOptions = await chooseSearchable(page, listingTrigger, "", `UNIT 1 ·`);
  } catch (e) {
    listingOptions = e.options || [];
  }
  note(`Listing picker offers (first 12): ${listingOptions.slice(0, 12).join(" | ")}`);
  await sleep(1500);
  const buyerTrigger = await findByText(page, "Select buyer", { tags: "button[role=combobox]", exact: false });
  const buyers = await searchableOptions(page, buyerTrigger);
  const missing = Object.values(BUYER_NAME).filter((n) => !buyers.some((b) => b.includes(n)));
  const sellerTrigger = await findByText(page, "The unit's one recorded owner", { tags: "button[role=combobox]", exact: false });
  const sellers = await searchableOptions(page, sellerTrigger);
  await shot(page, "05a-new-offer-pickers");
  let clicked = false;
  if (missing.length) {
    defect(`the Buyer picker does not offer ${missing.join(", ")} (it offers ${buyers.length} people). The screen says: "Only people already on record as an owner (of a flat in an association, or of a unit in a deal) can be chosen: no list of people exists yet." A buyer who owns nothing yet cannot be chosen, and no screen records one.`);
  }
  if (!sellers.some((s) => /Hamar Homes/.test(s))) {
    defect(`the Seller picker offers ${sellers.length ? sellers.join(", ") : "nobody"} for a Dayax flat ("Choose a listing first." / "Leave empty when the unit has exactly one owner on record; joint owners must be named."). The company cannot be named as the seller: the flat has no owner on record, and the title chain's owner 2 ("Hamar Homes", typed by name) is not offered.`);
  }
  if (!missing.length) {
    // the buyer can be picked: try the offer as clicked, with the seller left empty
    await chooseSearchable(page, buyerTrigger, BUYER_NAME.hodan, BUYER_NAME.hodan);
    await fill(page, "input[placeholder='0.00']", String(FLATS[0].price));
    await clickText(page, "Record offer");
    await clickText(page, "Yes, record offer");
    const t = await sayToasts(page, 20000);
    await page.waitForFunction(() => /deals\/[0-9a-f]{24}$/.test(location.pathname), { timeout: 15000 }).catch(() => {});
    const id = (page.url().match(/deals\/([0-9a-f]{24})/) || [])[1];
    if (id) {
      S().deals["UNIT 1"] = id;
      clicked = true;
    } else defect(`the offer was refused: ${t.join(" || ")}`);
  }
  // --- the workaround, so that the sale can still be attempted: the same call the screen makes, with the two people it cannot name
  const chain = await api(ADMIN, "GET", `/admin/sales/title/units/${u["UNIT 1"]}/chain`);
  const links = chain.data?.links || [];
  const current = links[links.length - 1];
  S().sellerPersonId = current?.ownerPersonId;
  note(`the title chain's current owner is "${current?.owner?.name}" (owner ${current?.sequence}, isCompanySelf=${current?.owner?.isCompanySelf}); that Person is named as the seller`);
  for (const f of FLATS) {
    if (S().deals[f.unit]) continue;
    const r = await api(ADMIN, "POST", "/admin/sales/deals", { listingId: S().listings[f.unit], buyerPersonId: S().buyers[f.buyer].personId, sellerPersonId: S().sellerPersonId, offerPriceMinor: f.price * 100 });
    if (!r.ok) {
      defect(`${f.unit}: even the API refused the offer: ${r.status} ${r.error}`);
      continue;
    }
    S().deals[f.unit] = r.data.id;
    state.save();
  }
  workaround(`the ten offers were recorded over the API (POST /admin/sales/deals) naming the buyer's Person and the title chain's current owner as the seller${clicked ? "; flat 1's was clicked" : ""}`);
  await go(page, `${A}/real-estate/deals/${S().deals["UNIT 1"]}`);
  await sleep(4000);
  note(`the deal page of UNIT 1: ${lines(await bodyText(page), /Buyer|Seller|Offer|Hodan|Hamar Homes/, 8).join(" | ")}`);
});

const DLG = "[role=alertdialog], [role=dialog]";
async function confirmIn(page, text) {
  await page.waitForSelector(DLG, { visible: true, timeout: 10000 });
  const h = await page.evaluateHandle(
    (sel, text) => {
      const dialogs = [...document.querySelectorAll(sel)];
      for (const d of dialogs.reverse()) {
        const b = [...d.querySelectorAll("button")].find((x) => x.innerText.replace(/\s+/g, " ").trim() === text);
        if (b) return b;
      }
      return null;
    },
    DLG,
    text,
  );
  const el = h.asElement();
  if (!el) throw new Error(`the dialog has no "${text}" button`);
  await el.click();
}
const dealState = async (page) => page.evaluate(() => (document.querySelector("h1")?.parentElement?.querySelector("span")?.innerText || "").trim());
async function openDeal(page, unit) {
  await go(page, `${A}/real-estate/deals/${S().deals[unit]}`, "History");
  await sleep(1500);
  return dealState(page);
}

/** Take deposit, Start closing, Close sale: all clicked. Returns what the screen said after the close. */
async function driveToClose(page, f, { shots = false } = {}) {
  let st = await openDeal(page, f.unit);
  if (/^Offer$/i.test(st)) {
    await clickText(page, "Take deposit", { tags: "a, button" });
    await waitForText(page, "Reservation Deposit");
    await sleep(1200);
    await fill(page, "input[placeholder='0.00']", String(f.price / 10));
    const acct = await findByText(page, "Select Cash & Bank Account", { tags: "button[role=combobox]", exact: false });
    await acct.click();
    await page.waitForSelector("[role=option], [cmdk-item]", { visible: true });
    const first = await page.$("[role=option], [cmdk-item]");
    const acctName = await first.evaluate((e) => e.innerText.replace(/\s+/g, " ").trim());
    await first.click();
    await sleep(400);
    if (shots) {
      note(`Take Deposit fields: Deposit amount, Agreed price, Receive into (Cash & Bank), Payment method; no date field. Deposit ${money(f.price / 10)} into "${acctName}"`);
      await shot(page, "06a-take-deposit");
    }
    await clickText(page, "Take deposit", { tags: "button" });
    await confirmIn(page, "Yes, take deposit");
    const t = await waitToast(page, 20000);
    await page.waitForFunction(() => /deals\/[0-9a-f]{24}$/.test(location.pathname), { timeout: 20000 }).catch(() => {});
    await sleep(1500);
    st = await openDeal(page, f.unit);
    if (!/Reserv/i.test(st)) throw new Error(`${f.unit}: the deposit was not taken (state "${st}"); shown: ${t.join(" || ")}`);
  }
  if (/Reserv/i.test(st)) {
    await clickText(page, "Start closing", { tags: "button" });
    await confirmIn(page, "Start closing");
    await waitToast(page, 15000);
    await sleep(1500);
    st = await openDeal(page, f.unit);
    if (!/Closing/i.test(st)) throw new Error(`${f.unit}: closing did not start (state "${st}")`);
  }
  if (/^Closing$/i.test(st)) {
    await clickText(page, "Close sale", { tags: "button" });
    if (shots) await shot(page, "06b-close-sale-confirm");
    await confirmIn(page, "Close sale");
    const t = await waitToast(page, 25000);
    await sleep(2500);
    const text = await bodyText(page);
    const after = await dealState(page);
    return { state: after, toasts: t, text };
  }
  return { state: st, toasts: [], text: await bodyText(page) };
}

step(6, "close-flat-1", "March: flat 1's sale: deposit, closing, close (the double-sale check)", async (page) => {
  const f = FLATS[0];
  const r = await driveToClose(page, f, { shots: true });
  note(`after "Close sale" on ${f.unit}: state "${r.state}"; toast: ${r.toasts.join(" || ") || "none"}`);
  const hold = lines(r.text, /hold|Hold|double sale|same|Same|owner|title/, 30);
  note(`on the deal page: ${hold.join(" | ")}`);
  note("no date field on Take deposit, Start closing or Close sale: the sale is dated today (13 Nov 2026), not March 2026");
  defect("the deal screens (New Offer, Take Deposit, Start closing, Close sale) have no date field, so the March 2026 sale can only be recorded as of today; the API takes `occurredAt` but no screen sends it");
  if (!/^Closed$/i.test(r.state)) {
    const m = (r.text.match(/Sale refused: possible double sale[^\n]*/) || [""])[0];
    defect(`flat 1's sale did not close: it stays "${r.state}" behind a double-sale hold with ${(m.match(/is an owner on both chains/g) || []).length} matches, one for each sibling flat: "${m.slice(0, 420)} …"`);
  }
});

/** The second administrator, who never worked on the deal, clears the open hold on the hold's own screen. */
async function clearHold(ctx, holdId, why) {
  const y = await ctx.page(SECOND_ADMIN);
  await go(y, `${A}/real-estate/holds/${holdId}`, "Decide this hold");
  await sleep(1200);
  await clickText(y, "Clear hold", { tags: "button" });
  await y.waitForSelector("#hold-note", { visible: true });
  await fill(y, "#hold-note", why);
  await sleep(300);
  const btn = await y.evaluateHandle(() => {
    const d = [...document.querySelectorAll("[role=alertdialog], [role=dialog]")].pop();
    return [...d.querySelectorAll("button")].filter((b) => !/Cancel/.test(b.innerText)).pop();
  });
  const label = await btn.evaluate((b) => b.innerText.trim());
  const disabled = await btn.evaluate((b) => b.disabled);
  if (disabled) throw new Error(`the hold dialog's "${label}" stays disabled`);
  await btn.asElement().click();
  const t = await waitToast(y, 20000);
  await sleep(1500);
  return { label, toasts: t, page: y };
}
const openHoldId = (text) => (text.match(/hold ([0-9a-f]{24}) \(open\)/) || [])[1];
const matchCount = (text) => {
  const m = (text.match(/Sale refused: possible double sale[^\n]*/) || [""])[0];
  return { owners: (m.match(/is an owner on both chains/g) || []).length, sentence: m };
};
const WHY = "Both parties confirmed in person: these are different flats of one building, Dayax Apartments, bought together by the company from one prior owner; each flat is sold once, to its own buyer.";

step(7, "clear-hold-flat-1", "March: the second administrator clears flat 1's hold; flat 1 closes", async (page, ctx) => {
  const f = FLATS[0];
  let st = await openDeal(page, f.unit);
  let text = await bodyText(page);
  let id = openHoldId(text);
  if (!id && !/^Closed$/i.test(st)) throw new Error(`no open hold is shown on ${f.unit}'s deal (state "${st}")`);
  if (id) {
    const c = await clearHold(ctx, id, WHY);
    note(`${SECOND_ADMIN} (who did not work on the deal) pressed "Clear hold" then "${c.label}" on /real-estate/holds/${id}; shown: ${c.toasts.join(" || ") || "nothing"}`);
    await shot(c.page, "07a-hold-cleared-by-second-admin");
    const r = await driveToClose(page, f);
    st = r.state;
    note(`"Close sale" again on ${f.unit}: state "${r.state}"; ${r.toasts.join(" || ")}`);
    if (!/^Closed$/i.test(st)) {
      const again = matchCount(r.text);
      defect(`after the clearance flat 1 still did not close: "${again.sentence.slice(0, 300)}"`);
    }
  }
  workaround("a double-sale hold between sibling flats was cleared by the second administrator on the Holds screen (a legitimate screen action, but one the story should never need)");
});

step(8, "close-flats-2-to-10", "March: the other nine sales: deposit, closing, close", async (page, ctx) => {
  S().holdsCleared = S().holdsCleared || {};
  for (const f of FLATS.slice(1)) {
    let r = await driveToClose(page, f);
    let rounds = 0;
    while (!/^Closed$/i.test(r.state) && rounds < 3) {
      const id = openHoldId(r.text);
      const m = matchCount(r.text);
      if (!id) throw new Error(`${f.unit}: not closed (state "${r.state}") and no open hold shown; ${r.toasts.join(" || ")}`);
      if (f.unit === "UNIT 2" && rounds === 0) {
        await shot(page, "08a-flat-2-held");
        note(`the SECOND close (${f.unit}) is held too, ${m.owners} matches: "${m.sentence.slice(0, 520)} …"`);
      } else note(`${f.unit}: held, ${m.owners} matches (hold ${id})`);
      const c = await clearHold(ctx, id, WHY);
      S().holdsCleared[f.unit] = (S().holdsCleared[f.unit] || 0) + 1;
      state.save();
      r = await driveToClose(page, f);
      rounds++;
    }
    if (!/^Closed$/i.test(r.state)) defect(`${f.unit} did not close after ${rounds} clearances: state "${r.state}"`);
    else note(`${f.unit}: Closed${rounds ? ` after ${rounds} clearance(s) by the second administrator` : " with no hold"}`);
  }
  const total = Object.values(S().holdsCleared).reduce((a, b) => a + b, 0);
  if (total) defect(`${total} of the nine later sales were each held as a possible double sale against their sibling flats and needed the second administrator to clear a hold before they closed (${Object.entries(S().holdsCleared).map(([k, v]) => `${k}: ${v}`).join(", ")})`);
  await go(page, `${A}/real-estate/deals`, "Deals");
  await sleep(3000);
});

async function openHandover(page, unit) {
  await openDeal(page, unit);
  await clickText(page, "Hand over unit", { tags: "button" });
  await page.waitForSelector(D, { visible: true });
  await sleep(600);
}

step(9, "handover-in-march", "March: hand flat 1 to its buyer (no association exists yet)", async (page) => {
  await openHandover(page, "UNIT 1");
  const trigger = await inDialog(page, "Hand over into", 0, COMBO);
  await trigger.click();
  await page.waitForSelector("[role=option]", { visible: true });
  const targets = await page.evaluate(() => [...document.querySelectorAll("[role=option]")].map((o) => o.innerText.trim()));
  await clickText(page, "An owners' association", { tags: "[role=option]" });
  await sleep(1500);
  const assocTrigger = await inDialog(page, "Association", 0, COMBO);
  const assocs = await searchableOptions(page, assocTrigger);
  await shot(page, "09a-handover-dialog");
  note(`"Hand over into" offers: ${targets.join(" | ")}. Associations offered: ${assocs.join(" | ") || "none"}`);
  defect(`a sold flat can only be handed over INTO a business: "${targets.join('" or "')}". In March 2026 Dayax has no association (only ${assocs.join(", ") || "none"} is offered), and Property Management would take all ten flats, which the story says it never does for six of them. There is no way to give the buyer the ownership and leave the flat in no business. The dialog says: "Handing over ends the seller's ownership and starts the buyer's on the transfer date, ends the sales role and starts the role in the line you choose, in one step."`);
  note("so the ownership cannot change hands in March; and the Real Estate attachment cannot be ended first either, because a flat that has left sales can no longer be handed over (NOT_IN_SALES). The handovers are driven after the Association tick (step 11), dated in March on the dialog's own Transfer date field");
  await clickText(page, "Cancel", { within: D });
});

// =================================================================== JUNE 2026
step(10, "tick-association", "June: tick Association on the saved building; only the association's own facts are typed", async (page) => {
  await openBusinessesStep(page);
  const before = await bodyText(page);
  note(`the Businesses step, before: ${lines(before, /Real Estate|Association|Property Management|In force|Since|Units|Cost/, 12).join(" | ")}`);
  await page.click("#biz-assoc");
  await sleep(600);
  await pickDate(page, "#assoc-from", DATES.association);
  await pickDate(page, "#assoc-founded", DATES.association);
  await pickDate(page, "#assoc-bylaws", DATES.association);
  await chooseSelect(page, "#assoc-voting", "By participation quota");
  await fill(page, "#assoc-quorum", "60");
  for (const part of ["Lift", "Stairs", "Roof", "Water pump", "Generator", "Guard house"]) {
    await clickText(page, part, { tags: "label" });
    await sleep(120);
  }
  const committee = [
    { who: "cali", office: "Chair" },
    { who: "zahra", office: "Treasurer" },
    { who: "hodan", office: "Secretary" },
  ];
  let offered = null;
  for (let i = 0; i < committee.length; i++) {
    const m = committee[i];
    await clickText(page, "Add a committee member");
    await sleep(400);
    const trigger = await findByText(page, "Select person…", { tags: "button[role=combobox]", exact: false });
    try {
      await chooseSearchable(page, trigger, BUYER_NAME[m.who], BUYER_NAME[m.who]);
    } catch (e) {
      offered = e.options || [];
      defect(`the committee's person picker does not offer ${BUYER_NAME[m.who]}: it lists the first 50 Persons of the company only and searches inside those (offered when searching: ${offered.slice(0, 5).join(", ") || "nothing"})`);
      continue;
    }
    const offices = await page.$$("button[aria-label='Office']");
    await chooseSelect(page, offices[offices.length - 1], m.office);
  }
  for (const f of FLATS) {
    await page.click(`button[aria-label='Include unit ${f.unit}']`);
    await fill(page, `input[aria-label='Quota for unit ${f.unit} in percent']`, f.quota);
  }
  const total = (await bodyText(page)).match(/Total [\d.]+% of 100%/);
  note(`quotas typed: ${FLATS.map((f) => `${f.unit} ${f.quota}%`).join(", ")}; the screen shows "${total ? total[0] : "?"}"`);
  note('nothing about the building is typed again: no name, address, floors or photographs are asked for. The office is offered as "Chair" (the story says chairman)');
  await shot(page, "10a-association-tick");
  await clickText(page, "Save Building");
  const t = await sayToasts(page, 30000);
  await sleep(3000);
  const after = await bodyText(page);
  const failed = lines(after, /not saved|The building itself was saved|Association Management:/, 4);
  if (failed.length) defect(`the Association tick was refused: ${failed.join(" | ")}`);
  note(`the Businesses step, after: ${lines(after, /^Association$|In force|Since|Founded|Bylaws|Voting|Quorum|Shared parts|Committee|Lift|Chair/, 14).join(" | ")}`);
  const r = await api(ADMIN, "GET", `/admin/associations/buildings/${S().buildingId}/attachments`);
  const open = (r.data?.periods || []).find((p) => !p.effectiveTo);
  if (!open) throw new Error("no open association attachment after the save");
  S().associationId = open.associationId;
  S().associationName = open.associationName;
  note(`the association created is "${open.associationName}" (the building's name), ${open.unitCount} units`);
});

async function handOver(page, f, date) {
  await openHandover(page, f.unit);
  await chooseSelect(page, await inDialog(page, "Hand over into", 0, COMBO), "An owners' association");
  await sleep(1200);
  await chooseSearchable(page, await inDialog(page, "Association", 0, COMBO), "", S().associationName);
  await pickDate(page, await inDialog(page, "Transfer date", 0, DATEBTN), date);
  await confirmIn(page, "Hand over unit");
  await sleep(2500);
  let said = [];
  if (await page.$("[data-testid=handover-no-owner-login]")) {
    const sentence = await page.$eval("[data-testid=handover-no-owner-login]", (e) => e.innerText.replace(/\s+/g, " ").trim());
    said.push(`refused: "${sentence}"`);
    await clickText(page, "Give the buyer an owner login", { tags: "button" });
    await page.waitForSelector("#owner-login-email", { visible: true });
    await fill(page, "#owner-login-email", BUYER_LOGIN[f.buyer]);
    await fill(page, "#owner-login-password", "12345678");
    await clickText(page, "Create login and hand over", { tags: "button" });
    await sleep(1500);
  }
  const t = await waitToast(page, 25000);
  said = said.concat(t);
  await sleep(2000);
  const stillOpen = await page.$(D);
  const text = await bodyText(page);
  return { said, done: t.some((x) => /Unit handed over/.test(x)) || (!stillOpen && /Handed over|handed over/.test(text)), text };
}

step(11, "handovers", "The ten flats are handed to their buyers (into the association), each buyer given an owner login", async (page) => {
  S().handed = S().handed || {};
  for (const f of FLATS) {
    if (S().handed[f.unit]) continue;
    let r = await handOver(page, f, DATES.sold);
    let date = DATES.sold;
    if (!r.done) {
      note(`${f.unit}: with the transfer date ${DATES.sold}: ${r.said.join(" || ") || "no message"}`);
      if (await page.$(D)) await page.keyboard.press("Escape");
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Mogadishu" }).format(new Date());
      r = await handOver(page, f, today);
      date = today;
    }
    if (!r.done) {
      defect(`${f.unit} could not be handed over: ${r.said.join(" || ") || "no message"}`);
      if (await page.$(D)) await page.keyboard.press("Escape");
      continue;
    }
    S().handed[f.unit] = date;
    state.save();
    note(`${f.unit} -> ${BUYER_NAME[f.buyer]}, transfer date ${date}: ${r.said.join(" || ")}`);
    if (f.unit === "UNIT 1") await shot(page, "11a-flat-1-handed-over");
  }
});
