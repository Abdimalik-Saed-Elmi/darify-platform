#!/usr/bin/env node
/**
 * Density sweep (interface run, phase 2): walks every dashboard page at 1366 x 900 on the new type
 * scale and REPORTS what the tokens broke. It reports, it does not judge: exit 0 whenever it ran.
 *
 * The walk is dom-snapshot.mjs's own (imported from it: route enumeration from app/dashboard/**,
 * dynamic segments filled from seeded ids through the API, cached sign-in per role in
 * harness/.sessions, the page-ready wait, crash classification). Only the measuring is new.
 *
 * Measured in the page, per page (every number is read from the browser, none inferred):
 *   page-overflow   documentElement / body scrollWidth against clientWidth, the excess in px, and the
 *                   elements whose right edge is past the viewport (outermost five)
 *   truncated-text  an element with text whose scrollWidth exceeds its clientWidth by more than 1px
 *                   and that has a clipping style (overflow hidden, text-overflow ellipsis, white-space
 *                   nowrap), or a -webkit-line-clamp element whose scrollHeight exceeds its clientHeight
 *   escapes-parent  an element whose right edge is more than 1px past its parent's content box
 *   table           a <table> wider than its scroll container, with the column count and the headers
 *                   that are clipped
 *   control         a button, button-styled link or form control that is clipped (as truncated-text),
 *                   whose text wraps onto a second line, or that overlaps a sibling control
 * One element is reported once, under the most specific rule (control, table header, truncated-text,
 * escapes-parent, in that order). A page that lands on Next's error screen is a crash, never a finding.
 *
 * Usage (web built and served, API up; same variables and defaults as dom-snapshot.mjs):
 *   HARNESS_WEB_URL=http://localhost:3215 HARNESS_API_URL=http://localhost:4215 \
 *     node harness/density-sweep.mjs [--roles admin,manager,owner,plotOwner,tenant,platform]
 *                                    [--only <text>[,<text>]]   substring of the route pattern
 *                                    [--out harness/.sweep] [--fresh] [--fresh-login]
 * Chunks merge: each run replaces only the pages it walked in <out>/findings.json and rewrites
 * report.md from the merged set (--fresh starts the file empty).
 * Output: <out>/findings.json, <out>/report.md, <out>/shots/<role>/<route>.png (pages with findings only).
 * Exit 0 completed (whatever it found); 2 could not run (a server does not answer, no role could sign in).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import puppeteer from "puppeteer";
import {
  ROLES, WEB_URL, API_URL, PORTALS_WITHOUT_LOGIN, enumerateRoutes, slugFor, resolveInstances, makeApiCtx, apiLogin,
  newRolePage, restoreSession, saveSession, signIn, sessionToken, waitReady, classify,
} from "./dom-snapshot.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const VIEWPORT = { width: 1366, height: 900, deviceScaleFactor: 1 };
const MAX_FINDINGS_PER_PAGE = 1500;
const AREA_OF = { admin: "admin", manager: "manager", owner: "owner", plotOwner: "owner", tenant: "tenant", platform: "platform" };
const AREAS = ["admin", "manager", "owner", "tenant", "platform"];

// ----------------------------------------------------------------------------- arguments

function parseArgs(argv) {
  const out = { roles: null, only: null, out: path.join(repo, "harness", ".sweep"), fresh: false, freshLogin: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--roles") out.roles = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--only") out.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--out") out.out = path.resolve(repo, argv[++i]);
    else if (a === "--fresh") out.fresh = true;
    else if (a === "--fresh-login") out.freshLogin = true;
    else if (a === "--help" || a === "-h") {
      console.log("usage: node harness/density-sweep.mjs [--roles a,b] [--only text] [--out dir] [--fresh] [--fresh-login]");
      process.exit(0);
    } else {
      console.error(`unknown argument ${a}`);
      process.exit(2);
    }
  }
  const unknown = (out.roles || []).filter((r) => !ROLES[r]);
  if (unknown.length) {
    console.error(`unknown role(s) ${unknown.join(", ")}; known: ${Object.keys(ROLES).join(", ")}`);
    process.exit(2);
  }
  return out;
}

// ----------------------------------------------------------------------------- the measurement (runs in the page)

/** Self-contained: serialised by page.evaluate. Returns plain data. */
function measureInPage(maxFindings) {
  const de = document.documentElement;
  const body = document.body;
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "LINK", "META", "HEAD", "NEXTJS-PORTAL", "BR", "COL", "COLGROUP"]);
  const csCache = new Map();
  const cs = (el) => {
    let v = csCache.get(el);
    if (!v) { v = getComputedStyle(el); csCache.set(el, v); }
    return v;
  };
  const isVisible = (el) => {
    if (el.checkVisibility && !el.checkVisibility({ checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1; // also drops sr-only (1px) boxes
  };
  const normText = (s) => (s || "").replace(/\s+/g, " ").trim();
  const classesOf = (el) => normText(el.getAttribute("class") || "");
  const ownText = (el) => {
    let t = "";
    for (const n of el.childNodes) if (n.nodeType === 3) t += n.textContent;
    return normText(t);
  };
  const pathOf = (el) => {
    const parts = [];
    let e = el;
    for (let i = 0; e && e.nodeType === 1 && e !== body && i < 6; i++) {
      let s = e.tagName.toLowerCase();
      if (e.id && !/^[:«]|radix|_r_|^r\d/.test(e.id)) { parts.unshift(`${s}#${e.id}`); break; }
      const cls = classesOf(e).split(" ").filter((c) => c && !/[[\]:/()]/.test(c)).slice(0, 2);
      if (cls.length) s += "." + cls.join(".");
      const p = e.parentElement;
      if (p) {
        const same = Array.from(p.children).filter((c) => c.tagName === e.tagName);
        if (same.length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`;
      }
      parts.unshift(s);
      e = e.parentElement;
    }
    return parts.join(" > ");
  };
  const round = (n) => Math.round(n * 10) / 10;
  const describeEl = (el) => ({ tag: el.tagName.toLowerCase(), classes: classesOf(el).slice(0, 200), text: normText(el.textContent).slice(0, 60), selector: pathOf(el) });
  const scrollsX = (el) => { const o = cs(el).overflowX; return o === "auto" || o === "scroll"; };
  const clipsX = (el) => { const o = cs(el).overflowX; return o === "hidden" || o === "clip"; };
  const hasScrollAncestor = (el) => { for (let p = el.parentElement; p && p !== de; p = p.parentElement) if (scrollsX(p)) return true; return false; };
  const hasClipOrScrollAncestor = (el) => { for (let p = el.parentElement; p && p !== de; p = p.parentElement) if (scrollsX(p) || clipsX(p)) return true; return false; };

  const all = Array.from(body.querySelectorAll("*")).filter((el) => !SKIP_TAGS.has(el.tagName) && !(el.closest("svg") && el.tagName.toLowerCase() !== "svg"));
  const claimed = new Set();
  const findings = [];
  const push = (f) => { if (findings.length < maxFindings) findings.push(f); else findings.overflow = (findings.overflow || 0) + 1; };

  // ---- page overflow
  const pageOverflow = {
    innerWidth: window.innerWidth,
    documentElement: { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, excess: de.scrollWidth - de.clientWidth },
    body: { scrollWidth: body.scrollWidth, clientWidth: body.clientWidth, excess: body.scrollWidth - body.clientWidth },
    culprits: [],
  };

  // ---- rule 4: tables (before the other rules so their headers are claimed)
  const scrollContainerOf = (el) => {
    for (let p = el.parentElement; p && p !== body && p !== de; p = p.parentElement) { const o = cs(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return p; }
    return de;
  };
  const clipOf = (el, cstyle) => {
    // Whether the element's own text is clipped, and by how much. Used for rule 2, header cells and controls.
    const ox = cstyle.overflowX;
    const hiddenX = ox === "hidden" || ox === "clip";
    const scrollable = ox === "auto" || ox === "scroll";
    const ellipsis = cstyle.textOverflow === "ellipsis";
    const nowrap = cstyle.whiteSpace === "nowrap";
    const clamp = cstyle.getPropertyValue("-webkit-line-clamp");
    const clamped = clamp && clamp !== "none";
    if (clamped && el.scrollHeight - el.clientHeight > 1) return { kind: "line-clamp", axis: "y", px: el.scrollHeight - el.clientHeight, clientSize: el.clientHeight, scrollSize: el.scrollHeight, cutOff: true };
    if (el.clientWidth > 0 && !scrollable && el.scrollWidth - el.clientWidth > 1 && (hiddenX || ellipsis || nowrap)) {
      const kind = hiddenX && ellipsis ? "ellipsis" : hiddenX ? "overflow-hidden" : "nowrap-visible";
      return { kind, axis: "x", px: el.scrollWidth - el.clientWidth, clientSize: el.clientWidth, scrollSize: el.scrollWidth, cutOff: hiddenX };
    }
    return null;
  };

  for (const table of body.querySelectorAll("table")) {
    if (!isVisible(table)) continue;
    const container = scrollContainerOf(table);
    const containerClient = container === de ? de.clientWidth : container.clientWidth;
    const tableRect = table.getBoundingClientRect();
    const tableWidth = Math.max(table.scrollWidth, Math.ceil(tableRect.width));
    const excess = tableWidth - containerClient;
    if (excess <= 1) continue;
    const headRow = table.querySelector("thead tr") || table.querySelector("tr");
    const cells = headRow ? Array.from(headRow.children).filter((c) => c.tagName === "TH" || c.tagName === "TD") : [];
    const columns = cells.reduce((n, c) => n + (c.colSpan || 1), 0);
    const containerRight = container === de ? de.clientWidth : container.getBoundingClientRect().right - (parseFloat(cs(container).borderRightWidth) || 0);
    const containerClips = container === de ? false : cs(container).overflowX !== "visible";
    const clippedHeaders = [];
    cells.forEach((cell, index) => {
      if (!isVisible(cell)) return;
      let px = 0, how = "";
      const own = clipOf(cell, cs(cell));
      if (own) { px = own.px; how = own.kind; }
      else {
        for (const d of cell.querySelectorAll("*")) {
          const c = clipOf(d, cs(d));
          if (c && c.px > px) { px = c.px; how = `${c.kind} (inner ${d.tagName.toLowerCase()})`; claimed.add(d); }
        }
      }
      const cut = containerClips ? cell.getBoundingClientRect().right - containerRight : 0;
      if (cut > 1 && cut > px) { px = Math.round(cut); how = "cut off by the scroll container"; }
      if (px > 0) { claimed.add(cell); clippedHeaders.push({ index, text: normText(cell.textContent).slice(0, 60), px: round(px), how }); }
    });
    claimed.add(table);
    const e = describeEl(table);
    push({
      rule: "table", ...e, text: cells.map((c) => normText(c.textContent)).filter(Boolean).slice(0, 8).join(" | ").slice(0, 60),
      px: excess, kind: container === de ? "wider than the page" : scrollsX(container) ? "wider than its scroll container (scrolls)" : "wider than its clipping container",
      detail: { columns, tableWidth, tableScrollWidth: table.scrollWidth, containerClientWidth: containerClient, container: container === de ? "document" : pathOf(container), containerScrolls: container !== de && scrollsX(container), clippedHeaders },
      description: `table of ${columns} columns is ${excess}px wider than its ${container === de ? "page" : scrollsX(container) ? "scroll container" : "clipping container"}${clippedHeaders.length ? `; clipped headers: ${clippedHeaders.map((h) => `"${h.text}" (${h.px}px)`).join(", ")}` : ""}`,
    });
  }

  // ---- rule 5: controls
  const isLinkButton = (el) => {
    if (el.tagName !== "A") return false;
    if (el.getAttribute("data-slot") === "button" || el.getAttribute("role") === "button") return true;
    const c = " " + classesOf(el) + " ";
    return /\s(btn|button)[\s-]/.test(c) || (/\sinline-flex\s/.test(c) && /\sjustify-center\s/.test(c) && /\swhitespace-nowrap\s/.test(c));
  };
  const isControl = (el) => {
    const t = el.tagName;
    if (t === "BUTTON" || t === "SELECT" || t === "TEXTAREA") return true;
    if (t === "INPUT") { const ty = (el.getAttribute("type") || "text").toLowerCase(); return !["hidden", "checkbox", "radio", "file"].includes(ty); }
    const role = el.getAttribute("role");
    if (role === "button" || role === "combobox") return true;
    return isLinkButton(el);
  };
  const lineCount = (el) => {
    const tops = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.textContent.trim() || (n.parentElement && n.parentElement.closest("svg"))) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      for (const q of r.getClientRects()) {
        if (q.width < 1 || q.height < 1) continue;
        if (!tops.some((t) => Math.abs(t - q.top) < Math.max(4, q.height * 0.5))) tops.push(q.top);
      }
    }
    return tops.length;
  };
  const controls = all.filter((el) => isControl(el) && isVisible(el));
  const controlProblems = new Map();
  const addProblem = (el, p) => { if (!controlProblems.has(el)) controlProblems.set(el, []); controlProblems.get(el).push(p); };
  for (const el of controls) {
    const c = clipOf(el, cs(el));
    if (c && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || normText(el.textContent))) addProblem(el, { problem: "clipped", px: c.px, kind: c.kind, cutOff: c.cutOff });
    else if (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA" && el.tagName !== "SELECT" && el.scrollWidth - el.clientWidth > 1 && el.clientWidth > 0 && normText(el.textContent) && !scrollsX(el)) {
      // a control's content spilling past the control's own box, with or without a clipping style
      addProblem(el, { problem: "content wider than the control", px: el.scrollWidth - el.clientWidth, kind: "spills", cutOff: clipsX(el) });
    }
    if (el.tagName === "BUTTON" || el.tagName === "A" || el.getAttribute("role") === "button") {
      const lines = lineCount(el);
      if (lines > 1) {
        const sibs = Array.from(el.parentElement ? el.parentElement.children : []).filter((s) => s !== el && controls.includes(s));
        const sibMin = sibs.length ? Math.min(...sibs.map((s) => s.getBoundingClientRect().height)) : null;
        addProblem(el, { problem: "wrapped", px: round(el.getBoundingClientRect().height), kind: `${lines} lines`, lines, height: round(el.getBoundingClientRect().height), rowHeight: el.parentElement ? round(el.parentElement.getBoundingClientRect().height) : null, siblingControlMinHeight: sibMin == null ? null : round(sibMin) });
      }
    }
  }
  const byParent = new Map();
  for (const el of controls) { const p = el.parentElement; if (!p) continue; if (!byParent.has(p)) byParent.set(p, []); byParent.get(p).push(el); }
  for (const group of byParent.values()) {
    if (group.length < 2 || group.length > 40) continue;
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j];
      const pa = cs(a).position, pb = cs(b).position;
      if (pa === "absolute" || pa === "fixed" || pb === "absolute" || pb === "fixed") continue;
      if (a.contains(b) || b.contains(a)) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ix > 1 && iy > 1) addProblem(b, { problem: "overlaps a sibling control", px: round(ix), kind: `${round(ix)} x ${round(iy)}px`, with: pathOf(a), withText: normText(a.textContent || a.getAttribute("placeholder") || "").slice(0, 40) });
    }
  }
  for (const [el, problems] of controlProblems) {
    claimed.add(el);
    const px = Math.max(...problems.map((p) => p.px));
    const e = describeEl(el);
    if (!e.text) e.text = normText(el.value || el.getAttribute("placeholder") || el.getAttribute("aria-label") || "").slice(0, 60);
    push({ rule: "control", ...e, px, kind: problems.map((p) => p.problem).join(" + "), detail: { problems }, description: `${e.tag} control: ${problems.map((p) => p.problem === "wrapped" ? `text wraps onto ${p.lines} lines (height ${p.height}px)` : p.problem === "overlaps a sibling control" ? `overlaps sibling "${p.withText}" by ${p.px}px` : `${p.problem} by ${p.px}px (${p.kind})`).join("; ")}` });
  }

  // ---- rule 2: truncated text, rule 3: escaping the parent
  for (const el of all) {
    if (claimed.has(el) || isControl(el) || !isVisible(el)) continue;
    const style = cs(el);
    const c = clipOf(el, style);
    if (c) {
      const text = normText(el.textContent);
      const direct = ownText(el);
      const ellipsisOrClamp = style.textOverflow === "ellipsis" || c.kind === "line-clamp";
      if (text && (direct || ellipsisOrClamp)) {
        claimed.add(el);
        const e = describeEl(el);
        push({ rule: "truncated-text", ...e, px: c.px, kind: c.kind, detail: { axis: c.axis, clientSize: c.clientSize, scrollSize: c.scrollSize, cutOff: c.cutOff }, description: c.kind === "nowrap-visible" ? `text does not wrap and runs ${c.px}px past its box (not clipped by this element)` : c.kind === "line-clamp" ? `text clamped, ${c.px}px of height hidden` : `text clipped by ${c.px}px (${c.kind})` });
        continue;
      }
    }
  }
  for (const el of all) {
    if (claimed.has(el) || !isVisible(el)) continue;
    const style = cs(el);
    if (style.position === "absolute" || style.position === "fixed") continue;
    const t = el.tagName;
    if (t === "TD" || t === "TH" || t === "TR" || t === "TBODY" || t === "THEAD" || t === "TFOOT" || t === "CAPTION") continue;
    let parent = el.parentElement;
    while (parent && cs(parent).display === "contents") parent = parent.parentElement;
    if (!parent || parent === body || parent === de) continue;
    const ps = cs(parent);
    if (ps.display === "inline" || ps.display.startsWith("table") || scrollsX(parent) || hasScrollAncestor(parent)) continue;
    if (el.closest('[aria-hidden="true"]') || style.transform !== "none") continue;
    const pr = parent.getBoundingClientRect();
    const contentRight = pr.right - (parseFloat(ps.borderRightWidth) || 0) - (parseFloat(ps.paddingRight) || 0);
    const er = el.getBoundingClientRect();
    const over = er.right - contentRight;
    if (over > 1) {
      claimed.add(el);
      const e = describeEl(el);
      push({ rule: "escapes-parent", ...e, px: round(over), kind: clipsX(parent) ? "clipped by parent" : "visible overflow", detail: { elementRight: round(er.right), parentContentRight: round(contentRight), parent: pathOf(parent), parentClips: clipsX(parent) }, description: `right edge ${round(over)}px beyond the content box of its parent (${parent.tagName.toLowerCase()})${clipsX(parent) ? ", which clips it" : ""}` });
    }
  }

  // ---- page overflow culprits (outermost elements whose right edge is past the viewport and that nothing clips)
  if (pageOverflow.documentElement.excess > 0 || pageOverflow.body.excess > 0) {
    const out = [];
    for (const el of all) {
      if (!isVisible(el)) continue;
      const st = cs(el);
      if (st.position === "fixed" || hasClipOrScrollAncestor(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > de.clientWidth + 1) out.push({ el, right: r.right });
    }
    const set = new Set(out.map((o) => o.el));
    pageOverflow.culprits = out.filter((o) => !set.has(o.el.parentElement)).sort((a, b) => b.right - a.right).slice(0, 5).map((o) => ({ ...describeEl(o.el), right: round(o.right), pastViewport: round(o.right - de.clientWidth) }));
  }
  const poPx = Math.max(pageOverflow.documentElement.excess, pageOverflow.body.excess);
  if (poPx > 0) {
    findings.unshift({ rule: "page-overflow", tag: "html", classes: "", text: "", selector: "html", px: poPx, kind: "horizontal scroll", detail: pageOverflow, description: `page is ${poPx}px wider than the ${de.clientWidth}px viewport (documentElement ${pageOverflow.documentElement.excess}px, body ${pageOverflow.body.excess}px)` });
  }
  return { pageOverflow, findings, droppedFindings: findings.overflow || 0, elementsMeasured: all.length };
}

// ----------------------------------------------------------------------------- walk

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function prepareForMeasure(page) {
  // Fonts decide every width; wait for them (bounded), then two frames, from the top of the page.
  await Promise.race([page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => false), sleep(8000)]);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
}

async function gotoAndMeasure(page, url) {
  const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
  const httpStatus = resp ? resp.status() : 0;
  await waitReady(page);
  await prepareForMeasure(page);
  return { httpStatus, finalUrl: page.url() };
}

const countsOf = (findings) => {
  const c = { "page-overflow": 0, "truncated-text": 0, "escapes-parent": 0, table: 0, control: 0 };
  for (const f of findings) c[f.rule] = (c[f.rule] || 0) + 1;
  return c;
};

async function sweepRole(browser, roleName, role, routes, opts, record, log) {
  const { context, page } = await newRolePage(browser);
  await page.setViewport(VIEWPORT);
  try {
    if (!opts.freshLogin && (await restoreSession(context, page, roleName, role))) log(`[${roleName}] session restored for ${role.email}; ${routes.length} routes`);
    else {
      await signIn(page, role);
      await saveSession(context, roleName);
      log(`[${roleName}] signed in as ${role.email}; ${routes.length} routes`);
    }
    const token = await sessionToken(page);
    const fallback = roleName === "manager" ? makeApiCtx(await apiLogin(ROLES.admin.email), ROLES.admin.apiBase) : null;
    let ctx = makeApiCtx(token, role.apiBase, fallback);
    const measuredPage = async (url) => {
      let nav = await gotoAndMeasure(page, url);
      if (classify({ html: "", finalUrl: nav.finalUrl, httpStatus: nav.httpStatus, requestedUrl: url }) === "redirected-to-sign-in") {
        log(`[${roleName}] session expired; signing in again`);
        await signIn(page, role);
        await saveSession(context, roleName);
        ctx = makeApiCtx(await sessionToken(page), role.apiBase, fallback);
        await page.setViewport(VIEWPORT);
        nav = await gotoAndMeasure(page, url);
      }
      return nav;
    };
    for (const route of routes) {
      const rel = route.pattern.slice(role.prefix.length).replace(/^\//, "");
      let instances;
      if (/\[/.test(route.pattern)) {
        const r = await resolveInstances(rel, ctx);
        if (!Array.isArray(r)) {
          record(roleName, slugFor(route.pattern, role.prefix), { status: "not-reached", reason: `no seeded id to fill the route: ${r.unfillable}`, route: route.pattern });
          log(`[${roleName}] NOT REACHED   ${route.pattern}: ${r.unfillable}`);
          continue;
        }
        instances = r;
      } else instances = [{ variant: null, params: {}, label: null }];
      for (const inst of instances) {
        const url = WEB_URL + route.pattern.replace(/\[([^\]]+)\]/g, (_, p) => encodeURIComponent(inst.params[p]));
        const slug = slugFor(route.pattern, role.prefix, inst.variant);
        const base = { route: route.pattern, variant: inst.variant, label: inst.label, url };
        try {
          const nav = await measuredPage(url);
          // Crash detection reads the page itself, as dom-snapshot does.
          const html = await page.evaluate(() => document.documentElement.outerHTML.slice(0, 400000));
          const kind = classify({ html, finalUrl: nav.finalUrl, httpStatus: nav.httpStatus, requestedUrl: url });
          if (kind === "crash") { record(roleName, slug, { ...base, status: "crash", reason: "Next client-exception screen" }); log(`[${roleName}] crash          ${route.pattern}`); continue; }
          if (kind !== "ok") { record(roleName, slug, { ...base, status: "not-reached", reason: `${kind} (http ${nav.httpStatus}, landed on ${new URL(nav.finalUrl).pathname})` }); log(`[${roleName}] not reached    ${route.pattern}: ${kind}`); continue; }
          const m = await page.evaluate(measureInPage, MAX_FINDINGS_PER_PAGE);
          const findings = m.findings.map((f) => ({ role: roleName, route: route.pattern, variant: inst.variant, ...f }));
          const entry = { ...base, status: "measured", viewport: { width: await page.evaluate(() => window.innerWidth), height: VIEWPORT.height }, elementsMeasured: m.elementsMeasured, droppedFindings: m.droppedFindings, counts: countsOf(findings), findingCount: findings.length, pageOverflow: m.pageOverflow, findings };
          if (findings.length) {
            const shot = path.join(opts.out, "shots", roleName, `${slug.replace(/\//g, "__")}.png`);
            fs.mkdirSync(path.dirname(shot), { recursive: true });
            await page.screenshot({ path: shot, fullPage: true });
            entry.screenshot = path.relative(repo, shot).replace(/\\/g, "/");
          }
          record(roleName, slug, entry);
          log(`[${roleName}] ${findings.length ? String(findings.length).padStart(3) + " findings " : "clean        "} ${route.pattern}${inst.variant ? " @" + inst.variant : ""}`);
        } catch (err) {
          record(roleName, slug, { ...base, status: "not-reached", reason: `walk error: ${String(err.message || err).slice(0, 200)}` });
          log(`[${roleName}] WALK ERROR    ${url}: ${err.message}`);
        }
      }
    }
  } finally {
    await context.close().catch(() => {});
  }
}

// ----------------------------------------------------------------------------- output

const pageKey = (role, slug) => `${role}/${slug}`;

function loadPages(opts) {
  const file = path.join(opts.out, "findings.json");
  if (opts.fresh || !fs.existsSync(file)) return {};
  try { return JSON.parse(fs.readFileSync(file, "utf8")).pages || {}; } catch { return {}; }
}

function gitInfo() {
  try {
    return { commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(), dirty: execFileSync("git", ["status", "--porcelain", "--", ":!harness"], { cwd: repo, encoding: "utf8" }).trim().length > 0 };
  } catch { return { commit: null, dirty: null }; }
}

function writeOutputs(opts, pages, runInfo) {
  fs.mkdirSync(opts.out, { recursive: true });
  const list = Object.values(pages);
  const measured = list.filter((p) => p.status === "measured");
  const withFindings = measured.filter((p) => p.findingCount > 0);
  const totals = { "page-overflow": 0, "truncated-text": 0, "escapes-parent": 0, table: 0, control: 0 };
  for (const p of measured) for (const [k, v] of Object.entries(p.counts)) totals[k] = (totals[k] || 0) + v;
  const json = {
    tool: "harness/density-sweep.mjs", viewport: VIEWPORT, webUrl: WEB_URL, ...runInfo,
    summary: { pagesWalked: measured.length, pagesWithFindings: withFindings.length, pagesCrashed: list.filter((p) => p.status === "crash").length, pagesNotReached: list.filter((p) => p.status === "not-reached").length, findings: totals },
    pages,
  };
  fs.writeFileSync(path.join(opts.out, "findings.json"), JSON.stringify(json, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(opts.out, "report.md"), renderReport(pages, json), "utf8");
}

const sigOf = (f) => (f.rule === "page-overflow" ? `page-overflow|${f.route}|${f.variant || ""}` : [f.rule, f.tag, f.classes, f.text, f.rule === "table" || f.rule === "escapes-parent" ? f.selector : ""].join("|"));
const routeLabel = (f) => f.route.replace(/^\/dashboard\/[^/]+/, "") + (f.variant ? ` @${f.variant}` : "") || "/";

function renderReport(pages, json) {
  const L = [];
  const s = json.summary;
  L.push("# Density sweep: what the tokens broke", "");
  L.push(`Viewport ${VIEWPORT.width} x ${VIEWPORT.height}, device scale 1. Web ${json.webUrl}. Commit ${(json.commit || "?").slice(0, 12)}${json.dirty ? " (dirty tree)" : ""}. Last run ${json.lastRunAt}.`);
  L.push(`${s.pagesWalked} pages measured, ${s.pagesWithFindings} with findings (${Object.entries(s.findings).map(([k, v]) => `${v} ${k}`).join(", ")}); ${s.pagesCrashed} crashed; ${s.pagesNotReached} not reached.`);
  L.push("", "Every number is a measurement read from the page. Findings repeating across pages (the sidebar, the header, a shared table) are collapsed to one line with the page count; `findings.json` holds every occurrence. Screenshots of the pages with findings are under `shots/<role>/`.", "");
  const all = Object.entries(pages).flatMap(([key, p]) => (p.status === "measured" ? p.findings.map((f) => ({ ...f, area: AREA_OF[f.role] || f.role, shot: p.screenshot })) : []));
  for (const area of AREAS) {
    const inArea = all.filter((f) => f.area === area);
    const areaPages = Object.values(pages).filter((p) => p.status === "measured" && (AREA_OF[p.role] || p.role) === area);
    L.push(`## ${area[0].toUpperCase() + area.slice(1)}`, "");
    if (!areaPages.length) { L.push("_No page of this area measured in the merged data._", ""); continue; }
    const groups = new Map();
    for (const f of inArea) {
      const k = sigOf(f);
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { f, max: 0, pages: new Map(), occurrences: 0 }));
      g.occurrences += 1;
      if (f.px > g.max) { g.max = f.px; g.f = f; }
      const pk = `${f.role}${f.route}${f.variant || ""}`;
      if (!g.pages.has(pk)) g.pages.set(pk, f);
    }
    const sorted = [...groups.values()].sort((a, b) => b.max - a.max || b.pages.size - a.pages.size);
    L.push(`${areaPages.length} pages measured, ${new Set(inArea.map((f) => `${f.role}${f.route}${f.variant || ""}`)).size} with findings, ${inArea.length} findings in ${sorted.length} distinct lines. Worst first.`, "");
    for (const g of sorted) {
      const f = g.f;
      const pgs = [...g.pages.values()];
      const where = pgs.slice(0, 3).map((p) => `\`${routeLabel(p)}\``).join(", ") + (pgs.length > 3 ? ` +${pgs.length - 3} more` : "");
      const what = f.rule === "page-overflow" ? "page overflow" : f.rule === "truncated-text" ? "truncated text" : f.rule === "escapes-parent" ? "escapes parent" : f.rule;
      const who = f.rule === "page-overflow" ? "" : ` \`${f.tag}${f.classes ? "." + f.classes.split(" ").slice(0, 4).join(".") : ""}\`${f.text ? ` "${f.text}"` : ""}`;
      const extra = f.rule === "page-overflow" ? (f.detail.culprits.length ? ` Widest: ${f.detail.culprits.slice(0, 2).map((c) => `\`${c.selector}\` (${c.pastViewport}px past)`).join(", ")}.` : "") : "";
      L.push(`- **${g.max}px** ${what}${who}: ${f.description}. ${pgs.length} page${pgs.length === 1 ? "" : "s"}${g.occurrences > pgs.length ? `, ${g.occurrences} occurrences` : ""}: ${where}.${extra} Path \`${f.selector}\`.`);
    }
    L.push("");
  }
  const list = Object.entries(pages);
  const crashed = list.filter(([, p]) => p.status === "crash");
  const notReached = list.filter(([, p]) => p.status === "not-reached");
  L.push("## Summary", "");
  L.push(`- Pages walked (measured): ${s.pagesWalked}`, `- Pages with findings: ${s.pagesWithFindings}`, `- Pages that crashed: ${s.pagesCrashed}`, `- Pages not reached: ${s.pagesNotReached}`, "");
  L.push("### Crashed (reported as crashes, not as density findings)", "");
  if (!crashed.length) L.push("None.");
  for (const [k, p] of crashed) L.push(`- \`${k}\` (${p.route}): ${p.reason}`);
  L.push("", "### Not reached", "");
  if (!notReached.length) L.push("None.");
  for (const [k, p] of notReached) L.push(`- \`${k}\`${p.route ? ` (${p.route})` : ""}: ${p.reason}`);
  L.push("");
  return L.join("\n");
}

// ----------------------------------------------------------------------------- main

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const log = (m) => console.log(m);
  for (const [name, url] of [["web", `${WEB_URL}/auth/sign-in`], ["API", `${API_URL}/health`]]) {
    const ok = await fetch(url).then((r) => r.ok).catch(() => false);
    if (!ok) {
      console.error(`${name} does not answer at ${url} (HARNESS_WEB_URL / HARNESS_API_URL)`);
      process.exit(2);
    }
  }
  const routes = enumerateRoutes();
  const roleNames = opts.roles || Object.keys(ROLES);
  const pages = loadPages(opts);
  const git = gitInfo();
  const flush = () => writeOutputs(opts, pages, { ...git, lastRunAt: new Date().toISOString() });

  // Portals with no seeded login are not reached, and the report says why.
  for (const [portal, reason] of Object.entries(PORTALS_WITHOUT_LOGIN)) {
    if (opts.roles || opts.only) continue;
    for (const r of routes.filter((x) => x.portal === portal)) pages[pageKey(portal, slugFor(r.pattern, `/dashboard/${portal}`))] = { role: portal, status: "not-reached", route: r.pattern, reason };
  }

  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"] });
  let signedIn = 0;
  try {
    for (const roleName of roleNames) {
      const role = ROLES[roleName];
      const mine = routes.filter((r) => r.portal === role.portal && (!opts.only || opts.only.some((o) => r.pattern.includes(o))));
      // Drop what this run is about to re-walk (and its stale screenshots); everything else stays.
      for (const [k, p] of Object.entries(pages)) {
        if (p.role === roleName && (!opts.only || opts.only.some((o) => (p.route || "").includes(o)))) {
          if (p.screenshot) fs.rmSync(path.join(repo, p.screenshot), { force: true });
          delete pages[k];
        }
      }
      // Written after EVERY page, not once per role: a run that is cut off (the background reaper took
      // the first admin walk, and a chunk timeout took the first manager walk) must still bank what it measured.
      const record = (rn, slug, entry) => { pages[pageKey(rn, slug)] = { role: rn, slug, walkedAt: new Date().toISOString(), ...entry }; flush(); };
      try {
        await sweepRole(browser, roleName, role, mine, opts, record, log);
        signedIn += 1;
      } catch (err) {
        log(`[${roleName}] COULD NOT WALK: ${err.message}`);
        for (const r of mine) if (!/\[/.test(r.pattern)) record(roleName, slugFor(r.pattern, role.prefix), { route: r.pattern, status: "not-reached", reason: `role could not be walked: ${String(err.message).slice(0, 160)}` });
      }
      flush();
    }
  } finally {
    await browser.close().catch(() => {});
  }
  flush();
  if (!signedIn) {
    console.error("density-sweep: no role could be walked");
    process.exit(2);
  }
  const s = JSON.parse(fs.readFileSync(path.join(opts.out, "findings.json"), "utf8")).summary;
  console.log(`\ndensity-sweep: ${s.pagesWalked} pages measured, ${s.pagesWithFindings} with findings, ${s.pagesCrashed} crashed, ${s.pagesNotReached} not reached -> ${path.relative(repo, opts.out)}/report.md`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
