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
 *          --ref <pinned sha> [--fixture-mongo <url>]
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

const readBody = (req) => new Promise((res) => { const b = []; req.on("data", (d) => b.push(d)); req.on("end", () => res(Buffer.concat(b))); });

async function record() {
  const upstream = arg("upstream") || die("--upstream is required");
  const port = Number(arg("port") || die("--port is required"));
  const out = arg("out") || die("--out is required");
  const ref = arg("ref") || die("--ref (the pinned git sha) is required");
  const fx = arg("fixture-mongo");
  const header = { recording: "p2-04 raw responses", pinnedRef: ref, upstream, fixture: fx ? await fixtureFingerprint(fx) : null, recordedAt: new Date().toISOString() };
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
    const prev = seen.get(key);
    if (prev && (prev.status !== row.status || prev.body !== row.body)) {
      console.error(`[record-replay] REFUSED: ${key} answered differently on a repeat; it cannot be replayed`);
      process.exitCode = 1;
    }
    if (!prev) { seen.set(key, row); fs.appendFileSync(out, JSON.stringify(row) + "\n"); }
    res.writeHead(r.status, Object.fromEntries(hdrs)).end(bytes);
  }).listen(port, "127.0.0.1", () => console.error(`[record-replay] recording ${upstream} on ${port} into ${out} (ref ${ref})`));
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
      res.writeHead(599, { "content-type": "application/json" }).end(JSON.stringify({ recordReplay: "NOT RECORDED", key: keyOf(req.method, req.url, req.headers), pinnedRef: header.pinnedRef }));
      return;
    }
    res.writeHead(row.status, Object.fromEntries(row.headers)).end(Buffer.from(row.body, "base64"));
  }).listen(port, "127.0.0.1", () => console.error(`[record-replay] replaying ${rows.size} answers of ${header.pinnedRef} on ${port}`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (mode === "record") await record();
  else if (mode === "replay") await replay();
  else die("usage: record-replay.mjs record|replay ...");
}
