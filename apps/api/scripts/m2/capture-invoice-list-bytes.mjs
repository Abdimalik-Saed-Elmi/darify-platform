#!/usr/bin/env node
/*
 * TICKET 72: THE MONGO ARM'S `GET /financial/invoices` RESPONSES, BYTE FOR BYTE, BEFORE AND AFTER.
 *
 * Ticket 72 asks for the Mongo arm's responses to be proved byte-identical across the fix, on a lane
 * copy (PR #52's discipline). The measurement that precedes the fix
 * (measure-invoice-tie-order.mjs + its layout control) says that cannot be: MongoDB's within-tie
 * order is the collection's physical scan order, not a property of the data, so NO deterministic
 * second key reproduces it and ANY total order changes the Mongo arm's bytes. This script is how
 * that is proved rather than asserted: it captures the arm's bytes on the same databases before and
 * after the handler change, and `--compare` says exactly which requests changed, which rows moved,
 * and - the part that matters for a money route - whether the UNION of the rows and every row's
 * money fields are the same records in a different order, or different records.
 *
 * It drives the harness the way the comparator drives it: the same four list shapes per manager
 * (default page, ?page=1&limit=5, ?page=2&limit=5, ?buildingId=<his own>) and the same
 * x-harness-* principal headers (run.ts headersFor), built from the lane's own MongoDB documents, so
 * the bytes are the bytes the comparator would compare.
 *
 *   node scripts/m2/capture-invoice-list-bytes.mjs --base=http://127.0.0.1:4891 --db=<laneMongoDb> \
 *     --mongo=<url> --out=<dir>
 *   node scripts/m2/capture-invoice-list-bytes.mjs --compare=<beforeDir> --with=<afterDir>
 *
 * EXIT CODE: capture 0 = every request answered 200 with a non-empty data array, 1 = one did not,
 * 2 = could not answer. --compare 0 = the bytes are identical, 1 = they differ (the report says
 * how), 2 = could not answer. A capture that cannot reach the harness is 2, never 0.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API, "package.json"));
const { MongoClient } = require("mongodb");

const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) ?? "").split("=").slice(1).join("=") || null;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const id = (v) => (v && typeof v === "object" && typeof v.toHexString === "function" ? v.toHexString() : String(v));

const COMPARE = arg("compare");
if (COMPARE) {
  const WITH = arg("with");
  if (!WITH) { console.error("--compare needs --with=<dir>"); process.exit(2); }
  const read = (d) => JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8"));
  let before, after;
  try { before = read(COMPARE); after = read(WITH); } catch (e) { console.error(String(e)); process.exit(2); }
  const byName = (m) => new Map(m.requests.map((r) => [r.name, r]));
  const b = byName(before);
  const a = byName(after);
  const names = [...new Set([...b.keys(), ...a.keys()])].sort();
  const rows = [];
  for (const n of names) {
    const x = b.get(n);
    const y = a.get(n);
    if (!x || !y) { rows.push({ name: n, present: { before: !!x, after: !!y } }); continue; }
    const xb = fs.readFileSync(path.join(COMPARE, x.file), "utf8");
    const yb = fs.readFileSync(path.join(WITH, y.file), "utf8");
    const ids = (body) => (JSON.parse(body).data ?? []).map((r) => r.id);
    const money = (body) =>
      Object.fromEntries(
        (JSON.parse(body).data ?? []).map((r) => [r.id, [r.invoiceNumber, r.totalAmount, r.paidAmount, r.balance, r.status].join("|")]),
      );
    const xi = ids(xb);
    const yi = ids(yb);
    const xm = money(xb);
    const ym = money(yb);
    const shared = xi.filter((i) => yi.includes(i));
    rows.push({
      name: n,
      url: x.url,
      bytesIdentical: xb === yb,
      sha256: { before: sha(xb), after: sha(yb) },
      rows: { before: xi.length, after: yi.length },
      sameSetOfRows: JSON.stringify([...xi].sort()) === JSON.stringify([...yi].sort()),
      rowsInCommon: shared.length,
      rowsOnlyBefore: xi.filter((i) => !yi.includes(i)),
      rowsOnlyAfter: yi.filter((i) => !xi.includes(i)),
      everySharedRowIdenticalInItsMoneyFields: shared.every((i) => xm[i] === ym[i]),
      sharedRowsWhoseMoneyFieldsDiffer: shared.filter((i) => xm[i] !== ym[i]),
    });
  }
  const identical = rows.every((r) => r.bytesIdentical);
  process.stdout.write(
    JSON.stringify(
      {
        ticket: 72,
        probe: "the Mongo arm's /financial/invoices bytes, before vs after the tiebreak",
        before: { dir: COMPARE, capturedAt: before.capturedAt, handlerOrderBy: before.handlerOrderBy },
        after: { dir: WITH, capturedAt: after.capturedAt, handlerOrderBy: after.handlerOrderBy },
        requests: rows.length,
        byteIdenticalThroughout: identical,
        requestsWhoseBytesChanged: rows.filter((r) => !r.bytesIdentical).map((r) => r.name),
        requestsWhoseRowSetChanged: rows.filter((r) => !r.sameSetOfRows).map((r) => r.name),
        everySharedRowKeptItsMoneyFields: rows.every((r) => r.everySharedRowIdenticalInItsMoneyFields),
        verdict: identical ? "BYTE-IDENTICAL" : "CHANGED",
        detail: rows,
      },
      null,
      2,
    ) + "\n",
  );
  process.exit(identical ? 0 : 1);
}

const BASE = arg("base");
const OUT = arg("out");
const MONGO = arg("mongo") ?? process.env.AB_MONGO_URL;
const DB = arg("db") ?? process.env.AB_MONGO_DB;
const LABEL = arg("label") ?? "capture";
const ORDERBY = arg("handler-orderby") ?? "(not stated)";
if (!BASE || !OUT || !MONGO || !DB) { console.error("usage: --base= --out= --mongo= --db= [--label=] [--handler-orderby=]"); process.exit(2); }

const client = new MongoClient(MONGO, { directConnection: false });
let exitCode = 2;
try {
  await client.connect();
  const db = client.db(DB);
  const users = await db.collection("User").find({}).sort({ email: 1 }).toArray();
  const assignments = await db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
  const company = await db.collection("Company").findOne({});
  const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
  if (!company || managers.length === 0) throw new Error("no Company, or no live MANAGER, in the lane database");

  fs.mkdirSync(OUT, { recursive: true });
  const requests = [];
  let bad = 0;
  for (const m of managers) {
    const mine = assignments
      .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
      .map((a) => id(a.buildingId));
    const headers = {
      "x-harness-company-id": id(company._id),
      "x-harness-user-id": id(m._id),
      "x-harness-user-role": "MANAGER",
      ...(mine.length ? { "x-harness-building-ids": mine.join(",") } : {}),
    };
    const who = String(m.email);
    const shapes = [
      ["his invoices (default page)", "/api/v1/manager/financial/invoices"],
      ["his invoices, page 1 limit 5", "/api/v1/manager/financial/invoices?page=1&limit=5"],
      ["his invoices, page 2 limit 5", "/api/v1/manager/financial/invoices?page=2&limit=5"],
      ...(mine[0] ? [["his invoices narrowed to one of his own buildings", `/api/v1/manager/financial/invoices?buildingId=${mine[0]}`]] : []),
    ];
    for (const [what, url] of shapes) {
      const res = await fetch(`${BASE}${url}`, { headers });
      const body = await res.text();
      const name = `manager ${who}: ${what}`;
      const file = `${sha(name).slice(0, 12)}.json`;
      fs.writeFileSync(path.join(OUT, file), body);
      let n = -1;
      try { n = (JSON.parse(body).data ?? []).length; } catch { n = -1; }
      if (res.status !== 200 || n <= 0) bad++;
      requests.push({ name, url, status: res.status, rows: n, bytes: body.length, sha256: sha(body), file, headers: { ...headers } });
    }
  }
  const manifest = { ticket: 72, label: LABEL, capturedAt: new Date().toISOString(), base: BASE, mongoDb: DB, handlerOrderBy: ORDERBY, requests };
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  process.stdout.write(JSON.stringify({ ...manifest, requests: requests.map(({ headers, ...r }) => r) }, null, 2) + "\n");
  exitCode = bad === 0 ? 0 : 1;
} catch (e) {
  console.error(String(e?.stack ?? e));
  exitCode = 2;
}
await client.close().catch(() => {});
process.exit(exitCode);
