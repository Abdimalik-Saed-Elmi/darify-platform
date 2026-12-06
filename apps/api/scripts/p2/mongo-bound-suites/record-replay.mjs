#!/usr/bin/env node
/*
 * P2-04 (issue #102), the owner's ruling of 6 December: after an Express route is deleted, its reads
 * are judged against a RECORDING (ADR-057). The pinned legacy app, served live from its own worktree,
 * is only the GENERATOR. This is the smallest tool that makes that true for the existing comparator
 * (scripts/ab-comparator/run.ts) without changing it:
 *
 *   record  a proxy in front of the pinned harness (arm A). Every request run.ts sends - including
 *           /__harness/identity and /__harness/route-table - is forwarded, and the RAW answer (status,
 *           headers, body bytes) is written to an NDJSON file whose first line names the pinned git
 *           ref and the fixture fingerprint:
 *     node record-replay.mjs record --upstream http://127.0.0.1:4601 --port 4604 --out <file> \
 *          --tag p2-pin/<group>/<yyyy-mm-dd> [--fixture-mongo <url>]
 *
 *           #121 - THE PINNED REF IS MEASURED, NOT TAKEN. The first version took `--ref <sha>` as an
 *           argument, so a generator serving a DIRTY tree recorded under a clean commit's name (the
 *           Fable re-check of PR #119). Now, before anything is recorded:
 *             - the generator states its own commit: /__harness/identity `servingTree`, measured by the
 *               harness from its own tree at boot (scripts/postgres-boot/serving-tree.ts). Missing, or
 *               `dirty: true` -> REFUSED (exit 2): a recording is never made from a dirty tree;
 *             - `--tag` must be a PUSHED pin tag, `p2-pin/<group>/<yyyy-mm-dd>`: `git ls-remote --tags
 *               origin` must list it, and the commit it names (peeled) must BE the generator's commit,
 *               or REFUSED (exit 2). So a recording never names a commit that exists only in somebody's
 *               worktree, and never names one the generator was not serving;
 *             - every /__harness/identity the comparator asks for while recording is checked again: a
 *               generator that is restarted on other code mid-recording fails the recording (exit 1).
 *           The header carries the tag, its commit, the ls-remote line it was checked against, and the
 *           generator's identity.
 *   check   re-checks a recording's header against origin (the gate a deletion PR's recording passes):
 *     node record-replay.mjs check --file <file>
 *           exit 0 = the header's tag is listed by `git ls-remote --tags origin` with the header's
 *           commit, and every recorded identity answer states that commit from a clean tree;
 *           1 = it is not; 2 = it could not be checked. The verdict is also printed as JSON.
 *   replay  serves the recorded answers on a port, with no legacy app and no install behind it:
 *     node record-replay.mjs replay --file <file> --port 4604 [--fixture-mongo <url>]
 *           A request that was not recorded answers 599 with a JSON body naming it, so a plan that
 *           drifted from its recording can never be compared against nothing. With --fixture-mongo
 *           the fixture's current fingerprint (MongoDB dbHash md5) must equal the recorded one, or
 *           replay refuses to start (exit 2): a recording only means something over its own fixture.
 *
 * A request is keyed by method, URL and every x-harness-* header (run.ts's actor and scope). The
 * same key recorded twice must have answered the same bytes, or record fails: a read whose answer
 * changes between two identical requests cannot be replayed honestly.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "../../..");
const require = createRequire(path.join(API, "package.json"));

const [mode, ...rest] = process.argv.slice(2);
const arg = (n) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : undefined; };
const die = (m) => { console.error(`[record-replay] ${m}`); process.exit(2); };
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "content-length", "date"]);

export const keyOf = (method, url, headers) =>
  [method, url, ...Object.keys(headers).filter((h) => h.toLowerCase().startsWith("x-harness-")).sort().map((h) => `${h.toLowerCase()}=${headers[h]}`)].join(" ");

export async function fixtureFingerprint(mongoUrl) {
  const { MongoClient } = require("mongodb");
  const c = await MongoClient.connect(mongoUrl.includes("?") ? mongoUrl : `${mongoUrl}?directConnection=true`);
  try {
    const r = await c.db().command({ dbHash: 1 });
    return { kind: "mongodb-dbHash-md5", database: c.db().databaseName, md5: r.md5 };
  } finally {
    await c.close();
  }
}

/** The pin tag scheme (plan 02 section 3, #121): p2-pin/<group>/<yyyy-mm-dd>. */
export const PIN_TAG = /^p2-pin\/[a-z0-9]+(?:-[a-z0-9]+)*\/\d{4}-\d{2}-\d{2}$/;

/**
 * What origin says a tag names: `git ls-remote --tags origin refs/tags/<tag>`, peeled when annotated.
 * Asked from this file's own repository (the generator's origin is the same repository). Throws when
 * git cannot ask; returns null when origin does not list the tag.
 */
export function remoteTagCommit(tag, cwd = HERE) {
  const out = execFileSync("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const lines = out.split(/\r?\n/).filter(Boolean).map((l) => l.split("\t"));
  const peeled = lines.find(([, r]) => r === `refs/tags/${tag}^{}`);
  const plain = lines.find(([, r]) => r === `refs/tags/${tag}`);
  const hit = peeled ?? plain;
  return hit ? { sha: hit[0], line: lines.map((l) => l.join(" ")).join(" ; "), annotated: Boolean(peeled) } : null;
}

/** The serving tree a harness identity answer states, or a reason it states none. */
export function servingTreeOf(identity) {
  const t = identity?.servingTree;
  if (!t || typeof t.sha !== "string" || !/^[0-9a-f]{40}$/.test(t.sha) || typeof t.dirty !== "boolean") return { error: `no servingTree in the identity (${JSON.stringify(t ?? null)})` };
  return { tree: t };
}

const readBody = (req) => new Promise((res) => { const b = []; req.on("data", (d) => b.push(d)); req.on("end", () => res(Buffer.concat(b))); });

async function record() {
  const upstream = arg("upstream") || die("--upstream is required");
  const port = Number(arg("port") || die("--port is required"));
  const out = arg("out") || die("--out is required");
  if (arg("ref")) die("REFUSED: --ref is gone (#121) - the pinned commit is MEASURED from the generator; name its pushed pin tag with --tag p2-pin/<group>/<yyyy-mm-dd>");
  const tag = arg("tag") || die("--tag (a pushed pin tag, p2-pin/<group>/<yyyy-mm-dd>) is required");
  if (!PIN_TAG.test(tag)) die(`REFUSED: --tag ${tag} is not a pin tag (p2-pin/<group>/<yyyy-mm-dd>)`);
  // 1. the generator's own statement of the code it serves, measured from its tree at boot
  let identity;
  try { identity = await (await fetch(`${upstream}/__harness/identity`)).json(); } catch (e) { die(`the generator at ${upstream} would not state its identity: ${e.message}`); }
  const st = servingTreeOf(identity);
  if (st.error) die(`REFUSED: the generator does not state the commit it serves - ${st.error}`);
  if (st.tree.dirty) die(`REFUSED: the generator serves a DIRTY tree (${st.tree.dirtyPathCount} path(s): ${st.tree.dirtyPaths.slice(0, 5).join("; ")}). A recording is never made from a dirty tree.`);
  // 2. the tag, as ORIGIN lists it, must name that commit
  let remote;
  try { remote = remoteTagCommit(tag); } catch (e) { die(`git ls-remote could not ask origin about ${tag}: ${String(e.message).split("\n")[0]}`); }
  if (!remote) die(`REFUSED: origin does not list the tag ${tag} (git ls-remote --tags origin). Push it first: a recording never names a commit that exists only in a worktree.`);
  if (remote.sha !== st.tree.sha) die(`REFUSED: origin's ${tag} names ${remote.sha}, and the generator serves ${st.tree.sha}`);
  const fx = arg("fixture-mongo");
  const header = {
    recording: "p2-04 raw responses",
    pinnedRef: tag,
    pinnedSha: st.tree.sha,
    pinCheckedAgainst: { command: `git ls-remote --tags origin refs/tags/${tag}`, answered: remote.line, annotated: remote.annotated },
    generator: { upstream, lane: identity.lane ?? null, servingTree: st.tree },
    upstream,
    fixture: fx ? await fixtureFingerprint(fx) : null,
    recordedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(header) + "\n");
  const seen = new Map();
  http.createServer(async (req, res) => {
    const body = await readBody(req);
    const headers = { ...req.headers };
    delete headers.host;
    let r;
    try {
      r = await fetch(upstream + req.url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
    } catch (e) {
      res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ recordReplay: `upstream unreachable: ${e.message}` }));
      return;
    }
    const bytes = Buffer.from(await r.arrayBuffer());
    const hdrs = [...r.headers.entries()].filter(([h]) => !HOP.has(h));
    const key = keyOf(req.method, req.url, req.headers);
    const row = { key, status: r.status, headers: hdrs, body: bytes.toString("base64") };
    if (req.url === "/__harness/identity") {
      let again = null;
      try { again = servingTreeOf(JSON.parse(bytes.toString("utf8"))); } catch { again = { error: "not JSON" }; }
      if (again.error || again.tree.sha !== header.pinnedSha || again.tree.dirty) {
        console.error(`[record-replay] REFUSED: the generator's identity moved while recording (${again.error ?? `${again.tree.sha}${again.tree.dirty ? " dirty" : ""}`}, recorded header ${header.pinnedSha})`);
        process.exitCode = 1;
      }
    }
    const prev = seen.get(key);
    if (prev && (prev.status !== row.status || prev.body !== row.body)) {
      console.error(`[record-replay] REFUSED: ${key} answered differently on a repeat; it cannot be replayed`);
      process.exitCode = 1;
    }
    if (!prev) { seen.set(key, row); fs.appendFileSync(out, JSON.stringify(row) + "\n"); }
    res.writeHead(r.status, Object.fromEntries(hdrs)).end(bytes);
  }).listen(port, "127.0.0.1", () => console.error(`[record-replay] recording ${upstream} on ${port} into ${out} (pin ${tag} = ${header.pinnedSha}, checked against origin)`));
}

export function loadRecording(file) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const [header, ...rows] = lines;
  return { header, rows: new Map(rows.map((r) => [r.key, r])) };
}

async function replay() {
  const file = arg("file") || die("--file is required");
  const port = Number(arg("port") || die("--port is required"));
  const { header, rows } = loadRecording(file);
  const fx = arg("fixture-mongo");
  if (fx) {
    const now = await fixtureFingerprint(fx);
    if (!header.fixture || header.fixture.md5 !== now.md5) die(`REFUSED: the fixture is not the recorded one (recorded ${header.fixture?.md5 ?? "none"}, now ${now.md5})`);
  }
  http.createServer(async (req, res) => {
    await readBody(req);
    const row = rows.get(keyOf(req.method, req.url, req.headers));
    if (!row) {
      res.writeHead(599, { "content-type": "application/json" }).end(JSON.stringify({ recordReplay: "NOT RECORDED", key: keyOf(req.method, req.url, req.headers), pinnedRef: header.pinnedRef, pinnedSha: header.pinnedSha ?? null }));
      return;
    }
    res.writeHead(row.status, Object.fromEntries(row.headers)).end(Buffer.from(row.body, "base64"));
  }).listen(port, "127.0.0.1", () => console.error(`[record-replay] replaying ${rows.size} answers of ${header.pinnedRef} on ${port}`));
}

/**
 * check: a recording's header, against origin and against its own recorded identity answers.
 * Returns { verdict, problems, ... }; the CLI exits 0 / 1, and 2 when origin cannot be asked.
 */
export function checkRecording(file) {
  const { header, rows } = loadRecording(file);
  const problems = [];
  if (!header || typeof header.pinnedRef !== "string" || !PIN_TAG.test(header.pinnedRef)) problems.push(`the header's pinnedRef ${JSON.stringify(header?.pinnedRef)} is not a pin tag (p2-pin/<group>/<yyyy-mm-dd>)`);
  if (!header || !/^[0-9a-f]{40}$/.test(String(header.pinnedSha))) problems.push(`the header names no pinned commit (pinnedSha ${JSON.stringify(header?.pinnedSha)})`);
  let remote = null;
  if (!problems.length) {
    remote = remoteTagCommit(header.pinnedRef); // throws -> could not check
    if (!remote) problems.push(`origin does not list ${header.pinnedRef} (git ls-remote --tags origin)`);
    else if (remote.sha !== header.pinnedSha) problems.push(`origin's ${header.pinnedRef} names ${remote.sha}; the header says ${header.pinnedSha}`);
  }
  const identities = [...rows.values()].filter((r) => r.key.startsWith("GET /__harness/identity"));
  if (!identities.length) problems.push("the recording holds no /__harness/identity answer, so it cannot show which code answered");
  for (const r of identities) {
    let st;
    try { st = servingTreeOf(JSON.parse(Buffer.from(r.body, "base64").toString("utf8"))); } catch { st = { error: "not JSON" }; }
    if (st.error) problems.push(`recorded identity: ${st.error}`);
    else if (st.tree.sha !== header.pinnedSha) problems.push(`recorded identity states ${st.tree.sha}, the header ${header.pinnedSha}`);
    else if (st.tree.dirty) problems.push("recorded identity states a DIRTY tree");
  }
  return { tool: "record-replay.mjs check (#121)", verdict: problems.length ? "FAIL" : "PASS", file: path.basename(file), pinnedRef: header?.pinnedRef ?? null, pinnedSha: header?.pinnedSha ?? null, origin: remote, recordedIdentities: identities.length, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (mode === "record") await record();
  else if (mode === "replay") await replay();
  else if (mode === "check") {
    const file = arg("file") || die("--file is required");
    let res;
    try { res = checkRecording(file); } catch (e) { die(`could not check ${file} against origin: ${String(e.message).split("\n")[0]}`); }
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.verdict === "PASS" ? 0 : 1);
  } else die("usage: record-replay.mjs record|replay|check ...");
}
