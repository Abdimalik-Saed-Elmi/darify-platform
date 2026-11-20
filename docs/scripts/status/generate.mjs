#!/usr/bin/env node
/**
 * Generates docs/status/index.html from the repository. The page is generated, never hand-written.
 *
 *   node scripts/status/generate.mjs            (run from the docs repo root, C:\dev\sukaan property)
 *
 * Plain Node (no dependencies, no server). It reads:
 *   - the docs under docs/ (plans, findings, questions, the runbook, the bake log);
 *   - read-only, the local git refs of the api and web checkouts, if they are there
 *     (git for-each-ref / rev-list / log, nothing that writes). A missing checkout shows "unknown".
 * Where a fact cannot be parsed reliably it shows "unparsed: <file>" instead of guessing, and the
 * list of everything unparsed is printed at the foot of the page and on stdout.
 *
 * ADR-049 (2026-11-07): this system has no production. When docs/decisions/ADR-049-*.md exists, the
 * headline says so, and the predecessor system's deploy history (DEPLOY-PATH, the bake log, the
 * droplet runbook's server steps) is shown as the predecessor's, collapsed, never as this system's
 * state. The page then leads with what is built and what is on the integration line
 * (`phase-0/boundaries`), from the local git refs. Without ADR-049 the page behaves as before.
 *
 * Override a checkout with STATUS_API_REPO, STATUS_WEB_REPO, STATUS_LIVE_API_REPO, STATUS_LIVE_WEB_REPO
 * (a path, or "none" to treat it as absent). STATUS_OUT writes the page somewhere else.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DOCS = process.env.STATUS_DOCS ? path.resolve(process.env.STATUS_DOCS) : path.join(ROOT, "docs"); // STATUS_DOCS: test only
const OUT = process.env.STATUS_OUT ? path.resolve(process.env.STATUS_OUT) : path.join(DOCS, "status", "index.html");
const NOW = new Date();

// ---------------------------------------------------------------- helpers
const unparsed = [];
function miss(rel, what) {
  unparsed.push({ rel, what });
  return { unparsed: true, text: `unparsed: ${rel}`, rel, what };
}
const isMiss = (v) => v && typeof v === "object" && v.unparsed;

function read(rel) {
  try {
    return fs.readFileSync(path.join(DOCS, rel), "utf8").replace(/\r\n/g, "\n");
  } catch {
    return null;
  }
}
const exists = (rel) => fs.existsSync(path.join(DOCS, rel));

// ADR-049: no production. Its presence re-points the whole page (see the file comment).
const ADR049_REL = "decisions/ADR-049-no-production-re-baseline.md";
const ADR049 = read(ADR049_REL);
const NO_PRODUCTION = ADR049 !== null;
const ADR049_DATE = ADR049 ? (ADR049.match(/\*\*Date:\*\*\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || null : null;

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Minimal inline markdown: `code`, **bold**, ~~strike~~; everything else escaped. */
function md(s) {
  if (isMiss(s)) return `<span class="unparsed">${esc(s.text)}</span>`;
  let h = esc(s);
  h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
  h = h.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  h = h.replace(/~~([^~]+)~~/g, "<s>$1</s>");
  return h;
}
const plain = (s) => String(s ?? "").replace(/\*\*/g, "").replace(/`/g, "").replace(/~~[^~]*~~/g, "").trim();
const clip = (s, n = 140) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const firstDate = (s) => (String(s).match(/\d{4}-\d{2}-\d{2}/) || [])[0];
const daysBetween = (a, b) => Math.floor((Date.parse(b) - Date.parse(a)) / 86400000);
const today = () => {
  const d = new Date(NOW.getTime() + 3 * 3600000); // East Africa Time, the owner's clock
  return d.toISOString().slice(0, 10);
};

/** Markdown pipe tables: [{ line, header: [..], rows: [[..]], heading }]. */
function tables(text) {
  const out = [];
  const lines = text.split("\n");
  let heading = "";
  for (let i = 0; i < lines.length; i++) {
    if (/^#{1,6} /.test(lines[i])) heading = lines[i].replace(/^#+ /, "");
    if (/^\|.*\|\s*$/.test(lines[i]) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const t = { line: i + 1, header: cells(lines[i]), rows: [], heading };
      i += 2;
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) t.rows.push(cells(lines[i++]));
      i--;
      out.push(t);
    }
  }
  return out;
}
function cells(line) {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const out = [];
  let cur = "";
  let tick = false;
  for (const ch of inner) {
    if (ch === "`") tick = !tick;
    if (ch === "|" && !tick) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
const col = (t, re) => t.header.findIndex((h) => re.test(plain(h)));
/** The lines of the section under the first heading matching `re`, up to the next heading of the same or higher level. */
function section(text, re) {
  const lines = text.split("\n");
  const i = lines.findIndex((l) => /^#{1,6} /.test(l) && re.test(l));
  if (i < 0) return null;
  const level = lines[i].match(/^#+/)[0].length;
  let j = i + 1;
  while (j < lines.length && !(new RegExp(`^#{1,${level}} `).test(lines[j]))) j++;
  return lines.slice(i, j).join("\n");
}

// ---------------------------------------------------------------- git (read-only)
function git(dir, args) {
  try {
    return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 20000 }).trim();
  } catch {
    return null;
  }
}
/** First candidate that is a git checkout whose origin names `expect`. Never prints the URL (it may hold a token). */
function findRepo(envName, candidates, expect) {
  if (process.env[envName] === "none") return null; // treat the checkout as absent
  const list = [process.env[envName], ...candidates].filter(Boolean);
  for (const dir of list) {
    if (!fs.existsSync(dir)) continue;
    const url = git(dir, ["remote", "get-url", "origin"]);
    if (url && url.includes(expect)) return { dir, name: expect };
  }
  return null;
}
const REPOS = {
  // The worktrees under C:\dev\sukaan-wt share one repository whose refs every push updates; Backend is a
  // separate clone whose remote refs are only as fresh as its last fetch, so it is the fallback.
  api: findRepo("STATUS_API_REPO", ["C:/dev/sukaan-wt/three-base", path.join(ROOT, "Backend")], "sukaan-api"),
  web: findRepo("STATUS_WEB_REPO", [path.join(ROOT, "Frontend"), "C:/dev/sukaan-wt/tier1-web"], "sukaan-web"),
  liveApi: findRepo("STATUS_LIVE_API_REPO", ["C:/dev/sukaan-wt/live-api", "C:/dev/property-management-system"], "server-skyproperty"),
  liveWeb: findRepo("STATUS_LIVE_WEB_REPO", ["C:/dev/sukaan-wt/live-web"], "fr-skyproperty"),
};
function refs(repo) {
  if (!repo) return null;
  const outp = git(repo.dir, ["for-each-ref", "--format=%(refname:short)\t%(objectname:short)\t%(committerdate:short)", "refs/remotes/origin"]);
  if (outp === null) return null;
  const m = new Map();
  for (const l of outp.split("\n").filter(Boolean)) {
    const [ref, sha, date] = l.split("\t");
    m.set(ref.replace(/^origin\//, ""), { sha, date });
  }
  return m;
}
const REFS = Object.fromEntries(Object.entries(REPOS).map(([k, r]) => [k, refs(r)]));
function commitInfo(repoKey, rev) {
  const r = REPOS[repoKey];
  if (!r) return null;
  const l = git(r.dir, ["log", "-1", "--format=%h\t%cI\t%s", rev]);
  if (!l) return null;
  const [sha, date, subject] = l.split("\t");
  return { sha, date, subject };
}
function aheadCount(repoKey, from, to) {
  const r = REPOS[repoKey];
  if (!r) return null;
  const n = git(r.dir, ["rev-list", "--count", `${from}..${to}`]);
  return n === null ? null : Number(n);
}
/** The first commit on `branch` after `rev`, oldest first. */
function firstAfter(repoKey, rev, branch) {
  const r = REPOS[repoKey];
  if (!r) return null;
  const l = git(r.dir, ["log", "--reverse", "--format=%h\t%cI", `${rev}..${branch}`]);
  if (!l) return null;
  const [sha, date] = l.split("\n")[0].split("\t");
  return { sha, date };
}
const refCell = (repoKey, branch) => {
  const m = REFS[repoKey];
  if (!REPOS[repoKey]) return "unknown (no checkout)";
  if (!m) return "unknown (git failed)";
  const r = m.get(branch);
  return r ? `pushed @ ${r.sha} (${r.date})` : "not on origin";
};

// ---------------------------------------------------------------- 1. deploys
function parseDeploys() {
  const rel = "findings/DEPLOY-PATH.md";
  const t = read(rel);
  if (!t) return miss(rel, "deploy history (file missing)");
  const tab = tables(t).find((x) => col(x, /^When/) >= 0 && col(x, /^Result/) >= 0);
  if (!tab) return miss(rel, "deploy history table");
  const iw = col(tab, /^When/), ic = col(tab, /^Commit/), ir = col(tab, /^Result/), is = col(tab, /stopped/i);
  const rows = tab.rows.map((r) => ({ when: r[iw], commit: r[ic], result: plain(r[ir]), stopped: r[is] }));
  let last = -1;
  rows.forEach((r, i) => { if (/success/i.test(r.result)) last = i; });
  if (last < 0) return miss(rel, "last successful deploy");
  const after = rows.slice(last + 1);
  const failed = after.filter((r) => /fail/i.test(r.result));
  const success = rows[last];
  const commit = (success.commit.match(/`([0-9a-f]{7,})`/g) || []).pop()?.replace(/`/g, "");
  const failSince = failed.length ? firstDate(failed[0].when) : null;
  const failCommits = failed.flatMap((r) => (r.commit.match(/`([0-9a-f]{7,})`/g) || []).map((c) => c.replace(/`/g, "")));
  const inferred = (t.match(/\*\*\[I\]\*\*[^\n]*droplet checkout is probably at \*\*`([0-9a-f]+)`\*\*/) || [])[1];
  return {
    rel,
    lastSuccess: { date: firstDate(success.when), when: plain(success.when), commit },
    failSince,
    failCount: failCommits.length,
    failReason: failed.length ? plain(failed[failed.length - 1].stopped) : null,
    stillFailing: failed.length > 0 && failed.length === after.length,
    inferredHead: inferred || null,
  };
}
function parseBake() {
  const rel = "plans/TIER-1-bake-log.md";
  const t = read(rel);
  if (!t) return miss(rel, "bake log (file missing)");
  const tab = tables(t).find((x) => /Post-deploy/i.test(x.heading) && col(x, /^Observed/) >= 0);
  if (!tab) return miss(rel, "post-deploy observed refusals table");
  const io = col(tab, /^Observed/);
  const observed = tab.rows.filter((r) => (r[io] || "").replace(/[\s|]/g, "").length > 0).length;
  const start = (t.match(/\*\*Bake clock start\*\*[^\n]*?:\s*([^\n]*)/) || [])[1] || "";
  return { rel, probes: tab.rows.length, observed, clockStarted: /\d{4}-\d{2}-\d{2}/.test(start) };
}

// ---------------------------------------------------------------- 2. runbook (owner's items, in order)
function parseRunbook() {
  const rel = "ops/DROPLET-RUNBOOK.md";
  const t = read(rel);
  if (!t) return miss(rel, "runbook (file missing)");
  const tab = tables(t).find((x) => /checklist/i.test(x.heading) && col(x, /^Step$/) >= 0);
  if (!tab) return miss(rel, "the one-screen checklist table");
  // ADR-049's superseded header names the steps that are still live ("Still live: steps 5, 6, 10 and 11 (...) and step 9 (...)").
  let liveSteps = null;
  const superseded = /^> \*\*Superseded/m.test(t);
  if (superseded) {
    const live = (t.match(/\*\*Still live:\*\*([\s\S]*?)(?:Execute nothing|\n)/) || [])[1];
    const nums = live ? [...live.matchAll(/\bsteps?\s+((?:\d+(?:,\s*|\s+and\s+)?)+)/g)].flatMap((m) => m[1].match(/\d+/g) || []) : [];
    if (nums.length) liveSteps = new Set(nums.map(Number));
    else miss(rel, "the still-live steps in the superseded header");
  }
  const is = col(tab, /^Step$/), il = col(tab, /^Label$/), iw = col(tab, /^Where$/), it = col(tab, /^Time$/);
  const items = [];
  let part = "";
  for (const r of tab.rows) {
    const box = r[0];
    const step = r[is] || "";
    if (/^\*\*Part/.test(box) || (!box && /^\*\*Part/.test(step))) {
      part = plain(box || step);
      continue;
    }
    if (/Total/.test(plain(step))) continue;
    if (!step) continue;
    const done = /☑|✅|\[x\]|✔/i.test(box);
    const stepText = plain(step).replace(/^\*\*|\*\*$/g, "");
    const n = Number((stepText.match(/^(\d+)/) || [])[1]);
    items.push({ part, done, n: Number.isFinite(n) ? n : null, step: stepText, label: plain(r[il] || ""), where: plain(r[iw] || ""), time: plain(r[it] || "") });
  }
  return { rel, items, superseded, liveSteps };
}

// ---------------------------------------------------------------- 3. deployed vs built
/** ADR-049: what is built (spike lines, from git) versus what is on the integration line `phase-0/boundaries`. */
function builtVsIntegrationLine() {
  const rows = [];
  const api = REPOS.api;
  const ref = (b) => (REFS.api ? REFS.api.get(b) : null);
  const cell = (b, ifMissing = "not on origin") => (!api ? "unknown (no sukaan-api checkout)" : !REFS.api ? "unknown (git failed)" : ref(b) ? `\`${ref(b).sha}\` (${ref(b).date})` : ifMissing);
  const contract = read("briefs/BRIEF-11-contracts.md");
  const lineDef = contract ? (contract.match(/\*\*O-1\.[^\n]*/) || [])[0] : null;
  rows.push({ what: "Integration line: `phase-0/boundaries` (sukaan-api)", value: `${cell("phase-0/boundaries", "**not on origin yet**: Brief 11 section 4 cuts it")}${lineDef ? `; ${clip(plain(lineDef.replace(/^\*\*O-1\.\*\*\s*/, "")), 160)}` : ""}`, src: "git: sukaan-api" + (contract ? ", briefs/BRIEF-11-contracts.md" : "") });
  const built = [
    ["main", "sukaan-api `main` (the owner's fresh baseline; the predecessor's code at `14553b0` minus `copyData.js`)"],
    ["spike/p0-boundaries-rehearsal", "Built: steps 3–7 rehearsal (harness r4, architecture test, one shim, steps 3–7)"],
    ["spike/three-lines-base", "Built: the rehearsal plus Tier 2 (ledger: releasable)"],
    ["spike/b9-integration", "Built: three-lines-base plus the assoc and sales modules (Briefs 8 and 9)"],
  ];
  for (const [b, what] of built) rows.push({ what, value: cell(b), src: "git: sukaan-api" });
  const b11 = REFS.api ? [...REFS.api.keys()].filter((b) => /^spike\/b11-/.test(b)).sort() : [];
  rows.push({
    what: "Brief 11 section branches (`spike/b11-*`)",
    value: !api ? "unknown (no sukaan-api checkout)" : b11.length ? b11.map((b) => `\`${b}\` @ ${ref(b).sha}`).join("; ") : "none on origin yet",
    src: "git: sukaan-api",
  });
  const t2 = parseTier2Stack();
  rows.push({ what: "Tier 2 release stack (as code, ADR-049 U7)", value: isMiss(t2) ? t2 : `${t2}`, src: "findings/TIER-2-deltas.md" });
  const wm = REFS.web?.get("main");
  rows.push({ what: "sukaan-web `main`", value: !REPOS.web ? "unknown (no sukaan-web checkout)" : wm ? `\`${wm.sha}\` (${wm.date})` : "unknown (no origin/main ref)", src: REPOS.web ? "git: sukaan-web" : "" });
  rows.push({ what: "Deployed anywhere", value: `**Nothing.** No deployment, no server, no database holding anyone's records (${ADR049_REL}${ADR049_DATE ? `, ${ADR049_DATE}` : ""})`, src: ADR049_REL });
  return rows;
}
function deployedVsBuilt(dep) {
  const rows = [];
  const live = REPOS.liveApi;
  const depCommit = isMiss(dep) ? null : dep.lastSuccess.commit;
  const mainLive = REFS.liveApi?.get("main");
  const t1 = REFS.liveApi?.get("release/tier1-live");
  rows.push({
    what: "API: deployed (production droplet)",
    value: isMiss(dep) ? dep : `\`${depCommit}\`, last successful deploy ${dep.lastSuccess.when} UTC${dep.inferredHead ? " (the checkout is inferred, not observed: DEPLOY-PATH [I])" : ""}`,
    src: "findings/DEPLOY-PATH.md",
  });
  rows.push({
    what: "API: aksitsinc main (what the deploy job would ship)",
    value: !live ? "unknown (no server-skyproperty checkout)" : mainLive ? `\`${mainLive.sha}\` (${mainLive.date}), ${depCommit ? `${aheadCount("liveApi", depCommit, "origin/main") ?? "?"} commits past the deployed \`${depCommit}\`` : ""}` : "unknown (no origin/main ref)",
    src: live ? "git: server-skyproperty" : "",
  });
  rows.push({
    what: "API: built and ready, Tier 1 (`release/tier1-live`)",
    value: !live ? "unknown (no server-skyproperty checkout)" : t1 ? `\`${t1.sha}\` (${t1.date}), ${depCommit ? `${aheadCount("liveApi", depCommit, "origin/release/tier1-live") ?? "?"} commits on top of \`${depCommit}\`` : ""}, not deployed` : "not on origin",
    src: live ? "git: server-skyproperty" : "",
  });
  const t2 = parseTier2Stack();
  rows.push({ what: "API: built, Tier 2 release stack (sukaan-api)", value: isMiss(t2) ? t2 : `${t2}`, src: "findings/TIER-2-deltas.md" });
  const sm = REFS.api?.get("main");
  rows.push({
    what: "API: sukaan-api main (the baseline repo)",
    value: !REPOS.api ? "unknown (no sukaan-api checkout)" : sm ? `\`${sm.sha}\` (${sm.date}); production has never run this repository (DEPLOY-PATH §1)` : "unknown",
    src: REPOS.api ? "git: sukaan-api" : "",
  });
  // Web.
  const wh = read("findings/WEB-APP-HOSTING.md");
  const served = wh && (wh.match(/CSS matches the source at \*\*`([0-9a-f]+)`\*\*/) || [])[1];
  const builtOn = wh && (wh.match(/static files are dated \*\*(\d{4}-\d{2}-\d{2})/) || [])[1];
  rows.push({
    what: "Web: served (built by hand on the droplet)",
    value: served ? `\`${served}\`${builtOn ? `, built ${builtOn}` : ""}; the GitHub web deploy has never succeeded` : miss("findings/WEB-APP-HOSTING.md", "served web commit"),
    src: "findings/WEB-APP-HOSTING.md",
  });
  const s2 = REFS.liveWeb?.get("fix/s2-proxy-image-served");
  const r3b = REFS.liveWeb?.get("fix/waafipay-refused-not-paid-served");
  rows.push({
    what: "Web: built and ready (S2; R3b)",
    value: !REPOS.liveWeb ? "unknown (no fr-skyproperty checkout)" : `S2 \`fix/s2-proxy-image-served\` ${s2 ? `@ ${s2.sha}` : "not on origin"}; R3b \`fix/waafipay-refused-not-paid-served\` ${r3b ? `@ ${r3b.sha}` : "not on origin"}; neither deployed`,
    src: REPOS.liveWeb ? "git: fr-skyproperty" : "",
  });
  // When did deployed and built last agree?
  let agreed;
  if (isMiss(dep)) agreed = dep;
  else {
    const next = live ? firstAfter("liveApi", depCommit, "origin/main") : null;
    agreed = `API: **${dep.lastSuccess.date}** (\`${depCommit}\` was deployed and was the tip of main)` + (next ? `, until \`${next.sha}\` landed on main (committed ${next.date.slice(0, 10)})` : "") + (dep.failSince ? `; the first failed deploy was ${dep.failSince}` : "") + ".";
    if (served && REPOS.liveWeb) {
      const nw = firstAfter("liveWeb", served, "origin/main");
      agreed += ` Web: \`${served}\` was built by hand${builtOn ? ` on ${builtOn}` : ""}${nw ? `; main moved past it with \`${nw.sha}\` (${nw.date.slice(0, 10)})` : ""}.`;
    }
  }
  return { rows, agreed };
}
function parseTier2Stack() {
  const rel = "findings/TIER-2-deltas.md";
  const t = read(rel);
  if (!t) return miss(rel, "Tier 2 release stack");
  const ver = [...t.matchAll(/\*\*Verdict:\*\*\s*([^\n]+)/g)].pop();
  const stackTip = [...t.matchAll(/Ship the stack whole, now to `([0-9a-f]+)`/g)].pop();
  if (!ver && !stackTip) return miss(rel, "Tier 2 release verdict");
  const tip = stackTip ? stackTip[1] : null;
  const ref = tip && REFS.api ? [...REFS.api.entries()].find(([, v]) => v.sha.startsWith(tip) || tip.startsWith(v.sha)) : null;
  const where = NO_PRODUCTION ? "no production (ADR-049); where it lands on `phase-0/boundaries` is ADR-049's open point" : "not deployed (the baseline cutover has not run)";
  return `${tip ? `tip \`${tip}\`${ref ? ` (\`${ref[0]}\`)` : ""}` : ""}; ledger: ${ver ? clip(plain(ver[1]), 150) : "unparsed"}; ${where}`;
}

// ---------------------------------------------------------------- 2b. the owner's rulings on record
/*
 * Added 21 November 2026, on the owner's instruction: "Either make scripts/status/generate.mjs read
 * FROM-OWNER.md as well, or stop generating it. A status report telling me I owe a decision I have
 * already made is worse than no report."
 *
 * TWO THINGS ABOUT THAT INSTRUCTION TURNED OUT NOT TO BE SO, and the fix is shaped by them rather
 * than by the words:
 *
 *   1. The report he saw - docs/owner/STATUS-2026-11-19.pdf, generated 11:01 - was NOT produced by
 *      this script. Nothing produces it: it is a hand-built two-page PDF committed once (8317b0b),
 *      and no script in this repository writes a PDF at all. So "stop generating it" was already
 *      true, and editing this file would not have prevented it.
 *   2. This script never read TO-OWNER.md or QUEUE.md either. Its "waiting on you" section is the
 *      runbook's human steps, and its open-question counts come from docs/questions/ round files,
 *      whose ids (Q0.x) share no vocabulary with the queue's lettered items (U, V, W, X). So no
 *      amount of reading FROM-OWNER.md could have suppressed those rows by matching them.
 *
 * The real cause was the queue being stale against his 06:30 rulings, and that is fixed at the
 * source. What this section adds is the thing that makes the class of fault visible rather than
 * repeatable: the report now carries HIS OWN RULINGS, with the date of each, next to anything it
 * claims is owed. A report that lists a decision as outstanding without ever reading the file the
 * answers live in cannot tell an unanswered question from an unrecorded answer - and it should not
 * be able to make that claim silently.
 *
 * It deliberately does NOT try to match rulings to question ids. A wrong "answered" hides a real
 * open decision, which is worse than the fault being fixed; so this lists and dates, and leaves the
 * reading to a human.
 */
function rulingsHtml() {
  const rel = "owner/FROM-OWNER.md";
  const t = read(rel);
  if (!t) return miss(rel, "the owner's rulings");
  const heads = [...t.matchAll(/^# From the owner\s*[\u2014-]\s*([^\n]+)$/gm)];
  if (!heads.length) return miss(rel, "no 'From the owner' message heading");
  const rows = [];
  for (let i = 0; i < heads.length; i += 1) {
    const body = t.slice(heads[i].index, i + 1 < heads.length ? heads[i + 1].index : t.length);
    const subject = plain(heads[i][1]);
    const rulings = [...body.matchAll(/^## (\d+\.\s*[^\n]+)$/gm)].map((m) => plain(m[1]));
    rows.push({ subject, rulings });
  }
  const head = `<p class="state">The owner's rulings as this file records them, newest first. <b>This report does not decide whether a ruling closes a question</b> - the ids do not share a vocabulary - it shows what he has answered and when, so a claim that something is owed can be checked against it.</p>`;
  const body = rows
    .map(
      (r) =>
        `<tr><td>${esc(clip(r.subject, 120))}</td><td>${
          r.rulings.length ? r.rulings.map((x) => esc(clip(x, 90))).join("<br>") : "<i>no numbered rulings in this message</i>"
        }</td></tr>`,
    )
    .join("");
  return `${head}<table><thead><tr><th>Message</th><th>The rulings in it</th></tr></thead><tbody>${body}</tbody></table>`;
}

// ---------------------------------------------------------------- 4. Phase 0 steps
function parsePhase0() {
  const rel = "plans/PHASE-0-plan.md";
  const t = read(rel);
  if (!t) return miss(rel, "Phase 0 steps (file missing)");
  const tabs = tables(t);
  const steps = tabs.find((x) => col(x, /^#$/) === 0 && col(x, /^Step$/) >= 0 && col(x, /Done when/i) >= 0);
  const gate = tabs.find((x) => col(x, /Gate item/i) >= 0);
  if (!steps) return miss(rel, "Phase 0 steps table");
  const reh = read("plans/SPIKE-steps-5-7.md");
  const rehTab = reh ? tables(reh).find((x) => col(x, /Golden master/i) >= 0 && col(x, /^Commit$/) >= 0 && col(x, /^What$/) >= 0) : null;
  const rehBranch = reh ? (reh.match(/\*\*Branch and worktree:\*\* `sukaan-api` `([^`]+)`/) || [])[1] : null;
  const proof = read("plans/PHASE-0-harness-proof.md");
  const out = [];
  for (const r of steps.rows) {
    const n = Number(plain(r[0]));
    const title = (r[1].match(/\*\*([^*]+)\*\*/) || [, plain(r[1]).split(".")[0]])[1].replace(/[.:]$/, "");
    let gm = null, arch = null, where = null, src = null;
    if (n === 1 && proof) {
      const m = [...proof.matchAll(/Two fresh runs[^\n]*?(\d+\/\d+ identical)/g)].pop();
      if (m) { gm = `two fresh runs ${m[1]}`; src = "plans/PHASE-0-harness-proof.md"; where = "spike/golden-master-harness-r4"; }
    } else if (rehTab) {
      const iw = col(rehTab, /^What$/), ig = col(rehTab, /Golden master/i), ia = col(rehTab, /Architecture/i), ic = col(rehTab, /^Commit$/);
      const row = n === 2 ? rehTab.rows.find((x) => /ADR-041 rules/.test(x[iw])) : rehTab.rows.find((x) => new RegExp(`\\*\\*step ${n}\\*\\*`).test(x[iw]));
      if (row) { gm = plain(row[ig]); arch = plain(row[ia]); where = `${rehBranch || "rehearsal"} ${plain(row[ic])}`; src = "plans/SPIKE-steps-5-7.md"; }
    }
    out.push({ n, title: clip(plain(title), 70), gm: gm ?? "none recorded", arch, where, src, done: !!gm });
  }
  const gates = gate
    ? gate.rows.map((r) => ({ n: plain(r[0]), item: clip(plain(r[1]).replace(/\(.*?\)/g, "").trim(), 70), state: clip(plain(r[2]), 90) }))
    : [miss(rel, "gate table")];
  return { rel, steps: out, gates, rehMissing: !rehTab };
}

// ---------------------------------------------------------------- 5. Tier 1 and Tier 2
function parseTier1(bake) {
  const rel = "findings/TIER-1-fixes.md";
  const t = read(rel);
  if (!t) return [miss(rel, "Tier 1 fixes (file missing)")];
  const tab = tables(t).find((x) => col(x, /^Fix$/) === 0 && col(x, /^Branch$/) >= 0);
  const ported = tables(t).find((x) => /Ported/.test(x.heading) && col(x, /^Branch/) === 0);
  if (!tab) return [miss(rel, "Tier 1 branch table")];
  const ledger = /ledger (review|verdict)/i.test(t) ? miss(rel, "Tier 1 ledger verdict") : "none recorded (security fix; no ledger review in TIER-1-fixes.md)";
  const live = NO_PRODUCTION
    ? "as code (ADR-049 U7): no production, no deploy, no bake"
    : bake && !isMiss(bake) ? (bake.observed > 0 ? `${bake.observed}/${bake.probes} refusals observed live` : `not deployed: 0 of ${bake.probes} after-probes observed (bake log)`) : bake;
  const out = [];
  const ib = col(tab, /^Branch$/);
  for (const r of tab.rows) {
    const fix = plain(r[0]);
    const branch = plain(r[ib]);
    const liveRow = ported?.rows.find((x) => new RegExp(fix.toLowerCase()).test(plain(x[0]).toLowerCase()));
    const s2live = fix === "S2" ? (t.match(/\*\*S2\*\*[^\n]*?`(fix\/s2-[^`]+)`/) || [])[1] : null;
    const liveBranch = liveRow ? plain(liveRow[0]) : s2live;
    const repoKey = fix === "S2" ? "liveWeb" : "liveApi";
    out.push({
      item: fix,
      branch: `\`${branch}\` (sukaan-${fix === "S2" ? "web" : "api"})${liveBranch ? `; on the live code: \`${liveBranch}\` ${refCell(repoKey, liveBranch)}` : ""}`,
      ledger,
      release: NO_PRODUCTION
        ? `${live}; lands on \`phase-0/boundaries\` like every fix (Brief 11 contract O-5)`
        : fix === "S2" ? `${live}; ships by hand to both web checkouts (runbook 15)` : `${live}; ships as \`release/tier1-live\` ${refCell("liveApi", "release/tier1-live")} (runbook 14)`,
    });
  }
  const s6 = section(t, /S6 fix \(held\)/);
  if (s6) {
    const b = (s6.match(/branch `([^`]+)`/) || [])[1];
    const held = (s6.match(/\*\*HELD:([^*]+)\*\*/) || [, " held"])[1].trim();
    out.push({ item: "S6", branch: b ? `\`${b}\` ${refCell("api", b)}` : miss(rel, "S6 branch"), ledger, release: NO_PRODUCTION ? `${live}; was held for the cutover, which is void (ADR-049 V1)` : held });
  }
  return out;
}
function parseTier2() {
  const rel = "findings/TIER-2-deltas.md";
  const t = read(rel);
  if (!t) return { items: [miss(rel, "Tier 2 (file missing)")] };
  const tabs = tables(t);
  const summary = tabs.find((x) => /Summary/.test(x.heading) && col(x, /^Fix$/) === 0);
  // Every verdict table: item in column 0, verdict in the column headed Verdict. The latest wins.
  const verdicts = new Map();
  for (const x of tabs) {
    const iv = col(x, /^Verdict$/);
    if (iv < 0) continue;
    for (const r of x.rows) {
      const item = plain(r[0]);
      const v = plain(r[iv]);
      if (item && v) verdicts.set(item, { v, at: x.heading });
    }
  }
  // Reviews whose verdict is a heading, not a table: "## Ledger review: <subject>" ... "### Verdict: **X**".
  const headingVerdicts = [];
  for (const m of t.matchAll(/^## Ledger review: ([^\n(]+)[^\n]*\n(?:(?!^## )[\s\S])*?^### Verdict: \*\*([^*]+)\*\*/gm)) headingVerdicts.push({ subject: m[1].trim(), v: m[2].trim() });
  const verdictFor = (id, title = "") => {
    const hv = headingVerdicts.filter((h) => title && title.includes(h.subject)).pop();
    if (hv) return { k: `ledger review: ${hv.subject}`, v: hv.v };
    let hit = null;
    for (const [k, val] of verdicts) if (k === id || k.startsWith(`${id} `) || k.startsWith(`${id}(`) || k.startsWith(`${id}-`)) hit = { k, ...val };
    return hit;
  };
  const items = [];
  const seen = new Set();
  const add = (id, branch, title = "") => {
    if (seen.has(id)) return;
    seen.add(id);
    const v = verdictFor(id, title);
    items.push({ item: id, branch, ledger: v ? `${v.v}${v.k !== id ? ` (${v.k})` : ""}` : "no ledger verdict row found" });
  };
  if (summary) {
    const ib = col(summary, /^Branch/);
    for (const r of summary.rows) add(plain(r[0]), (r[ib].match(/`(spike\/[^`]+)`\s*\(`([0-9a-f]+)`\)/) || []).slice(1).join(" @ ") || plain(r[ib]));
  } else items.push(miss(rel, "Tier 2 summary table"));
  // Later items: their own "## <ID>:" sections (C5, RC1-RC6, A-1, A-3, P1...).
  for (const m of t.matchAll(/^## ((?:C\d|RC\d(?:[-–]\d)?|A-\d|P\d))\b([^\n]*)/gm)) {
    const id = m[1];
    if (/\bweb\b/.test(m[2])) continue;
    const title = m[2].replace(/^:\s*/, "").trim();
    const sec = section(t, new RegExp(`^${m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)); // this heading's own section
    // Rank every spike/tier2 ref the section names: on sukaan-api's origin first, then naming the item
    // (its id, or an Mn token in its title, e.g. "M1 re-cut"), then the earliest mention.
    const tokens = [id.toLowerCase(), ...(title.match(/\bM\d\b/g) || []).map((x) => x.toLowerCase())];
    const cands = [...new Set([...(sec || "").matchAll(/`(spike\/tier2-[^`]+)`/g)].map((x) => x[1]))];
    const score = (b) => (REFS.api?.has(b) ? 2 : 0) + (tokens.some((tk) => b.includes(`-${tk}-`) || b.endsWith(`-${tk}`)) ? 1 : 0);
    const br = cands.length ? cands.reduce((best, b) => (score(b) > score(best) ? b : best), cands[0]) : null;
    const ref = br && REFS.api ? REFS.api.get(br) : null;
    const branch = br ? `${br}${ref ? ` @ ${ref.sha}` : REPOS.api ? " (not on origin)" : ""}` : `see ${rel} §${id}`;
    const rc = id.match(/^RC(\d)[-–](\d)$/);
    if (rc) for (let k = Number(rc[1]); k <= Number(rc[2]); k++) add(`RC${k}`, branch, title);
    else add(id, branch, title);
  }
  // Release state: the latest release-verdict table's AT-RELEASE rows, and the latest overall verdict.
  const rv = [...tabs].reverse().find((x) => /Release verdict|condition ledger/i.test(x.heading) && col(x, /^Status$/) >= 0);
  const atRelease = rv ? rv.rows.filter((r) => /AT-RELEASE/.test(r[col(rv, /^Status$/)])).map((r) => plain(r[0])) : null;
  const open = rv ? rv.rows.filter((r) => /\bOPEN\b/.test(r[col(rv, /^Status$/)])).map((r) => plain(r[0])) : [];
  const overall = [...t.matchAll(/^### Overall verdict:\s*([^\n]+)/gm)].pop();
  const tail = NO_PRODUCTION ? "No production (ADR-049): the at-release surveys and the cutoff are dormant (D1–D5, docs/plans/DORMANT-INVENTORY.md)." : "Not deployed.";
  const release = rv
    ? `${overall ? plain(overall[1]) : "verdict unparsed"}. ${NO_PRODUCTION ? "At-release steps (dormant)" : "Waiting at release"}: ${atRelease.join(", ") || "none"}${open.length ? `. OPEN: ${open.join(", ")}` : ""}. ${tail}`
    : miss(rel, "Tier 2 release-verdict table");
  return { items, release };
}

// ---------------------------------------------------------------- 6. open questions, rounds 1-6
function parseQuestions() {
  const rounds = [];
  const Q = (f) => read(`questions/${f}`);
  // Round 1
  {
    const q = Q("PHASE-0-questions.md"), a = Q("PHASE-0-answers-round-1.md");
    const r = { round: 1, file: "questions/PHASE-0-questions.md", open: [], answered: 0, total: 0 };
    if (!q) r.open.push(miss(r.file, "round 1"));
    else {
      const ids = [...q.matchAll(/^### (Q0\.\d+) — ([^\n]+)/gm)];
      r.total = ids.length;
      for (const [, id, title] of ids) {
        if (a && new RegExp(`^### ${id.replace(".", "\\.")} `, "m").test(a)) r.answered++;
        else r.open.push({ id, title, owes: "owner" });
      }
      const facts = a ? tables(section(a, /Facts needed from management/) || "").find((x) => col(x, /^Question$/) >= 0) : null;
      if (facts) for (const row of facts.rows) r.open.push({ id: `R1 §${plain(row[0])}`, title: clip(plain(row[1]), 110), owes: "owner (management)", note: `default: ${clip(plain(row[3] || ""), 60)}` });
    }
    rounds.push(r);
  }
  // Round 2
  {
    const q = Q("PHASE-0-questions-round-2.md"), a = Q("PHASE-0-answers-round-2.md");
    const r = { round: 2, file: "questions/PHASE-0-questions-round-2.md", open: [], answered: 0, total: 0 };
    if (!q) r.open.push(miss(r.file, "round 2"));
    else {
      const ids = [...q.matchAll(/^### (Q\d+) \[(\w+)\] ([^\n]+)/gm)];
      r.total = ids.length;
      const who = a ? (a.match(/\*\*Who answers what:\*\*([^\n]+(?:\n[^\n]+)?)/) || [])[1] || "" : "";
      const human = new Set([...who.matchAll(/\b(Q\d+(?:\([a-z]\))?)/g)].map((m) => m[1]));
      for (const [, id, kind, title] of ids) {
        const sub = [...human].find((h) => h === id || h.startsWith(`${id}(`));
        if (sub) r.open.push({ id: sub, title: clip(plain(title), 110), owes: "owner", note: kind.toLowerCase() });
        else if (a && new RegExp(`\\b${id}\\b`).test(a)) r.answered++;
        else r.open.push({ id, title: clip(plain(title), 110), owes: "owner", note: "no answer found" });
      }
      if (!a) r.open.push(miss("questions/PHASE-0-answers-round-2.md", "round 2 answers"));
    }
    rounds.push(r);
  }
  // Round 3 (no answers file: every default stands, nothing is answered)
  {
    const q = Q("PHASE-0-questions-round-3.md");
    const r = { round: 3, file: "questions/PHASE-0-questions-round-3.md", open: [], answered: 0, total: 0 };
    const tab = q && tables(q).find((x) => col(x, /^#$/) === 0);
    if (!tab) r.open.push(miss(r.file, "round 3 table"));
    else {
      const ans = exists("questions/PHASE-0-answers-round-3.md") ? Q("PHASE-0-answers-round-3.md") : null;
      const id = col(tab, /^Default$/);
      r.total = tab.rows.length;
      for (const row of tab.rows) {
        const k = plain(row[0]);
        if (ans && ans.includes(k)) r.answered++;
        else r.open.push({ id: k, title: clip(plain(row[1]), 110), owes: "owner", note: `no answers file; default: ${clip(plain(row[id] || "—"), 60)}` });
      }
    }
    rounds.push(r);
  }
  // Round 4
  {
    const q = Q("PHASE-0-questions-round-4.md"), a = Q("PHASE-0-answers-round-4.md");
    const r = { round: 4, file: "questions/PHASE-0-questions-round-4.md", open: [], answered: 0, total: 0 };
    if (!q) r.open.push(miss(r.file, "round 4"));
    else {
      const ids = [...q.matchAll(/^\*\*(Q4-\d+)\. ([^*]+)\*\*/gm)];
      r.total = ids.length;
      const tab = a && tables(a).find((x) => col(x, /^Q$/) === 0);
      for (const [, id, title] of ids) {
        const row = tab?.rows.find((x) => plain(x[0]) === id);
        if (row && /human action/i.test(row[1])) r.open.push({ id, title: clip(plain(title), 110), owes: "owner", note: "answered; the action is his (runbook)" });
        else if (row) r.answered++;
        else r.open.push({ id, title: clip(plain(title), 110), owes: "owner", note: "no answer row found" });
      }
      const wait = a && section(a, /Still waiting on the human/);
      if (wait) for (const m of wait.matchAll(/^\d+\.\s+([^\n]+)/gm)) r.open.push({ id: "R4 waiting", title: clip(plain(m[1]), 110), owes: "owner" });
    }
    rounds.push(r);
  }
  // Round 5
  {
    const q = Q("PHASE-0-questions-round-5.md"), a = Q("PHASE-0-answers-round-5.md");
    const r = { round: 5, file: "questions/PHASE-0-questions-round-5.md", open: [], answered: 0, total: 0 };
    if (!q) r.open.push(miss(r.file, "round 5"));
    else {
      const ids = [...q.matchAll(/^## (R5-[A-Z0-9]+(?:-\d+[a-z]?)?)\.?\s+([^\n]+)/gm)];
      r.total = ids.length;
      for (const [, id, title] of ids) {
        if (a && new RegExp(`\\b${id.replace(/[-]/g, "\\-")}\\b`).test(a)) r.answered++;
        else r.open.push({ id, title: clip(plain(title), 110), owes: "owner", note: "no answer found" });
      }
      const his = a && section(a, /What is still his alone/);
      if (his) for (const m of his.matchAll(/^\d+\.\s+([^\n]+(?:\n {3,}[^\n]+)*)/gm)) r.open.push({ id: "R5 his", title: clip(plain(m[1].replace(/\n\s+/g, " ")), 120), owes: "owner" });
    }
    rounds.push(r);
  }
  // Round 6 (may not exist yet)
  {
    const f = "questions/PHASE-0-questions-round-6.md";
    const q = Q("PHASE-0-questions-round-6.md");
    const a = exists("questions/PHASE-0-answers-round-6.md") ? Q("PHASE-0-answers-round-6.md") : null;
    const r = { round: 6, file: f, open: [], answered: 0, total: 0, absent: !q };
    if (q) {
      const subs = [...q.matchAll(/^\*\*(R6-[0-9]+[a-z])\.\s*([^\n]*?)\*\*/gm)].map((m) => [m[1], m[2]]);
      const heads = [...q.matchAll(/^## (R6-[0-9A-Za-z-]+)\.?\s+([^\n]+)/gm)].map((m) => [m[1], m[2]]);
      const withSubs = new Set(subs.map(([id]) => id.replace(/[a-z]$/, "")));
      const ids = [...heads.filter(([id]) => !withSubs.has(id)), ...subs];
      r.total = ids.length;
      for (const [id, title] of ids) {
        if (a && new RegExp(`\\b${id}\\b`).test(a)) r.answered++;
        else r.open.push({ id, title: clip(plain(title), 110), owes: "owner", note: a ? "no answer found" : "no answers file yet" });
      }
      if (!ids.length) r.open.push(miss(f, "round 6 entries"));
    }
    rounds.push(r);
  }
  // Rounds 7 and 8: entries are "**R7-XX-1. Title.**" or "## R7-XX-1 — Title" (either form; both files may be absent).
  for (const n of [7, 8]) {
    const f = `questions/PHASE-0-questions-round-${n}.md`;
    const q = Q(`PHASE-0-questions-round-${n}.md`);
    const a = exists(`questions/PHASE-0-answers-round-${n}.md`) ? Q(`PHASE-0-answers-round-${n}.md`) : null;
    const partial = exists(`questions/PHASE-0-answers-round-${n}-partial.md`) ? Q(`PHASE-0-answers-round-${n}-partial.md`) : null;
    const answers = [a, partial].filter(Boolean).join("\n");
    const r = { round: n, file: f, open: [], answered: 0, total: 0, absent: !q };
    if (q) {
      const idRe = new RegExp(`R${n}-[A-Za-z0-9]+(?:-[0-9]+[a-z]?)?`);
      const bold = [...q.matchAll(new RegExp(`^\\*\\*(${idRe.source})\\.?\\s+([^\\n]*?)\\*\\*`, "gm"))].map((m) => [m[1], m[2]]);
      const heads = [...q.matchAll(new RegExp(`^##+ (${idRe.source})\\.?\\s*[—-]?\\s*([^\\n]+)`, "gm"))].map((m) => [m[1], m[2]]);
      const seen = new Set();
      const ids = [...bold, ...heads].filter(([id]) => (seen.has(id) ? false : (seen.add(id), true)));
      r.total = ids.length;
      for (const [id, title] of ids) {
        if (answers && new RegExp(`\\b${id.replace(/[-]/g, "\\-")}\\b`).test(answers)) r.answered++;
        else r.open.push({ id, title: clip(plain(title), 110), owes: "owner", note: answers ? "no answer found" : "no answers file yet" });
      }
      if (!ids.length) r.open.push(miss(f, `round ${n} entries`));
      // The round 7 answers superseded one of their own entries (R7-G-1, ADR-049 V17): say so rather than count it as plain "answered".
      if (n === 7 && ADR049 && a && /R7-G-1[^\n]*superseded/i.test(a)) r.note = "R7-G-1 superseded by ADR-049";
    }
    rounds.push(r);
  }
  return rounds;
}

/** docs/decisions/ALL-QUESTIONS-CLOSED.md (Brief 11 section 2): one table, every round, each row built / recorded only / moot. */
function parseAllClosed() {
  const rel = "decisions/ALL-QUESTIONS-CLOSED.md";
  const t = read(rel);
  if (!t) return null; // not written yet: not an error
  const tabs = tables(t);
  // The widest table whose header names a question-like column and a built/recorded/moot column.
  const tab = tabs
    .filter((x) => x.rows.length > 0)
    .sort((a, b) => b.rows.length - a.rows.length)
    .find((x) => x.header.some((h) => /question|id|entry/i.test(plain(h))) && x.header.some((h) => /built|recorded|moot|kind|state|status|how/i.test(plain(h))));
  if (!tab) return miss(rel, "the one closed-questions table");
  const ik = tab.header.findIndex((h) => /built|recorded|moot|kind|state|status|how/i.test(plain(h)));
  const kinds = { built: 0, recorded: 0, moot: 0, other: 0 };
  // The state is the cell's leading word ("recorded only — built by section 8" is recorded only); the rest is commentary.
  for (const r of tab.rows) {
    const k = (plain(r[ik] || "").match(/^(built|recorded|moot)\b/i) || [, "other"])[1].toLowerCase();
    kinds[k]++;
  }
  const date = (t.match(/\*\*Date:\*\*\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || firstDate(t) || null;
  return { rel, date, total: tab.rows.length, kinds };
}

// ---------------------------------------------------------------- 7. Brief sections (their reports, as they land)
/**
 * One row per "## <id> — <title>" heading of a brief, with its report under `dir` if written.
 * Brief 8 uses letters and `<X>-report.md`; Brief 11 uses numbers and `S<n>-report.md`.
 */
function parseBriefSections(briefRel, dir, headingRe, reportName, docsSections = new Set()) {
  const brief = read(briefRel);
  if (!brief) return [miss(briefRel, "brief sections")];
  const heads = [...brief.matchAll(headingRe)].map((m) => [m[1], m[2]]);
  if (!heads.length) return [miss(briefRel, "section headings")];
  return heads.map(([x, title]) => {
    const rel = `${dir}/${reportName(x)}`;
    const t = read(rel);
    if (!t) return { x, title: clip(plain(title), 50), state: "no report yet", branch: "—", wrong: [] };
    const draft = /draft|in progress/i.test(t.split("\n")[0]);
    const br = (t.match(/\*\*Branch(?: and worktree)?:\*\*[^\n]*?`((?:spike|phase-0)\/[^`]+)`/) || [])[1];
    const tip = (t.match(/\*\*Tip:\*\*\s*`([^`]+)`/) || [])[1];
    const ref = br && REFS.api ? REFS.api.get(br) : null;
    // A docs section has no branch by contract; its report naming none is not an unparsed fact.
    const docsOnly = !br && (docsSections.has(x) || /\*\*(?:Docs only|No branch)/i.test(t));
    const branch = br ? `\`${br}\` ${!REPOS.api ? "(git unknown)" : ref ? `@ ${ref.sha}` : "(not on origin)"}${tip && !/^_+TIP_+$/.test(tip) && ref && !ref.sha.startsWith(tip.slice(0, 7)) ? `; report says tip \`${tip}\`` : ""}` : docsOnly ? "docs only" : "unparsed";
    const sec = section(t, /wrong|rest(?:s)? on a wrong/i);
    const wrong = sec
      ? [...sec.matchAll(/^(?:\d+\.|-)\s+(.+)$/gm)].map((m) => clip(plain(m[1]), 150)).filter((s) => s.length > 3).slice(0, 4)
      : [];
    return { x, title: clip(plain(title), 50), state: draft ? "draft" : "report written", branch, wrong, noWrongSection: !sec };
  });
}
const parseBrief8 = () => parseBriefSections("briefs/BRIEF-8.md", "briefs/b8", /^## ([A-Z]) — ([^\n]+)/gm, (x) => `${x}-report.md`);
/** Brief 11's contract table says which sections are docs-only ("Where" = docs). */
function brief11DocsSections() {
  const c = read("briefs/BRIEF-11-contracts.md");
  const tab = c ? tables(c).find((x) => col(x, /^Where$/) >= 0 && col(x, /^Section$/) >= 0) : null;
  if (!tab) return new Set();
  const iw = col(tab, /^Where$/);
  return new Set(tab.rows.filter((r) => /^docs$/i.test(plain(r[iw]))).map((r) => plain(r[0])));
}
const parseBrief11 = () => parseBriefSections("briefs/BRIEF-11.md", "briefs/b11", /^## (\d+) — ([^\n]+)/gm, (x) => `S${x}-report.md`, brief11DocsSections());
/** The last row of BRIEF-11-progress.md, so the page says where the run is. */
function parseBrief11Progress() {
  const rel = "briefs/BRIEF-11-progress.md";
  const t = read(rel);
  if (!t) return null;
  const tab = tables(t).find((x) => col(x, /^Time$/) >= 0 && col(x, /closed/i) >= 0);
  if (!tab || !tab.rows.length) return miss(rel, "progress table");
  const last = tab.rows[tab.rows.length - 1];
  return { rel, rows: tab.rows.length, time: plain(last[0]), what: clip(plain(last[1]), 160) };
}

// ---------------------------------------------------------------- render
const b8 = parseBrief8();
const b11 = NO_PRODUCTION ? parseBrief11() : null;
const b11p = NO_PRODUCTION ? parseBrief11Progress() : null;
const dep = parseDeploys();
const bake = parseBake();
const runbook = parseRunbook();
const dvb = deployedVsBuilt(dep);
const bvi = NO_PRODUCTION ? builtVsIntegrationLine() : null;
const p0 = parsePhase0();
const t1 = parseTier1(bake);
const t2 = parseTier2();
const qs = parseQuestions();
const closed = parseAllClosed();

function alarm() {
  if (NO_PRODUCTION) {
    // ADR-049: the predecessor's deploy state is not this system's. Say what is true instead.
    const line = REFS.api?.get("phase-0/boundaries");
    const built = ["spike/p0-boundaries-rehearsal", "spike/three-lines-base", "spike/b9-integration"].map((b) => {
      const r = REFS.api?.get(b);
      return `<code>${esc(b)}</code> ${!REPOS.api ? "(no checkout)" : r ? `@ <code>${esc(r.sha)}</code>` : "(not on origin)"}`;
    });
    const liveItems = !isMiss(runbook) && runbook.liveSteps ? runbook.items.filter((i) => i.n !== null && runbook.liveSteps.has(i.n) && !i.done) : null;
    const liveText = liveItems === null
      ? isMiss(runbook) ? md(runbook) : `<span class="unparsed">unparsed: ${esc(runbook.rel)} (still-live steps)</span>`
      : liveItems.length
        ? `Still yours to do (the credential leak, ADR-049 U13): ${liveItems.map((i) => `<b>${esc(i.step)}</b>`).join("; ")}.`
        : "Every still-live runbook step is ticked.";
    return `<div class="alarm" role="alert">
  <div class="big">NO PRODUCTION DEPLOYMENT (ADR-049${ADR049_DATE ? `, ${esc(ADR049_DATE)}` : ""})</div>
  <div>This system has <b>never been deployed</b>: no server, no database holding anyone's records. The deploy history in <code>findings/DEPLOY-PATH.md</code> and the bake log describe the <b>predecessor system</b> (<code>server-skyproperty</code>) and are superseded; they are shown collapsed below as the predecessor's, not as this system's state.</div>
  <div><b>Integration line</b> <code>phase-0/boundaries</code>: ${!REPOS.api ? "unknown (no sukaan-api checkout)" : line ? `on origin @ <code>${esc(line.sha)}</code> (${esc(line.date)})` : "<b>not on origin yet</b> (Brief 11 section 4 cuts it)"}. <b>Built</b>, on spike lines: ${built.join("; ")}.</div>
  <div>${liveText}</div>
  <div class="src">from ${esc(ADR049_REL)}, git: sukaan-api${isMiss(runbook) ? "" : `, ${esc(runbook.rel)}`}</div>
</div>`;
  }
  if (isMiss(dep)) return `<div class="alarm"><div class="big">DEPLOY STATE UNKNOWN</div><div>The deploy history could not be read (${md(dep)}). Treat production as not updated.</div></div>`;
  const days = dep.failSince ? daysBetween(dep.failSince, today()) : null;
  const sinceOk = daysBetween(dep.lastSuccess.date, today());
  const big = dep.stillFailing
    ? `DEPLOYS HAVE BEEN FAILING SINCE ${dep.failSince}: ${days} DAYS`
    : `LAST SUCCESSFUL DEPLOY: ${dep.lastSuccess.date}`;
  const bakeLine = isMiss(bake) ? md(bake) : bake.observed === 0 ? `<b>No Tier 1 fix is live.</b> The bake log has 0 of ${bake.probes} after-deploy refusals observed, and the bake clock has not started.` : `${bake.observed} of ${bake.probes} after-deploy refusals observed.`;
  const nextStep = !isMiss(runbook) ? runbook.items.find((i) => !i.done) : null;
  return `<div class="alarm" role="alert">
  <div class="big">${esc(big)}</div>
  <div>Production last changed on <b>${esc(dep.lastSuccess.date)}</b> (<code>${esc(dep.lastSuccess.commit)}</code>), <b>${sinceOk} days ago</b>. ${dep.failCount} later deploy${dep.failCount === 1 ? "" : "s"} failed${dep.failReason ? `, the last with: <code>${esc(clip(dep.failReason, 90))}</code>` : ""}. <b>Nothing built since ${esc(dep.lastSuccess.date)} has reached users.</b></div>
  <div>${bakeLine}${nextStep ? ` Your next runbook step: <b>${esc(nextStep.step)}</b> (${esc(nextStep.where)}, ${esc(nextStep.time)}).` : ""}</div>
  <div class="src">from ${esc(dep.rel)} (Actions history table)${isMiss(bake) ? "" : `, ${esc(bake.rel)}`}${isMiss(runbook) ? "" : `, ${esc(runbook.rel)}`}</div>
</div>`;
}

const tr = (cellsArr, cls = "") => `<tr${cls ? ` class="${cls}"` : ""}>${cellsArr.map((c, i) => `<td>${typeof c === "string" && !(i === 2 && c.includes('<span class="note">')) || isMiss(c) ? md(c) : c}</td>`).join("")}</tr>`;
const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;

function phase0Html() {
  if (isMiss(p0)) return md(p0);
  const rows = p0.steps.map((s) => tr([String(s.n), s.title, s.done ? `**${s.gm}**` : s.gm, s.arch ?? "—", s.where ? `\`${s.where}\`` : "—"], s.done ? "ok" : "todo"));
  // A VOID gate (ADR-049) is neither done nor waiting: no colour.
  const gates = p0.gates.map((g) => (isMiss(g) ? tr([g, "", ""]) : tr([g.n, g.item, g.state], /done|✔|met in practice/i.test(g.state) ? "ok" : /\bVOID\b/.test(g.state) ? "" : "todo")));
  return `${table(["#", "Step", "Golden master", "Arch test", "Where"], rows)}${p0.rehMissing ? `<p>${md(miss("plans/SPIKE-steps-5-7.md", "rehearsal table"))}</p>` : ""}
  <details><summary>Gate before Phase 0 code (${p0.gates.length} items)</summary>${table(["#", "Gate item", "State"], gates)}</details>`;
}
function tiersHtml() {
  const r1 = t1.map((x) => (isMiss(x) ? tr([x, "", "", ""]) : tr([x.item, x.branch, x.ledger, x.release], NO_PRODUCTION ? "" : "todo")));
  const r2 = t2.items.map((x) => (isMiss(x) ? tr([x, "", ""]) : tr([x.item, x.branch, x.ledger], /ACCEPTED|CLOSED|RIGHT|MATCHES|REPRODUCED/.test(x.ledger) ? "ok" : "")));
  const h1 = NO_PRODUCTION ? "Tier 1 (security fixes, as code; ADR-049 U7)" : "Tier 1 (security, on the live code)";
  const h2 = NO_PRODUCTION ? "Tier 2 (money, sukaan-api, as code; where it lands on phase-0/boundaries is ADR-049's open point)" : "Tier 2 (money, sukaan-api, ships with the baseline cutover)";
  return `<h3>${esc(h1)}</h3>${table(["Item", "Branch", "Ledger verdict", NO_PRODUCTION ? "State" : "Release state"], r1)}
  <h3>${esc(h2)}</h3>${table(["Item", "Branch", "Ledger verdict (latest)"], r2)}
  <p class="state"><b>Tier 2 ${NO_PRODUCTION ? "state" : "release state"}:</b> ${md(t2.release)}</p>`;
}
function questionsHtml() {
  const rows = [];
  let openTotal = 0;
  for (const r of qs) {
    if (r.absent) {
      rows.push(tr([`R${r.round}`, "—", `\`${r.file}\` does not exist yet`, "—"]));
      continue;
    }
    for (const o of r.open) {
      openTotal++;
      rows.push(isMiss(o) ? tr([`R${r.round}`, "", o, ""]) : tr([`R${r.round}`, o.id, `${md(o.title)}${o.note ? ` <span class="note">(${esc(o.note)})</span>` : ""}`, o.owes], "todo"));
    }
  }
  const summary = qs.map((r) => (r.absent ? `R${r.round}: no file` : `R${r.round}: ${r.answered}/${r.total} answered, ${r.open.length} open${r.note ? ` (${r.note})` : ""}`)).join(" · ");
  let closedLine = "";
  if (closed) {
    closedLine = isMiss(closed)
      ? `<p class="state">${md(closed)}</p>`
      : `<p class="state"><b>Closed in one place:</b> <code>${esc(closed.rel)}</code>${closed.date ? ` (${esc(closed.date)})` : ""} holds <b>${closed.total}</b> entries: ${closed.kinds.built} built, ${closed.kinds.recorded} recorded only, ${closed.kinds.moot} moot${closed.kinds.other ? `, ${closed.kinds.other} with another state` : ""}. The per-round rows below are what the question files say on their own; where they disagree with that file, that file is the record.</p>`;
  } else if (NO_PRODUCTION) {
    closedLine = `<p class="state"><code>decisions/ALL-QUESTIONS-CLOSED.md</code> is not written yet (Brief 11 section 2).</p>`;
  }
  const tableHtml = table(["Round", "Id", "Question or item", "Who owes it"], rows);
  const body = closed && !isMiss(closed) ? `<details><summary>Per-round rows (${openTotal} still open by the question files alone)</summary>${tableHtml}</details>` : tableHtml;
  return { html: `${closedLine}<p class="state">${esc(summary)}</p>${body}`, openTotal, allClosed: !!closed && !isMiss(closed) };
}
function runbookHtml() {
  if (isMiss(runbook)) return md(runbook);
  const rowsOf = (items) => {
    let part = "";
    const rows = [];
    items.forEach((i, k) => {
      if (i.part !== part) {
        part = i.part;
        rows.push(`<tr class="part"><td colspan="5">${esc(part)}</td></tr>`);
      }
      rows.push(tr([i.done ? "done" : String(k + 1), i.step, i.label, i.where, i.time], i.done ? "ok" : "todo"));
    });
    return rows;
  };
  if (NO_PRODUCTION && runbook.superseded) {
    if (!runbook.liveSteps) return `<p class="state"><span class="unparsed">unparsed: ${esc(runbook.rel)} (still-live steps)</span>. The runbook is superseded (ADR-049) and its live steps could not be read from its header.</p>`;
    const live = runbook.items.filter((i) => i.n !== null && runbook.liveSteps.has(i.n));
    const rest = runbook.items.filter((i) => !(i.n !== null && runbook.liveSteps.has(i.n)));
    const left = live.filter((i) => !i.done).length;
    return `<p class="state">${left} of ${live.length} still-live steps not done. These are about the <b>leaked database credentials</b> in the predecessor repository's history (ADR-047(a), ADR-049 U13), which a new repository does not un-leak. Everything else in ${esc(runbook.rel)} describes the predecessor's server and is superseded.</p>${table(["", "Step", "Label", "Where", "Time"], rowsOf(live))}
    <details><summary>Superseded steps (the predecessor's server; execute nothing here) (${rest.length})</summary>${table(["", "Step", "Label", "Where", "Time"], rowsOf(rest))}</details>`;
  }
  const left = runbook.items.filter((i) => !i.done).length;
  return `<p class="state">${left} of ${runbook.items.length} steps not done. Run them in this order (${esc(runbook.rel)}).</p>${table(["", "Step", "Label", "Where", "Time"], rowsOf(runbook.items))}`;
}
function dvbHtml() {
  const predecessor = `<p class="agreed"><b>Deployed and built last agreed:</b> ${md(dvb.agreed)}</p>${table(["What", "Commit / state", "Source"], dvb.rows.map((r) => tr([r.what, r.value, r.src ? `\`${r.src}\`` : ""])))}`;
  if (!NO_PRODUCTION) return predecessor;
  return `${table(["What", "Commit / state", "Source"], bvi.map((r) => tr([r.what, r.value, r.src ? `\`${r.src}\`` : ""])))}
  <details><summary>Predecessor system (server-skyproperty / fr-skyproperty): superseded by ADR-049, kept for the record</summary>${predecessor}</details>`;
}

function briefHtml(sections, dir, intro) {
  const rows = sections.map((s) =>
    isMiss(s)
      ? tr([s, "", "", ""])
      : tr([s.x, s.title, `${s.state}; ${s.branch}`, s.wrong.length ? s.wrong.map((w) => `• ${w}`).join("\n") : s.noWrongSection && s.state !== "no report yet" ? "no \"wrong in the brief\" section yet" : "—"], s.state === "report written" ? "ok" : "todo"),
  );
  return `<p class="state">${intro} (<code>${esc(dir)}</code>).</p>${table(["", "Section", "Report and branch", "Wrong in the brief (first items)"], rows)}`;
}
const brief8Html = () => briefHtml(b8, "docs/briefs/b8/<X>-report.md", "What each section found wrong in the brief, as written in its report. Nothing built that night is deployed: it is on spike branches");
function brief11Html() {
  const progress = b11p ? (isMiss(b11p) ? md(b11p) : `Progress file: ${b11p.rows} entries; last at <b>${esc(b11p.time)}</b>: ${md(b11p.what)}`) : "no progress file yet";
  return `<p class="state">${progress}</p>${briefHtml(b11, "docs/briefs/b11/S<n>-report.md", "Brief 11's ten sections and what each found wrong in the brief, as written in its report")}`;
}
const q = questionsHtml();
const gitLine = Object.entries(REPOS).map(([k, r]) => `${k}: ${r ? esc(r.dir) : "unknown (not found)"}`).join(" · ");
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sukaan status</title>
<style>
:root { --bg:#ffffff; --fg:#16181d; --muted:#5d636e; --line:#d9dce1; --head:#f3f4f6; --ok:#e9f6ec; --okfg:#145c2a; --todo:#fff8e6; --alarm:#b3121f; --alarmbg:#fde8ea; --code:#f0f1f3; --un:#8a1b8a; }
@media (prefers-color-scheme: dark) { :root { --bg:#121417; --fg:#e7e9ec; --muted:#9aa1ac; --line:#2c3138; --head:#1b1f24; --ok:#132a1b; --okfg:#8fd6a4; --todo:#2a2412; --alarm:#ff6b75; --alarmbg:#3a1216; --code:#23272d; --un:#e08ae0; } }
* { box-sizing:border-box; }
body { margin:0; padding:12px 16px 24px; background:var(--bg); color:var(--fg); font:13px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; }
h1 { font-size:16px; margin:0 0 4px; } h2 { font-size:14px; margin:14px 0 6px; border-bottom:1px solid var(--line); padding-bottom:2px; } h3 { font-size:13px; margin:10px 0 4px; }
.meta { color:var(--muted); font-size:12px; margin-bottom:8px; }
.alarm { border:3px solid var(--alarm); background:var(--alarmbg); padding:10px 12px; margin:6px 0 10px; }
.alarm .big { color:var(--alarm); font-weight:800; font-size:22px; letter-spacing:.2px; margin-bottom:4px; }
.alarm div { margin:2px 0; } .alarm .src { color:var(--muted); font-size:11px; }
.grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(560px, 1fr)); gap:4px 20px; }
table { border-collapse:collapse; width:100%; margin:2px 0 6px; }
th, td { border:1px solid var(--line); padding:2px 5px; vertical-align:top; text-align:left; white-space:pre-line; }
th { background:var(--head); font-weight:600; }
tr.ok td { background:var(--ok); } tr.ok td:first-child { color:var(--okfg); font-weight:600; }
tr.todo td { background:var(--todo); }
tr.part td { background:var(--head); font-weight:600; }
code { background:var(--code); padding:0 3px; border-radius:2px; font-size:12px; }
.unparsed { color:var(--un); font-weight:600; }
.note { color:var(--muted); }
.state, .agreed { margin:4px 0; } .agreed { font-size:14px; }
details summary { cursor:pointer; color:var(--muted); }
footer { margin-top:14px; color:var(--muted); font-size:12px; }
</style>
</head>
<body>
<h1>Sukaan: status</h1>
<div class="meta">Generated ${esc(NOW.toISOString())} by <code>node scripts/status/generate.mjs</code> (run from <code>${esc(ROOT)}</code>) from the docs and the local git refs. <b>Do not edit this file</b>: re-run the command. ${unparsed.length ? `<span class="unparsed">${unparsed.length} fact(s) could not be parsed (listed at the foot).</span>` : "Every fact on this page was parsed."}</div>
${alarm()}
<div class="grid">
<section><h2>${NO_PRODUCTION ? "Built versus on the integration line" : "Deployed versus built"}</h2>${dvbHtml()}</section>
<section><h2>${NO_PRODUCTION ? "Waiting on you (what is still live after ADR-049)" : "Waiting on you, in runbook order"}</h2>${runbookHtml()}</section>
<section style="grid-column:1/-1"><h2>What the owner has already ruled (docs/owner/FROM-OWNER.md)</h2>${rulingsHtml()}</section>
<section><h2>Phase 0 steps and their golden-master results</h2>${phase0Html()}</section>
<section><h2>Tier 1 and Tier 2</h2>${tiersHtml()}</section>
${NO_PRODUCTION ? `<section style="grid-column:1/-1"><h2>Brief 11 sections (this run)</h2>${brief11Html()}</section>` : ""}
<section style="grid-column:1/-1"><h2>Brief 8 sections (${NO_PRODUCTION ? "earlier spike work" : "tonight's spike work"})</h2>${brief8Html()}</section>
<section style="grid-column:1/-1"><h2>${q.allClosed ? `Questions, rounds 1 to 8: closed by ALL-QUESTIONS-CLOSED.md` : `Open questions, rounds 1 to 8 (${q.openTotal} open)`}</h2>${q.html}</section>
</div>
<footer>
<div>Git checkouts read (read-only): ${gitLine}</div>
${unparsed.length ? `<div class="unparsed">Unparsed: ${unparsed.map((u) => `${esc(u.rel)} (${esc(u.what)})`).join("; ")}</div>` : ""}
</footer>
</body>
</html>
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
console.log(`wrote ${path.relative(ROOT, OUT)} (${html.length} bytes)`);
if (unparsed.length) for (const u of unparsed) console.log(`unparsed: ${u.rel} (${u.what})`);
