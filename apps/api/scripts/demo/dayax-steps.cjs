/** The steps of the Dayax Apartments click-through, one function per step (see dayax-click.cjs). */
const { step, note, defect, workaround, fixtures, BUILDING, FLATS, BUYER_NAME, BUYER_LOGIN, DATES, COMPANY_NAME, ADMIN, SECOND_ADMIN, MANAGER, A, L } = require("./dayax-click.cjs");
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
step(1, "register-building", "January: register Dayax Apartments once, and tick Real Estate", async (page) => {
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
  // Ruling of 15 November 2026: the demo seeds NO photograph. A building without one is the common
  // case, and the drawn illustration is the product's answer to it; the one-pixel files this script
  // used to write stretched into a block of colour under a truthful "PHOTO" chip.
  await wizardStep(page, "Location");
  await fill(page, "#location", BUILDING.location);
  await fill(page, "#streetAddress", "Hodan Road");
  await fill(page, "#city", BUILDING.city);
  await wizardStep(page, "Details");
  await fill(page, "#floors", String(BUILDING.floors));
  await fill(page, "#totalUnits", String(BUILDING.units));
  await wizardStep(page, "Gallery");
  const gallery = await page.$("input[type=file]");
  if (!gallery) defect("the Gallery step shows no file field at all");
  note("Gallery left empty on purpose: the demo seeds no photograph (ruling of 15 November 2026)");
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
  // No photograph is seeded, so the building must show the EMPTY STATE and never a broken image:
  // a stored address a browser cannot load is still a defect, and so is a photo chip over nothing.
  await sleep(3000);
  const photos = await page.evaluate(() => [...document.querySelectorAll("img")].filter((i) => !/Sukaan/.test(i.alt || "") && i.src).map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth })));
  note(`photographs on the building page: ${photos.map((i) => `${i.src.slice(0, 30)}... naturalWidth=${i.w}`).join(" | ") || "none (as seeded)"}`);
  const broken = photos.filter((i) => !(i.w > 0));
  if (broken.length) defect(`${broken.length} image(s) on the building page do not render (naturalWidth 0): ${broken.map((i) => i.src.slice(0, 80)).join(" ; ")}`);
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
  // Owner 1: the prior owner, typed. Owner 2: ticked "The company itself".
  const owners = [
    { name: "Maxamed Cabdi Jaamac", nationalId: "DX-0001", acquiredOn: "2015-05-04", relinquishedOn: "2026-01-10", by: "Allocation" },
    { company: true, acquiredOn: "2026-01-10", relinquishedOn: null, by: "Purchase" },
  ];
  for (let i = 0; i < owners.length; i++) {
    const o = owners[i];
    await clickText(page, "Add an owner");
    await sleep(300);
    if (o.company) {
      await clickText(page, "The company itself", { tags: "label", within: D, nth: i });
      await sleep(400);
      const still = await page.evaluate(() => [...document.querySelectorAll("[role=dialog] label")].filter((l) => l.innerText.trim() === "Name").length);
      note(`owner ${i + 1} ticked "The company itself": the Name and National ID fields ${still === i ? "are hidden for it" : "are STILL shown for it"}`);
      if (still !== i) defect(`ticking "The company itself" on owner ${i + 1} did not hide its Name and National ID`);
    } else {
      await fill(page, await inDialog(page, "Name", i), o.name);
      await fill(page, await inDialog(page, "National ID", i), o.nationalId);
    }
    await pickDate(page, await inDialog(page, "Acquired on", i, DATEBTN), o.acquiredOn);
    if (o.relinquishedOn) await pickDate(page, await inDialog(page, "Relinquished on", i, DATEBTN), o.relinquishedOn);
    await chooseSelect(page, await inDialog(page, "Acquired by", i, COMBO), o.by);
  }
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
  note(`UNIT 1 title page: ${lines(text, /Maxamed Cabdi|Dayax Holdings|company itself|\/ ?100|Score|score|Complete|complete|Sale deed|Witness|Municipal|Tax receipt|HW-0412|urrent owner/, 24).join(" | ")}`);
  if (!text.includes(COMPANY_NAME)) defect("the unit's title page does not show the chain entered on the building");
  if (!/The company itself/i.test(text)) defect('the unit\'s title page does not mark the current owner as "The company itself"');
  for (const k of ["Sale deed", "Witness", "Municipal approval", "Tax receipt"]) if (!text.includes(k)) defect(`the unit's title page shows no "${k}" evidence`);
  await shot(page, "03a-title-unit-1");
  await go(page, `${A}/real-estate/titles/${u["UNIT 10"]}`);
  await sleep(4000);
  const t10 = await bodyText(page);
  if (!t10.includes(COMPANY_NAME)) defect("UNIT 10's title page does not show the chain entered on the building");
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

// The story sells in March 2026, in the company whose books start on 1 January 2026, so every date is the story's own: offers 2 March,
// every deposit 5 March, the closings 10 to 12 March (a flat's closing is started and its sale closed on the same day), the handovers 20 March.
const SALE = { offer: "2026-03-02", deposit: "2026-03-05" };
const closingDay = (f) => {
  const i = FLATS.indexOf(f);
  return i < 4 ? "2026-03-10" : i < 7 ? "2026-03-11" : "2026-03-12";
};
const shownDate = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
};

step(5, "offers", "March: each buyer's offer on a flat, dated 2 March 2026; the company itself is the seller", async (page) => {
  S().deals = S().deals || {};
  for (const f of FLATS) {
    if (S().deals[f.unit]) continue;
    const first = f.unit === "UNIT 1";
    await go(page, `${A}/real-estate/deals/new`, "New Offer");
    await sleep(2500);
    if (first) note(`New Offer fields: ${(await L.controls(page)).labels.join(", ")}`);
    const listingTrigger = await findByText(page, "Select listed unit", { tags: "button[role=combobox]", exact: false });
    await chooseSearchable(page, listingTrigger, `${BUILDING.name} · ${f.unit} `, `${BUILDING.name} · ${f.unit} ·`);
    await sleep(2500);
    // The Seller: read only, the company itself.
    const seller = await page.evaluate(() => {
      const i = [...document.querySelectorAll("input[readonly]")].find((x) => /company itself/i.test(x.value));
      return i ? { value: i.value, hint: (i.parentElement?.innerText || i.parentElement?.parentElement?.innerText || "").replace(/\s+/g, " ").trim() } : null;
    });
    if (first) {
      if (seller) note(`Seller shows, read only: "${seller.value}"; and: "${lines(await bodyText(page), /company holds the title/, 1).join("")}"`);
      else {
        const picker = await findByText(page, "The unit's one recorded owner", { tags: "button[role=combobox]", exact: false });
        const offered = picker ? await searchableOptions(page, picker) : [];
        defect(`the Seller field does not show the company on a flat whose title holder is the company: it ${picker ? `is still a picker offering ${offered.join(", ") || "nobody"}` : "is missing"}`);
      }
    } else if (!seller) defect(`${f.unit}: the Seller field does not show the company`);
    const buyerTrigger = await findByText(page, "Select person…", { tags: "button[role=combobox]", exact: false });
    if (!buyerTrigger) throw new Error('the Buyer picker ("Select person…") is not on the form');
    if (first) {
      const initial = await searchableOptions(page, buyerTrigger);
      const inFirst = Object.values(BUYER_NAME).filter((n) => initial.includes(n));
      note(`Buyer picker, before typing: ${initial.length} people listed; of the four buyers ${inFirst.length ? inFirst.join(", ") : "none"} ${inFirst.length ? "are" : "is"} among them`);
      S().buyerBeyondList = inFirst.length < 4;
    }
    await chooseSearchable(page, buyerTrigger, BUYER_NAME[f.buyer], BUYER_NAME[f.buyer]);
    if (first && S().buyerBeyondList) note(`typing "${BUYER_NAME[f.buyer]}" found the buyer although the unsearched list did not show every buyer: the search reaches Persons beyond the first list`);
    await fill(page, "input[placeholder='0.00']", String(f.price));
    await pickDate(page, await dateByLabel(page, "Offer date"), SALE.offer);
    if (first) await shot(page, "05a-new-offer");
    await clickText(page, "Record offer", { tags: "button" });
    if (first) note(`confirm: "${(await page.evaluate(() => [...document.querySelectorAll("[role=alertdialog]")].pop()?.innerText.replace(/\s+/g, " ").trim() || "")).slice(0, 260)}"`);
    await confirmIn(page, "Yes, record offer");
    const t = await waitToast(page, 20000);
    await page.waitForFunction(() => /deals\/[0-9a-f]{24}$/.test(location.pathname), { timeout: 20000 }).catch(() => {});
    const id = (page.url().match(/deals\/([0-9a-f]{24})/) || [])[1];
    if (!id) {
      defect(`${f.unit}: the offer was refused: ${t.join(" || ") || "no message"}`);
      continue;
    }
    S().deals[f.unit] = id;
    state.save();
    note(`${f.unit}: ${BUYER_NAME[f.buyer]} offers ${money(f.price)}: ${t.join(" || ")}`);
    if (first) {
      await sleep(3000);
      note(`the deal page of UNIT 1: ${lines(await bodyText(page), /Buyer .*Seller|Offered on|2026/, 6).join(" | ")}`);
      await shot(page, "05b-deal-page-after-offer");
    }
  }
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

/** The date inside a confirm dialog (Start closing, Close sale): opened, a day picked, and read back from the button. */
async function dialogDate(page, ymd, what) {
  await page.waitForSelector("[role=alertdialog]", { visible: true, timeout: 10000 });
  await sleep(400);
  const btn = await page.$("[role=alertdialog] button[aria-haspopup=dialog]");
  if (!btn) throw new Error(`the "${what}" dialog has no date field`);
  const label = await page.evaluate(() => [...document.querySelectorAll("[role=alertdialog] label")].map((l) => l.innerText.trim()).join(", "));
  await pickDate(page, btn, ymd);
  const shown = await btn.evaluate((b) => b.innerText.replace(/\s+/g, " ").trim());
  if (shown !== shownDate(ymd)) throw new Error(`the date in the "${what}" dialog reads "${shown}" after picking ${shownDate(ymd)}`);
  return { label, shown };
}

/** Take deposit, Start closing, Close sale: all clicked, each with its own March date. Returns what the screen said after the close. */
async function driveToClose(page, f, { shots = false, depositDate = SALE.deposit } = {}) {
  let st = await openDeal(page, f.unit);
  if (/^Offer$/i.test(st)) {
    await clickText(page, "Take deposit", { tags: "a, button" });
    await waitForText(page, "Reservation Deposit");
    await sleep(1200);
    await fill(page, "input[placeholder='0.00']", String(f.price / 10));
    const acct = await findByText(page, "Select Cash & Bank Account", { tags: "button[role=combobox]", exact: false });
    await acct.click();
    await page.waitForSelector("[role=option], [cmdk-item]", { visible: true });
    await sleep(400);
    const first = await page.$("[role=option], [cmdk-item]");
    const acctName = await first.evaluate((e) => e.innerText.replace(/\s+/g, " ").trim());
    await first.click();
    await sleep(400);
    await pickDate(page, await dateByLabel(page, "Deposit date"), depositDate);
    if (shots) {
      note(`Take Deposit: ${money(f.price / 10)} into "${acctName}", Deposit date ${shownDate(depositDate)}`);
      await shot(page, "06a-take-deposit");
    }
    await clickText(page, "Take deposit", { tags: "button" });
    await confirmIn(page, "Yes, take deposit");
    const t = await waitToast(page, 20000);
    await page.waitForFunction(() => /deals\/[0-9a-f]{24}$/.test(location.pathname), { timeout: 20000 }).catch(() => {});
    await sleep(1500);
    if (shots) note(`the deposit dated ${shownDate(depositDate)} (the Books Start Date is 1 Jan 2026) answered: ${t.join(" || ") || "no message"}`);
    st = await openDeal(page, f.unit);
    if (!/Reserv/i.test(st)) return { state: st, toasts: t, text: await bodyText(page), depositRefused: true };
  }
  if (/Reserv/i.test(st)) {
    await clickText(page, "Start closing", { tags: "button" });
    const d = await dialogDate(page, closingDay(f), "Start closing");
    if (shots) {
      note(`the Start closing dialog has a date ("${d.label}"): its calendar opened inside the dialog and it then read "${d.shown}"`);
      await shot(page, "06b-start-closing-dialog-date");
    }
    await confirmIn(page, "Start closing");
    const t = await waitToast(page, 15000);
    await sleep(1500);
    st = await openDeal(page, f.unit);
    if (!/Closing/i.test(st)) throw new Error(`${f.unit}: closing did not start (state "${st}"): ${t.join(" || ")}`);
  }
  if (/^Closing$/i.test(st)) {
    await clickText(page, "Close sale", { tags: "button" });
    const d = await dialogDate(page, closingDay(f), "Close sale");
    if (shots) {
      note(`the Close sale dialog has a date ("${d.label}"): it read "${d.shown}" after picking`);
      await shot(page, "06c-close-sale-dialog-date");
    }
    await confirmIn(page, "Close sale");
    const t = await waitToast(page, 25000);
    await sleep(2500);
    const text = await bodyText(page);
    const after = await dealState(page);
    return { state: after, toasts: t, text };
  }
  return { state: st, toasts: [], text: await bodyText(page) };
}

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
const holdSentence = (text) => (text.match(/Sale refused: possible double sale[^\n]*/) || [""])[0];
const WHY = "Both parties confirmed in person: these are different flats of one building, Dayax Apartments, bought together by the company from one prior owner; each flat is sold once, to its own buyer.";

step(6, "close-flat-1", "Flat 1's sale: the deposit dated 5 March, then the closing and the close (no hold expected)", async (page, ctx) => {
  const f = FLATS[0];
  // As the story has it: the deposit on 5 March 2026, the closing on 10 March.
  let r = await driveToClose(page, f, { shots: true });
  if (r.depositRefused) throw new Error(`the deposit dated ${shownDate(SALE.deposit)} was refused: "${r.toasts.join(" || ")}"`);
  note(`after "Close sale" on ${f.unit}: state "${r.state}"; ${r.toasts.join(" || ") || "no message"}`);
  if (!/^Closed$/i.test(r.state)) {
    const id = openHoldId(r.text);
    const sentence = holdSentence(r.text);
    defect(`flat 1's sale was HELD although the company itself is the seller and title holder: "${sentence.slice(0, 900)}"`);
    await shot(page, "06d-flat-1-held");
    if (id) {
      const c = await clearHold(ctx, id, WHY);
      note(`the first hold was cleared by ${SECOND_ADMIN} on the Holds screen (${c.toasts.join(" || ")}); no later hold is cleared`);
      r = await driveToClose(page, f);
      note(`"Close sale" again: state "${r.state}"; ${r.toasts.join(" || ")}`);
    }
  }
  await sleep(1500);
  const text = await bodyText(page);
  note(`the deal page now: ${lines(text, /Offered on|Deposit|Closing started|Sale closed|Mar 2026|Seller/, 10).join(" | ")}`);
});

step(7, "close-flats-2-to-10", "The other nine sales: deposit, closing, close, each dated (no hold expected)", async (page) => {
  let held = 0;
  for (const f of FLATS.slice(1)) {
    const r = await driveToClose(page, f);
    if (/^Closed$/i.test(r.state)) {
      note(`${f.unit}: Closed, dated ${shownDate(closingDay(f))}, with no hold (${r.toasts.join(" || ")})`);
      continue;
    }
    held++;
    const sentence = holdSentence(r.text);
    if (held === 1) await shot(page, "07a-held");
    defect(`${f.unit} did not close (state "${r.state}"): ${sentence ? `"${sentence.slice(0, 700)}"` : r.toasts.join(" || ") || "no message"}`);
  }
  await go(page, `${A}/real-estate/deals`, "Deals");
  await sleep(3000);
  note(`Deals list: ${lines(await bodyText(page), /UNIT (1|10)\b/, 4).join(" | ")}`);
});

async function openHandover(page, unit) {
  await openDeal(page, unit);
  await clickText(page, "Hand over unit", { tags: "button" });
  await page.waitForSelector(D, { visible: true });
  await sleep(600);
}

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

const NO_BUSINESS = "No business yet (the buyer simply becomes the owner)";

async function handOver(page, f, date) {
  await openHandover(page, f.unit);
  const trigger = await inDialog(page, "Hand over into", 0, COMBO);
  await trigger.click();
  await page.waitForSelector("[role=option]", { visible: true });
  const targets = await page.evaluate(() => [...document.querySelectorAll("[role=option]")].map((o) => o.innerText.trim()));
  await clickText(page, NO_BUSINESS, { tags: "[role=option]" });
  await sleep(500);
  const hint = await page.evaluate(() => [...document.querySelectorAll("[role=dialog] p")].map((p) => p.innerText.replace(/\s+/g, " ").trim()).filter((t) => /no business|joins no|business yet/i.test(t)).join(" "));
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
  return { said, targets, hint, done: t.some((x) => /Unit handed over/.test(x)) || !stillOpen };
}

step(8, "handovers", "Each flat is handed to its buyer, into no business yet, on its transfer date; each buyer given an owner login", async (page) => {
  S().handed = S().handed || {};
  for (const f of FLATS) {
    if (S().handed[f.unit]) continue;
    const first = f.unit === "UNIT 1";
    const r = await handOver(page, f, DATES.sold);
    if (first) note(`"Hand over into" offers: ${r.targets.join(" | ")}. With "${NO_BUSINESS}" the dialog says: "${r.hint}"`);
    if (!r.done) {
      defect(`${f.unit} could not be handed over to ${BUYER_NAME[f.buyer]}: ${r.said.join(" || ") || "no message"}`);
      if (await page.$(D)) await page.keyboard.press("Escape");
      continue;
    }
    S().handed[f.unit] = DATES.sold;
    state.save();
    note(`${f.unit} -> ${BUYER_NAME[f.buyer]}, transfer date ${shownDate(DATES.sold)}: ${r.said.join(" || ")}`);
    if (first) {
      await sleep(2500);
      await openDeal(page, f.unit);
      await sleep(1500);
      const row = lines(await bodyText(page), /Handed over|Handover/, 4).join(" | ");
      note(`the deal page's handover row reads: ${row}`);
      if (!/to the buyer, in no business yet/.test(row)) defect(`the deal page's handover row does not read "to the buyer, in no business yet": ${row || "no row"}`);
      await shot(page, "08a-flat-1-handed-over");
    }
  }
});

async function endBusiness(page, switchId, date) {
  await openBusinessesStep(page);
  await page.click(switchId);
  await page.waitForSelector(D, { visible: true });
  const title = await page.$eval(`${D} h2`, (e) => e.innerText.trim()).catch(() => "");
  await pickDate(page, await inDialog(page, "Ends on", 0, DATEBTN), date);
  await clickText(page, "End it", { within: D });
  const t = await waitToast(page, 30000);
  await sleep(2500);
  const text = await bodyText(page);
  return { title, toasts: t, text };
}

step(9, "end-real-estate", "The Real Estate attachment ends, dated the end of the month of the sales; it stays on record", async (page) => {
  if (!S().salesEnded) {
    const r = await endBusiness(page, "#biz-sales", DATES.salesEnd);
    note(`dialog "${r.title}", Ends on ${shownDate(DATES.salesEnd)}, "End it": ${r.toasts.join(" || ") || "no message"}`);
    if (!r.toasts.some((t) => /ended for this building/.test(t))) {
      defect(`the Real Estate attachment could not be ended on ${shownDate(DATES.salesEnd)}: "${r.toasts.join(" || ")}"`);
      return;
    }
    S().salesEnded = DATES.salesEnd;
  }
  await openBusinessesStep(page);
  note(`the Businesses step now: ${lines(await bodyText(page), /^Real Estate$|Ended|–|Since|units?$/, 12).join(" | ")}`);
  await go(page, `${A}/buildings/${S().buildingId}`, BUILDING.name);
  await sleep(3500);
  const rows = lines(await bodyText(page), /^(Real Estate|Association Management|Property Management)\t/, 6);
  note(`building page rows: ${rows.join(" || ")}`);
  if (!rows.some((r) => /Jan 2026\s*[–-]\s*Mar 2026.*\$400,000\.00.*\$520,000\.00.*Ended/.test(r))) defect(`the building page's Real Estate row does not read Jan 2026 – Mar 2026, $400,000.00 → $520,000.00, Ended: ${rows.join(" || ")}`);
});

const ASSOC_ACCOUNT = "Dayax Apartments Association, Premier Bank";

step(11, "association-account", "June: the association gets a Cash & Bank account of its own (created empty, then chosen on Edit association)", async (page) => {
  if (!S().associationId) throw new Error("there is no association yet (the Association tick did not go through)");
  // What the levy-payment form says while the association has no account.
  await go(page, `${A}/associations/${S().associationId}/levy-payments/record`, "Record Payment");
  await sleep(3000);
  const hint = lines(await bodyText(page), /no Cash & Bank Account yet|association's own/, 3).join(" | ");
  note(`Record Payment, before an account is set: "${hint}"`);
  if (!/has no Cash & Bank Account yet/.test(hint)) defect(`the levy-payment form does not warn that the association has no Cash & Bank Account yet; it shows: "${hint || "nothing"}"`);
  await shot(page, "11a-levy-payment-form-no-account-hint");
  // An empty account, on the Cash & Bank screen.
  await go(page, `${A}/financial/accounts`, "Cash & Bank");
  await sleep(2000);
  if (!(await has(page, ASSOC_ACCOUNT))) {
    await clickText(page, "Add Cash & Bank Account", { tags: "button" });
    await page.waitForSelector(D, { visible: true });
    const inputs = await page.$$(`${D} input`);
    await fill(page, inputs[0], ASSOC_ACCOUNT);
    await fill(page, inputs[1], "DAYAX-ASSOC");
    const opening = lines(await page.$eval(D, (d) => d.innerText), /Opening|opening/, 3).join(" | ");
    note(`Add Cash & Bank Account: name, code; opening balance left as the dialog has it (${opening})`);
    await shot(page, "11b-association-bank-account");
    await clickText(page, "Create", { within: D });
    await sayToasts(page, 20000);
    await sleep(1500);
  }
  // Edit association: choose it.
  await go(page, `${A}/associations/${S().associationId}`, BUILDING.name);
  await sleep(3000);
  await clickText(page, "Edit association", { tags: "button, a" });
  await page.waitForSelector(D, { visible: true });
  await sleep(1200);
  const dialogText = await page.$eval(D, (d) => d.innerText.replace(/\s+/g, " ").trim());
  note(`Edit association shows: "${dialogText.slice(0, 420)}"`);
  const pick = await page.$(`${D} button[role=combobox]`);
  const combos = await page.$$(`${D} button[role=combobox]`);
  let chosen = false;
  for (const c of combos) {
    const label = await c.evaluate((e) => e.innerText.replace(/\s+/g, " ").trim());
    if (!/Cash & Bank|account/i.test(label)) continue;
    await c.click();
    await page.waitForSelector("[role=option], [cmdk-item]", { timeout: 10000 });
    await sleep(600);
    const options = await page.evaluate(() => [...document.querySelectorAll("[role=option], [cmdk-item]")].map((o) => o.innerText.replace(/\s+/g, " ").trim()));
    note(`the account picker offers: ${options.join(" | ") || "nothing"}`);
    await clickText(page, ASSOC_ACCOUNT, { tags: "[role=option], [cmdk-item]", exact: false });
    chosen = true;
    break;
  }
  if (!chosen) throw new Error(`Edit association has no Cash & Bank Account picker (${pick ? "another picker is there" : "no picker at all"})`);
  await sleep(500);
  await shot(page, "11c-edit-association-account");
  await clickText(page, "Save", { within: D });
  const t = await sayToasts(page, 20000);
  await sleep(2500);
  if (t.some((x) => /already holds Company money|Error|fail/i.test(x))) defect(`the association could not be given the account: ${t.join(" || ")}`);
  await go(page, `${A}/associations/${S().associationId}/levy-payments/record`, "Record Payment");
  await sleep(3000);
  note(`Record Payment, after: "${lines(await bodyText(page), /no Cash & Bank Account yet|association's own/, 3).join(" | ")}"`);
});

step(14, "assign-manager", "September: Hassan is assigned as the manager of Dayax Apartments", async (page) => {
  const r = await api(ADMIN, "GET", `/admin/users?limit=100&search=${encodeURIComponent(MANAGER)}`);
  const arr = Array.isArray(r.data) ? r.data : Object.values(r.data || {}).find(Array.isArray) || [];
  const user = arr.find((x) => x.email === MANAGER);
  if (!user) throw new Error("Hassan's user was not found on the users list");
  await go(page, `${A}/users/${user.id}/edit`, "Assigned buildings");
  await sleep(1500);
  const label = await findByText(page, BUILDING.name, { tags: "label" });
  if (!label) throw new Error(`"Assigned buildings" does not list ${BUILDING.name}`);
  const already = await label.evaluate((l) => l.querySelector("[role=checkbox]")?.getAttribute("aria-checked") === "true");
  if (!already) await label.click();
  await shot(page, "14a-hassan-assigned-buildings");
  await clickText(page, "Save changes", { tags: "button" });
  const t = await sayToasts(page, 20000);
  await sleep(2000);
  if (!t.some((x) => /updated/i.test(x))) defect(`Hassan's assignment was not saved: ${t.join(" || ") || "no message"}`);
});

// =================================================================== NOVEMBER 2026: Property Management
const TENANTS = { "UNIT 7": "Ayaan Cabdullahi Warsame", "UNIT 8": "Bashiir Maxamuud Cilmi", "UNIT 9": "Deeqa Xuseen Cali", "UNIT 10": "Guuleed Ismaaciil Aadan" };

step(15, "tenants", "November: four tenants are recorded", async (page) => {
  let i = 0;
  for (const [unit, name] of Object.entries(TENANTS)) {
    i++;
    await go(page, `${A}/tenants/new`, "Full Name");
    await sleep(1200);
    await fill(page, "#displayName", name);
    await fill(page, "#contactPhone", `+25261555200${i}`);
    if (i === 1) await shot(page, "15a-new-tenant");
    await clickText(page, "Save Tenant", { tags: "button" });
    const t = await waitToast(page, 20000);
    await page.waitForFunction(() => /\/tenants$/.test(location.pathname), { timeout: 20000 }).catch(() => {});
    note(`${name} (for ${unit}): ${t.join(" || ") || "no message"}`);
    if (!t.length || t.some((x) => /error|fail|required/i.test(x))) defect(`the tenant ${name} was not saved: ${t.join(" || ") || "no message"}`);
  }
});

step(16, "leases", "November: a lease on each of the four flats, $400 a month from 1 November 2026", async (page) => {
  S().leases = S().leases || {};
  for (const f of PM_FLATS) {
    if (S().leases[f.unit]) continue;
    await go(page, `${A}/leases/new`, "Apartment");
    await sleep(2500);
    let offered = [];
    try {
      offered = await chooseSearchable(page, "button#unit", f.unit, `${f.unit}`);
    } catch (e) {
      defect(`${f.unit}: the lease form's Apartment picker ("Only vacant apartments are shown") does not offer it (offered for that search: ${(e.options || []).join(" | ") || "nothing"})`);
      continue;
    }
    await sleep(800);
    await chooseSearchable(page, "button#tenant", TENANTS[f.unit], TENANTS[f.unit]);
    await pickDate(page, "button#startDate", DATES.leaseStart);
    await pickDate(page, "button#endDate", "2027-10-31");
    await fill(page, "input#rent", "400");
    if (f.unit === "UNIT 9") {
      note(`the lease form shows for UNIT 9: ${lines(await bodyText(page), /Unit owner|Faarax|owner/, 5).join(" | ")}`);
      await shot(page, "16a-new-lease-unit-9");
    }
    await clickText(page, "Save lease", { tags: "button" });
    const t = await waitToast(page, 30000);
    await page.waitForFunction(() => /leases\/[0-9a-f]{24}/.test(location.pathname) || /leases$/.test(location.pathname), { timeout: 30000 }).catch(() => {});
    await sleep(1500);
    const id = (page.url().match(/leases\/([0-9a-f]{24})/) || [])[1];
    const bad = !t.length || t.some((x) => /error|fail|required|cannot|must/i.test(x));
    if (bad && !id) {
      const errs = lines(await bodyText(page), /required|must|cannot|invalid/i, 6);
      defect(`${f.unit}: the lease was not saved: ${t.join(" || ") || "no message"} ${errs.join(" | ")}`);
      continue;
    }
    S().leases[f.unit] = id || true;
    state.save();
    note(`${f.unit}: lease for ${TENANTS[f.unit]}, $400.00 a month from 1 Nov 2026: ${t.join(" || ")}`);
  }
});

async function novemberInvoices() {
  const out = {};
  for (const f of PM_FLATS) {
    const r = await api(ADMIN, "GET", `/admin/financial/invoices?limit=20&search=${encodeURIComponent(TENANTS[f.unit])}`);
    const arr = Array.isArray(r.data) ? r.data : Object.values(r.data || {}).find(Array.isArray) || [];
    if (arr.length) out[f.unit] = arr;
  }
  return out;
}

step(17, "rent-run", "November: the rent run on the four flats ($400 each = $1,600), and the tenants pay", async (page) => {
  let inv = await novemberInvoices();
  if (Object.keys(inv).length < PM_FLATS.length) {
    await go(page, `${A}/financial/invoices/auto-generate`, "Auto-Generate Invoices");
    await page.waitForSelector("button[aria-label='Bill rent for unit UNIT 7']", { timeout: 60000 });
    await sleep(1500);
    note(`the screen's period: ${lines(await bodyText(page), /Nov 2026|November 2026|Invoice month/, 3).join(" | ")}`);
    for (const f of PM_FLATS) {
      const box = await page.$(`button[aria-label='Bill rent for unit ${f.unit}']`);
      if (!box) {
        defect(`Auto-Generate Invoices does not list ${f.unit}`);
        continue;
      }
      await box.evaluate((e) => e.scrollIntoView({ block: "center" }));
      if ((await box.evaluate((e) => e.getAttribute("aria-checked"))) !== "true") await box.click();
      await sleep(150);
    }
    await shot(page, "17a-rent-run-four-flats");
    await clickText(page, "Generate 4 invoices", { tags: "button", exact: false });
    const said = await page.evaluate(() => [...document.querySelectorAll("[role=alertdialog], [role=dialog]")].pop()?.innerText.replace(/\s+/g, " ").trim() || "");
    note(`confirm: "${said.slice(0, 220)}"`);
    await confirmIn(page, "Generate invoices");
    await sayToasts(page, 40000);
    await sleep(3000);
    note(`result: ${lines(await bodyText(page), /invoice|Invoice/, 4).join(" | ").slice(0, 300)}`);
    inv = await novemberInvoices();
  }
  if (Object.keys(inv).length < PM_FLATS.length) throw new Error(`only ${Object.keys(inv).length} of the four rent invoices exist`);
  for (const f of PM_FLATS) {
    const i = inv[f.unit][0];
    if (/PAID/i.test(i.status) && !/UNPAID|PARTIAL/i.test(i.status)) continue;
    await go(page, `${A}/financial/invoices/${i.id}`);
    await sleep(3000);
    if (f.unit === "UNIT 9") {
      note(`UNIT 9's invoice page: ${lines(await bodyText(page), /\$400|Rent|Total|Balance|Nov/, 8).join(" | ")}`);
      await shot(page, "17b-rent-invoice-unit-9");
    }
    await go(page, `${A}/financial/payments/record?invoiceId=${i.id}`, "Record Payment");
    await sleep(2500);
    const amount = await page.$("input[placeholder='0.00']");
    const have = await amount.evaluate((e) => e.value);
    if (!have || Number(have) !== 400) await fill(page, amount, "400");
    for (const ph of ["Select method", "Select Cash & Bank Account"]) {
      const trig = await findByText(page, ph, { tags: "button[role=combobox]", exact: false });
      if (trig) {
        await trig.evaluate((e) => e.scrollIntoView({ block: "center" }));
        await trig.click();
        await page.waitForSelector("[cmdk-item], [role=option]", { timeout: 10000 });
        await sleep(500);
        await (await page.$("[cmdk-item], [role=option]")).click();
        await sleep(400);
      }
    }
    if (f.unit === "UNIT 9") await shot(page, "17c-record-rent-payment-unit-9");
    await clickText(page, "Record Payment", { tags: "button" });
    await confirmIn(page, "Yes, record payment");
    const t = await waitToast(page, 30000);
    await sleep(2000);
    note(`${f.unit}: ${TENANTS[f.unit]} pays $400.00: ${t.join(" || ") || "no message"}`);
    if (!t.length || t.some((x) => /^Error|fail/i.test(x))) defect(`${f.unit}: the rent payment was not recorded: ${t.join(" || ") || "no message"}`);
  }
});

step(18, "owner-ledger", "November: the owner statements: Sukaan owes Faarax $720 (and Zahra $720)", async (page) => {
  S().proof = S().proof || {};
  for (const buyer of ["faarax", "zahra"]) {
    const id = await ownerIdOf(buyer);
    await go(page, `${A}/owners/${id}`, BUYER_NAME[buyer]);
    await sleep(2500);
    const overview = await bodyText(page);
    const tabs = await page.evaluate(() => [...document.querySelectorAll("[role=tab]")].map((t) => t.innerText.replace(/\s+/g, " ").trim()));
    await clickText(page, "Ledger", { tags: "[role=tab]", exact: false });
    await sleep(3500);
    const text = await bodyText(page);
    const rows = lines(text, /\$|Balance|balance|Management|Rent|rent|No ledger/, 24);
    note(`${BUYER_NAME[buyer]}: tabs ${tabs.join(", ")}. Overview: ${lines(overview, /Balance|balance|owed|Owed|payable|Payable|\$7|\$8/, 8).join(" | ")}`);
    note(`${BUYER_NAME[buyer]}'s Owner ledger: ${rows.join(" | ")}`);
    S().proof[`${buyer}Ledger`] = rows.join(" | ");
    if (buyer === "faarax") await shot(page, "18a-faarax-owner-ledger");
    if (!/720\.00/.test(text) && !/720\.00/.test(overview)) defect(`${BUYER_NAME[buyer]}'s owner page does not show $720.00 owed to the owner; the ledger shows: ${rows.slice(0, 10).join(" | ") || "nothing"}`);
  }
});

step(25, "the-proof", "THE PROOF: the same person, building and month: Faarax owes the association $333 and is owed $720 by Sukaan", async (page) => {
  // 1. The association's side, the way a person reaches it: the arrears row's own link.
  await go(page, `${A}/associations/arrears${Q()}`, "Arrears");
  await sleep(4000);
  const rows = await arrearsRows(page);
  note(`Arrears rows: ${rows.join(" || ") || "none"}`);
  await shot(page, "25a-arrears");
  const link = await findByText(page, "Faarax Yuusuf", { tags: "tbody a", exact: false });
  if (!link) throw new Error("the arrears screen has no link on Faarax Yuusuf's name");
  await link.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await link.click();
  await page.waitForFunction(() => location.pathname.includes("association-owner-statement"), { timeout: 30000 });
  note(`the arrears link opened ${await page.evaluate(() => location.pathname + location.search)}`);
  await waitForText(page, "Closing balance", 40000).catch(() => {});
  await sleep(3000);
  const viaLink = await bodyText(page);
  const linkLines = lines(viaLink, /Faarax|Dayax|Opening balance|Closing balance|Arrears|Credit held|\$|UNIT|Levy|levy|Select/, 30);
  note(`via the arrears link, Faarax's association statement: ${linkLines.join(" | ")}`);
  await shot(page, "25b-statement-from-arrears-link");
  const checkStatement = (txt, how) => {
    if (!/Faarax Yuusuf/.test(txt) || !/333\.00/.test(txt)) defect(`${how}: the statement does not show Faarax Yuusuf with $333.00: ${lines(txt, /Faarax|\$|Select/, 12).join(" | ")}`);
    if (!/166\.40/.test(txt) || !/166\.60/.test(txt)) defect(`${how}: the statement does not show the two levies $166.40 and $166.60`);
    if (/720\.00|Rent income/.test(txt)) defect(`${how}: rent ($720.00) appears on the association's statement: the two books are mixed`);
  };
  checkStatement(viaLink, "from the arrears link");
  // 2. Separately: the Reports screen, the association and the owner picked by name.
  await go(page, `${A}/reports/association-owner-statement`, "Association Owner Statement");
  await sleep(2500);
  await chooseSearchable(page, "#assoc-id", "Dayax", "Dayax");
  await sleep(2500);
  const ownerChoices = await searchableOptions(page, "#person-id");
  note(`the owner picker offers: ${ownerChoices.join(" | ")}`);
  await chooseSearchable(page, "#person-id", "Faarax", "Faarax Yuusuf");
  await clickText(page, "Filter", { tags: "button", exact: false });
  await waitForText(page, "Closing balance", 40000).catch(() => {});
  await sleep(3000);
  const picked = await bodyText(page);
  const stLines = lines(picked, /Faarax|Dayax|Opening balance|Closing balance|Arrears|Credit held|\$|UNIT|Levy|levy/, 30);
  note(`picked by name, Faarax's association statement: ${stLines.join(" | ")}`);
  await shot(page, "25c-statement-picked-by-name");
  checkStatement(picked, "picked by name");
  // 3. Property Management's side: his owner ledger.
  const id = await ownerIdOf("faarax");
  await go(page, `${A}/owners/${id}`, BUYER_NAME.faarax);
  await sleep(2000);
  await clickText(page, "Ledger", { tags: "[role=tab]", exact: false });
  await sleep(3500);
  const led = await bodyText(page);
  const ledLines = lines(led, /\$|Balance/, 14);
  note(`Owner ledger (Property Management): ${ledLines.join(" | ")}`);
  await shot(page, "25d-faarax-owner-ledger");
  S().proof = { ...(S().proof || {}), arrearsRows: rows.join(" || "), associationStatement: stLines.join(" | "), ownerLedger: ledLines.join(" | ") };
  if (!rows.some((r) => /Faarax Yuusuf/.test(r) && /333\.00/.test(r))) defect(`the arrears screen does not show $333.00 against Faarax Yuusuf: ${rows.join(" || ")}`);
  if (rows.some((r) => /Hodan Cumar|Cali Nuur|Zahra Maxamed/.test(r))) defect("the arrears screen lists owners other than Faarax");
  if (!/720\.00/.test(led)) defect("Faarax's owner ledger does not show $720.00 owed to him");
  if (/333\.00/.test(led)) defect("the association's $333.00 appears on the Property Management owner ledger: the two books are mixed");
});

step(26, "hassan", "What Hassan, the manager, sees: Dayax and its four managed flats, and nothing of the other six", async (page, ctx) => {
  const h = await ctx.page(MANAGER);
  const M = "/dashboard/building_manager";
  await go(h, M);
  await sleep(4000);
  note(`manager dashboard: ${lines(await bodyText(h), /Dayax|Units|units|Buildings|buildings|Tenants/, 10).join(" | ")}`);
  await go(h, `${M}/buildings`);
  await sleep(4000);
  const b = await bodyText(h);
  note(`his Buildings screen ${b.includes(BUILDING.name) ? "lists" : "does NOT list"} ${BUILDING.name}: ${lines(b, /Dayax|Bakara|Waberi|Heights|Plaza|Residence/, 8).join(" | ")}`);
  if (!b.includes(BUILDING.name)) defect(`signed in as Hassan, the manager's Buildings screen does not list ${BUILDING.name}`);
  await shot(h, "26a-hassan-buildings");
  await go(h, `${M}/units`);
  await sleep(4500);
  // Search the units list for the building, as he would.
  const search = await h.$("input[placeholder*='Search'], input[type=search]");
  if (search) {
    await fill(h, search, "Dayax");
    await sleep(3000);
  }
  const u = await bodyText(h);
  const seen = FLATS.map((f) => f.unit).filter((n) => new RegExp(`\\b${n}\\b(?!\\d)`).test(u) && /Dayax/.test(u));
  const rowsU = await h.evaluate(() => [...document.querySelectorAll("tbody tr")].filter((r) => /Dayax/.test(r.innerText)).map((r) => r.innerText.replace(/\s+/g, " ").trim().slice(0, 90)));
  note(`his Units screen (searched "Dayax") shows ${rowsU.length} Dayax rows: ${rowsU.join(" || ") || lines(u, /Dayax|UNIT/, 12).join(" | ")}`);
  await shot(h, "26b-hassan-units");
  // The screen groups the building's apartments by floor (two flats a floor: floors 1 to 3 are Hodan's and Cali's, 4 and 5 are in Property Management).
  const floors = rowsU.map((r) => (r.match(/Floor (\d+).*?(\d+) apartments? (\d+) vacant (\d+) occupied/) || []).slice(1).map(Number)).filter((x) => x.length === 4);
  const total = floors.reduce((n, f) => n + f[1], 0);
  const notManaged = floors.filter((f) => f[0] <= 3).reduce((n, f) => n + f[1], 0);
  if (floors.length) {
    if (total < 4) defect(`Hassan's Units screen shows only ${total} apartments of ${BUILDING.name}; four are in Property Management`);
    if (notManaged > 0) defect(`Hassan's Units screen shows all ${total} apartments of ${BUILDING.name}, floor by floor, including the ${notManaged} on floors 1 to 3 that are NOT in Property Management (Hodan's and Cali's, shown as "vacant"): ${rowsU.join(" || ")}`);
  } else {
    const managed = PM_FLATS.map((f) => f.unit);
    const dayaxUnits = FLATS.map((f) => f.unit).filter((n) => rowsU.some((r) => new RegExp(`\\b${n}\\b(?!\\d)`).test(r)));
    const missing = managed.filter((n) => !dayaxUnits.includes(n));
    const extra = dayaxUnits.filter((n) => !managed.includes(n));
    if (missing.length) defect(`Hassan's Units screen does not show the managed flats ${missing.join(", ")} of ${BUILDING.name}`);
    if (extra.length) defect(`Hassan's Units screen shows flats of ${BUILDING.name} that are NOT in Property Management: ${extra.join(", ")}`);
  }
  await go(h, `${M}/leases`);
  await sleep(4500);
  const l = await bodyText(h);
  note(`his Leases screen: ${Object.values(TENANTS).filter((t) => l.includes(t)).length} of the four Dayax tenants are listed`);
  await go(h, `${M}/owners`);
  await sleep(4500);
  const o = await bodyText(h);
  const ownersSeen = Object.values(BUYER_NAME).filter((n) => o.includes(n));
  note(`his Owners screen names: ${ownersSeen.join(", ") || "none of the four buyers"}`);
  if (ownersSeen.some((n) => /Hodan|Cali/.test(n))) defect(`Hassan's Owners screen names ${ownersSeen.filter((n) => /Hodan|Cali/.test(n)).join(" and ")}, who gave Sukaan no mandate`);
  await shot(h, "26c-hassan-owners");
  void seen;
});

// =================================================================== NOVEMBER 2026: the association
const Q =() => `?association=${S().associationId}`;

step(19, "budget", "November: the association's budget ($24,000 a year = $2,000 a month)", async (page) => {
  await go(page, `${A}/associations/budgets${Q()}`, "Budgets");
  await sleep(2500);
  await clickText(page, "Add Budget", { tags: "button" });
  await page.waitForSelector(D, { visible: true });
  const labels = await page.evaluate(() => [...document.querySelectorAll("[role=dialog] label")].map((l) => l.innerText.replace(/\s+/g, " ").trim()));
  note(`New Budget asks for: ${labels.join(", ")}. It takes a first month, a number of months and ONE total for them; a levy run then levies the whole budget period in one go (levy-run.service.ts), so "$24,000 for twelve months from June" would be one $24,000 levy, not $2,000 a month. The story's month is entered as November 2026, 1 month, $2,000.`);
  const month = await page.evaluateHandle(() => [...document.querySelectorAll("[role=dialog] button")].find((b) => b.getAttribute("aria-haspopup") === "dialog"));
  await month.asElement().click();
  await sleep(500);
  await clickText(page, "Nov", { tags: "[data-radix-popper-content-wrapper] button" });
  await sleep(400);
  const nums = await page.$$(`${D} input[type=number]`);
  await fill(page, nums[0], "1");
  await fill(page, nums[1], "2000");
  await shot(page, "19a-new-budget");
  await clickText(page, "Save", { within: D });
  const t = await sayToasts(page, 20000);
  await sleep(2000);
  const text = await bodyText(page);
  note(`Budgets list: ${lines(text, /2026|\$2,000/, 4).join(" | ")}`);
  if (!/\$2,000\.00/.test(text)) defect(`the budget was not saved: ${t.join(" || ") || "no message"}`);
});

step(20, "levy-run", "November: the levy run: $2,000 apportioned by quota", async (page) => {
  await go(page, `${A}/associations/levy-runs${Q()}&month=2026-11`, "Run levies");
  await sleep(4000);
  const before = await bodyText(page);
  note(`before the run: ${lines(before, /UNIT 9|UNIT 10|Faarax|Total|cannot|No unit|owner/, 10).join(" | ")}`);
  await shot(page, "20a-levy-run-preview");
  await clickText(page, "Run levies", { tags: "button" });
  await confirmIn(page, "Run levies");
  const t = await sayToasts(page, 40000);
  await sleep(3500);
  const text = await bodyText(page);
  note(`after the run: ${lines(text, /UNIT 9|UNIT 10|Faarax|levies|Levies|issued|Issued|Total/, 14).join(" | ")}`);
  await go(page, `${A}/associations/${S().associationId}/levies`);
  await sleep(4000);
  const levies = await bodyText(page);
  const faarax = lines(levies, /Faarax/, 6);
  note(`Levies list, Faarax's rows: ${faarax.join(" | ")}`);
  for (const amt of ["166.40", "166.60"]) if (!levies.includes(amt)) defect(`the levies list does not show $${amt} for one of Faarax's flats`);
  await shot(page, "20b-levies-list");
});

step(21, "levy-payments", "November: Hodan, Cali and Zahra pay their levies; Faarax does not", async (page) => {
  const pay = { hodan: "625.20", cali: "625.20", zahra: "416.60" };
  S().levyPaid = S().levyPaid || {};
  for (const [who, amount] of Object.entries(pay)) {
    if (S().levyPaid[who]) continue;
    await go(page, `${A}/associations/${S().associationId}/levy-payments/record`, "Record Payment");
    await sleep(2500);
    const owner = await findByText(page, "Select owner", { tags: "button[role=combobox]", exact: false });
    await chooseSearchable(page, owner, BUYER_NAME[who], BUYER_NAME[who]);
    await sleep(800);
    if (who === "hodan") note(`the form shows: ${lines(await bodyText(page), /Receive into|association's own|\$625/, 5).join(" | ")}`);
    await fill(page, "input[placeholder='0.00']", amount);
    const trig = await findByText(page, "Select payment method", { tags: "button[role=combobox]", exact: false });
    if (trig) {
      await trig.click();
      await page.waitForSelector("[role=option], [cmdk-item]", { visible: true });
      await sleep(400);
      await (await page.$("[role=option], [cmdk-item]")).click();
      await sleep(400);
    }
    if (who === "hodan") await shot(page, "21a-record-levy-payment");
    await clickText(page, "Record Payment", { tags: "button" });
    await confirmIn(page, "Yes, record payment");
    const t = await waitToast(page, 25000);
    await sleep(2000);
    note(`${BUYER_NAME[who]} pays $${amount}: ${t.join(" || ") || "no message"}`);
    if (!t.length || t.some((x) => /^Error|fail/i.test(x))) defect(`${BUYER_NAME[who]}'s levy payment was not recorded: ${t.join(" || ") || "no message"}`);
    else {
      S().levyPaid[who] = amount;
      state.save();
    }
  }
});

const arrearsRows = (page) => page.evaluate(() => [...document.querySelectorAll("tbody tr")].map((r) => r.innerText.replace(/\s+/g, " ").trim()).filter(Boolean));

step(22, "arrears", "November: the arrears screen lists Faarax alone, owing the association $333.00", async (page) => {
  await go(page, `${A}/associations/arrears${Q()}`, "Arrears");
  await sleep(4500);
  const rows = await arrearsRows(page);
  note(`Arrears screen rows: ${rows.join(" || ") || "none"}`);
  note(`totals: ${lines(await bodyText(page), /Total|owners?$/, 4).join(" | ")}`);
  S().proof = { ...(S().proof || {}), arrears: rows.join(" || ") };
  if (!rows.some((r) => /Faarax Yuusuf/.test(r) && /\$333\.00/.test(r))) defect(`the arrears screen does not show Faarax Yuusuf owing $333.00; it shows: ${rows.join(" || ") || "nothing"}`);
  const others = rows.filter((r) => /Hodan Cumar|Cali Nuur|Zahra Maxamed/.test(r));
  if (others.length) defect(`the arrears screen also lists owners who paid: ${others.join(" || ")}`);
});

// =================================================================== THE END STATE
step(23, "building-page", "The building page: three businesses, one building", async (page) => {
  await go(page, `${A}/buildings/${S().buildingId}`, BUILDING.name);
  await sleep(4500);
  const text = await bodyText(page);
  const rows = lines(text, /^(Real Estate|Association|Association Management|Property Management|Dayax Apartments)\t/, 6);
  note(`Businesses section rows: ${rows.join(" || ")}`);
  S().proof = S().proof || {};
  S().proof.building = rows;
  const want = [
    [/Real Estate.*Jan 2026\s*[–-]\s*Mar 2026.*\$400,?(000|k).*\$520,?(000|k).*Ended/i, "Real Estate  Jan 2026 – Mar 2026  $400k → $520k  ENDED"],
    [/since Jun 2026.*10 units.*Active/i, "Association  since Jun 2026  10 units  ACTIVE"],
    [/Property Management.*since Sep 2026.*4 units.*Active/i, "Property Management  since Sep 2026  4 units  ACTIVE"],
  ];
  for (const [re, label] of want) if (!rows.some((r) => re.test(r))) defect(`the building page does not read "${label}" as the story has it; it reads: ${rows.join(" || ")}`);
});

step(24, "association-page", "The association page: the building at the top, ownership in plain words, committee and bylaws", async (page) => {
  await go(page, `${A}/associations/${S().associationId}`, BUILDING.name);
  await sleep(5000);
  const text = await bodyText(page);
  note(`association page: ${lines(text, /Hodan Road|Hamar Weyne|Floors|floors|Lift|Guard house|belong|jointly|title chain|TITLE CHAIN|Chair|Treasurer|Secretary|Bylaws|bylaws|Quorum|quorum|Voting|voting|Plots|100/, 30).join(" | ")}`);
  const need = [
    [/Hodan Road/, "the building's address"],
    [/Lift/, "the shared parts"],
    [/jointly/i, "the sentence that the shared parts belong to all owners jointly"],
    [/title chain/i, "the sentence that the original owner belongs in the title chain"],
    [/Cali Nuur/, "the chairman"],
    [/Treasurer/, "the treasurer"],
    [/Secretary/, "the secretary"],
    [/14 Jun 2026/, "the bylaws date"],
    [/60/, "the quorum"],
    [/Faarax Yuusuf/, "the unit owners by name"],
  ];
  for (const [re, what] of need) if (!re.test(text)) defect(`the association page does not show ${what}`);
});

// =================================================================== SEPTEMBER 2026
const PM_FLATS = FLATS.filter((f) => f.buyer === "zahra" || f.buyer === "faarax");

step(12, "tick-property-management", "September: tick Property Management for Zahra's and Faarax's four flats only", async (page) => {
  await openBusinessesStep(page);
  await page.click("#biz-pm");
  await sleep(600);
  await pickDate(page, "#pm-from", DATES.pm);
  for (const f of PM_FLATS) await page.click(`button[aria-label='Select unit ${f.unit}']`);
  await sleep(300);
  note(`the screen shows: ${lines(await bodyText(page), /selected ·/, 1).join("")}; and: "Mandate, fees and the manager are not set here: fee settings are under Owners, and the manager is assigned under Users."`);
  await shot(page, "12a-pm-tick-four-units");
  await clickText(page, "Save Building");
  await sayToasts(page, 30000);
  await sleep(3000);
  const after = await bodyText(page);
  const failed = lines(after, /not saved|The building itself was saved|Property Management:/, 4);
  if (failed.length) defect(`the Property Management tick was refused: ${failed.join(" | ")}`);
  note(`the Businesses step, after: ${lines(after, /Which units|UNIT 7|Since 1 Sep/, 6).join(" | ")}`);
  const r = await api(ADMIN, "GET", `/admin/pm/buildings/${S().buildingId}/attachments`);
  const open = (r.data?.periods || []).find((p) => !p.effectiveTo);
  if (!open) defect("no open Property Management attachment after the save");
  else note(`Property Management attachment: since ${String(open.effectiveFrom).slice(0, 10)}, ${open.unitCount} units`);
});

/** The owner record (the login the handover dialog created) of a buyer, by its e-mail. */
async function ownerIdOf(buyer) {
  S().ownerIds = S().ownerIds || {};
  if (S().ownerIds[buyer]) return S().ownerIds[buyer];
  const r = await api(ADMIN, "GET", `/admin/owners?limit=100&search=${encodeURIComponent(BUYER_LOGIN[buyer])}`);
  const arr = Array.isArray(r.data) ? r.data : Object.values(r.data || {}).find(Array.isArray) || [];
  const o = arr.find((x) => (x.email || x.user?.email) === BUYER_LOGIN[buyer]);
  if (!o) throw new Error(`${BUYER_NAME[buyer]} has no owner record`);
  S().ownerIds[buyer] = o.id || o.userId;
  state.save();
  return S().ownerIds[buyer];
}

step(13, "management-fee", "September: the mandate from Zahra and Faarax: a 10% management fee on each of the four flats", async (page) => {
  for (const buyer of ["zahra", "faarax"]) {
    const id = await ownerIdOf(buyer);
    await go(page, `${A}/owners/${id}`, BUYER_NAME[buyer]);
    await sleep(2000);
    await clickText(page, "Units", { tags: "[role=tab]", exact: false });
    await sleep(2500);
    const tab = await bodyText(page);
    if (buyer === "zahra") note(`${BUYER_NAME[buyer]}'s Units tab: ${lines(tab, /UNIT|Mandate|mandate|Dayax/, 8).join(" | ")}`);
    for (const f of PM_FLATS.filter((x) => x.buyer === buyer)) {
      const btn = await page.evaluateHandle((unit) => {
        const row = [...document.querySelectorAll("tr")].find((r) => new RegExp(`\\b${unit}\\b`).test(r.innerText) && !/UNIT 10/.test(unit === "UNIT 1" ? r.innerText : ""));
        if (!row) return null;
        return [...row.querySelectorAll("button, a")].find((b) => /Fee settings/.test(b.getAttribute("aria-label") || b.getAttribute("title") || b.innerText || "")) || null;
      }, f.unit);
      const el = btn.asElement();
      if (!el) {
        defect(`${BUYER_NAME[buyer]}'s Units tab has no "Fee settings" action on ${f.unit}`);
        continue;
      }
      await el.click();
      await page.waitForSelector(D, { visible: true });
      await sleep(600);
      if (!(await page.$("#fee-name-0"))) await clickText(page, "Add fee", { within: D });
      await fill(page, "#fee-name-0", "Management");
      // A new fee starts as a fixed amount: the kind is chosen, or "10" would mean ten dollars.
      await chooseSelect(page, await inDialog(page, "Amount type", 0, COMBO), "Percentage of rent");
      const kindLabel = await page.$eval("label[for='fee-value-0']", (l) => l.innerText.trim());
      if (!/Percent/.test(kindLabel)) throw new Error(`the fee kind did not change to a percentage (the value's label reads "${kindLabel}")`);
      await fill(page, "#fee-value-0", "10");
      if (f.unit === "UNIT 9") await shot(page, "13a-fee-settings-unit-9");
      await clickText(page, "Save fees", { within: D });
      const t = await waitToast(page, 20000);
      note(`${f.unit} (${BUYER_NAME[buyer]}): Management, Percentage of rent, 10: ${t.join(" || ") || "no message"}`);
      await sleep(1200);
      if (await page.$(D)) await page.keyboard.press("Escape");
    }
  }
});

// =================================================================== 13 NOVEMBER: what the owner's rulings added
const PARTS = (process.env.DAYAX_PARTS || "a,b,c,d,e,f,g,h").split(",");
const part = (p) => PARTS.includes(p);
/** Records every request the page makes (method, path), so a screen's calls can be named. */
function watchNetwork(page) {
  const seen = [];
  const on = (req) => {
    const u = req.url();
    if (/\/api\/v1\//.test(u) && req.method() !== "OPTIONS") seen.push(`${req.method()} ${u.replace(/^https?:\/\/[^/]+/, "").split("?")[0]}`);
  };
  page.on("request", on);
  return { seen, stop: () => page.off("request", on) };
}
const bodyHas = async (page, re) => re.test(await bodyText(page));

step(27, "rulings-13-november", "What the rulings of 13 November added: new person, no single owner, map pin, photographs, the manager's reach, the title page", async (page, ctx) => {
  _c27.browser = ctx.browser;
  if (part("a")) await part27a(page);
  if (part("b")) await part27b(page);
  if (part("c")) await part27c(page);
  if (part("d")) await part27d(page);
  if (part("e")) await part27e(page, ctx);
  if (part("f")) await part27f(page);
  if (part("g")) await part27g(page);
  if (part("h")) await part27h(page);
});

async function newPersonDialog(page, where, name, phone, nid) {
  const net = watchNetwork(page);
  await clickText(page, "New person", { tags: "button, a", exact: false });
  await waitForText(page, "Name", 10000);
  await sleep(500);
  await fill(page, "#new-person-name", name);
  await fill(page, "#new-person-phone", phone);
  await fill(page, "#new-person-national-id", nid);
  await shot(page, `27a-new-person-dialog-${where}`);
  net.seen.length = 0;
  await clickText(page, "Save", { tags: "[role=dialog] button", exact: true });
  await sleep(4000);
  const calls = [...new Set(net.seen)];
  net.stop();
  return calls;
}

async function part27a(page) {
  note("27a: New person, from the offer form's buyer picker");
  await go(page, `${A}/real-estate/deals/new`, "Buyer");
  await sleep(3000);
  const calls = await newPersonDialog(page, "offer-form", "Maryan Xasan", "615 700 321", "SO-MX-13111");
  note(`27a calls made on Save: ${calls.join(" ; ")}`);
  const only = calls.filter((c) => c.startsWith("POST") || c.startsWith("PUT") || c.startsWith("PATCH") || c.startsWith("DELETE"));
  note(`27a writing calls: ${only.join(" ; ") || "none"}`);
  if (only.length !== 1 || !/POST \/api\/v1\/admin\/persons$/.test(only[0])) defect(`27a: the New person dialog made writing calls other than POST /api/v1/admin/persons: ${only.join(" ; ")}`);
  const dlgText = await page.evaluate(() => (document.querySelector("[role=dialog]") || {}).innerText || "");
  note(`27a dialog after save: ${dlgText ? dlgText.replace(/\s+/g, " ").slice(0, 300) : "closed"}`);
  const picker = await page.evaluate(() => {
    const labels = [...document.querySelectorAll("label")].find((l) => /^Buyer/.test(l.innerText.trim()));
    const root = labels ? labels.parentElement : document.body;
    return root.innerText.replace(/\s+/g, " ").slice(0, 200);
  });
  note(`27a buyer picker now reads: ${picker}`);
  if (!/Maryan Xasan/.test(picker)) defect(`27a: after saving, the buyer picker does not show Maryan Xasan; it reads: ${picker}`);
  await shot(page, "27a-buyer-picker-selected");
  // not an owner, a tenant or a user
  for (const [what, route, search] of [["owners", "owners"], ["tenants", "tenants"], ["users", "users"]].map((x) => [x[0], x[1]])) {
    await go(page, `${A}/${route}`);
    await sleep(3500);
    const inp = await page.$("input[placeholder*='Search'], input[type=search]");
    if (inp) {
      await fill(page, inp, "Maryan");
      await sleep(3000);
    }
    const t = await bodyText(page);
    const found = /Maryan Xasan/.test(t);
    note(`27a ${what} screen (searched "Maryan"): ${found ? "SHOWS Maryan Xasan" : "does not show her"}${inp ? "" : " (no search box; whole list read)"}`);
    if (!inp) note(`27a ${what} screen has no search box`);
    await shot(page, `27a-${what}-no-maryan`);
    if (found) defect(`27a: Maryan Xasan appears on the ${what} screen`);
  }
  // duplicate
  await go(page, `${A}/real-estate/deals/new`, "Buyer");
  await sleep(3000);
  const net = watchNetwork(page);
  await newPersonDialog(page, "duplicate", "Maryan Xasan Duplicate", "615 700 321", "SO-MX-13111-B");
  net.stop();
  await sleep(1500);
  const dup = await page.evaluate(() => (document.querySelector("[role=dialog]") || {}).innerText || "");
  note(`27a duplicate warning words: ${dup.replace(/\s+/g, " ")}`);
  await shot(page, "27a-duplicate-warning");
  if (!/already|someone/i.test(dup)) defect(`27a: recording a second person with the same phone gave no duplicate warning; the dialog says: ${dup.replace(/\s+/g, " ")}`);
  await page.keyboard.press("Escape");
  // The committee picker on the association and the building wizard's Businesses step share PersonSelect with allowNew.
  await go(page, `${A}/associations/${S().associationId}`, BUILDING.name);
  await sleep(3000);
  note(`27a association page has a "New person" control without editing: ${await bodyHas(page, /New person/)} (committee dialogs open it)`);
}
async function part27b(page) {
  note("27b: no single owner");
  const SENT = /has no single owner/;
  await go(page, `${A}/buildings/${S().buildingId}`, BUILDING.name);
  await sleep(4500);
  const t = await bodyText(page);
  const s1 = lines(t, SENT, 3);
  note(`27b Dayax building page sentence: ${s1.join(" | ") || "NOT SHOWN"}`);
  await shot(page, "27b-dayax-building-page");
  if (!s1.length) defect("27b: the Dayax building page does not show the no-single-owner sentence");
  await go(page, `${A}/associations/${S().associationId}`, BUILDING.name);
  await sleep(5000);
  const t2 = await bodyText(page);
  const s2 = lines(t2, SENT, 3);
  note(`27b association's building block sentence: ${s2.join(" | ") || "NOT SHOWN"}`);
  await shot(page, "27b-association-building-block");
  if (!s2.length) defect("27b: the association's building block does not show the no-single-owner sentence");
  // a building with no association, in the first company
  const first = await ctx27("ahmed@gmail.com");
  await go(first, `${A}/buildings`);
  await sleep(4500);
  const hrefs = await first.evaluate(() => [...new Set([...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((h) => /\/buildings\/[0-9a-f]{24}$/.test(h)))]);
  note(`27b first company buildings found: ${hrefs.length}`);
  for (const h of hrefs.slice(0, 2)) {
    await go(first, h);
    await sleep(4500);
    const t3 = await bodyText(first);
    const title = (await first.evaluate(() => (document.querySelector("h1") || {}).innerText || "")).trim();
    const has3 = SENT.test(t3);
    note(`27b first-company building "${title}" (${h}) shows the no-single-owner row: ${has3}; Association row present: ${/Association/.test(t3)}`);
    await shot(first, `27b-first-company-building-${h.split("/").pop().slice(-6)}`);
    if (has3 && !/Association/.test(t3)) defect(`27b: a building with no association (${title}) shows the no-single-owner sentence`);
  }
}
const _c27 = {};
async function ctx27(email) {
  if (!_c27[email]) _c27[email] = await L.signIn(_c27.browser, email);
  return _c27[email];
}
/** Records the JSON bodies of the building GETs on the page, so the pin's source can be named. */
function watchBuildingReads(page, id) {
  const reads = [];
  const on = async (res) => {
    const u = res.url().replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    if (res.request().method() !== "GET") return;
    if (u === `/api/v1/admin/buildings/${id}` || u === `/api/v1/admin/buildings/${id}/location`) {
      let body = "";
      try { body = await res.text(); } catch {}
      reads.push({ url: u, status: res.status(), body });
    }
  };
  page.on("response", on);
  return { reads, stop: () => page.off("response", on) };
}
const fieldIn = (page, aria) => page.waitForSelector(`input[aria-label='${aria}']`, { visible: true, timeout: 15000 });
async function openEdit(page, stepTitle) {
  await go(page, `${A}/buildings/${S().buildingId}/edit`, "Edit building");
  await sleep(5000);
  if (stepTitle) await wizardStep(page, stepTitle);
}
async function saveBuilding(page) {
  await clickText(page, "Save Building", { tags: "button", exact: false });
}

async function part27c(page) {
  note("27c: the map pin");
  const id = S().buildingId;
  const w = watchBuildingReads(page, id);
  await openEdit(page, "Location");
  await sleep(2500);
  const country = await page.evaluate(() => (document.querySelector("#country") || {}).innerText);
  note(`27c country field reads: ${country}`);
  const hint = await page.evaluate(() => (document.querySelector("[data-testid=map-picker-hint]") || {}).innerText);
  const tiles = await page.evaluate(() => ({ imgs: document.querySelectorAll(".leaflet-tile").length, loaded: [...document.querySelectorAll(".leaflet-tile")].filter((i) => i.complete && i.naturalWidth > 0).length, canvas: !!document.querySelector(".leaflet-container") }));
  note(`27c map: container present ${tiles.canvas}, tiles ${tiles.loaded} loaded of ${tiles.imgs}; hint reads: "${hint}"`);
  await shot(page, "27c-location-step-before");
  const before = await Promise.all([fieldIn(page, "Latitude"), fieldIn(page, "Longitude")]).then((els) => Promise.all(els.map((e) => e.evaluate((x) => x.value))));
  note(`27c pin fields before typing: lat "${before[0]}", lon "${before[1]}"`);
  // type coordinates in Somalia
  await fill(page, await fieldIn(page, "Latitude"), "2.0371");
  await fill(page, await fieldIn(page, "Longitude"), "45.3438");
  await sleep(800);
  await saveBuilding(page);
  const t1 = await sayToasts(page, 15000);
  await sleep(3000);
  await shot(page, "27c-pin-saved");
  if (!t1.some((x) => /saved|updated|success/i.test(x))) note(`27c save toast not recognised as success: ${t1.join(" || ")}`);
  // reopen
  w.reads.length = 0;
  await openEdit(page, "Location");
  await sleep(3500);
  const after = await Promise.all([fieldIn(page, "Latitude"), fieldIn(page, "Longitude")]).then((els) => Promise.all(els.map((e) => e.evaluate((x) => x.value))));
  note(`27c reopened edit form reads the pin: lat "${after[0]}", lon "${after[1]}"`);
  await shot(page, "27c-pin-read-back");
  if (!/^2\.0371/.test(after[0]) || !/^45\.3438/.test(after[1])) defect(`27c: the reopened edit form does not read back the pin 2.0371, 45.3438; it shows "${after[0]}", "${after[1]}"`);
  const locRead = w.reads.find((r) => r.url.endsWith("/location"));
  const plain = w.reads.find((r) => !r.url.endsWith("/location"));
  note(`27c network: GET .../location seen ${locRead ? `yes (status ${locRead.status}): ${locRead.body.slice(0, 260)}` : "NO"}`);
  note(`27c network: ordinary building GET seen ${plain ? `yes (status ${plain.status})` : "NO"}; carries a pin/latitude: ${plain ? /latitude|longitude|"pin"/i.test(plain.body) : "n/a"}`);
  if (!locRead) defect("27c: the edit form did not read the pin from GET /api/v1/admin/buildings/:id/location");
  if (plain && /latitude|longitude|"pin"/i.test(plain.body)) defect(`27c: the ordinary building GET carries the pin: ${plain.body.slice(0, 200)}`);
  w.stop();
  // outside Somalia
  await fill(page, await fieldIn(page, "Latitude"), "51.5");
  await fill(page, await fieldIn(page, "Longitude"), "-0.12");
  await sleep(500);
  await saveBuilding(page);
  const t2 = await sayToasts(page, 12000);
  await sleep(2500);
  const inline = await bodyText(page);
  note(`27c outside-Somalia refusal words: toasts [${t2.join(" || ")}]; page: ${lines(inline, /Somalia|outside|within|pin|coordinates|range/i, 6).join(" | ")}`);
  await shot(page, "27c-pin-outside-somalia");
  if (!t2.length && !/outside|within|Somalia/i.test(inline.replace(/Somalia \(\+252\)/g, ""))) defect("27c: a pin at 51.5, -0.12 was neither refused nor explained");
  // leave the demo with the Somalia pin
  await openEdit(page, "Location");
  await sleep(3000);
  const kept = await Promise.all([fieldIn(page, "Latitude"), fieldIn(page, "Longitude")]).then((els) => Promise.all(els.map((e) => e.evaluate((x) => x.value))));
  note(`27c after the refusal, a fresh edit form reads: lat "${kept[0]}", lon "${kept[1]}" (the refused pin must not have been kept)`);
  if (/^51\.5/.test(kept[0])) defect("27c: the pin outside Somalia was saved");
}
/** A real 200x200 colour PNG of about 120 KB, made here (random pixels do not compress). */
function demoPhoto(name, shade) {
  const zlib = require("zlib");
  const fs = require("fs");
  const path = require("path");
  const crc = (buf) => {
    let c, crcv = 0xffffffff;
    for (let n = 0; n < buf.length; n++) {
      c = (crcv ^ buf[n]) & 0xff;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcv = (crcv >>> 8) ^ c;
    }
    return (crcv ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const W = 200, H = 200;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const o = y * (W * 3 + 1) + 1 + x * 3;
      raw[o] = (Math.random() * 90 + shade[0]) & 255;
      raw[o + 1] = (Math.random() * 90 + shade[1]) & 255;
      raw[o + 2] = (Math.random() * 90 + shade[2]) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
  const dir = path.join(require("os").tmpdir(), "dayax-fixtures");
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, png);
  return { file: f, bytes: png.length };
}
const imagesOnPage = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("img")].map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth, complete: i.complete, alt: i.alt })).filter((i) => i.src),
  );
async function part27d(page) {
  note("27d: photographs");
  const id = S().buildingId;
  const viewBuilding = async (label) => {
    await go(page, `${A}/buildings/${id}`, BUILDING.name);
    await sleep(6000);
    const imgs = await imagesOnPage(page);
    note(`27d ${label}: ${imgs.length} images on the building page: ${imgs.map((i) => `[${i.src.slice(0, 140)} naturalWidth=${i.w} alt="${i.alt}"]`).join(" ")}`);
    return imgs;
  };
  const before = await viewBuilding("before the upload (the photographs step 1 uploaded)");
  await shot(page, "27d-building-page-photos-step1");
  const photos = before.filter((i) => !/logo|avatar/i.test(i.alt || ""));
  const unrendered = photos.filter((i) => !(i.w > 0));
  if (!photos.length) defect("27d: the building page shows no photograph at all, though step 1 uploaded a cover image and a gallery");
  else if (unrendered.length) defect(`27d: ${unrendered.length} of ${photos.length} images on the building page do not render (naturalWidth 0): ${unrendered.map((i) => i.src.slice(0, 120)).join(" ; ")}`);
  const ph = demoPhoto("dayax-cover-27d.png", [60, 90, 140]);
  note(`27d made a test photograph, ${ph.bytes} bytes (${Math.round(ph.bytes / 1024)} KB), PNG 200x200`);
  await openEdit(page, "Basic Info");
  await sleep(1500);
  const fileInputs = await page.$$("input[type=file]");
  note(`27d file fields on Basic Info: ${fileInputs.length}`);
  if (!fileInputs.length) {
    defect("27d: the Basic Info step has no file field for the cover photograph");
  } else {
    const net = watchNetwork(page);
    await fileInputs[0].uploadFile(ph.file);
    await sleep(1500);
    await shot(page, "27d-edit-form-cover-chosen");
    await saveBuilding(page);
    await sayToasts(page, 20000);
    await sleep(5000);
    note(`27d calls while saving: ${[...new Set(net.seen)].filter((c) => !/^GET/.test(c)).join(" ; ")}`);
    net.stop();
    const after = await viewBuilding("after the upload");
    await shot(page, "27d-building-page-after-upload");
    const rendered = after.filter((i) => i.w > 0);
    if (!rendered.length) defect("27d: after the upload no image on the building page renders (naturalWidth 0)");
    const cover = after.find((i) => i.w === 200);
    note(`27d the uploaded 200x200 photograph ${cover ? `renders at ${cover.src}` : "was NOT found among the rendered images"}`);
    if (!cover) defect("27d: the uploaded cover photograph (200x200) does not render on the building page");
  }
  const assoc = await api(ADMIN, "GET", `/admin/associations/${S().associationId}`);
  const hasPhoto = /imageUrl|photo|cover/i.test(JSON.stringify(assoc.data || {}));
  note(`27d association record has a photograph field: ${hasPhoto}`);
  await go(page, `${A}/associations/${S().associationId}`, BUILDING.name);
  await sleep(5000);
  const aimgs = await imagesOnPage(page);
  note(`27d association page images: ${aimgs.map((i) => `[${i.src.slice(0, 120)} w=${i.w}]`).join(" ") || "none"}`);
  await shot(page, "27d-association-page-photos");
}

async function part27e(page, ctx) {
  note("27e: the manager's reach");
  const h = await ctx.page(MANAGER);
  const M = "/dashboard/building_manager";
  // the manager's dashboard
  await go(h, M);
  await sleep(5000);
  const dash = await bodyText(h);
  const dl = lines(dash, /Unit|unit|Apartment|Building|Dayax|^\d+$/, 20);
  note(`27e manager dashboard: ${dl.join(" | ")}`);
  await shot(h, "27e-hassan-dashboard");
  const dm = dash.match(/(?:Total\s+)?(?:Units|Apartments)[^\d]{0,40}(\d+)/i) || dash.match(/(\d+)\s*(?:units|apartments)/i);
  note(`27e dashboard unit count read as: ${dm ? dm[1] : "not found in the text"}`);
  if (!dm || dm[1] !== "4") defect(`27e: the manager's dashboard does not read 4 units; it reads: ${dm ? dm[0] : dl.join(" | ")}`);
  // his Units screen
  await go(h, `${M}/units`);
  await sleep(5000);
  const u = await bodyText(h);

  const rowsU = await h.evaluate(() => [...document.querySelectorAll("tbody tr")].map((r) => r.innerText.replace(/\s+/g, " ").trim().slice(0, 110)));
  const floorsM = rowsU.map((r) => (r.match(/Floor (\d+) .*?(\d+) apartments? (\d+) vacant (\d+) occupied/) || []).slice(1).map(Number)).filter((x) => x.length === 4);
  note(`27e manager Units screen groups by floor; rows: ${rowsU.join(" || ") || lines(u, /UNIT|Floor|Dayax/, 14).join(" | ")}`);
  await shot(h, "27e-hassan-units");
  const totalM = floorsM.reduce((n, f) => n + f[1], 0);
  if (totalM !== 4 || floorsM.some((f) => f[0] < 4)) defect(`27e: the manager Units screen should show Dayax floors 4 and 5 (flats 7 to 10) only; it shows floors ${floorsM.map((f) => f[0]).join(", ")} with ${totalM} apartments`);


  // his Owners screen
  await go(h, `${M}/owners`);
  await sleep(5000);
  const o = await bodyText(h);
  const seen = Object.values(BUYER_NAME).filter((n) => o.includes(n));
  note(`27e manager Owners screen names: ${seen.join(", ") || "none of the four buyers"}`);
  await shot(h, "27e-hassan-owners");
  if (seen.length !== 2 || !seen.includes("Zahra Maxamed") || !seen.includes("Faarax Yuusuf")) defect(`27e: the manager's Owners screen should name Zahra and Faarax only; it names: ${seen.join(", ")}`);
  // the administrator: the lease form's unit picker
  await go(page, `${A}/leases/new`, "Create new lease");
  await sleep(4000);
  await page.click("#unit");
  await sleep(2500);
  const opts = await page.evaluate(() => [...document.querySelectorAll("[role=option], [cmdk-item]")].map((o) => o.innerText.replace(/\s+/g, " ").trim()));
  await shot(page, "27e-lease-form-unit-picker");
  await page.keyboard.press("Escape");
  const dayaxOpts = opts.filter((x) => /Dayax/.test(x));
  note(`27e lease form picker panel says: ${await page.evaluate(() => (document.querySelector("[cmdk-empty], [cmdk-list]") || {}).innerText || "")}`.replace(/s+/g, " "));
  note(`27e lease form unit picker offers ${opts.length} apartments, ${dayaxOpts.length} of Dayax: ${dayaxOpts.join(" | ") || "none"}`);
  note(`27e (all options: ${opts.join(" | ")})`);




  const bad = dayaxOpts.filter((x) => /UNIT (1|2|3|4|5|6)\b(?!\d)/.test(x));
  if (bad.length) defect(`27e: the lease form's unit picker offers flats 1 to 6 of Dayax: ${bad.join(" | ")}`);
  // Owner Invoices generate / preview for November
  await go(page, `${A}/financial/owner-invoices/generate`, "Generate Owner Invoices");
  await sleep(5000);
  const gi = await bodyText(page);
  const names = ["Hodan Cumar", "Cali Nuur", "Zahra Maxamed", "Faarax Yuusuf"].filter((n) => gi.includes(n));
  note(`27e Owner Invoices preview, November 2026, owners with a row: ${names.join(", ") || "none"}; ${lines(gi, /owner invoices for|skipped|ready to invoice|Preview/, 5).join(" | ")}`);
  await shot(page, "27e-owner-invoices-preview");
  if (names.includes("Hodan Cumar") || names.includes("Cali Nuur")) defect(`27e: the November owner invoice preview has a row for ${names.filter((n) => /Hodan|Cali/.test(n)).join(" and ")}`);
  // occupancy report
  await go(page, `${A}/reports/occupancy-vacancy`, "Occupancy & Vacancy");
  await sleep(5000);
  const ov = await bodyText(page);
  note(`27e occupancy & vacancy report: ${lines(ov, /rented|owner-occupied|Showing|Dayax/, 8).join(" | ")}`);
  await shot(page, "27e-occupancy-vacancy");
  if (!/4 rented/.test(ov) || !/of 4\b/.test(ov)) defect(`27e: the occupancy & vacancy report does not count Dayax as 4 of 4: ${lines(ov, /rented|Showing/, 4).join(" | ")}`);
  await go(page, `${A}/reports/occupancy`, "Occupancy rate by building");
  await sleep(6000);
  const bar = await page.$(".recharts-bar-rectangle, .recharts-rectangle");
  let tip = "";
  if (bar) {
    await bar.hover();
    await sleep(800);
    tip = await page.evaluate(() => (document.querySelector(".recharts-tooltip-wrapper") || {}).innerText || "");
  }
  const oc = await bodyText(page);
  note(`27e occupancy report: ${lines(oc, /OCCUPANCY RATE|^\d+(\.\d+)?%|OCCUPIED|VACANT|Dayax/i, 10).join(" | ")}; Dayax bar tooltip: ${tip.replace(/\s+/g, " ") || "none"}`);
  await shot(page, "27e-occupancy-report");
  // the administrator's Units register
  await go(page, `${A}/units`);
  await sleep(5000);
  const inp = await page.$("input[placeholder*='Search']");
  if (inp) {
    await fill(page, inp, "Dayax");
    await sleep(3500);
  }
  const ut = await bodyText(page);
  const regRows = await page.evaluate(() => [...document.querySelectorAll("tbody tr")].map((r) => r.innerText.replace(/\s+/g, " ").trim().slice(0, 100)));
  const regFloors = regRows.map((r) => (r.match(/Floor (\d+) .*?(\d+) apartments? (\d+) vacant (\d+) occupied/) || []).slice(1).map(Number)).filter((x) => x.length === 4);
  const regTotal = regFloors.reduce((n, f) => n + f[1], 0);
  note(`27e administrators Units register (searched "Dayax") lists ${regTotal} Dayax apartments on ${regFloors.length} floors; rows: ${regRows.join(" || ").slice(0, 500)}`);
  await shot(page, "27e-admin-units-register");
  if (regTotal !== 10) defect(`27e: the administrators Units register lists ${regTotal} of the ten Dayax apartments`);
}

/** Where a photograph's address points: data: (carries its own bytes), local:// (a file on the API machine), http(s) or a relative path. */
const urlKind = (src) => (/^data:/.test(src) ? "data URL" : /^local:/.test(src) ? "local:// (cannot be loaded by a browser)" : /^file:/.test(src) ? "file://" : /^https?:\/\/[^/]*\/_next\/image/.test(src) ? "Next image URL" : /^https?:/.test(src) ? "http(s) URL" : "other");
const buildingPhotos = async (page) => (await imagesOnPage(page)).filter((i) => !/Sukaan/.test(i.alt || ""));
async function checkPhotos(page, label, route, waitFor) {
  await go(page, route, waitFor);
  await sleep(6000);
  const imgs = await buildingPhotos(page);
  const bad = imgs.filter((i) => !(i.w > 0));
  note(`${label}: ${imgs.length} photographs: ${imgs.map((i) => `[${urlKind(i.src)}, naturalWidth=${i.w}, alt="${i.alt}", ${i.src.slice(0, 50)}...]`).join(" ")}`);
  return { imgs, bad };
}
async function part27g(page) {
  note("27g: after the photograph patch");
  const f = fixtures();
  await openEdit(page, "Basic Info");
  await sleep(1500);
  const cover = (await page.$$("input[type=file]"))[0];
  if (!cover) return defect("27g: the Basic Info step has no file field");
  await cover.uploadFile(f["dayax-front.png"]);
  await sleep(1000);
  await wizardStep(page, "Gallery");
  await sleep(1500);
  const removers = await page.$$("button[aria-label=Remove]");
  note(`27g Gallery step: ${removers.length} Remove buttons on photographs already saved (the form offers Remove only on photographs just chosen, not on saved ones)`);
  const gal = (await page.$$("input[type=file]"))[0];
  if (!gal) return defect("27g: the Gallery step has no file field");
  const lobby = demoPhoto("dayax-lobby-27g.png", [140, 100, 60]);
  note(`27g a distinct lobby photograph for the gallery, ${lobby.bytes} bytes`);
  await gal.uploadFile(f["dayax-front.png"], lobby.file);
  await sleep(1500);
  await shot(page, "27g-gallery-chosen");
  await saveBuilding(page);
  await sayToasts(page, 25000);
  await sleep(6000);
  const bldg = S().buildingId;
  const pages = [
    ["building page", `${A}/buildings/${bldg}`, BUILDING.name],
    ["buildings list", `${A}/buildings`, null],
    ["association page", `${A}/associations/${S().associationId}`, BUILDING.name],
  ];
  for (const [label, route, wait] of pages) {
    const r = await checkPhotos(page, label, route, wait);
    await shot(page, `27g-${label.replace(/ /g, "-")}`);
    const fresh = r.imgs.filter((i) => !/^local:/.test(i.src));
    if (!fresh.length) defect(`27g: the ${label} shows no photograph with a loadable address`);
    if (fresh.some((i) => !(i.w > 0))) defect(`27g: the ${label} has a photograph that does not render: ${fresh.filter((i) => !(i.w > 0)).map((i) => i.src.slice(0, 80)).join(" ; ")}`);
    const old = r.bad.filter((i) => /^local:/.test(i.src));
    if (old.length) note(`27g ${label}: ${old.length} older photographs are still local:// and broken (saved before the patch, and the form has no Remove for saved photographs)`);
  }
}

async function dialogProbe(page, which) {
  const t = await page.evaluate(() => {
    const d = document.querySelector("[role=dialog]");
    return d ? { title: (d.querySelector("h2") || {}).innerText, fields: [...d.querySelectorAll("input")].map((i) => i.id).join(","), buttons: [...d.querySelectorAll("button")].map((b) => b.innerText.trim()).filter(Boolean).join("/") } : null;
  });
  note(`27h ${which}: dialog ${t ? `"${t.title}" fields ${t.fields} buttons ${t.buttons}` : "NOT OPENED"}`);
  return t;
}
async function part27h(page) {
  note("27h: New person from the building wizard's Businesses step");
  await openEdit(page, "Businesses");
  await sleep(4000);
  // the association's committee is edited under "Change details" on its row
  for (const label of ["Change details", "Change units"]) {
    const n = await page.evaluate((l) => [...document.querySelectorAll("button")].filter((b) => b.innerText.trim() === l).length, label);
    for (let i = 0; i < n; i++) {
      const b = await findByText(page, label, { tags: "button", nth: i });
      if (b) { await b.evaluate((e) => e.scrollIntoView({ block: "center" })); await b.click(); await sleep(800); }
    }
    note(`27h clicked ${n} "${label}" buttons`);
  }
  await sleep(1500);
  const count = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => /New person/.test(b.innerText) && b.getBoundingClientRect().width > 0).length);
  note(`27h "New person" buttons on the Businesses step: ${count}`);
  const sig = [];
  for (let n = 0; n < Math.min(count, 2); n++) {
    const el = await findByText(page, "New person", { tags: "button", exact: false, nth: n });
    await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await sleep(300);
    await shot(page, `27h-businesses-step-before-${n}`);
    await el.click();
    await sleep(1200);
    const t = await dialogProbe(page, `button ${n + 1}`);
    await shot(page, `27h-dialog-${n}`);
    if (t) sig.push(JSON.stringify([t.title, t.fields]));
    else defect(`27h: "New person" button ${n + 1} on the Businesses step opened no dialog`);
    const net = watchNetwork(page);
    await page.keyboard.press("Escape");
    await sleep(1000);
    const writes = net.seen.filter((c) => !/^GET/.test(c));
    net.stop();
    note(`27h cancelled (Escape) without saving; writing calls made: ${writes.join(" ; ") || "none"}`);
    if (writes.length) defect(`27h: cancelling the New person dialog made writing calls: ${writes.join(" ; ")}`);
    if (await page.$("[role=dialog]")) defect("27h: the dialog did not close on cancel");
  }
  if (new Set(sig).size > 1) defect(`27h: the dialogs differ: ${sig.join(" vs ")}`);
  else if (sig.length) note("27h the dialogs opened from the Businesses step have the same title and fields as the offer form's (New person; name, phone, country, national ID)");
}

async function part27f(page) {
  note("27f: the title page of a Dayax flat");
  await go(page, `${A}/real-estate/titles`, "UNIT 1");
  await sleep(3000);
  await clickText(page, "UNIT 1", { tags: "a, tr, [role=row], button", exact: false });
  await waitForText(page, "Completeness", 40000);
  await sleep(3000);
  const t = await bodyText(page);
  const score = (await page.evaluate(() => (document.querySelector("[data-testid=completeness-score]") || {}).innerText || "")).trim();
  note(`27f title page ${lines(t, /Dayax Apartments · UNIT/, 1).join("")}: completeness score ${score}; ${lines(t, /items? missing|of 12 checks met/, 3).join(" | ")}`);
  const missing = await page.evaluate(() => [...document.querySelectorAll("li p.text-rose-700")].map((p) => p.innerText.replace(/\s+/g, " ").trim()));
  note(`27f the missing list: ${missing.join(" || ")}`);
  const idLine = lines(t, /national ID or passport number/, 2);
  const idRow = await page.evaluate(() => {
    const li = [...document.querySelectorAll("li")].find((x) => /national ID or passport/.test(x.innerText));
    return li ? li.innerText.replace(/\s+/g, " ").trim() : "";
  });
  note(`27f the identity check row: ${idRow}`);
  await shot(page, "27f-title-page");
  const idMissing = missing.filter((m) => /identity number|national ID|passport|ID number/i.test(m));
  note(`27f missing items that speak of an identity number: ${idMissing.join(" || ") || "none"}`);
  if (idMissing.some((m) => /Dayax Holdings/.test(m))) defect(`27f: the missing list asks for an identity number of Dayax Holdings: ${idMissing.join(" || ")}`);
  if (!score) defect("27f: the title page shows no completeness score");
  void idLine;
}



// Step 28 (rulings of the night of 13 November): the "Change start date" dialog of a saved Property Management period.
step(28, "change-start-date", "Change start date: a later date is refused and names what stands in the way; nothing is changed", async (page) => {
  await openEdit(page, "Businesses");
  await sleep(4000);
  const n = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.innerText.trim() === "Change start date").length);
  note(`28 "Change start date" buttons on the Businesses step: ${n}`);
  if (n !== 1) defect(`28: expected one "Change start date" button (Property Management only), found ${n}`);
  const b = await findByText(page, "Change start date", { tags: "button" });
  if (!b) return;
  await b.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await shot(page, "28-businesses-step");
  await b.click();
  await sleep(1500);
  const dlg = await page.evaluate(() => { const d = document.querySelector("[role=dialog]"); return d ? d.innerText.replace(/\s+/g, " ") : ""; });
  note(`28 dialog reads: ${dlg.slice(0, 500)}`);
  const cur = await page.evaluate(() => (document.querySelector("#pm-new-start") || {}).innerText);
  note(`28 date field pre-filled with: ${cur}`);
  await shot(page, "28-dialog-open");
  await pickDate(page, "#pm-new-start", "2026-12-01");
  await sleep(500);
  await fill(page, "#pm-new-start-reason", "Trial: a later start, to see the refusal");
  await sleep(500);
  await clickText(page, "Change start date", { tags: "[role=dialog] button", exact: true });
  await sleep(5000);
  const after = await page.evaluate(() => { const d = document.querySelector("[role=dialog]"); return d ? d.innerText.replace(/\s+/g, " ") : "DIALOG CLOSED"; });
  note(`28 after a later date: ${after.slice(0, 900)}`);
  await shot(page, "28-later-refused");
  if (!/cannot be moved later/.test(after)) defect("28: the later date was not refused in the dialog");
  if (!/INV-/.test(after)) defect("28: the refusal does not name an invoice");
  await page.keyboard.press("Escape");
  await sleep(800);
});
