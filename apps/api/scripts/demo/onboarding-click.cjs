/**
 * PHASE 6'S ACCEPTANCE WALK, driven through the screens (the owner, 15 November 2026).
 *
 *   "What it must get them to, without anyone from us typing for them: a company, its plan, its
 *    first building, its first unit, and one person who can sign in. If it cannot do that, the
 *    deployment is a demonstration, not a go-live."
 *
 * So this script is that sentence, clicked:
 *
 *   1. platform staff create a company through the wizard - and type NO password;
 *   2. the invitation link is taken from the screen (the demo has no e-mail configured, which is
 *      exactly the case the hand-over panel exists for);
 *   3. the new administrator opens the link in a browser of their own and sets their own password;
 *   4. they sign in with it - nobody from us ever knew it;
 *   5. their dashboard leads with "Start here", and they add their first building and its units;
 *   6. the card is gone.
 *
 * Usage (the demo must be up: scripts/demo/dayax.sh up):
 *   node scripts/demo/onboarding-click.cjs
 *
 * It creates its own company each run, named with a timestamp, so it never meets Dayax Holdings or
 * Hamar Homes and can be run again without a reset. Screenshots go to docs/demo/onboarding/.
 * A step that cannot be clicked is a DEFECT and the run ends with a non-zero exit code: this walk
 * has no workarounds, because a workaround here would be one of us typing for them.
 */
const fs = require("fs");
const path = require("path");
const L = require("./dayax-lib.cjs");
const { WEB, PASSWORD, sleep, launch, signIn, go, clickText, fill, chooseSelect, pickDate, waitToast, waitForText, bodyText, has, findByText } = L;

const PLATFORM = "platform.staff@sukaan.test";
const SHOTS = process.env.ONBOARDING_SHOTS || "C:/dev/sukaan property/docs/demo/onboarding";
const STAMP = new Date().toISOString().replace(/[^0-9]/g, "").slice(4, 12);
const COMPANY = { name: `Walk Test ${STAMP}`, code: `WT${STAMP}`, email: `company.${STAMP}@walktest.test`, phone: "+252611000111", city: "Hamar Weyne" };
const ADMIN = { name: "Maryan Cabdi", email: `maryan.${STAMP}@walktest.test`, password: "Walk!Test2026pass" };
const BUILDING = { name: "Walk Tower", code: `WT${STAMP}B`, location: "Makka Al Mukarama", floors: 1, units: 2 };

const defects = [];
const notes = [];
const note = (m) => {
  console.log(`     ${m}`);
  notes.push(m);
};
const defect = (m) => {
  console.log(`DEFECT: ${m}`);
  defects.push(m);
};

async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log(`     shot ${file}`);
}

const wizardStep = async (page, title) => {
  await clickText(page, title, { tags: "nav[aria-label='Form steps'] button", exact: false });
  await sleep(500);
};

/** Sign in with a password this script chose, which `signIn` cannot do (it knows one password). */
async function signInWith(browser, email, password) {
  const ctx = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  page.setDefaultTimeout(30000);
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await page.goto(`${WEB}/auth/sign-in`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("input[type=email], input[name=email]", { timeout: 60000 });
  await sleep(1500);
  await fill(page, "input[type=email], input[name=email]", email);
  await fill(page, "input[type=password]", password);
  await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 40000 }).catch(() => {}), page.click("button[type=submit]")]);
  await page.waitForFunction(() => location.pathname.startsWith("/dashboard"), { timeout: 40000 });
  await sleep(1500);
  return page;
}

async function main() {
  const browser = await launch();
  try {
    // ---------------------------------------------------------------- 1. the company
    console.log("STEP 1: platform staff create the company, and type no password");
    const staff = await signIn(browser, PLATFORM);
    await go(staff, "/dashboard/global/companies/new", "Company details");

    await fill(staff, "#name", COMPANY.name);
    await fill(staff, "#code", COMPANY.code);
    await fill(staff, "#email", COMPANY.email);
    await fill(staff, "#phone", COMPANY.phone);
    await fill(staff, "#country", "Somalia");
    await fill(staff, "#city", COMPANY.city);
    const text1 = await bodyText(staff);
    if (!/Business type|Business Type/i.test(text1)) note("the company step shows no Business type label");
    await shot(staff, "01-company-step");

    await wizardStep(staff, "Branding");
    await wizardStep(staff, "Plan");
    await waitForText(staff, "Plan", 20000);
    const planText = await bodyText(staff);
    if (/no active plans/i.test(planText)) note("there are no active plans on this platform: the company is created without one, which the step says");
    else {
      const chosen = await findByText(staff, "/ month", { tags: "button", exact: false }).catch(() => null);
      if (chosen) {
        await chosen.click();
        await sleep(400);
        note("a plan was chosen on the plan step");
      } else note("the plan step offered no plan card this script could click");
    }
    await shot(staff, "02-plan-step");

    await wizardStep(staff, "Administrator");
    await waitForText(staff, "No password is e-mailed", 20000);
    if (await has(staff, "Enter a strong password")) defect("the administrator step still asks for a password to type");
    await fill(staff, "#superAdminName", ADMIN.name);
    await fill(staff, "#superAdminEmail", ADMIN.email);
    await shot(staff, "03-administrator-step");

    await wizardStep(staff, "Review");
    const review = await bodyText(staff);
    if (!/An invitation to set their own password/.test(review)) defect("the review step does not say the administrator gets an invitation");
    await shot(staff, "04-review-step");
    await clickText(staff, "Create company");
    const toast = await waitToast(staff, 40000);
    if (toast.length) note(`shown: ${toast.join(" || ")}`);
    await sleep(4000);

    // ---------------------------------------------------------------- 2. the link
    console.log("STEP 2: the invitation link, taken from the screen");
    await shot(staff, "05-after-create");
    const link = await staff.evaluate(() => {
      const input = [...document.querySelectorAll("input[readonly]")].map((i) => i.value).find((v) => /\/auth\/invitation\//.test(v || ""));
      return input || null;
    });
    if (!link) {
      const body = await bodyText(staff);
      if (/invitation/i.test(body)) note(`no link on screen; the page says: ${body.split("\n").filter((l) => /invitation/i.test(l)).slice(0, 3).join(" | ")}`);
      defect("no invitation link was handed over and no e-mail can be read here, so the new administrator cannot get in");
      throw new Error("the walk cannot continue without the invitation");
    }
    note(`the link was handed over: ${link.replace(/[0-9a-f]{64}/, "<token>")}`);

    // ---------------------------------------------------------------- 3. their own password
    console.log("STEP 3: the administrator sets their own password");
    const invitedCtx = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
    const invited = await invitedCtx.newPage();
    await invited.setViewport({ width: 1440, height: 1000 });
    await invited.goto(link, { waitUntil: "domcontentloaded" });
    await waitForText(invited, "Set your password", 40000);
    const forWho = await bodyText(invited);
    if (!forWho.includes(ADMIN.email)) defect(`the page does not say which account it is for (expected ${ADMIN.email})`);
    await shot(invited, "06-set-your-password");
    await fill(invited, "#invitation-password", ADMIN.password);
    await fill(invited, "#invitation-confirm", ADMIN.password);
    await clickText(invited, "Set my password");
    await waitForText(invited, "Your password is set", 40000);
    await shot(invited, "07-password-set");

    // the same link again must be refused
    await invited.goto(link, { waitUntil: "domcontentloaded" });
    await sleep(3000);
    if (!(await has(invited, "no longer valid"))) defect("the invitation link still works after it was used");
    else note("the link is dead after one use, as it must be");

    // ---------------------------------------------------------------- 4. they sign in
    console.log("STEP 4: they sign in with the password nobody here knows");
    let admin;
    try {
      admin = await signInWith(browser, ADMIN.email, ADMIN.password);
    } catch (e) {
      defect(`the new administrator could not sign in with the password they set: ${e.message}`);
      throw e;
    }
    note("signed in as the new administrator");

    // ---------------------------------------------------------------- 5. the first run
    console.log("STEP 5: their dashboard leads with Start here");
    await go(admin, "/dashboard/admin", "Start here");
    const first = await bodyText(admin);
    if (!/Add your first building/.test(first)) defect("the Start here card does not name the first building");
    if (!/Add your first unit/.test(first)) defect("the Start here card does not name the first unit");
    await shot(admin, "08-start-here");

    console.log("STEP 6: they add their first building and its units");
    await clickText(admin, "Add a building");
    await waitForText(admin, "Building Name", 40000);
    await fill(admin, "#name", BUILDING.name);
    await fill(admin, "#code", BUILDING.code);
    await (await admin.$("#buildingKind")).click();
    await admin.waitForSelector("[role=option]");
    await clickText(admin, "Residential", { tags: "[role=option]" });
    await wizardStep(admin, "Location");
    await fill(admin, "#location", BUILDING.location);
    await fill(admin, "#city", COMPANY.city);
    await wizardStep(admin, "Details");
    await fill(admin, "#floors", String(BUILDING.floors));
    await fill(admin, "#totalUnits", String(BUILDING.units));
    await wizardStep(admin, "Auto");
    const autoOn = await admin.$eval("#autoGen", (e) => e.getAttribute("aria-checked") === "true").catch(() => false);
    if (!autoOn) await admin.click("#autoGen").catch(() => {});
    await sleep(600);
    const floorField = await admin.$("#floor-1-units");
    if (floorField) await fill(admin, floorField, String(BUILDING.units));
    await shot(admin, "09-building-units");
    await clickText(admin, "Save & Finish");
    const saved = await waitToast(admin, 40000);
    if (saved.length) note(`shown: ${saved.join(" || ")}`);
    await sleep(4000);
    await shot(admin, "10-building-saved");

    // ---------------------------------------------------------------- 6. the card is gone
    console.log("STEP 7: the Start here card is gone");
    await go(admin, "/dashboard/admin", "Total units");
    await sleep(4000);
    const after = await bodyText(admin);
    if (/Start here/.test(after)) {
      const units = (after.match(/Total units[^\n]*\n?([0-9,]+)/) || [])[1];
      defect(`the Start here card is still shown after a building with units was added (total units reads ${units || "unknown"})`);
    } else note("the Start here card is gone, because the company now has a building and units");
    await shot(admin, "11-dashboard-after");
  } finally {
    await browser.close();
  }

  console.log("");
  console.log(`notes: ${notes.length}`);
  console.log(`defects: ${defects.length}`);
  for (const d of defects) console.log(` - ${d}`);
  if (defects.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`the walk stopped: ${e && e.stack ? e.stack : e}`);
  process.exitCode = 1;
});
