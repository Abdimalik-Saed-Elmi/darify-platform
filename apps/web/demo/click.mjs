#!/usr/bin/env node
/**
 * demo:click, the screen capture runner (Brief 13 run decision 6).
 *
 * Drives a RUNNING demo (sukaan-api `npm run demo:start`, or any web + API pair seeded by demo:reset) in a
 * real browser the way a person would: signs in, opens pages, clicks, types, and saves screenshots.
 * It uses the puppeteer already in this project's dependencies. It changes nothing in the app.
 *
 *   npm run demo:click -- --manifest demo/manifest-guide.json [--only a,b] [--out <dir>] [--list]
 *
 * A manifest (JSON) lists SHOTS (one page each, shorthand) and/or SCENES (a sequence of steps that can
 * take several screenshots, for the money-flow walks). See demo/README.md for the step vocabulary.
 *
 * Environment (all optional):
 *   DEMO_WEB_URL     default http://localhost:3000
 *   DEMO_REFS        path to the demo's refs.json (written by demo:reset); {refs.association.id} etc. read it
 *   DEMO_PASSWORD    default 12345678 (the demo's invented password)
 *   DEMO_SHOTS_DIR   output folder (overrides the manifest's "out")
 *   DEMO_SESSIONS_DIR where signed-in sessions are cached (the API allows 10 sign-ins per 15 minutes)
 *
 * Rules kept on purpose: pages are awaited with domcontentloaded plus waitForFunction on what the page
 * shows, never networkidle. Every wait is bounded and fails fast with the shot's name and the step.
 * A shot whose wait fails is NOT saved; the runner reports it and exits 1 at the end.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");

// ----------------------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const manifestPath = path.resolve(repo, opt("manifest") || "demo/manifest-guide.json");
const only = (opt("only") || "").split(",").map((s) => s.trim()).filter(Boolean);
const LIST = argv.includes("--list");

if (!fs.existsSync(manifestPath)) { console.error(`demo:click: no manifest at ${manifestPath}`); process.exit(2); }
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

const WEB = (process.env.DEMO_WEB_URL || "http://localhost:3000").replace(/\/+$/, "");
const PASSWORD = process.env.DEMO_PASSWORD || "12345678";
const OUT = path.resolve(repo, opt("out") || process.env.DEMO_SHOTS_DIR || manifest.out || "demo/shots");
const SESSIONS = process.env.DEMO_SESSIONS_DIR || path.join(os.tmpdir(), "sukaan-demo-click-sessions");
const STEP_TIMEOUT = 45000;

const refs = process.env.DEMO_REFS && fs.existsSync(process.env.DEMO_REFS) ? JSON.parse(fs.readFileSync(process.env.DEMO_REFS, "utf8")) : null;

const pick = (obj, dotted) => dotted.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
/** {refs.association.id} and {env.NAME} inside any string of a step. */
function fill(value) {
  if (typeof value !== "string") return value;
  return value.replace(/\{(refs|env)\.([^}]+)\}/g, (_, kind, key) => {
    const v = kind === "refs" ? (refs ? pick(refs, key) : undefined) : process.env[key];
    if (v === undefined || v === null || v === "") throw new Error(`the manifest uses {${kind}.${key}} but it is not available (${kind === "refs" ? "set DEMO_REFS to the demo's .demo/refs.json" : "set the environment variable"})`);
    return String(v);
  });
}

// ----------------------------------------------------------------------------- manifest to scenes
const logins = manifest.logins || {};
const scenes = [];
for (const s of manifest.shots || []) {
  const steps = [{ goto: s.route }];
  if (s.waitText) steps.push({ waitText: s.waitText });
  for (const st of s.setup || []) steps.push(st);
  steps.push({ shot: s.name, ...(s.fullPage ? { fullPage: true } : {}) });
  scenes.push({ name: s.name, login: s.login, steps });
}
for (const sc of manifest.scenes || []) scenes.push(sc);

const selected = scenes.filter((s) => !only.length || only.includes(s.name));
if (LIST) {
  for (const s of scenes) console.log(`${s.name.padEnd(28)} ${s.login || "(no login)"}  ${s.steps.filter((x) => x.shot).map((x) => x.shot).join(", ")}`);
  process.exit(0);
}
if (!selected.length) { console.error("demo:click: nothing selected (check --only)"); process.exit(2); }

// ----------------------------------------------------------------------------- browser helpers
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The page has stopped loading: no skeletons, no spinners, and nothing changed for a moment. */
async function settle(page, label) {
  await page.waitForFunction(
    () => !document.querySelector('[class*="animate-pulse"], [aria-busy="true"], [data-loading="true"]') && !/\bLoading\b[^\n]{0,28}(\u2026|\.\.\.)/.test(document.body.innerText),
    { timeout: STEP_TIMEOUT },
  ).catch(() => { throw new Error(`${label}: the page was still loading after ${STEP_TIMEOUT / 1000}s`); });
  await sleep(450);
}

async function waitText(page, text, timeout = STEP_TIMEOUT) {
  await page.waitForFunction((t) => document.body && document.body.innerText.includes(t), { timeout }, text)
    .catch(() => { throw new Error(`the text "${text}" did not appear on ${page.url()}`); });
}

/**
 * Find a visible element by a target and tag it, so a REAL mouse click can be made on it.
 *   "text=Run Levies"   a button, link, tab, menu item or row whose own text contains it (buttons first)
 *   "css=#email"        a CSS selector
 *   {"text": "...", "nth": 1}  the nth match (default 0)
 */
async function locate(page, target) {
  const spec = (typeof target === "object" && target.row) ? target : typeof target === "string" ? (target.startsWith("css=") ? { css: target.slice(4) } : { text: target.replace(/^text=/, "") }) : target;
  const found = await page.evaluate((s) => {
    const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    let list = [];
    if (s.row) {
      const want = s.row.toLowerCase();
      const tr = [...document.querySelectorAll("tr")].filter(visible).find((r) => (r.innerText || "").toLowerCase().includes(want));
      if (tr) list = [...tr.querySelectorAll("button, a")].filter(visible);
    } else if (s.css) list = [...document.querySelectorAll(s.css)].filter(visible);
    else {
      const want = s.text.toLowerCase().trim();
      const tiers = ['button, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="combobox"]', "a", "label, td, th, li, h1, h2, h3, span, p, div"];
      for (const sel of tiers) {
        const hits = [...document.querySelectorAll(sel)].filter(visible).filter((e) => {
          const own = (e.innerText || e.textContent || "").replace(/\s+/g, " ").toLowerCase().trim();
          const label = (e.getAttribute("aria-label") || e.getAttribute("title") || "").toLowerCase();
          return s.exact ? own === want || label === want : own.includes(want) || label.includes(want);
        });
        // inside a tier prefer the innermost (smallest) elements
        const inner = hits.filter((e) => !hits.some((o) => o !== e && e.contains(o)));
        if (inner.length) { list = inner; break; }
      }
      if (s.within) {
        const root = document.querySelector(s.within);
        if (root) list = list.filter((e) => root.contains(e));
      }
    }
    const el = list[s.nth || 0];
    if (!el) return { n: list.length };
    document.querySelectorAll("[data-click-target]").forEach((e) => e.removeAttribute("data-click-target"));
    el.setAttribute("data-click-target", "1");
    el.scrollIntoView({ block: "center", inline: "center" });
    return { n: list.length, tagged: true };
  }, spec);
  if (!found.tagged) throw new Error(`nothing visible matches ${JSON.stringify(target)} on ${page.url()}`);
  return page.$('[data-click-target="1"]');
}

async function click(page, target) {
  const el = await locate(page, target);
  await el.click({ delay: 20 });
}

async function type(page, step) {
  const sel = step.css ? { css: step.css } : step.placeholder ? { css: `[placeholder="${step.placeholder}"]` } : step.label ? { css: `[aria-label="${step.label}"]` } : null;
  let el;
  if (sel) el = await locate(page, sel);
  else if (step.nearLabel) {
    // an input that follows a label with this text
    const handle = await page.evaluateHandle((t) => {
      const lab = [...document.querySelectorAll("label")].find((l) => l.innerText.toLowerCase().includes(t.toLowerCase()));
      if (!lab) return null;
      if (lab.htmlFor) return document.getElementById(lab.htmlFor);
      return lab.parentElement.querySelector("input, textarea");
    }, step.nearLabel);
    el = handle.asElement();
    if (!el) throw new Error(`no input labelled "${step.nearLabel}"`);
    await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  } else throw new Error("a type step needs css, placeholder, label or nearLabel");
  await el.click({ clickCount: 3 });
  await page.keyboard.press("Backspace");
  await el.type(String(fill(step.text)), { delay: 12 });
}

// ----------------------------------------------------------------------------- sessions
async function newPage(browser) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5, ...(manifest.viewport || {}) });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }]);
  await page.emulateTimezone("Africa/Mogadishu");
  await page.setExtraHTTPHeaders({ "Accept-Language": "en-US,en;q=0.9" });
  page.setDefaultTimeout(STEP_TIMEOUT);
  page.on("dialog", (d) => d.accept().catch(() => {})); // a native confirm is a person pressing OK
  // The framework's development badge and error toast are not part of the product.
  await page.evaluateOnNewDocument(() => {
    const css = document.createElement("style");
    css.textContent = "nextjs-portal, [data-nextjs-toast], [data-nextjs-dev-tools-button], #__next-build-watcher { display: none !important; }";
    document.addEventListener("DOMContentLoaded", () => document.head.appendChild(css));
  });
  return { context, page };
}

async function signIn(context, page, loginKey) {
  const email = logins[loginKey];
  if (!email) throw new Error(`the manifest has no login called "${loginKey}"`);
  const file = path.join(SESSIONS, `${loginKey}-${new URL(WEB).port || "80"}.json`);
  if (fs.existsSync(file)) {
    try {
      const cookies = JSON.parse(fs.readFileSync(file, "utf8"));
      const auth = cookies.find((c) => c.name === "auth_token");
      if (auth && auth.expires && auth.expires * 1000 - Date.now() > 20 * 60 * 1000) {
        await context.setCookie(...cookies);
        await page.goto(`${WEB}/dashboard`, { waitUntil: "domcontentloaded", timeout: 120000 });
        await page.waitForFunction(() => location.pathname.startsWith("/dashboard") || location.pathname.startsWith("/auth"), { timeout: 60000 });
        if (new URL(page.url()).pathname.startsWith("/dashboard")) return;
      }
    } catch { /* fall through to a fresh sign-in */ }
  }
  await page.goto(`${WEB}/auth/sign-in`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForSelector("#email", { timeout: 90000 });
  await page.type("#email", email, { delay: 5 });
  await page.type("#password", PASSWORD, { delay: 5 });
  await Promise.all([
    page.waitForFunction(() => location.pathname.startsWith("/dashboard"), { timeout: 120000 }),
    page.click('button[type="submit"]'),
  ]);
  fs.mkdirSync(SESSIONS, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(await context.cookies()), "utf8");
}

// ----------------------------------------------------------------------------- running a scene
async function runStep(state, step) {
  const page = state.page;
  if (step.goto !== undefined) {
    await page.goto(WEB + fill(step.goto), { waitUntil: "domcontentloaded", timeout: 120000 });
    await settle(page, `goto ${step.goto}`);
  } else if (step.waitText !== undefined) {
    await waitText(page, fill(step.waitText), step.timeout);
    await settle(page, `waitText ${step.waitText}`);
  } else if (step.waitGone !== undefined) {
    const t = fill(step.waitGone);
    await page.waitForFunction((x) => !document.body.innerText.includes(x), { timeout: STEP_TIMEOUT }, t)
      .catch(() => { throw new Error(`the text "${t}" never went away`); });
  } else if (step.click !== undefined) {
    await click(page, typeof step.click === "string" ? fill(step.click) : { ...step.click, text: fill(step.click.text) });
    await sleep(step.pause ?? 400);
    await settle(page, `click ${JSON.stringify(step.click)}`);
  } else if (step.type !== undefined) {
    await type(page, step.type);
  } else if (step.press !== undefined) {
    await page.keyboard.press(step.press);
  } else if (step.sleep !== undefined) {
    await sleep(Math.min(Number(step.sleep), 5000));
  } else if (step.scrollTo !== undefined) {
    const el = await locate(page, fill(step.scrollTo));
    await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await sleep(250);
  } else if (step.waitDialog !== undefined) {
    // The owner's user-guide brief, 15 November 2026: "most of the forms that matter end in one".
    // A Radix dialog is a portal on document.body, outside the page's own tree, so waiting for text
    // on the page can pass before it is there. This waits for the dialog box itself.
    await page.waitForFunction(
      () => {
        const open = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
          .filter((e) => e.getBoundingClientRect().height > 40);
        return open.length > 0;
      },
      { timeout: STEP_TIMEOUT },
    ).catch(() => { throw new Error("no dialog opened"); });
    if (typeof step.waitDialog === "string" && step.waitDialog) {
      await page.waitForFunction(
        (t) => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some((e) => e.innerText.includes(t)),
        { timeout: STEP_TIMEOUT },
        step.waitDialog,
      ).catch(() => { throw new Error(`a dialog opened, but none of them says "${step.waitDialog}"`); });
    }
    await sleep(650); // its open animation; a shot taken during it is half transparent
  } else if (step.scrollTop) {
    await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll("main, [data-radix-scroll-area-viewport]").forEach((e) => (e.scrollTop = 0)); });
  } else if (step.hide !== undefined) {
    await page.addStyleTag({ content: `${step.hide} { visibility: hidden !important; }` });
  } else if (step.login !== undefined) {
    await state.switchLogin(step.login);
  } else if (step.shot !== undefined) {
    fs.mkdirSync(OUT, { recursive: true });
    const name = fill(step.shot);
    const file = path.join(OUT, `${name}.png`);
    await settle(page, `shot ${name}`);
    if (step.dialog) {
      // WHY A DIALOG IS ITS OWN CASE. It is `position: fixed` over an overlay that dims the page.
      // A fullPage shot stretches the capture to the whole document while the dialog stays at the
      // top of the viewport, so the picture is a sheet of grey with a box floating in the corner -
      // which is what "the capture tool cannot photograph a dialog" meant.
      //   dialog: true    the screen as the person sees it: the dialog over the dimmed page
      //   dialog: "only"  the dialog box alone, cropped to itself, for a guide page that needs the
      //                   fields big enough to read
      const handle = await page.evaluateHandle(() => {
        const open = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
          .filter((e) => e.getBoundingClientRect().height > 40);
        return open[open.length - 1] || null;
      });
      const el = handle.asElement();
      if (!el) throw new Error(`shot ${name}: "dialog" was asked for, but no dialog is open`);
      if (step.dialog === "only") await el.screenshot({ path: file, type: "png" });
      else await page.screenshot({ path: file, type: "png", fullPage: false, captureBeyondViewport: false });
    } else {
      await page.screenshot({ path: file, type: "png", fullPage: !!step.fullPage });
    }
    state.saved.push(name);
    console.log(`  saved ${path.relative(repo, file)}`);
  } else {
    throw new Error(`unknown step ${JSON.stringify(step)}`);
  }
}

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,900"] });
const failures = [];
const savedAll = [];
try {
  console.log(`demo:click: ${selected.length} scene(s) from ${path.relative(repo, manifestPath)} against ${WEB}; shots go to ${OUT}`);
  for (const scene of selected) {
    console.log(`\n[${scene.name}] as ${scene.login || "nobody"}`);
    const state = { saved: [], context: null, page: null, switchLogin: null };
    ({ context: state.context, page: state.page } = await newPage(browser));
    state.switchLogin = async (key) => {
      await state.context.close();
      ({ context: state.context, page: state.page } = await newPage(browser));
      await signIn(state.context, state.page, key);
    };
    let stepNo = 0;
    try {
      if (scene.login) await signIn(state.context, state.page, scene.login);
      for (const step of scene.steps) {
        stepNo += 1;
        await runStep(state, step);
      }
    } catch (e) {
      failures.push(`${scene.name} (step ${stepNo} ${JSON.stringify(scene.steps[stepNo - 1] || "sign-in").slice(0, 120)}): ${e.message}`);
      console.error(`  FAILED at step ${stepNo}: ${e.message}`);
      // keep what the screen looked like when it failed, for the person who tunes the manifest
      try { fs.mkdirSync(path.join(OUT, "_failed"), { recursive: true }); await state.page.screenshot({ path: path.join(OUT, "_failed", `${scene.name}.png`) }); } catch { /* ignore */ }
    } finally {
      savedAll.push(...state.saved);
      await state.context.close().catch(() => {});
    }
  }
} finally {
  await browser.close();
}

console.log(`\ndemo:click: ${savedAll.length} screenshot(s) saved, ${failures.length} scene(s) failed.`);
if (failures.length) {
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
