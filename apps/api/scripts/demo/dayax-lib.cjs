/**
 * Helpers for the Dayax Apartments click-through (scripts/demo/dayax-click.cjs): a browser driven as the
 * signed-in user, and nothing else. No database access; the only API calls are the declared workarounds,
 * made as the signed-in admin over HTTP, each logged as a workaround.
 *
 * Puppeteer is taken from the web project (DEMO_WEB_DIR, default the demo's web worktree).
 */
const fs = require("fs");
const path = require("path");

const WEB = process.env.DEMO_WEB_URL || `http://localhost:${process.env.DEMO_WEB_PORT || 3215}`;
const API = process.env.DEMO_API_URL || `http://127.0.0.1:${process.env.DEMO_API_PORT || 4215}/api/v1`;
const SHOTS = process.env.DAYAX_SHOTS || "C:/dev/sukaan property/docs/demo/dayax";
const STATE_FILE = process.env.DAYAX_STATE || path.join(__dirname, "..", "..", ".demo", "dayax-state.json");
const PASSWORD = "12345678";

function loadPuppeteer() {
  const candidates = [process.env.DEMO_WEB_DIR, "C:/dev/sukaan-wt/b13-land-web", "C:/dev/sukaan-wt/b12-web"].filter(Boolean);
  for (const c of candidates) {
    try {
      return require(path.join(c, "node_modules", "puppeteer"));
    } catch {}
  }
  throw new Error("puppeteer not found: set DEMO_WEB_DIR to the web project (it has puppeteer in node_modules)");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  data: {},
  load() {
    try {
      this.data = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    } catch {
      this.data = {};
    }
    return this.data;
  },
  save() {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(this.data, null, 2));
  },
};

async function launch() {
  const puppeteer = loadPuppeteer();
  return puppeteer.launch({ headless: true, args: ["--no-sandbox", "--window-size=1440,1000"] });
}

/** A signed-in page in its own browser context (so two users can be signed in at once). */
async function signIn(browser, email) {
  const ctx = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  page.setDefaultTimeout(30000);
  // A form left with unsaved changes asks "Leave site?": a person says yes and moves on.
  page.on("dialog", (d) => d.accept().catch(() => {}));
  // The API allows ten sign-ins in fifteen minutes, so a session is kept between runs, as a browser keeps one.
  const jar = path.join(path.dirname(STATE_FILE), `dayax-session-${email.replace(/[^a-z0-9]+/gi, "-")}.json`);
  const keep = async () => {
    try {
      fs.writeFileSync(jar, JSON.stringify(await page.cookies(WEB)));
    } catch {}
  };
  try {
    const saved = JSON.parse(fs.readFileSync(jar, "utf8"));
    if (saved.length) {
      await page.setCookie(...saved);
      await page.goto(`${WEB}/dashboard`, { waitUntil: "domcontentloaded" });
      await sleep(3000);
      if (await page.evaluate(() => location.pathname.startsWith("/dashboard"))) return page;
    }
  } catch {}
  let last = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await page.goto(`${WEB}/auth/sign-in`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("input[type=email], input[name=email]", { timeout: 60000 });
      await sleep(1500); // let the form hydrate: a field typed into too early loses its text
      await fill(page, "input[type=email], input[name=email]", email);
      await fill(page, "input[type=password]", PASSWORD);
      await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 40000 }).catch(() => {}), page.click("button[type=submit]")]);
      await page.waitForFunction(() => location.pathname.startsWith("/dashboard"), { timeout: 40000 });
      await sleep(1500);
      await keep();
      return page;
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`could not sign in as ${email}: ${last && last.message}`);
}

async function go(page, route, waitText) {
  await page.goto(`${WEB}${route}`, { waitUntil: "domcontentloaded" });
  if (waitText) await waitForText(page, waitText, 60000);
  else await sleep(2500);
}

async function waitForText(page, text, timeout = 30000) {
  await page.waitForFunction((t) => document.body && document.body.innerText.includes(t), { timeout }, text);
}

const bodyText = (page) => page.evaluate(() => document.body.innerText);

/** The visible element whose own text matches; the last (innermost, topmost dialog) match wins when `last`. */
async function findByText(page, text, { tags = "button, a, [role=button], [role=tab], [role=menuitem], [role=option]", exact = true, within = null, nth = 0 } = {}) {
  const handle = await page.evaluateHandle(
    (text, tags, exact, within, nth) => {
      const root = within ? document.querySelector(within) : document;
      if (!root) return null;
      const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
      const all = [...root.querySelectorAll(tags)].filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const t = norm(el.innerText || el.textContent);
        return exact ? t === text : t.includes(text);
      });
      return all[nth] || null;
    },
    text,
    tags,
    exact,
    within,
    nth,
  );
  const el = handle.asElement();
  return el || null;
}

async function clickText(page, text, opts = {}) {
  const deadline = Date.now() + (opts.timeout ?? 15000);
  for (;;) {
    const el = await findByText(page, text, opts);
    if (el) {
      await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await sleep(150);
      const disabled = await el.evaluate((e) => e.disabled === true || e.getAttribute("aria-disabled") === "true");
      if (disabled && !opts.evenIfDisabled) {
        if (Date.now() > deadline) throw new Error(`"${text}" is disabled`);
      } else {
        await el.click();
        return true;
      }
    }
    if (Date.now() > deadline) throw new Error(`no visible "${text}" to click`);
    await sleep(300);
  }
}

async function has(page, text) {
  return (await bodyText(page)).includes(text);
}

/** Types into a field, replacing what is there. */
async function fill(page, selector, value) {
  const el = typeof selector === "string" ? await page.waitForSelector(selector, { visible: true, timeout: 15000 }) : selector;
  await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await el.click({ clickCount: 3 });
  await page.keyboard.press("Backspace");
  if (value !== "") await el.type(String(value), { delay: 5 });
}

/** The input that follows a label with this text (the form's own Field / Label pairs). */
async function fieldByLabel(page, label, { within = null, nth = 0, control = "input, textarea" } = {}) {
  const handle = await page.evaluateHandle(
    (label, within, nth, control) => {
      const root = within ? document.querySelector(within) : document;
      const norm = (s) => (s || "").replace(/\s+/g, " ").replace(/\*/g, "").trim();
      const labels = [...root.querySelectorAll("label")].filter((l) => norm(l.innerText) === label && l.getBoundingClientRect().width > 0);
      const l = labels[nth];
      if (!l) return null;
      const id = l.getAttribute("for");
      if (id) {
        const byId = document.getElementById(id);
        if (byId) return byId;
      }
      let scope = l.parentElement;
      for (let i = 0; i < 3 && scope; i++) {
        const c = scope.querySelector(control);
        if (c) return c;
        scope = scope.parentElement;
      }
      return null;
    },
    label,
    within,
    nth,
    control,
  );
  return handle.asElement();
}

async function fillLabel(page, label, value, opts) {
  const el = await fieldByLabel(page, label, opts);
  if (!el) throw new Error(`no field labelled "${label}"`);
  await fill(page, el, value);
}

/** A Radix Select: click the trigger, then the option by its text. */
async function chooseSelect(page, trigger, optionText) {
  const el = typeof trigger === "string" ? await page.waitForSelector(trigger, { visible: true }) : trigger;
  await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await el.click();
  await page.waitForSelector("[role=option]", { visible: true, timeout: 10000 });
  await clickText(page, optionText, { tags: "[role=option]" });
  await sleep(250);
}

/** The picker's search box, after the click on its trigger; a click that landed under a sticky bar is repeated on the element itself. */
async function openedPicker(page, el) {
  try {
    await page.waitForSelector("[cmdk-input]", { timeout: 4000 });
  } catch {
    await el.evaluate((e) => e.click());
    await page.waitForSelector("[cmdk-input]", { timeout: 10000 });
  }
  await sleep(300);
}

/** A SearchableSelect (popover + cmdk): click the trigger, type, click the first option containing the text. */
async function chooseSearchable(page, trigger, search, optionText) {
  const el = typeof trigger === "string" ? await page.waitForSelector(trigger, { visible: true }) : trigger;
  await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await el.click();
  await openedPicker(page, el);
  if (search) await page.type("[cmdk-input]", search, { delay: 10 });
  await sleep(500);
  const want = optionText ?? search;
  let options = [];
  let idx = -1;
  // A picker that is still loading offers nothing yet: give it a few seconds before saying it has no such option.
  for (let i = 0; i < 16 && idx < 0; i++) {
    options = await page.evaluate(() => [...document.querySelectorAll("[cmdk-item]")].map((o) => o.innerText.replace(/\s+/g, " ").trim()));
    idx = options.findIndex((o) => o === want);
    if (idx < 0) idx = options.findIndex((o) => o.includes(want));
    if (idx < 0) await sleep(500);
  }
  if (idx < 0) {
    await page.keyboard.press("Escape");
    const err = new Error(`the picker offers no "${want}"`);
    err.options = options;
    throw err;
  }
  const items = await page.$$("[cmdk-item]");
  await items[idx].click();
  await sleep(300);
  return options;
}

/** What a SearchableSelect offers, without choosing. */
async function searchableOptions(page, trigger) {
  const el = typeof trigger === "string" ? await page.waitForSelector(trigger, { visible: true }) : trigger;
  await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await el.click();
  await openedPicker(page, el);
  await sleep(600);
  const options = await page.evaluate(() => [...document.querySelectorAll("[cmdk-item]")].map((o) => o.innerText.replace(/\s+/g, " ").trim()));
  await page.keyboard.press("Escape");
  await sleep(200);
  return options;
}

/** The DateInput (a button that opens a calendar with month and year dropdowns): pick YYYY-MM-DD by clicking. */
async function pickDate(page, trigger, ymd) {
  const el = typeof trigger === "string" ? await page.waitForSelector(trigger, { visible: true }) : trigger;
  if (!el) throw new Error("no date field");
  await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await sleep(150);
  await el.click();
  await page.waitForSelector("[data-radix-popper-content-wrapper] select", { timeout: 10000 });
  const [y, m, d] = ymd.split("-").map(Number);
  const selects = await page.$$("[data-radix-popper-content-wrapper] select");
  // react-day-picker's dropdowns: month (values 0..11) and year.
  for (const s of selects) {
    const values = await s.evaluate((e) => [...e.options].map((o) => o.value));
    const isYear = values.some((v) => Number(v) > 1900);
    await s.select(String(isYear ? y : m - 1));
    await sleep(150);
  }
  const clicked = await page.evaluate((d) => {
    const wrap = document.querySelector("[data-radix-popper-content-wrapper]");
    const cells = [...wrap.querySelectorAll("td")].filter((td) => !td.hasAttribute("data-outside") && !/outside/.test(td.className));
    for (const td of cells) {
      const b = td.querySelector("button");
      if (b && b.innerText.trim() === String(d) && !b.disabled) {
        b.click();
        return true;
      }
    }
    return false;
  }, d);
  if (!clicked) {
    await page.keyboard.press("Escape");
    throw new Error(`the calendar would not take ${ymd}`);
  }
  await sleep(300);
}

/** The date button that follows a label. */
const dateByLabel = (page, label, opts = {}) => fieldByLabel(page, label, { ...opts, control: "button[aria-haspopup=dialog]" });

/** Toasts on screen now (sonner and the shadcn toaster). */
async function toasts(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("#_rht_toaster [role=status], [data-rht-toaster] [role=status], [data-sonner-toast]")]
      .map((t) => t.innerText.replace(/\s+/g, " ").trim())
      .filter(Boolean),
  );
}

async function waitToast(page, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const t = await toasts(page);
    if (t.length) return t;
    await sleep(250);
  }
  return [];
}

async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }).catch(async () => {
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  });
}

/** Everything a person could act on, for finding out what a screen offers. */
async function controls(page) {
  return page.evaluate(() => {
    const vis = (e) => e.getBoundingClientRect().width > 0;
    const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
    return {
      url: location.pathname + location.search,
      headings: [...document.querySelectorAll("h1,h2,h3")].filter(vis).map((h) => norm(h.innerText)).slice(0, 40),
      labels: [...document.querySelectorAll("label")].filter(vis).map((l) => norm(l.innerText)).slice(0, 80),
      inputs: [...document.querySelectorAll("input,textarea,select")].filter(vis).map((i) => `${i.tagName.toLowerCase()}#${i.id || ""}[${i.type || ""}] name=${i.name || ""} ph=${i.placeholder || ""} aria=${i.getAttribute("aria-label") || ""}`).slice(0, 80),
      buttons: [...document.querySelectorAll("button,a[href],[role=combobox],[role=switch],[role=checkbox],[role=tab]")].filter(vis).map((b) => `${b.tagName.toLowerCase()}${b.getAttribute("role") ? "(" + b.getAttribute("role") + ")" : ""}#${b.id || ""}: ${norm(b.innerText) || b.getAttribute("aria-label") || ""}${b.disabled ? " [disabled]" : ""}`).filter((s) => !/: $/.test(s)).slice(0, 200),
    };
  });
}

// ---------------------------------------------------------------- the API, for declared workarounds only
const tokens = {};
async function apiToken(email) {
  if (tokens[email]) return tokens[email];
  const r = await fetch(`${API}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) });
  const j = await r.json();
  const token = j?.data?.token ?? j?.token;
  if (!token) throw new Error(`login as ${email} failed: ${JSON.stringify(j).slice(0, 200)}`);
  tokens[email] = token;
  return token;
}
async function api(email, method, route, body) {
  const token = await apiToken(email);
  const r = await fetch(`${API}${route}`, { method, headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let j;
  try {
    j = text ? JSON.parse(text) : {};
  } catch {
    j = { raw: text.slice(0, 500) };
  }
  return { status: r.status, ok: r.status >= 200 && r.status < 300 && j?.success !== false, body: j, data: j?.data ?? j, error: typeof j?.error === "string" ? j.error : j?.error ? JSON.stringify(j.error) : j?.message };
}

module.exports = { WEB, API, SHOTS, PASSWORD, sleep, state, launch, signIn, go, waitForText, bodyText, findByText, clickText, has, fill, fieldByLabel, fillLabel, chooseSelect, chooseSearchable, searchableOptions, pickDate, dateByLabel, toasts, waitToast, shot, controls, api };
