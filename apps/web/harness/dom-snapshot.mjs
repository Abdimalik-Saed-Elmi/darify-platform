#!/usr/bin/env node
/**
 * Brief 13 DOM-snapshot harness (docs/briefs/b13/RUN-DECISIONS.md decision 5; harness rule in
 * docs/ui/PATTERN-CATALOGUE.md Appendix B A1).
 *
 * Signs in as each Property Management role on the seeded demo, visits every PM route of that
 * role's portal (enumerated from app/dashboard/** /page.tsx, dynamic segments filled from real
 * seeded ids read through the API), waits for the network and the DOM to settle, normalises the
 * HTML (rules in `normalise` below), masks exactly the elements carrying a `data-module`
 * attribute, and
 *   capture:  writes harness/baseline/<role>/<route>.html plus manifest.json (a hash per page);
 *   compare:  captures again into harness/.compare/current and reports every page whose
 *             normalised HTML differs from the baseline, with a unified diff.
 *
 * Pages that crash at capture time (Next's client-exception screen) are recorded as
 * `crash-at-baseline` and excluded from the identical comparison; in compare mode they must render.
 *
 * Usage (web app built with `next build` and served with `next start` on HARNESS_WEB_URL;
 * API on HARNESS_API_URL; both default to the Brief 13 harness ports):
 *   node harness/dom-snapshot.mjs capture [--out harness/baseline] [--roles admin,manager,...]
 *   node harness/dom-snapshot.mjs compare [--baseline harness/baseline] [--out harness/.compare/current]
 *                                          [--shots <dir>]   screenshots of pages that were crash-at-baseline
 *                                          [--allow-crash]   a page still crashing is reported, not failed
 *                                          [--expect-rename "A=>B[,C=>D]"]  (repeatable) a declared,
 *                               accepted text change: each substitution is applied to the baseline
 *                               page text before comparing, and nothing else is forgiven. Used for
 *                               Brief 13 run 2's branding ("SkyProperty=>Sukaan" and the favicon's
 *                               content hash); the report counts the pages each substitution touched.
 *   both modes: [--fresh-login] ignore the cached sessions in harness/.sessions (see restoreSession)
 *              [--only <text>]  only routes whose pattern contains the text (trials; in compare mode
 *                               only those baseline entries are compared)
 *   npm run harness:capture / npm run harness:compare
 *
 * Compare mode re-applies `normalise` to the baseline page before hashing it (every rule is
 * idempotent, so a rule added after the capture, such as N25, takes effect without a re-capture or
 * a `renormalise` of the protected baseline), strips the CRLF a Windows checkout adds, and classes
 * a page whose only difference is the `<masked data-module>` placeholders as "masked-only"
 * (Appendix B A1: the baseline predates the module sections, so their masked wrappers are new).
 *
 * Known limit (run 2): the seed stamps its records with the day it was run and N8 normalises only
 * the capture day, so a compare on a later day than the seed must re-seed first (reset-b13.ts on
 * the harness mongod); overnight, 89 pages differed only by "TODAY" against "10 Nov 2026", chart
 * axis days and "due in 7 days" dates. Same calendar month is still required for the seed's months.
 *
 * Exit codes: 0 green, 1 differences (compare) or capture failure, 2 the harness could not run.
 * Uses the puppeteer already in dependencies (package.json "puppeteer"); nothing new is installed.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");

const WEB_URL = (process.env.HARNESS_WEB_URL || "http://localhost:3100").replace(/\/+$/, "");
const API_URL = (process.env.HARNESS_API_URL || "http://localhost:4100").replace(/\/+$/, "");
const PASSWORD = process.env.HARNESS_PASSWORD || "12345678"; // the demo seed's password (docs/DEMO.md)

/** The PM roles of the seeded demo (scripts/demo/seed-three-lines.ts in sukaan-api) and their portals. */
const ROLES = {
  admin: { email: "ahmed@gmail.com", portal: "admin", prefix: "/dashboard/admin", apiBase: "/api/v1/admin" },
  manager: { email: "hassan.manager@hamarhomes.test", portal: "building_manager", prefix: "/dashboard/building_manager", apiBase: "/api/v1/manager" },
  owner: { email: "abdirahman.owner@hamarhomes.test", portal: "property_owner", prefix: "/dashboard/property_owner", apiBase: "/api/v1/property-owner" },
  // The buyer of Plot 14, an owner whose only unit has no Building (R9-1): the owner portal seen from a plot.
  plotOwner: { email: "faadumo.buyer@hamarhomes.test", portal: "property_owner", prefix: "/dashboard/property_owner", apiBase: "/api/v1/property-owner" },
  tenant: { email: "hodan.tenant@hamarhomes.test", portal: "tenant", prefix: "/dashboard/tenant", apiBase: "/api/v1/tenant" },
  platform: { email: "platform.staff@sukaan.test", portal: "global", prefix: "/dashboard/global", apiBase: "/api/v1/global" },
};
/** Portals with no seeded login: their routes are listed in the manifest as unfillable. */
const PORTALS_WITHOUT_LOGIN = { utility: "no UTILITY_ADMIN login in the demo seed" };

// ----------------------------------------------------------------------------- arguments

function parseArgs(argv) {
  const out = { mode: argv[0], out: null, baseline: path.join(repo, "harness", "baseline"), roles: null, shots: null, allowCrash: false };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") out.out = path.resolve(repo, argv[++i]);
    else if (a === "--baseline") out.baseline = path.resolve(repo, argv[++i]);
    else if (a === "--roles") out.roles = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--shots") out.shots = path.resolve(repo, argv[++i]);
    else if (a === "--allow-crash") out.allowCrash = true;
    else if (a === "--fresh-login") out.freshLogin = true;
    else if (a === "--only") out.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean); // substring filters on the route pattern (trials)
    else if (a === "--keep") out.keep = true; // capture: keep the role's other pages already in --out (merge, do not wipe)
    else if (a === "--skip-existing") out.skipExisting = true; // capture: skip a page whose file already exists in --out (resume)
    else if (a === "--parallel") out.parallel = Number(argv[++i]); // capture: at most this many roles (browser contexts) at once
    else if (a === "--expect-rename") {
      // compare: declared substitutions applied to the baseline text ("From=>To", comma-separated or repeated)
      out.renames ??= [];
      for (const pair of argv[++i].split(",")) {
        const m = pair.match(/^(.+?)=>(.*)$/);
        if (!m) { console.error(`--expect-rename: expected From=>To, got "${pair}"`); process.exit(2); }
        out.renames.push([m[1], m[2]]);
      }
    }
    else if (a === "--help" || a === "-h") {
      console.log("usage: node harness/dom-snapshot.mjs capture|compare [--out dir] [--baseline dir] [--roles a,b] [--shots dir] [--allow-crash]");
      process.exit(0);
    } else {
      console.error(`unknown argument ${a}`);
      process.exit(2);
    }
  }
  if (!["capture", "compare", "renormalise"].includes(out.mode)) {
    console.error("usage: node harness/dom-snapshot.mjs capture|compare|renormalise [...]");
    process.exit(2);
  }
  if (!out.out) out.out = out.mode === "capture" ? path.join(repo, "harness", "baseline") : path.join(repo, "harness", ".compare", "current");
  return out;
}

// ----------------------------------------------------------------------------- routes

/** Every app/dashboard/** /page.tsx as a URL pattern; route groups "(x)" are dropped. */
function enumerateRoutes() {
  const root = path.join(repo, "app", "dashboard");
  const routes = [];
  const walk = (dir, segs) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name.startsWith("_") || entry.name === "node_modules") continue;
        const seg = /^\(.*\)$/.test(entry.name) ? null : entry.name;
        walk(path.join(dir, entry.name), seg ? [...segs, seg] : segs);
      } else if (entry.name === "page.tsx") {
        routes.push({ pattern: "/dashboard/" + segs.join("/"), portal: segs[0] });
      }
    }
  };
  walk(root, []);
  routes.sort((a, b) => a.pattern.localeCompare(b.pattern));
  return routes;
}

/** Route file names: `/dashboard/admin/units/[id]` -> `units/_id_`; a variant suffix becomes `@flat`. */
function slugFor(pattern, prefix, variant) {
  let rel = pattern.slice(prefix.length).replace(/^\//, "") || "index";
  rel = rel.replace(/\[([^\]]+)\]/g, "_$1_");
  return variant ? `${rel}@${variant}` : rel;
}

// ----------------------------------------------------------------------------- API (id resolution)

async function apiLogin(email) {
  const res = await fetch(`${API_URL}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, domain: new URL(WEB_URL).host }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.data?.token) throw new Error(`API login failed for ${email}: ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  return json.data.token;
}

async function apiGet(token, pathname) {
  const res = await fetch(`${API_URL}${pathname}`, { headers: { Authorization: `Bearer ${token}` } });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { ok: res.ok && json?.success !== false, status: res.status, json };
}

function itemsOf(json) {
  const d = json?.data ?? json;
  if (Array.isArray(d)) return d;
  if (d && typeof d === "object") {
    for (const k of ["items", "rows", "data", "results"]) if (Array.isArray(d[k])) return d[k];
    const arr = Object.values(d).find(Array.isArray);
    if (arr) return arr;
  }
  return [];
}

const byId = (a, b) => String(a.id).localeCompare(String(b.id));
const labelOf = (x) => x?.name ?? x?.unitNumber ?? x?.invoiceNumber ?? x?.contractNumber ?? x?.saleNumber ?? x?.title ?? x?.email ?? x?.companyName ?? x?.id;

/** A list endpoint relative to the role's API base; the first item by id fills the parameter. */
const first = (endpoint, param, idField = "id") => ({ endpoint, param, idField });

/**
 * How each dynamic route family is filled. Keys are patterns relative to the portal prefix.
 * The admin and manager portals share one route tree (building_manager pages re-export admin pages
 * and rewrite /api/v1/admin to /api/v1/manager), so the same table serves both; when the manager
 * API has no such list the id is taken from the admin API and the manifest says so.
 */
const FAMILIES = [
  [/^accounting\/ledger-accounts\/\[id\]/, first("/accounting/ledger-accounts", "id")],
  // Brief 13 association routes (admin only): the first association by id; a levy payment of it
  [/^associations\/\[id\]\/levy-payments\/\[paymentId\]/, { special: "levyPayment" }],
  [/^associations\/\[id\]/, first("/associations", "id")],
  [/^branch\/\[branchId\]/, first("/branches", "branchId")],
  [/^buildings\/\[id\]/, first("/buildings", "id")],
  [/^expense\/\[expenseId\]/, first("/expenses", "expenseId")],
  [/^facilities\/\[id\]/, first("/facilities", "id")],
  [/^financial\/expenses\/\[id\]/, first("/expenses", "id")],
  [/^financial\/invoices\/\[id\]/, first("/financial/invoices", "id")],
  [/^financial\/owner-invoices\/\[id\]/, first("/financial/owner-invoices", "id")],
  [/^financial\/payments\/\[id\]/, first("/financial/payments", "id")],
  [/^hrm\/payrolls\/\[payrollId\]\/\[lineId\]/, { special: "payrollLine" }],
  [/^hrm\/payrolls\/\[payrollId\]/, first("/hrm/payrolls", "payrollId")],
  [/^hrm\/payslips\/\[id\]/, first("/hrm/payslips", "id")],
  [/^hrm\/salary-structures\/\[id\]/, first("/hrm/salary-structures", "id")],
  [/^hrm\/staff\/\[id\]/, first("/hrm/staff", "id")],
  [/^inventory\/\[itemId\]/, first("/inventory/items", "itemId")],
  [/^leases\/\[id\]/, first("/leases", "id")],
  [/^maintenance\/\[id\]/, first("/maintenance-requests", "id")],
  [/^owners\/\[id\]/, { special: "ownerVariants", param: "id" }],
  [/^pos\/ledger\/\[tenantId\]/, first("/tenants?limit=100", "tenantId")],
  [/^pos\/products\/\[productId\]/, first("/pos/products", "productId")],
  [/^pos\/sales\/\[saleId\]/, first("/pos/sales", "saleId")],
  [/^suppliers\/\[id\]/, first("/suppliers", "id")],
  [/^tenants\/\[id\]/, first("/tenants?limit=100", "id")],
  [/^unit-assignments\/\[unitId\]/, { special: "unitVariants", param: "unitId" }],
  [/^units\/floor\/\[buildingId\]\/\[floorNumber\]/, { special: "floorOfFlat" }],
  [/^units\/\[id\]/, { special: "unitVariants", param: "id" }],
  [/^users\/\[userId\]/, first("/users", "userId")],
  [/^utilities\/\[id\]/, first("/utility-companies", "id")],
  // platform (global) portal
  [/^audit-logs\/\[id\]/, first("/audit-logs", "id")],
  [/^companies\/\[id\]/, first("/company/get", "id")],
  [/^user\/\[view\]/, first("/user/get", "view")],
  // owner portal
  [/^my-unit\/\[unitId\]/, first("/units", "unitId", "unitId")], // ownership rows: the unit is row.unitId
  [/^owner-invoices\/\[id\]/, first("/owner-invoices", "id")],
  // tenant portal
  [/^invoices\/\[id\]/, first("/invoices", "id")],
  [/^leases\/\[leaseId\]/, first("/leases", "leaseId")],
  [/^utility-bills\/\[billId\]/, first("/utility-bills", "billId")],
];

/** All units of a company through the paginated list (limit is capped at 100 by the API). */
async function listAllUnits(ctx) {
  const all = [];
  for (let page = 1; page < 50; page++) {
    const r = await ctx.get(`/units?limit=100&page=${page}`);
    if (!r.ok) return { error: `units list ${r.status}`, units: all };
    const items = itemsOf(r.json);
    all.push(...items);
    if (items.length < 100) break;
  }
  return { units: all };
}

/**
 * Fills the dynamic segments of one route. Returns a list of instances {variant, params, label,
 * source} (most routes have one; unit routes have @flat and @plot), or {unfillable: reason}.
 */
async function resolveInstances(rel, ctx) {
  const fam = FAMILIES.find(([re]) => re.test(rel));
  if (!fam) return { unfillable: `no id resolver for ${rel}` };
  const spec = fam[1];
  const listFirst = async (endpoint) => {
    const r = await ctx.get(endpoint);
    if (!r.ok) return { error: `${ctx.apiBase}${endpoint} -> ${r.status}` };
    const items = itemsOf(r.json).filter((x) => x && x.id != null).sort(byId);
    if (!items.length) return { error: `${ctx.apiBase}${endpoint} returned no items` };
    return { item: items[0] };
  };
  if (spec.endpoint) {
    let { item, error } = await listFirst(spec.endpoint);
    let source = ctx.apiBase;
    if (!item && ctx.fallback) {
      const fb = await ctx.fallback.getFirst(spec.endpoint);
      if (fb.item) {
        item = fb.item;
        source = `${ctx.fallback.apiBase} (manager API: ${error})`;
      } else error = `${error}; fallback ${fb.error}`;
    }
    if (!item) return { unfillable: error };
    const value = item[spec.idField] ?? item.id;
    return [{ variant: null, params: { [spec.param]: String(value) }, label: String(spec.idField === "id" ? labelOf(item) : labelOf(item[spec.idField.replace(/Id$/, "")]) ?? value), source }];
  }
  if (spec.special === "ownerVariants") {
    // @first: the first owner by id; @plot-owner: the Plot 14 buyer (R9-1), whose unit has no Building.
    const r = await ctx.get("/owners");
    if (!r.ok) return { unfillable: `${ctx.apiBase}/owners -> ${r.status}` };
    const owners = itemsOf(r.json).filter((x) => x?.id).sort(byId);
    if (!owners.length) return { unfillable: "no owners" };
    const out = [{ variant: "first", params: { [spec.param]: String(owners[0].id) }, label: String(labelOf(owners[0])), source: ctx.apiBase }];
    const plotOwner = owners.find((o) => o.email === ROLES.plotOwner.email);
    if (plotOwner) out.push({ variant: "plot-owner", params: { [spec.param]: String(plotOwner.id) }, label: `${labelOf(plotOwner)} (owns a plot)`, source: ctx.apiBase });
    return out;
  }
  if (spec.special === "levyPayment") {
    const a = await listFirst("/associations");
    if (!a.item) return { unfillable: a.error };
    const p = await listFirst(`/associations/${a.item.id}/levy-payments`);
    if (!p.item) return { unfillable: `association ${labelOf(a.item)}: ${p.error}` };
    return [{ variant: null, params: { id: String(a.item.id), paymentId: String(p.item.id) }, label: `${labelOf(a.item)} / payment ${p.item.id}`, source: ctx.apiBase }];
  }
  if (spec.special === "payrollLine") {
    const p = await listFirst("/hrm/payrolls");
    if (!p.item) return { unfillable: p.error };
    const d = await ctx.get(`/hrm/payrolls/${p.item.id}`);
    const lines = (d.json?.data?.lines ?? []).filter((x) => x?.id).sort(byId);
    if (!lines.length) return { unfillable: `payroll ${p.item.id} has no lines` };
    return [{ variant: null, params: { payrollId: String(p.item.id), lineId: String(lines[0].id) }, label: `${labelOf(p.item)} / line ${lines[0].id}`, source: ctx.apiBase }];
  }
  if (spec.special === "unitVariants" || spec.special === "floorOfFlat") {
    let { units, error } = await listAllUnits(ctx);
    let source = ctx.apiBase;
    if ((error || !units.length) && ctx.fallback) {
      const fb = await listAllUnits(ctx.fallback);
      if (fb.units.length) {
        units = fb.units;
        source = `${ctx.fallback.apiBase} (manager API: ${error || "no units"})`;
      }
    }
    if (error && !units.length) return { unfillable: error };
    const sorted = units.filter((u) => u?.id).sort(byId);
    const flat = sorted.find((u) => u.building);
    const plot = sorted.find((u) => !u.building);
    if (spec.special === "floorOfFlat") {
      if (!flat) return { unfillable: "no unit with a building" };
      return [{ variant: null, params: { buildingId: String(flat.building.id), floorNumber: String(flat.floorNumber) }, label: `${flat.building.name} floor ${flat.floorNumber}`, source }];
    }
    const out = [];
    if (flat) out.push({ variant: "flat", params: { [spec.param]: String(flat.id) }, label: `${flat.unitNumber} (${flat.building.name})`, source });
    if (plot) out.push({ variant: "plot", params: { [spec.param]: String(plot.id) }, label: `${plot.unitNumber} (no building)`, source });
    if (!out.length) return { unfillable: "no units" };
    return out;
  }
  return { unfillable: `unknown resolver for ${rel}` };
}

function makeApiCtx(token, apiBase, fallback = null) {
  const ctx = {
    apiBase,
    fallback,
    get: (endpoint) => apiGet(token, `${apiBase}${endpoint}`),
  };
  ctx.getFirst = async (endpoint) => {
    const r = await ctx.get(endpoint);
    if (!r.ok) return { error: `${apiBase}${endpoint} -> ${r.status}` };
    const items = itemsOf(r.json).filter((x) => x && x.id != null).sort(byId);
    return items.length ? { item: items[0] } : { error: `${apiBase}${endpoint} returned no items` };
  };
  return ctx;
}

// ----------------------------------------------------------------------------- normalisation

const pad2 = (n) => String(n).padStart(2, "0");
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ordinal = (d) => d + (d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th");

/** Today's date in every format the web app prints dates in (date-fns formats found in lib/ and app/). */
function todayStrings(now = new Date()) {
  const d = now.getDate(), m = now.getMonth(), y = now.getFullYear();
  return [
    `${DAYS_LONG[now.getDay()]}, ${MONTHS_LONG[m]} ${d}, ${y}`,
    `${MONTHS_LONG[m]} ${ordinal(d)}, ${y}`,
    `${MONTHS_LONG[m]} ${d}, ${y}`,
    `${MONTHS_SHORT[m]} ${d}, ${y}`,
    `${d} ${MONTHS_SHORT[m]} ${y}`,
    `${pad2(d)} ${MONTHS_SHORT[m]} ${y}`,
    `${d} ${MONTHS_LONG[m]} ${y}`,
    `${y}-${pad2(m + 1)}-${pad2(d)}`,
    `${pad2(d)}/${pad2(m + 1)}/${y}`,
    `${pad2(m + 1)}/${pad2(d)}/${y}`,
    `${m + 1}/${d}/${y}`,
    `${d} ${MONTHS_SHORT[m]}`,
  ].sort((a, b) => b.length - a.length);
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The normalisation rules. Each is documented here and in HARNESS-report.md.
 *  N1  <script>, <noscript> and <template> elements are removed (RSC payload, inline data, nonces).
 *  N2  nonce attributes are removed.
 *  N3  Next build artefacts: /_next/static/<buildId>/ and chunk file hashes become HASH.
 *  N4  React/Radix ids («r1a», :r1a:, _r_1a_, _R_1ccnpfbb_, radix-...) become «RID».
 *  N5  Mongo ObjectIds (24 hex) become OID_n, numbered by first appearance in the page, so the
 *      snapshot does not depend on the ids a given seed produced.
 *  N6  ISO timestamps become ISO_TS.
 *  N7  Relative times ("just now", "5m ago", "3 hours ago") become REL_TIME.
 *  N8  Today's date in the app's formats becomes TODAY, and a clock time right after it HH:MM
 *      (records whose createdAt is the seed time show the day of the capture).
 *  N9  The sidebar skeleton's random width (components/ui/sidebar.tsx) becomes N%.
 *  N10 The elements carrying data-module are replaced in the DOM by <masked data-module="x">
 *      (Appendix B A1 harness rule); nothing else is masked.
 *  N11 A newline is inserted between adjacent tags (no text between them) so diffs are per element;
 *      whitespace text nodes are kept as they are.
 *  N12 HTML comments are removed (React hydration markers such as <!--$--> and <!-- --> appear or
 *      not depending on whether a boundary was re-rendered on the client).
 *  N13 Inline style attributes are re-serialised canonically ("prop: value; ...;"): the server
 *      writes "top:var(--x)" and the browser rewrites it as "top: var(--x);" once React touches it.
 *  N14 Attributes of every element are sorted by name (same reason: server JSX order vs client
 *      property-set order; the rendered element is the same).
 *  N15 Clock times ("11:07:16", "11:29 AM") become HH:MM: the admin dashboard shows a live clock
 *      and several pages print the time of the capture.
 *  N16 recharts' global id counter (recharts1-clip) becomes rechartsN-: it depends on how many
 *      charts mounted before, which hydration order changes.
 *  N17 "<n> days" becomes "N days": ages and overdue counts are computed from the seed's own
 *      timestamps and tick over within an hour of each other.
 *  N18 selected="" attributes are dropped: React sets the selected property; whether the
 *      attribute also appears depends on whether the <select> re-rendered on the client.
 *  N19 an uptime ("0d 0h 2m") becomes UPTIME and a memory figure ("156.88 MB") N MB: the
 *      platform system page prints the API process's own counters.
 *  N20 the <style id="_goober"> block (react-hot-toast's generated CSS) is emptied: its
 *      keyframe rules come out in insertion order, which varies with mount order.
 *  N21 sonner's injected <style> block is emptied for the same reason (two of them swap order).
 *  N22 hidden streamed Suspense segments (<div hidden id="S:n">) are dropped: see dropStreamedSegments.
 *  N24 px-valued stroke-dasharray attributes are dropped: recharts animates a line by its dasharray
 *      and the value left on the path (0px 0px, or the full length twice) depends on when layout ran.
 *  N23 inline animation-* style declarations are dropped: Radix Presence writes animation-duration
 *      on a tab panel while it mounts and clears it after; which state is caught is timing.
 *  N25 the <meta> elements inside <head> are sorted among themselves (each keeps a meta slot; the
 *      other head elements stay where they are). Next 16 streams the layout's metadata and React
 *      hoists it into <head> in resolution order, so `next-size-adjust` and the two `theme-color`
 *      entries swap places on a few pages from one build to the next (4 of 322 in the Brief 13
 *      integration compare, head order the only difference). The relative order of <meta>
 *      elements carries no meaning: each is a name/property plus content declaration read by key,
 *      and the HTML specification attaches no semantics to their order (the only ordering rule,
 *      charset within the first 1024 bytes, concerns the served document, not this snapshot). The
 *      set is still compared exactly: a meta added, removed or changed still differs. <link> and
 *      <style> are not reordered (stylesheet order is cascade order).
 */
function normalise(html, today = todayStrings()) {
  let s = html;
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ""); // N1
  s = s.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, "");
  s = s.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, "");
  s = s.replace(/\s+nonce="[^"]*"/g, ""); // N2
  s = s.replace(/\/_next\/static\/[^/"'\s]+\//g, "/_next/static/HASH/"); // N3
  s = s.replace(/\/_next\/static\/HASH\/[^"'\s>]+\.(js|css)/g, "/_next/static/HASH/CHUNK.$1");
  s = s.replace(/\/_next\/static\/HASH\/[^"'\s>]+\.(woff2?|ttf|otf)/g, "/_next/static/HASH/FONT.$1");
  s = s.replace(/\?dpl=[A-Za-z0-9_-]+/g, "");
  s = s.replace(/(?<![A-Za-z0-9])_[rR]_[0-9a-z]+_(?![A-Za-z0-9])/g, "«RID»"); // React 19.2 useId form (_r_1a_, _R_1ccnpfbb_)
  s = s.replace(/<!--[\s\S]*?-->/g, ""); // N12 React hydration marker comments (<!--$-->, <!--/$-->, <!-- -->)
  s = s.replace(/ style="([^"]*)"/g, (_, css) => { // N13 canonical inline style serialisation
    const decls = css.split(";").map((d) => d.trim()).filter(Boolean).map((d) => { const i = d.indexOf(":"); return i < 0 ? d : d.slice(0, i).trim() + ": " + d.slice(i + 1).trim(); });
    return decls.length ? ` style="${decls.join("; ")};"` : " style=\"\"";
  });
  // N14 attributes in alphabetical order: React writes them in JSX order on the server and in
  // property-set order when it re-renders on the client (style moves), with no visible difference.
  s = s.replace(/<([a-zA-Z][\w:-]*)((?:\s+[^\s=>"'/]+(?:=(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>/g, (m, tag, attrs, close) => {
    const list = attrs.match(/[^\s=>"'/]+(?:=(?:"[^"]*"|'[^']*'|[^\s>"']+))?/g) || [];
    if (list.length < 2) return m;
    list.sort((a, b) => a.localeCompare(b));
    return `<${tag} ${list.join(" ")}${close ? " /" : ""}>`;
  }); // N4
  s = s.replace(/:r[0-9a-z]+:/g, "«RID»");
  s = s.replace(/«r[0-9a-z]+»/g, "«RID»");
  const oids = new Map(); // N5
  s = s.replace(/\b[0-9a-f]{24}\b/g, (m) => {
    if (!oids.has(m)) oids.set(m, `OID_${oids.size + 1}`);
    return oids.get(m);
  });
  s = s.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?/g, "ISO_TS"); // N6 (also datetime-local input values)
  s = s.replace(/<style id="_goober">[\s\S]*?<\/style>/g, ""); // N20 (removed outright: its position among head elements varies too)
  s = s.replace(/<style type="text\/css">\[data-sonner-toaster\][\s\S]*?<\/style>/g, ""); // N21 (same)
  s = s.replace(/ style="([^"]*)"/g, (_, css) => { // N23 inline animation declarations (Radix Presence writes animation-duration while a tab panel mounts)
    const kept = css.split(";").map((d) => d.trim()).filter((d) => d && !/^animation(-|:)/.test(d));
    return ` style="${kept.length ? kept.join("; ") + ";" : ""}"`;
  });
  s = s.replace(/<style type="text\/css">SONNER<\/style>/g, ""); // N21 (the placeholder an earlier rule version left)
  s = s.replace(/ stroke-dasharray="[\d.]+px [\d.]+px"/g, ""); // N24 recharts draw-animation state (px dasharrays are animation, not design)
  s = dropStreamedSegments(s); // N22
  s = s.replace(/ selected=""/g, ""); // N18
  s = s.replace(/\b\d+d \d+h \d+m\b/g, "UPTIME"); // N19
  s = s.replace(/\b\d+(?:\.\d+)? (?:MB|GB|KB)\b/g, "N MB"); // N19
  s = s.replace(/\b(?:just now|\d+\s?(?:m|h|d|s) ago|\d+ (?:second|minute|hour|day|week|month|year)s? ago|in \d+ (?:second|minute|hour|day|week|month|year)s?|(?:about |over |almost |less than )?(?:a|an|\d+) (?:second|minute|hour|day|week|month|year)s? ago)\b/g, "REL_TIME"); // N7
  s = s.replace(/\b\d+ days?\b/g, "N days"); // N17 (after N7, so "in 3 days" stays REL_TIME)
  for (const t of today) s = s.replace(new RegExp(`(?<![\\w/])${escapeRe(t)}(?![\\w/])`, "g"), "TODAY"); // N8
  s = s.replace(/TODAY(,?\s*(?:at\s*)?)\d{1,2}:\d{2}(?::\d{2})?(\s?[AP]M)?/g, "TODAY$1HH:MM"); // N8
  s = s.replace(/--skeleton-width:\s*\d+%/g, "--skeleton-width:N%"); // N9
  s = s.replace(/(?<![\w:])\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?(?![\w:])/g, "HH:MM"); // N15
  s = s.replace(/recharts\d+-/g, "rechartsN-"); // N16
  s = s.replace(/>(?=<)/g, ">\n"); // N11
  s = s.replace(/\n{2,}/g, "\n"); // N11 (a removed element leaves no blank line, so renormalise equals a fresh capture)
  s = s.replace(/<head>\n([\s\S]*?)<\/head>/, (m, inner) => { // N25 (after N11: one element per line)
    const lines = inner.split("\n");
    const slots = [];
    const metas = [];
    lines.forEach((l, i) => { if (/^<meta\b[^>]*>$/.test(l)) { slots.push(i); metas.push(l); } });
    metas.sort();
    slots.forEach((i, k) => { lines[i] = metas[k]; });
    return `<head>\n${lines.join("\n")}</head>`;
  });
  return s;
}

/**
 * N22: React streams a late Suspense boundary as <div hidden id="S:n">...</div> and moves it into
 * place with an inline script; when hydration gets there first the content is client-rendered and
 * the hidden copy is left behind (seen on 2 of 322 pages in one capture). The hidden copy is
 * dropped with a tag-balanced scan, since the segment nests divs.
 */
function dropStreamedSegments(s) {
  const open = /<div hidden="" id="S:\d+">/g;
  let m;
  while ((m = open.exec(s))) {
    let depth = 1;
    const tag = /<\/?div\b[^>]*>/g;
    tag.lastIndex = m.index + m[0].length;
    let t;
    let end = -1;
    while ((t = tag.exec(s))) {
      depth += t[0].startsWith("</") ? -1 : 1;
      if (depth === 0) {
        end = t.index + t[0].length;
        break;
      }
    }
    if (end < 0) break;
    s = s.slice(0, m.index) + s.slice(end).replace(/^\n/, "");
    open.lastIndex = m.index;
  }
  return s;
}

/**
 * In the page: mask data-module subtrees (N10), re-serialise every inline style through the
 * CSSOM (N13: the server writes "#dbeafe" and "ellipse 120% 80%", the browser rewrites them as
 * "rgb(219, 234, 254)" and "120% 80%" once React has touched the element; cssText gives one form
 * for both), then serialise.
 */
async function serialise(page) {
  return page.evaluate(() => {
    const root = document.documentElement.cloneNode(true);
    for (const el of Array.from(root.querySelectorAll("[data-module]"))) {
      const m = document.createElement("masked");
      m.setAttribute("data-module", el.getAttribute("data-module") || "");
      el.replaceWith(m);
    }
    for (const el of Array.from(root.querySelectorAll("[style]"))) {
      const css = el.style && el.style.cssText;
      if (typeof css === "string") el.setAttribute("style", css);
    }
    return "<!DOCTYPE html>\n" + root.outerHTML;
  });
}

/** Waits until three consecutive serialisations 400 ms apart are identical (max ~20 s). */
/**
 * Waits until the serialised DOM is unchanged over four samples 500 ms apart (2 s), or over eight
 * (4 s) when the page holds a recharts chart: recharts animates its paths for ~1.5 s regardless of
 * prefers-reduced-motion, and under machine load a frame can stall long enough to look stable.
 */
async function settle(page) {
  let prev = await serialise(page);
  const needed = prev.includes("recharts-surface") ? 7 : 3;
  let stable = 0;
  for (let i = 0; i < 60 && stable < needed; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const cur = await serialise(page);
    if (cur === prev) stable += 1;
    else stable = 0;
    prev = cur;
  }
  return prev;
}

const CRASH_TEXT = "Application error: a client-side exception has occurred";

function classify({ html, finalUrl, httpStatus, requestedUrl }) {
  // Next 16 production: the client-exception screen is <html id="__next_error__"> ("This page couldn't load");
  // older builds print CRASH_TEXT; the dev overlay is <nextjs-portal>.
  if (/<html[^>]*\bid="__next_error__"/.test(html) || html.includes(CRASH_TEXT) || /<nextjs-portal/.test(html)) return "crash";
  if (httpStatus === 404) return "not-found";
  if (httpStatus >= 500) return `http-${httpStatus}`;
  const want = new URL(requestedUrl);
  const got = new URL(finalUrl);
  if (got.pathname !== want.pathname) return got.pathname.startsWith("/auth/") ? "redirected-to-sign-in" : "redirected";
  return "ok";
}

// ----------------------------------------------------------------------------- browser

/**
 * Sessions are cached per role under harness/.sessions (gitignored) because the API's login
 * endpoint allows 10 attempts per 15 minutes per IP (sukaan-api src/routes/authRoutes.ts) and a
 * full run signs in six roles. A cached session is verified by loading the role's root; a session
 * that has expired (the web session lasts 2 hours) is replaced by a fresh sign-in.
 */
const SESSIONS_DIR = path.join(repo, "harness", ".sessions");

async function restoreSession(context, page, roleName, role) {
  const file = path.join(SESSIONS_DIR, `${roleName}.json`);
  if (!fs.existsSync(file)) return false;
  try {
    const cookies = JSON.parse(fs.readFileSync(file, "utf8"));
    // The API token behind auth_token lives 2 hours; a capture takes up to 40 minutes, so a
    // session with less than 90 minutes left is not restored (it would expire mid-run).
    const authToken = cookies.find((c) => c.name === "auth_token");
    if (!authToken || !authToken.expires || authToken.expires * 1000 - Date.now() < 90 * 60 * 1000) return false;
    await context.setCookie(...cookies);
    await page.goto(`${WEB_URL}${role.prefix}`, { waitUntil: "load", timeout: 120000 });
    await waitReady(page);
    if (!new URL(page.url()).pathname.startsWith(role.prefix)) return false;
    return true;
  } catch {
    return false;
  }
}

async function saveSession(context, roleName) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  const cookies = await context.cookies();
  fs.writeFileSync(path.join(SESSIONS_DIR, `${roleName}.json`), JSON.stringify(cookies), "utf8");
}

/** The API bearer token of the signed-in browser session (no second login). */
async function sessionToken(page) {
  const session = await page.evaluate(() => fetch("/api/auth/session").then((r) => r.json()));
  if (!session?.accessToken) throw new Error("the web session has no accessToken");
  return session.accessToken;
}

async function signIn(page, role) {
  await page.goto(`${WEB_URL}/auth/sign-in`, { waitUntil: "load", timeout: 120000 });
  await page.waitForSelector("#email", { timeout: 60000 });
  await page.type("#email", role.email, { delay: 5 });
  await page.type("#password", PASSWORD, { delay: 5 });
  await Promise.all([
    page.waitForFunction((prefix) => location.pathname.startsWith(prefix), { timeout: 120000 }, "/dashboard"),
    page.click('button[type="submit"]'),
  ]);
  await waitReady(page);
  const where = new URL(page.url()).pathname;
  if (!where.startsWith(role.prefix)) throw new Error(`${role.email} landed on ${where}, expected ${role.prefix}`);
}

async function newRolePage(browser) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }]);
  await page.emulateTimezone("Africa/Mogadishu");
  await page.setExtraHTTPHeaders({ "Accept-Language": "en-US,en;q=0.9" });
  page.setDefaultTimeout(90000);
  // Native dialogs (confirm/alert) would hang a capture.
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  // Network quiet is measured INSIDE the page, not with puppeteer's request events: the app's
  // API calls are cross-origin (web 3100 -> API 4100) and Chromium reports each CORS fetch twice
  // to the DevTools protocol, one of which never "finishes", so waitForNetworkIdle times out on
  // every page. window.fetch and XMLHttpRequest are wrapped before any script runs; a router
  // prefetch (header Next-Router-Prefetch; the production build prefetches every visible <Link>)
  // is not counted, a navigation fetch (a client-side redirect) is.
  await page.evaluateOnNewDocument(() => {
    const w = window;
    w.__harness = { pending: 0, count: 0, lastErrorAt: 0 };
    const isPrefetch = (input, init) => {
      try {
        const h = new Headers(init && init.headers ? init.headers : input instanceof Request ? input.headers : undefined);
        return h.has("next-router-prefetch") || h.get("purpose") === "prefetch";
      } catch {
        return false;
      }
    };
    const origFetch = w.fetch;
    w.fetch = function (input, init) {
      if (isPrefetch(input, init)) return origFetch.call(this, input, init);
      w.__harness.pending += 1;
      w.__harness.count += 1;
      return origFetch
        .call(this, input, init)
        .then(
          (res) => {
            if (res && res.status >= 400) w.__harness.lastErrorAt = Date.now();
            return res;
          },
          (err) => {
            // A 500 without CORS headers rejects the fetch instead of resolving; React Query retries it the same way.
            w.__harness.lastErrorAt = Date.now();
            throw err;
          },
        )
        .finally(() => {
          w.__harness.pending -= 1;
        });
    };
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (...args) {
      w.__harness.pending += 1;
      w.__harness.count += 1;
      this.addEventListener("loadend", () => {
        w.__harness.pending -= 1;
      }, { once: true });
      return origSend.apply(this, args);
    };
  });
  return { context, page };
}

const readTracker = (page) => page.evaluate(() => (window.__harness ? { ...window.__harness } : { pending: 0, count: 0, lastErrorAt: 0 })).catch(() => ({ pending: 0, count: 0, lastErrorAt: 0 }));

// Readiness after an error (React Query retries a failed read three times, with 1 s, 2 s and 4 s
// pauses, so the final error state arrives 7 s plus four round trips after the first failure):
const POST_ERROR_QUIET_MS = 8000; // quiet needed after an error response (was 5 s: two report pages were still taken between attempts)
const POST_ERROR_WINDOW_MS = 20000; // for how long after the last error response the longer quiet applies (was 10 s)
const READY_DEADLINE_MS = 40000; // a page with no failed request
const READY_DEADLINE_AFTER_ERROR_MS = 90000; // a page whose read failed: a slow 500 (the meter-readings report takes seconds per attempt) needs the whole retry chain to finish

async function waitQuiet(page, idleMs, clock) {
  let quietSince = null;
  while (Date.now() < clock.deadline) {
    const t = await readTracker(page);
    // After an error response React Query retries with 1 s, 2 s and 4 s pauses (three times by
    // default); a one-second quiet window would take the page between two attempts, and the
    // 40 s deadline would take a slow failing report before its last attempt (Brief 13 run 2:
    // admin/reports/meter-readings and manager/notifications/sms-logs, R9-33 and R9-34).
    if (t.lastErrorAt) clock.deadline = Math.max(clock.deadline, clock.t0 + READY_DEADLINE_AFTER_ERROR_MS);
    const need = t.lastErrorAt && Date.now() - t.lastErrorAt < POST_ERROR_WINDOW_MS ? Math.max(idleMs, POST_ERROR_QUIET_MS) : idleMs;
    if (t.pending === 0) {
      quietSince ??= Date.now();
      if (Date.now() - quietSince >= need) return true;
    } else quietSince = null;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

/**
 * Page readiness: after `load`, wait until no non-prefetch request has been in flight for a
 * second, then until the DOM stays unchanged over three samples; if any request started while
 * the DOM was settling (a dependent query, a late fetch, a client-side redirect) do both again.
 * Bounded at 40 s (90 s once a request has failed, so the retry chain can end in its final error
 * state), after which the page is taken as it is (the determinism run would show it).
 */
async function waitReady(page) {
  const t0 = Date.now();
  const clock = { t0, deadline: t0 + READY_DEADLINE_MS };
  const trace = [];
  for (;;) {
    const quiet = await waitQuiet(page, 1000, clock);
    const deadline = clock.deadline;
    const tq = Date.now() - t0;
    const before = (await readTracker(page)).count;
    const html = await settle(page);
    const after = (await readTracker(page)).count;
    trace.push(`quiet=${quiet}@${tq}ms settled@${Date.now() - t0}ms requests+${after - before}`);
    if (after === before || Date.now() > deadline) {
      if (process.env.HARNESS_DEBUG) console.log(`    [ready ${Date.now() - t0}ms] ${trace.join(" | ")}`);
      return html;
    }
  }
}

async function capturePage(page, url) {
  let httpStatus = 0;
  const resp = await page.goto(url, { waitUntil: "load", timeout: 120000 });
  if (resp) httpStatus = resp.status();
  const html = await waitReady(page);
  return { html, finalUrl: page.url(), httpStatus };
}

// ----------------------------------------------------------------------------- capture

function fileFor(outDir, roleName, slug) {
  return path.join(outDir, roleName, `${slug.replace(/\//g, "__")}.html`);
}

async function runRole(browser, roleName, role, routes, outDir, today, log, opts, tokens) {
  const result = { email: role.email, routes: {} };
  const { context, page } = await newRolePage(browser);
  try {
    if (!opts.freshLogin && (await restoreSession(context, page, roleName, role))) log(`[${roleName}] session restored for ${role.email}; ${routes.length} routes`);
    else {
      await signIn(page, role);
      await saveSession(context, roleName);
      log(`[${roleName}] signed in as ${role.email}; ${routes.length} routes`);
    }
    const token = await sessionToken(page);
    tokens.resolve(roleName, token);
    // The manager portal re-exports admin pages; where the manager API has no list, ids come from the admin API.
    const fallback = roleName === "manager" ? makeApiCtx(await tokens.get("admin"), ROLES.admin.apiBase) : null;
    let ctx = makeApiCtx(token, role.apiBase, fallback);
    // A session that expires mid-run (the page lands on /auth/sign-in) is renewed once per page.
    const captureWithSession = async (url) => {
      let cap = await capturePage(page, url);
      if (classify({ ...cap, requestedUrl: url }) === "redirected-to-sign-in") {
        log(`[${roleName}] session expired; signing in again`);
        await signIn(page, role);
        await saveSession(context, roleName);
        ctx = makeApiCtx(await sessionToken(page), role.apiBase, fallback);
        cap = await capturePage(page, url);
      }
      return cap;
    };
    for (const route of routes) {
      const rel = route.pattern.slice(role.prefix.length).replace(/^\//, "");
      let instances;
      if (/\[/.test(route.pattern)) {
        const r = await resolveInstances(rel, ctx);
        if (!Array.isArray(r)) {
          result.routes[slugFor(route.pattern, role.prefix)] = { pattern: route.pattern, status: "unfillable", reason: r.unfillable };
          log(`[${roleName}] UNFILLABLE ${route.pattern}: ${r.unfillable}`);
          continue;
        }
        instances = r;
      } else instances = [{ variant: null, params: {}, label: null, source: null }];
      for (const inst of instances) {
        const url = WEB_URL + route.pattern.replace(/\[([^\]]+)\]/g, (_, p) => encodeURIComponent(inst.params[p]));
        const slug = slugFor(route.pattern, role.prefix, inst.variant);
        if (opts.skipExisting && fs.existsSync(fileFor(outDir, roleName, slug))) continue;
        let cap;
        try {
          cap = await captureWithSession(url);
        } catch (err) {
          result.routes[slug] = { pattern: route.pattern, url, params: inst.params, label: inst.label, status: "capture-error", reason: String(err.message || err) };
          log(`[${roleName}] CAPTURE ERROR ${url}: ${err.message}`);
          continue;
        }
        const kind = classify({ ...cap, requestedUrl: url });
        const status = kind === "crash" ? (opts.mode === "capture" ? "crash-at-baseline" : "crash") : kind;
        const normalised = normalise(cap.html, today);
        const hash = createHash("sha256").update(normalised).digest("hex");
        const file = fileFor(outDir, roleName, slug);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, normalised, "utf8");
        const entry = { pattern: route.pattern, url, params: inst.params, label: inst.label, idSource: inst.source, status, httpStatus: cap.httpStatus, hash, file: path.relative(repo, file).replace(/\\/g, "/") };
        if (kind !== "ok" && kind !== "crash") entry.finalPath = new URL(cap.finalUrl).pathname;
        result.routes[slug] = entry;
        if (opts.shotsFor && opts.shotsFor.has(`${roleName}/${slug}`)) {
          const shot = path.join(opts.shots, roleName, `${slug.replace(/\//g, "__")}.png`);
          fs.mkdirSync(path.dirname(shot), { recursive: true });
          await page.screenshot({ path: shot, fullPage: true });
          entry.screenshot = path.relative(repo, shot).replace(/\\/g, "/");
        }
        log(`[${roleName}] ${status.padEnd(18)} ${route.pattern}${inst.variant ? " @" + inst.variant : ""}${inst.label ? "  (" + inst.label + ")" : ""}`);
      }
    }
  } finally {
    await context.close().catch(() => {});
  }
  return result;
}

async function capture(opts, log) {
  const routes = enumerateRoutes();
  const roleNames = opts.roles || Object.keys(ROLES);
  fs.mkdirSync(opts.out, { recursive: true });
  const today = todayStrings();
  const manifest = { webUrl: WEB_URL, capturedAt: new Date().toISOString(), commit: null, roles: {}, unfillablePortals: {} };
  try {
    const { execFileSync } = await import("node:child_process");
    manifest.commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
    manifest.dirty = execFileSync("git", ["status", "--porcelain", "--", ":!harness"], { cwd: repo, encoding: "utf8" }).trim().length > 0;
  } catch {
    /* not a git checkout */
  }
  for (const [portal, reason] of Object.entries(PORTALS_WITHOUT_LOGIN)) {
    manifest.unfillablePortals[portal] = { reason, routes: routes.filter((r) => r.portal === portal).map((r) => r.pattern) };
  }

  // Tokens shared between roles (the manager's fallback needs the admin's). A role that is not part
  // of this run is signed in through the API once.
  const pending = new Map();
  const tokens = {
    resolve(name, token) {
      if (!pending.has(name)) pending.set(name, {});
      const p = pending.get(name);
      p.value = token;
      p.ready?.(token);
    },
    get(name) {
      if (!pending.has(name)) pending.set(name, {});
      const p = pending.get(name);
      if (p.value) return Promise.resolve(p.value);
      if (!roleNames.includes(name)) return apiLogin(ROLES[name].email).then((t) => (p.value = t));
      return new Promise((ready) => (p.ready = ready));
    },
  };
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"] });
  try {
    // Roles run in parallel (one browser context each) up to --parallel at a time (memory).
    const queue = [...roleNames];
    const results = [];
    const worker = async () => {
      for (let roleName = queue.shift(); roleName; roleName = queue.shift()) {
        const role = ROLES[roleName];
        if (!role) throw new Error(`unknown role ${roleName}`);
        const mine = routes.filter((r) => r.portal === role.portal && (!opts.only || opts.only.some((o) => r.pattern.includes(o))));
        // Only this role's folder is rewritten, so a partial --roles capture keeps the others
        // (and --keep / --skip-existing keep the role's other pages too).
        if (!opts.keep && !opts.skipExisting) fs.rmSync(path.join(opts.out, roleName), { recursive: true, force: true });
        results.push([roleName, await runRole(browser, roleName, role, mine, opts.out, today, log, opts, tokens)]);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.parallel || roleNames.length, roleNames.length)) }, worker));
    for (const [roleName, r] of results) manifest.roles[roleName] = r;
  } finally {
    await browser.close();
  }
  // Keep the other roles' entries from a previous manifest when only some roles were captured.
  const manifestPath = path.join(opts.out, "manifest.json");
  if ((opts.roles || opts.keep || opts.skipExisting) && fs.existsSync(manifestPath)) {
    const old = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    for (const [k, v] of Object.entries(old.roles || {})) {
      if (!manifest.roles[k]) manifest.roles[k] = v;
      else if (opts.keep || opts.skipExisting) manifest.roles[k].routes = { ...v.routes, ...manifest.roles[k].routes };
    }
  }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return manifest;
}

function summarise(manifest) {
  const lines = [];
  for (const [roleName, r] of Object.entries(manifest.roles)) {
    const counts = {};
    for (const e of Object.values(r.routes)) counts[e.status] = (counts[e.status] || 0) + 1;
    lines.push(`  ${roleName.padEnd(9)} ${Object.values(r.routes).length} pages: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  }
  return lines.join("\n");
}

// ----------------------------------------------------------------------------- compare

/** Minimal line diff (Myers would be nicer; this is an LCS over lines, enough for a page). */
function unifiedDiff(aText, bText, aName, bName, context = 2) {
  const a = aText.split("\n"), b = bText.split("\n");
  // Trim common prefix/suffix to keep the LCS small.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const A = a.slice(start, endA), B = b.slice(start, endB);
  const n = A.length, m = B.length;
  const MAX = 4000;
  let ops;
  if (n * m > MAX * MAX) {
    ops = [...A.map((l) => ["-", l]), ...B.map((l) => ["+", l])];
  } else {
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    ops = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { ops.push([" ", A[i]]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(["-", A[i++]]);
      else ops.push(["+", B[j++]]);
    }
    while (i < n) ops.push(["-", A[i++]]);
    while (j < m) ops.push(["+", B[j++]]);
  }
  const out = [`--- ${aName}`, `+++ ${bName}`];
  const pre = a.slice(Math.max(0, start - context), start).map((l) => ` ${l}`);
  const post = a.slice(endA, Math.min(a.length, endA + context)).map((l) => ` ${l}`);
  out.push(`@@ -${start + 1 - pre.length},${endA - start + pre.length + post.length} +${start + 1 - pre.length},${endB - start + pre.length + post.length} @@`);
  out.push(...pre, ...ops.map(([k, l]) => `${k}${l}`), ...post);
  return out.join("\n");
}

async function compare(opts, log) {
  const baselinePath = path.join(opts.baseline, "manifest.json");
  if (!fs.existsSync(baselinePath)) {
    console.error(`no baseline manifest at ${baselinePath}; run capture first`);
    process.exit(2);
  }
  const base = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  const shotsFor = new Set();
  if (opts.shots) {
    for (const [roleName, r] of Object.entries(base.roles)) for (const [slug, e] of Object.entries(r.routes)) if (e.status === "crash-at-baseline") shotsFor.add(`${roleName}/${slug}`);
  }
  fs.rmSync(opts.out, { recursive: true, force: true });
  const cur = await capture({ ...opts, mode: "compare", shotsFor }, log);

  const renames = opts.renames || [];
  const report = { identical: 0, identicalRenormalised: 0, maskedOnly: [], renames: renames.map(([from, to]) => ({ from, to, pages: 0 })), differing: [], crashFixed: [], stillCrashing: [], statusChanged: [], missing: [], extra: [], unfillable: 0 };
  const diffDir = path.join(path.dirname(opts.out), "diffs");
  fs.rmSync(diffDir, { recursive: true, force: true });
  const roleNames = opts.roles || Object.keys(base.roles);
  // The baseline page as the current rules see it: CRLF from a Windows checkout removed, every
  // normalisation rule re-applied (idempotent; a rule added since the capture takes effect), then
  // the declared substitutions. The hash of that text is what the current page must equal.
  const baseToday = todayStrings(new Date(base.capturedAt));
  const readLf = (file) => fs.readFileSync(path.join(repo, file), "utf8").replace(/\r\n?/g, "\n");
  const baselineText = (file) => {
    let text = normalise(readLf(file), baseToday);
    renames.forEach(([from, to], i) => {
      if (text.includes(from)) { report.renames[i].pages += 1; text = text.split(from).join(to); }
    });
    return text;
  };
  const sha = (text) => createHash("sha256").update(text).digest("hex");
  // N10's placeholders: a masked element serialises as <masked data-module="x"></masked>, two lines after N11.
  const withoutMasks = (text) => text.split("\n").filter((l) => !/^<masked data-module="[^"]*">$/.test(l) && l !== "</masked>").join("\n");
  for (const roleName of roleNames) {
    const b = base.roles[roleName]?.routes || {};
    const c = cur.roles[roleName]?.routes || {};
    for (const [slug, be] of Object.entries(b)) {
      if (opts.only && !opts.only.some((o) => be.pattern.includes(o))) continue; // a partial compare (trials, the catch proof)
      const ce = c[slug];
      const name = `${roleName}/${slug}`;
      if (!ce) { report.missing.push(name); continue; }
      if (be.status === "unfillable") {
        if (ce.status !== "unfillable") report.statusChanged.push(`${name}: unfillable -> ${ce.status}`);
        else report.unfillable += 1;
        continue;
      }
      if (be.status === "crash-at-baseline") {
        if (ce.status === "crash") report.stillCrashing.push(name);
        else report.crashFixed.push(`${name}: now ${ce.status}${ce.screenshot ? " (" + ce.screenshot + ")" : ""}`);
        continue;
      }
      if (ce.status !== be.status) { report.statusChanged.push(`${name}: ${be.status} -> ${ce.status}`); continue; }
      if (ce.hash === be.hash) { report.identical += 1; continue; }
      const aText = baselineText(be.file);
      const bText = readLf(ce.file);
      if (sha(aText) === sha(bText)) { report.identicalRenormalised += 1; continue; }
      if (withoutMasks(aText) === withoutMasks(bText)) { report.maskedOnly.push(name); continue; }
      const diff = unifiedDiff(aText, bText, be.file, ce.file);
      const diffFile = path.join(diffDir, roleName, `${slug.replace(/\//g, "__")}.diff`);
      fs.mkdirSync(path.dirname(diffFile), { recursive: true });
      fs.writeFileSync(diffFile, diff + "\n", "utf8");
      report.differing.push({ name, diffFile: path.relative(repo, diffFile).replace(/\\/g, "/"), diff });
    }
    for (const slug of Object.keys(c)) if (!b[slug]) report.extra.push(`${roleName}/${slug}`);
  }

  console.log("\nharness compare: baseline " + (base.commit || "?").slice(0, 12) + (base.dirty ? " (dirty)" : "") + " vs current " + (cur.commit || "?").slice(0, 12) + (cur.dirty ? " (dirty)" : ""));
  console.log(`  identical: ${report.identical}; identical once the baseline is re-normalised${renames.length ? " and the declared substitutions applied" : ""}: ${report.identicalRenormalised}; masked-only (differs by the data-module placeholders alone): ${report.maskedOnly.length}; unfillable both times: ${report.unfillable}`);
  for (const r of report.renames) console.log(`  declared substitution "${r.from}" => "${r.to}" applied on ${r.pages} baseline page(s)`);
  if (report.maskedOnly.length) { console.log(`  masked-only (${report.maskedOnly.length}):`); for (const x of report.maskedOnly) console.log(`    ${x}`); }
  if (report.crashFixed.length) { console.log(`  crash-at-baseline now rendering (${report.crashFixed.length}):`); for (const x of report.crashFixed) console.log(`    ${x}`); }
  if (report.stillCrashing.length) { console.log(`  crash-at-baseline STILL CRASHING (${report.stillCrashing.length}):`); for (const x of report.stillCrashing) console.log(`    ${x}`); }
  if (report.statusChanged.length) { console.log(`  STATUS CHANGED (${report.statusChanged.length}):`); for (const x of report.statusChanged) console.log(`    ${x}`); }
  if (report.missing.length) { console.log(`  MISSING from current (${report.missing.length}):`); for (const x of report.missing) console.log(`    ${x}`); }
  if (report.extra.length) { console.log(`  new pages not in baseline (${report.extra.length}, informational):`); for (const x of report.extra) console.log(`    ${x}`); }
  if (report.differing.length) {
    console.log(`  DIFFERENT (${report.differing.length}):`);
    for (const d of report.differing) {
      console.log(`\n  ==== ${d.name}  (full diff: ${d.diffFile})`);
      const lines = d.diff.split("\n");
      console.log(lines.slice(0, 60).map((l) => "    " + l).join("\n"));
      if (lines.length > 60) console.log(`    ... ${lines.length - 60} more lines`);
    }
  }
  const failed = report.differing.length || report.statusChanged.length || report.missing.length || (report.stillCrashing.length && !opts.allowCrash);
  console.log(failed ? "\nharness compare: FAIL" : "\nharness compare: OK");
  fs.writeFileSync(path.join(path.dirname(opts.out), "report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  return failed ? 1 : 0;
}

// ----------------------------------------------------------------------------- main

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const log = (m) => console.log(m);
  if (opts.mode === "renormalise") {
    // Re-apply normalise() to an existing capture (every rule is a deterministic, idempotent
    // transform of the serialised page), and refresh the hashes. Used when a rule is added after a
    // capture, so the capture need not be repeated.
    const manifestPath = path.join(opts.out, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const today = todayStrings(new Date(manifest.capturedAt));
    let n = 0, changed = 0;
    for (const r of Object.values(manifest.roles)) for (const e of Object.values(r.routes)) {
      if (!e.file) continue;
      const file = path.join(repo, e.file);
      if (!fs.existsSync(file)) continue; // a page an interrupted capture never reached
      const before = fs.readFileSync(file, "utf8");
      const after = normalise(before, today);
      const hash = createHash("sha256").update(after).digest("hex");
      n += 1;
      if (after !== before) { changed += 1; fs.writeFileSync(file, after, "utf8"); }
      e.hash = hash;
    }
    manifest.renormalisedAt = new Date().toISOString();
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
    console.log(`renormalise ${path.relative(repo, opts.out)}: ${n} pages, ${changed} changed`);
    process.exit(0);
  }
  // Both servers must answer before anything is captured.
  for (const [name, url] of [["web", `${WEB_URL}/auth/sign-in`], ["API", `${API_URL}/health`]]) {
    const ok = await fetch(url).then((r) => r.ok).catch(() => false);
    if (!ok) {
      console.error(`${name} does not answer at ${url} (HARNESS_WEB_URL / HARNESS_API_URL)`);
      process.exit(2);
    }
  }
  if (opts.mode === "capture") {
    const manifest = await capture({ ...opts, mode: "capture" }, log);
    console.log(`\nharness capture -> ${path.relative(repo, opts.out)} (${manifest.commit?.slice(0, 12)}${manifest.dirty ? ", dirty tree" : ""})`);
    console.log(summarise(manifest));
    const errors = Object.values(manifest.roles).flatMap((r) => Object.values(r.routes)).filter((e) => e.status === "capture-error");
    process.exit(errors.length ? 1 : 0);
  }
  process.exit(await compare(opts, log));
}

// The rules are importable for offline checks (harness/normalise-check.mjs); main runs only as a script.
// The walk is importable too (harness/density-sweep.mjs reuses the enumeration, sign-in and waiting): exports only, no behaviour change.
export { normalise, todayStrings, ROLES, WEB_URL, API_URL, PORTALS_WITHOUT_LOGIN, enumerateRoutes, slugFor, resolveInstances, makeApiCtx, apiLogin, newRolePage, restoreSession, saveSession, signIn, sessionToken, waitReady, classify };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(2);
  });
}
