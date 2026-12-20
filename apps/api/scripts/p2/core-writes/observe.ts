/*
 * P2-01 (issue #99) - THE MODELS EACH buildings/core WRITE CHANGES, OBSERVED, NOT READ FROM CODE.
 *
 *   bash apps/api/scripts/p2/core-writes/observe.sh <scratch-dir>     (starts its own mongod)
 *
 * For every write registration walkModule() finds (module.ts - the same walk the inventory gate
 * pins), this sends ONE representative request through the application's own admin and manager
 * routers (real `authenticate` with a real signed JWT, real guard chain, real handlers) on the
 * Express-on-MongoDB stack, and snapshots EVERY collection of the database before and after it:
 * a count and a sha256 per document (canonical EJSON). The collections whose documents were
 * inserted, deleted or changed are the write's observed model set, AuditLog included, and the
 * top-level fields written are recorded so a money term (MONEY-VERDICTS) can be seen landing.
 *
 * The database is THIS RUN'S OWN: a mongod the wrapper started on its own port and dbpath, holding
 * a fresh copy (documents and indexes) of a copy taken from the shared fixture sukaan_b23_test the
 * way lane drivers take one (scripts/m2/copy-source-collections.mjs, read-only on 27017). This
 * refuses to run against 27017.
 *
 * OUTBOUND CALLS ARE REFUSED, not merely unconfigured: http/https.request and fetch to any host but
 * 127.0.0.1 throw and are recorded per step (so an SMS, email or Spaces call cannot leave, and a write
 * that tries is visible). DO_SPACES_* are blank, so uploads take the code's own fallback path.
 *
 * Exit 0 = every walked write has exactly one step and every step ran; the file is written.
 * Exit 1 = a walked write has no step, or a step has no walked write (the two lists disagree).
 * Exit 2 = could not run.
 */
import fs from "fs";
import http from "http";
import https from "https";
import path from "path";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { MongoClient, BSON, ObjectId, type Db } from "mongodb";
import { Prisma } from "@prisma/client";
import { buildApp, walkModule } from "./module";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { maskSecrets } = require("../fake-providers/fake-providers.cjs") as { maskSecrets: (v: unknown) => unknown };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PORTAL, seedUtilityPortal } = require("../utility-portal-seed.cjs") as {
  PORTAL: Record<"ext" | "bare" | "own" | "plain", { company: ObjectId; user: ObjectId }>;
  seedUtilityPortal: (db: Db) => Promise<Record<string, number>>;
};

const WORK_URL = process.env.DATABASE_URL || "";
const SRC_DB = process.env.P201_SRC_DB || "p201_core_writes_src";
const OUT = process.argv[2] || path.join(__dirname, "observations.json");

function die(why: string): never {
  process.stderr.write(`observe-core-writes: CANNOT RUN - ${why}\n`);
  process.exit(2);
}
if (!WORK_URL) die("DATABASE_URL is not set");
if (/:27017\b/.test(WORK_URL)) die("refusing 27017: the shared fixture is read-only to this script");
if ((process.env.SUKAAN_DB || "mongo") !== "mongo") die("this observes the Express-on-MongoDB stack; SUKAAN_DB must be unset or mongo");
const WORK_DB = new URL(WORK_URL.replace(/^mongodb:/, "http:")).pathname.replace(/^\//, "");
if (!WORK_DB || WORK_DB === SRC_DB || WORK_DB === "sukaan_b23_test") die(`bad work database name ${WORK_DB}`);

// ---- outbound refusal (the SMS / email / Spaces stub) ------------------------------------------
const outbound: string[] = [];
const isLocal = (host: string) => host === "127.0.0.1" || host === "localhost" || host === "::1";
for (const mod of [http, https] as Array<typeof http>) {
  for (const fn of ["request", "get"] as const) {
    const orig = mod[fn] as (...a: unknown[]) => http.ClientRequest;
    (mod as unknown as Record<string, unknown>)[fn] = (...args: unknown[]) => {
      const a0 = args[0] as string | URL | { hostname?: string; host?: string };
      const host = typeof a0 === "string" ? new URL(a0).hostname : a0 instanceof URL ? a0.hostname : a0?.hostname || a0?.host || "";
      if (!isLocal(String(host).replace(/:\d+$/, ""))) {
        outbound.push(`${fn} ${host}`);
        throw new Error(`observe-core-writes: outbound call to ${host} refused`);
      }
      return orig.apply(mod, args);
    };
  }
}
const origFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (!isLocal(u.hostname)) {
    outbound.push(`fetch ${u.hostname}`);
    throw new Error(`observe-core-writes: outbound fetch to ${u.hostname} refused`);
  }
  return origFetch(input, init);
}) as typeof fetch;

// ---- the snapshot --------------------------------------------------------------------------------
type Snap = Map<string, Map<string, { sha: string; doc: Record<string, unknown> }>>;
const collectionToModel = new Map<string, string>(
  Prisma.dmmf.datamodel.models.map((m) => [m.dbName || m.name, m.name] as [string, string]),
);
const canon = (v: unknown) => BSON.EJSON.stringify(v as never, { relaxed: false });

async function snapshot(db: Db): Promise<Snap> {
  const snap: Snap = new Map();
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
  for (const name of names) {
    const docs = new Map<string, { sha: string; doc: Record<string, unknown> }>();
    for (const d of await db.collection(name).find({}).toArray()) {
      docs.set(canon(d._id), { sha: crypto.createHash("sha256").update(canon(d)).digest("hex"), doc: d });
    }
    snap.set(name, docs);
  }
  return snap;
}

type Change = { model: string; collection: string; inserted: number; deleted: number; modified: number; fieldsWritten: string[] };
function diff(a: Snap, b: Snap): Change[] {
  const out: Change[] = [];
  const names = [...new Set([...a.keys(), ...b.keys()])].sort();
  for (const name of names) {
    const before = a.get(name) ?? new Map();
    const after = b.get(name) ?? new Map();
    let inserted = 0, deleted = 0, modified = 0;
    const fields = new Set<string>();
    for (const [id, v] of after) {
      const was = before.get(id);
      if (!was) {
        inserted += 1;
        Object.keys(v.doc).filter((k) => k !== "_id").forEach((k) => fields.add(k));
      } else if (was.sha !== v.sha) {
        modified += 1;
        const keys = new Set([...Object.keys(was.doc), ...Object.keys(v.doc)]);
        for (const k of keys) if (canon(was.doc[k] ?? null) !== canon(v.doc[k] ?? null)) fields.add(k);
      }
    }
    for (const id of before.keys()) if (!after.has(id)) deleted += 1;
    if (inserted || deleted || modified) {
      out.push({ model: collectionToModel.get(name) ?? `?${name}`, collection: name, inserted, deleted, modified, fieldsWritten: [...fields].sort() });
    }
  }
  return out;
}
const sameSnap = (a: Snap, b: Snap) => diff(a, b).length === 0;

async function settledSnapshot(db: Db): Promise<Snap> {
  // A write's observers may finish after the response; wait until two snapshots 400ms apart agree.
  let prev = await snapshot(db);
  for (let i = 0; i < 15; i += 1) {
    await new Promise((r) => setTimeout(r, 400));
    const next = await snapshot(db);
    if (sameSnap(prev, next)) return next;
    prev = next;
  }
  die("the database never settled after a request (still changing after 6s)");
}

// ---- the fixture copy ------------------------------------------------------------------------------
async function freshCopy(client: MongoClient): Promise<Db> {
  const src = client.db(SRC_DB);
  const work = client.db(WORK_DB);
  await work.dropDatabase();
  const names = (await src.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
  if (!names.length) die(`${SRC_DB} is empty; take the source copy first (observe.sh does)`);
  for (const name of names) {
    const docs = await src.collection(name).find({}).toArray();
    await work.createCollection(name);
    if (docs.length) await work.collection(name).insertMany(docs);
    const idx = (await src.collection(name).listIndexes().toArray()).filter((i) => i.name !== "_id_");
    for (const i of idx) {
      const { key, name: iname, v: _v, ns: _ns, ...opts } = i as Record<string, unknown>;
      await work.collection(name).createIndex(key as never, { name: iname as string, ...(opts as object) });
    }
  }
  return work;
}

// ---- the steps ---------------------------------------------------------------------------------------
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a1d6e9f40000000049454e44ae426082",
  "hex",
);
type Ctx = Record<string, string>;
type Step = {
  key: string;
  as: "admin" | "manager" | "global" | "utility" | "utilityWaste";
  url: (c: Ctx) => string;
  body?: (c: Ctx) => unknown;
  upload?: boolean;
  /** #194: text fields sent beside the uploaded file, in this order (an upload with none sends the file alone). */
  fields?: Record<string, string>;
  /** Ids this step's result is read back as, by a lookup in the database after it ran. */
  after?: (db: Db, c: Ctx) => Promise<void>;
  /** Why this step cannot succeed on this fixture, when it cannot. Stated before it runs, checked after. */
  expectRefusal?: string;
};

const A = "/api/v1/admin";
const M = "/api/v1/manager";
/** Prisma stores @db.ObjectId columns as ObjectIds: a 24-hex string in a lookup is one. */
const oid = (v: unknown): unknown => (typeof v === "string" && /^[0-9a-f]{24}$/.test(v) ? new ObjectId(v) : v);
const asQuery = (q: Record<string, unknown>) => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, oid(v)]));
const idOf = async (db: Db, coll: string, q: Record<string, unknown>) => {
  const d = await db.collection(coll).find(asQuery(q)).sort({ _id: 1 }).limit(1).next();
  if (!d) die(`fixture lookup found nothing: ${coll} ${JSON.stringify(q)}`);
  return String(d._id);
};

const STEPS: Step[] = [
  // ======================= admin: buildings, then the same six under the /branches alias =======
  // Each alias twin gets the same request on a building of its own, created by its own mount, so the
  // twins' observed sets are comparable. The /buildings building is deleted before the /branches one
  // is created: the fixture Company's plan allows 5 buildings and it holds 4 (PLAN_LIMIT_EXCEEDED).
  ...(["buildings", "branches"] as const).flatMap((m): Step[] => {
    const tag = m === "buildings" ? "A" : "B";
    const b = `b${tag}`;
    const id = m === "buildings" ? ":buildingId" : ":branchId";
    return [
      { key: `POST ${A}/${m}`, as: "admin", url: () => `${A}/${m}`,
        body: () => ({ name: `P2-01 Tower ${tag}`, city: "Mogadishu", floors: 1, pin: { latitude: 2.04, longitude: 45.34 },
          autoGenerate: { enabled: true, unitPrefix: `P${tag}`, numberingScheme: "sequential", unitsPerFloor: [1], defaultMonthlyRent: 500 } }),
        after: async (db, c) => { c[b] = await idOf(db, "Building", { name: `P2-01 Tower ${tag}` }); c[`${b}unit`] = await idOf(db, "Unit", { buildingId: c[b] }); } },
      { key: `POST ${A}/${m}/upload/:buildingId/image`, as: "admin", upload: true, url: (c) => `${A}/${m}/upload/${c[b]}/image` },
      { key: `POST ${A}/${m}/upload/:buildingId/gallery`, as: "admin", upload: true, url: (c) => `${A}/${m}/upload/${c[b]}/gallery` },
      { key: `PUT ${A}/${m}/${id}`, as: "admin", url: (c) => `${A}/${m}/${c[b]}`, body: () => ({ description: "observed", city: "Hargeisa" }) },
      { key: `PATCH ${A}/${m}/${id}/toggle-status`, as: "admin", url: (c) => `${A}/${m}/${c[b]}/toggle-status`, body: () => ({}) },
      { key: `DELETE ${A}/${m}/${id}/units/:unitId`, as: "admin", url: (c) => `${A}/${m}/${c[b]}/units/${c[`${b}unit`]}` },
      { key: `DELETE ${A}/${m}/${id}`, as: "admin", url: (c) => `${A}/${m}/${c[b]}` },
    ];
  }),
  // ======================= admin: units =======================================================
  // ensureBuildingProperty (BuildingUnitController.ts:476, :804 at the #108 pin; the NestJS unit repository since) creates the building's Property and
  // sets Building.propertyId on the FIRST unit write to a building that has none - a data-dependent
  // write (classes.json conditionalModels). So /buildings bulk-creates on Hodan Towers and creates
  // one unit on Waberi Heights, each the first unit write to its building, and both show it; the
  // /branches twins both run on Bakara Plaza, so the second of them shows the state after the first.
  ...(["buildings", "branches"] as const).flatMap((m): Step[] => {
    const n = m === "buildings" ? "1" : "2";
    const bld = m === "buildings" ? "hodan" : "bakara";
    const one = m === "buildings" ? "waberi" : "bakara";
    const id = m === "buildings" ? ":buildingId" : ":branchId";
    return [
      { key: `POST ${A}/${m}/${id}/units/bulk`, as: "admin", url: (c) => `${A}/${m}/${c[bld]}/units/bulk`,
        body: () => ({ pattern: { prefix: `P2${n}-`, startNumber: 1, count: 2 }, defaults: { floorNumber: 1, monthlyRent: 300, serviceChargeOverride: 5 } }) },
      { key: `POST ${A}/${m}/${id}/units`, as: "admin", url: (c) => `${A}/${m}/${c[one]}/units`,
        body: () => ({ unitNumber: `P2-U${n}`, floorNumber: 1, monthlyRent: 450 }),
        after: async (db, c) => { c[`u${n}`] = await idOf(db, "Unit", { unitNumber: `P2-U${n}` }); } },
      { key: `PUT ${A}/${m}/${id}/units/:unitId`, as: "admin", url: (c) => `${A}/${m}/${c[one]}/units/${c[`u${n}`]}`, body: () => ({ monthlyRent: 475 }) },
    ];
  }),
  // ======================= admin: company-wide units ==========================================
  { key: `POST ${A}/units/bulk-assign-type`, as: "admin", url: () => `${A}/units/bulk-assign-type`, body: (c) => ({ unitIds: [c.u1], unitTypeId: c.type21 }) },
  { key: `POST ${A}/units/upload/:unitId/image`, as: "admin", upload: true, url: (c) => `${A}/units/upload/${c.u1}/image` },
  { key: `POST ${A}/units/upload/:unitId/gallery`, as: "admin", upload: true, url: (c) => `${A}/units/upload/${c.u1}/gallery` },
  // ======================= admin: unit types ==================================================
  { key: `POST ${A}/unit-types`, as: "admin", url: () => `${A}/unit-types`, body: () => ({ name: "P2 Type A", serviceChargeRate: 2 }),
    after: async (db, c) => { c.tA = await idOf(db, "UnitType", { name: "P2 Type A" }); } },
  { key: `POST ${A}/unit-types/bulk`, as: "admin", url: () => `${A}/unit-types/bulk`, body: () => ({ items: [{ name: "P2 Type B", serviceChargeRate: 3 }] }),
    after: async (db, c) => { c.tB = await idOf(db, "UnitType", { name: "P2 Type B" }); } },
  { key: `PUT ${A}/unit-types/:unitTypeId`, as: "admin", url: (c) => `${A}/unit-types/${c.tA}`, body: () => ({ serviceChargeRate: 2.5 }) },
  { key: `DELETE ${A}/unit-types/:unitTypeId`, as: "admin", url: (c) => `${A}/unit-types/${c.tB}` },
  // ======================= admin: facilities ==================================================
  { key: `POST ${A}/facilities`, as: "admin", url: () => `${A}/facilities`, body: () => ({ name: "P2 Pool" }),
    after: async (db, c) => { c.fA = await idOf(db, "Facility", { name: "P2 Pool" }); } },
  { key: `POST ${A}/facilities/bulk`, as: "admin", url: () => `${A}/facilities/bulk`, body: () => ({ items: [{ name: "P2 Gym" }] }),
    after: async (db, c) => { c.fB = await idOf(db, "Facility", { name: "P2 Gym" }); } },
  { key: `PUT ${A}/facilities/:facilityId`, as: "admin", url: (c) => `${A}/facilities/${c.fA}`, body: () => ({ description: "observed" }) },
  { key: `DELETE ${A}/facilities/:facilityId`, as: "admin", url: (c) => `${A}/facilities/${c.fB}` },
  // ======================= admin: persons =====================================================
  { key: `POST ${A}/persons`, as: "admin", url: () => `${A}/persons`, body: () => ({ kind: "INDIVIDUAL", name: "P2-01 Observed Person", phone: "+252610000001" }) },
  // ======================= admin: ownership (MONEY) and the handover (MONEY) ==================
  { key: `PUT ${A}/ownerships/:ownershipId`, as: "admin", url: (c) => `${A}/ownerships/${c.ownHodan1}`, body: () => ({ endDate: "2026-11-30T00:00:00.000Z" }) },
  { key: `POST ${A}/units/:unitId/ownerships`, as: "admin", url: (c) => `${A}/units/${c.unitHodan1}/ownerships`,
    body: (c) => ({ ownerId: c.owner2, startDate: "2026-12-01T00:00:00.000Z" }) },
  { key: `DELETE ${A}/ownerships/:ownershipId`, as: "admin", url: (c) => `${A}/ownerships/${c.ownHodan2}` },
  { key: `POST ${A}/units/:unitId/handover`, as: "admin", url: (c) => `${A}/units/${c.unitHodan3}/handover`,
    body: () => ({ saleRef: "000000000000000000000000", to: "none", transferDate: "2026-12-01T00:00:00.000Z" }),
    expectRefusal: "impossible on this fixture: its Company does not hold the Real Estate (sales) Module (MODULE_DISABLED) and it holds no sales_deals (0 documents). A handover needs a closed sale, which is sales data the fixture does not have; recording one is Phase-3 work (the plan classes H1 MONEY)" },
  // ======================= manager (hassan: Hodan Towers and Waberi Heights) ==================
  { key: `POST ${M}/buildings`, as: "manager", url: () => `${M}/buildings`, body: () => ({ name: "P2-01 Manager Tower" }),
    expectRefusal: "by design: the manager router's POST / is the inline 403 stub MANAGER_CREATE_BUILDING_FORBIDDEN (Building.Routes.ts:50-57); refusing IS its representative answer" },
  { key: `POST ${M}/buildings/upload/:buildingId/image`, as: "manager", upload: true, url: (c) => `${M}/buildings/upload/${c.waberi}/image` },
  { key: `POST ${M}/buildings/upload/:buildingId/gallery`, as: "manager", upload: true, url: (c) => `${M}/buildings/upload/${c.waberi}/gallery` },
  { key: `PUT ${M}/buildings/:buildingId`, as: "manager", url: (c) => `${M}/buildings/${c.waberi}`, body: () => ({ description: "observed by manager" }) },
  { key: `PATCH ${M}/buildings/:buildingId/toggle-status`, as: "manager", url: (c) => `${M}/buildings/${c.waberi}/toggle-status`, body: () => ({}) },
  { key: `POST ${M}/buildings/:buildingId/units/bulk`, as: "manager", url: (c) => `${M}/buildings/${c.hodan}/units/bulk`,
    body: () => ({ pattern: { prefix: "P2M-", startNumber: 1, count: 2 }, defaults: { floorNumber: 1, monthlyRent: 300, serviceChargeOverride: 5 } }) },
  { key: `POST ${M}/buildings/:buildingId/units`, as: "manager", url: (c) => `${M}/buildings/${c.hodan}/units`,
    body: () => ({ unitNumber: "P2-M1", floorNumber: 1, monthlyRent: 450 }),
    after: async (db, c) => { c.m1 = await idOf(db, "Unit", { unitNumber: "P2-M1" }); } },
  { key: `PUT ${M}/buildings/:buildingId/units/:unitId`, as: "manager", url: (c) => `${M}/buildings/${c.hodan}/units/${c.m1}`, body: () => ({ monthlyRent: 475 }) },
  { key: `POST ${M}/units/bulk-assign-type`, as: "manager", url: () => `${M}/units/bulk-assign-type`, body: (c) => ({ unitIds: [c.m1], unitTypeId: c.type21 }) },
  { key: `POST ${M}/units/upload/:unitId/image`, as: "manager", upload: true, url: (c) => `${M}/units/upload/${c.m1}/image` },
  { key: `POST ${M}/units/upload/:unitId/gallery`, as: "manager", upload: true, url: (c) => `${M}/units/upload/${c.m1}/gallery` },
  { key: `POST ${M}/unit-types`, as: "manager", url: () => `${M}/unit-types`, body: () => ({ name: "P2 Type MA", serviceChargeRate: 2 }),
    after: async (db, c) => { c.tMA = await idOf(db, "UnitType", { name: "P2 Type MA" }); } },
  { key: `POST ${M}/unit-types/bulk`, as: "manager", url: () => `${M}/unit-types/bulk`, body: () => ({ items: [{ name: "P2 Type MB", serviceChargeRate: 3 }] }),
    after: async (db, c) => { c.tMB = await idOf(db, "UnitType", { name: "P2 Type MB" }); } },
  { key: `PUT ${M}/unit-types/:unitTypeId`, as: "manager", url: (c) => `${M}/unit-types/${c.tMA}`, body: () => ({ serviceChargeRate: 2.5 }) },
  { key: `DELETE ${M}/unit-types/:unitTypeId`, as: "manager", url: (c) => `${M}/unit-types/${c.tMB}` },
  { key: `POST ${M}/facilities`, as: "manager", url: () => `${M}/facilities`, body: () => ({ name: "P2 M Pool" }),
    after: async (db, c) => { c.fMA = await idOf(db, "Facility", { name: "P2 M Pool" }); } },
  { key: `POST ${M}/facilities/bulk`, as: "manager", url: () => `${M}/facilities/bulk`, body: () => ({ items: [{ name: "P2 M Gym" }] }),
    after: async (db, c) => { c.fMB = await idOf(db, "Facility", { name: "P2 M Gym" }); } },
  { key: `PUT ${M}/facilities/:facilityId`, as: "manager", url: (c) => `${M}/facilities/${c.fMA}`, body: () => ({ description: "observed" }) },
  { key: `DELETE ${M}/facilities/:facilityId`, as: "manager", url: (c) => `${M}/facilities/${c.fMB}` },
  { key: `PUT ${M}/ownerships/:ownershipId`, as: "manager", url: (c) => `${M}/ownerships/${c.ownWaberi1}`, body: () => ({ endDate: "2026-11-30T00:00:00.000Z" }) },
  { key: `POST ${M}/units/:unitId/ownerships`, as: "manager", url: (c) => `${M}/units/${c.unitWaberi1}/ownerships`,
    body: (c) => ({ ownerId: c.owner2, startDate: "2026-12-01T00:00:00.000Z" }) },
  { key: `DELETE ${M}/ownerships/:ownershipId`, as: "manager", url: (c) => `${M}/ownerships/${c.ownWaberi2}` },
  { key: `DELETE ${M}/buildings/:buildingId/units/:unitId`, as: "manager", url: (c) => `${M}/buildings/${c.hodan}/units/${c.m1}` },
  { key: `DELETE ${M}/buildings/:buildingId`, as: "manager", url: (c) => `${M}/buildings/${c.waberi}`,
    expectRefusal: "no manager can delete a building successfully: his scope IS his StaffAssignments, deleteBuilding refuses any building with a live StaffAssignment (BuildingController.ts:883-905), and a manager cannot create one (the 403 stub) - so every building he may touch has an assignment" },
];

/*
 * #110 (P2-12): THE BUSINESS DOORS' NO-MONEY WRITES, observed in a run of their own (P2_OBSERVE_SET=business-doors).
 * The STEPS above are the module as it stood at P2-01: most of their routes have since moved to NestJS and left the
 * walk, so a full run no longer agrees with it, and re-running it would re-observe routes nobody changed. This set is
 * observed alone and MERGED into the committed observations.json under its own keys; every other observation is kept
 * byte for byte. On this fixture assoc and sales are suspended and no Building is in either business, so the run
 * first PREPARES the work copy - never the fixture - and records each preparation in the report:
 *   both Entitlements set active (the Module switches' layer 1; layer 0 is ENABLED_MODULES=assoc,sales);
 *   Waberi Heights attached to a new Association (POST .../associations/buildings/:id/attachment, money, Express);
 *   Bakara Plaza put into sales (POST .../sales/buildings/:id/attachment, money, Express);
 *   one fixture Document made PRIVATE, so it may be title evidence.
 */
// #153 (P3-1): the Company overrides' grant and revoke were observed by a set of their own (P2_OBSERVE_SET=global-selling)
// at the comparator's pin (fe746ffb, and p3/153-pin2 ce589272), while their router was still on Express; the router is
// deleted, so that set is not kept here. Their observations stay in observations.json under their own keys.
const DOOR_ROUTERS = [
  "routes/admin/building/PmBuildingAttachment.Routes.ts#default",
  "routes/admin/association/Association.Routes.ts#default",
  "routes/admin/sales/Sales.Routes.ts#default",
];
const DOOR_STEPS: Step[] = [
  { key: `POST ${A}/pm/buildings/:buildingId/attachment/owner`, as: "admin", url: (c) => `${A}/pm/buildings/${c.hodan}/attachment/owner`,
    body: () => ({ effectiveFrom: "2026-12-01", companyOwnsIt: true }) },
  { key: `PATCH ${A}/associations/buildings/:buildingId/attachment`, as: "admin", url: (c) => `${A}/associations/buildings/${c.waberi}/attachment`,
    body: () => ({ votingRule: "BY_QUOTA", quorumBasisPoints: 5000 }) },
  { key: `POST ${A}/associations/buildings/:buildingId/attachment/shared-parts`, as: "admin", url: (c) => `${A}/associations/buildings/${c.waberi}/attachment/shared-parts`,
    body: () => ({ add: [{ kind: "LIFT", name: "P2-12 Lift" }] }) },
  { key: `POST ${A}/associations/buildings/:buildingId/attachment/committee`, as: "admin", url: (c) => `${A}/associations/buildings/${c.waberi}/attachment/committee`,
    body: (c) => ({ add: [{ personId: c.abdirahman, office: "CHAIR" }] }) },
  { key: `POST ${A}/sales/buildings/:buildingId/attachment/end`, as: "admin", url: (c) => `${A}/sales/buildings/${c.bakara}/attachment/end`,
    body: () => ({ effectiveTo: "2026-12-01" }) },
  { key: `POST ${A}/sales/buildings/:buildingId/title-chain`, as: "admin", url: (c) => `${A}/sales/buildings/${c.afgooye}/title-chain`,
    body: (c) => ({ plotNumber: "P2-12", links: [{ owner: { personId: c.abdirahman }, acquiredOn: "2020-01-01" }] }) },
  { key: `POST ${A}/sales/buildings/:buildingId/title-chain/evidence`, as: "admin", url: (c) => `${A}/sales/buildings/${c.afgooye}/title-chain/evidence`,
    body: (c) => ({ kind: "SALE_DEED", documentId: c.document, linkSequence: 1 }) },
];
/*
 * #163 (P2-13): PM'S MAINTENANCE REQUESTS, observed in a run of their own (P2_OBSERVE_SET=maintenance) and merged the way
 * the doors' set is. Fifteen writes: POST, PUT and DELETE on /maintenance-requests (admin and manager), on
 * /buildings/:buildingId/maintenance-requests (admin and manager) and on the /branches/:branchId alias. No preparation:
 * the fixture holds four requests and the Company holds pm. Each admin DELETE takes a FIXTURE request - the first one,
 * "Water leaking under bathroom sink", is the one an Expense (120) and an InventoryUsage point at - so the observation is
 * also the issue's money check: a DELETE that changed an Expense, InventoryUsage or StockBatchDraw would show it here
 * (and `maintenance.deleteMoneyCheck` names the rows that point at each deleted request). The manager (hassan: Hodan
 * Towers and Waberi Heights) edits and deletes requests he created.
 */
const MAINT_ROUTERS = [
  "routes/admin/maintenance/MaintenanceCompany.Routes.ts#default",
  "routes/admin/building/BuildingMaintenance.Routes.ts#buildingMaintenanceRoutes",
];
const MAINT_STEPS: Step[] = [
  // admin, the company router
  { key: `POST ${A}/maintenance-requests`, as: "admin", url: () => `${A}/maintenance-requests`,
    body: (c) => ({ buildingId: c.hodan, title: "P2-13 Observed A", description: "observed", priority: "HIGH" }),
    after: async (db, c) => { c.mA = await idOf(db, "MaintenanceRequest", { title: "P2-13 Observed A" }); } },
  { key: `PUT ${A}/maintenance-requests/:maintenanceId`, as: "admin", url: (c) => `${A}/maintenance-requests/${c.mA}`,
    body: (c) => ({ status: "IN_PROGRESS", assignedToId: c.admin }) },
  { key: `DELETE ${A}/maintenance-requests/:maintenanceId`, as: "admin", url: (c) => `${A}/maintenance-requests/${c.fixLeak}` },
  // admin, the building router
  { key: `POST ${A}/buildings/:buildingId/maintenance-requests`, as: "admin", url: (c) => `${A}/buildings/${c.hodan}/maintenance-requests`,
    body: () => ({ title: "P2-13 Observed B", priority: "LOW" }),
    after: async (db, c) => { c.mB = await idOf(db, "MaintenanceRequest", { title: "P2-13 Observed B" }); } },
  { key: `PUT ${A}/buildings/:buildingId/maintenance-requests/:maintenanceId`, as: "admin", url: (c) => `${A}/buildings/${c.hodan}/maintenance-requests/${c.mB}`,
    body: () => ({ status: "COMPLETED", completedAt: "2026-12-01T00:00:00.000Z" }) },
  { key: `DELETE ${A}/buildings/:buildingId/maintenance-requests/:maintenanceId`, as: "admin", url: (c) => `${A}/buildings/${c.hodan}/maintenance-requests/${c.fixTap}` },
  // admin, the /branches alias
  { key: `POST ${A}/branches/:branchId/maintenance-requests`, as: "admin", url: (c) => `${A}/branches/${c.waberi}/maintenance-requests`,
    body: () => ({ title: "P2-13 Observed C" }),
    after: async (db, c) => { c.mC = await idOf(db, "MaintenanceRequest", { title: "P2-13 Observed C" }); } },
  { key: `PUT ${A}/branches/:branchId/maintenance-requests/:maintenanceId`, as: "admin", url: (c) => `${A}/branches/${c.waberi}/maintenance-requests/${c.mC}`,
    body: () => ({ title: "P2-13 Observed C, renamed" }) },
  { key: `DELETE ${A}/branches/:branchId/maintenance-requests/:maintenanceId`, as: "admin", url: (c) => `${A}/branches/${c.waberi}/maintenance-requests/${c.fixAc}` },
  // manager, the company router
  { key: `POST ${M}/maintenance-requests`, as: "manager", url: () => `${M}/maintenance-requests`,
    body: (c) => ({ buildingId: c.waberi, title: "P2-13 Observed D" }),
    after: async (db, c) => { c.mD = await idOf(db, "MaintenanceRequest", { title: "P2-13 Observed D" }); } },
  { key: `PUT ${M}/maintenance-requests/:maintenanceId`, as: "manager", url: (c) => `${M}/maintenance-requests/${c.mD}`, body: () => ({ priority: "URGENT" }) },
  { key: `DELETE ${M}/maintenance-requests/:maintenanceId`, as: "manager", url: (c) => `${M}/maintenance-requests/${c.mD}` },
  // manager, the building router
  { key: `POST ${M}/buildings/:buildingId/maintenance-requests`, as: "manager", url: (c) => `${M}/buildings/${c.hodan}/maintenance-requests`,
    body: () => ({ title: "P2-13 Observed E" }),
    after: async (db, c) => { c.mE = await idOf(db, "MaintenanceRequest", { title: "P2-13 Observed E" }); } },
  { key: `PUT ${M}/buildings/:buildingId/maintenance-requests/:maintenanceId`, as: "manager", url: (c) => `${M}/buildings/${c.hodan}/maintenance-requests/${c.mE}`,
    body: () => ({ status: "CANCELLED" }) },
  { key: `DELETE ${M}/buildings/:buildingId/maintenance-requests/:maintenanceId`, as: "manager", url: (c) => `${M}/buildings/${c.hodan}/maintenance-requests/${c.mE}` },
];
/*
 * #194 (P2-15): SALES' TITLE CHAIN AND INVENTORY ITEMS, observed in a run of their own (P2_OBSERVE_SET=sales-title) and
 * merged the way the maintenance set is. Six writes: a Unit into sales inventory and out again (Sales.Routes.ts), and on
 * /sales/title a Unit's chain, its location, an owner and a piece of evidence (Title.Routes.ts; the evidence as the
 * multipart upload the screen sends). The walk of this set is the two routers' writes that are not carved out: the
 * building doors left Express in #110, and the listings and the two title holds are money (module.ts CARVED_OUT).
 * Preparation, on the work copy only: the sales Entitlement set active (layer 1; layer 0 is ENABLED_MODULES=sales).
 */
const SALES_TITLE_ROUTERS = ["routes/admin/sales/Sales.Routes.ts#default", "routes/admin/sales/Title.Routes.ts#default"];
const SALES_TITLE_STEPS: Step[] = [
  { key: `POST ${A}/sales/units/:unitId/inventory-item`, as: "admin", url: (c) => `${A}/sales/units/${c.stInv}/inventory-item`, body: () => ({ effectiveFrom: "2026-11-01" }) },
  { key: `POST ${A}/sales/units/:unitId/inventory-item/detach`, as: "admin", url: (c) => `${A}/sales/units/${c.stInv}/inventory-item/detach`, body: () => ({ effectiveTo: "2026-12-01" }) },
  { key: `POST ${A}/sales/title/units/:unitId/chain`, as: "admin", url: (c) => `${A}/sales/title/units/${c.stChain}/chain`,
    body: () => ({ plotNumber: "P2-15", parcelNumber: "MQ-15", latitude: 2.0469, longitude: 45.3182 }),
    after: async (db, c) => { c.chain = await idOf(db, "sales_title_chains", { unitId: c.stChain }); } },
  { key: `PATCH ${A}/sales/title/chains/:chainId`, as: "admin", url: (c) => `${A}/sales/title/chains/${c.chain}`, body: () => ({ plotDescription: "Corner plot", coordinateAccuracyM: 5 }) },
  { key: `POST ${A}/sales/title/chains/:chainId/links`, as: "admin", url: (c) => `${A}/sales/title/chains/${c.chain}/links`,
    body: () => ({ owner: { identity: { name: "P2-15 Observed Owner", nationalId: "SO-P2-15" } }, acquiredOn: "2019-03-01", acquiredBy: "PURCHASE" }) },
  { key: `POST ${A}/sales/title/chains/:chainId/evidence`, as: "admin", url: (c) => `${A}/sales/title/chains/${c.chain}/evidence`, upload: true,
    fields: { kind: "SALE_DEED", reference: "P2-15 deed", issuer: "Banadir" } },
];
/**
 * #189 (P2-14): THE REFERENCE LISTS, observed in a run of their own (P2_OBSERVE_SET=reference-lists) and merged the way
 * the doors' and maintenance sets are. Twenty writes on four routers: POST and PATCH /units-of-measure, POST and PATCH
 * /suppliers, POST /inventory/categories with PUT and DELETE /inventory/categories/:categoryId, and the same three on
 * /pos/products/categories - each on the admin and the manager mount. No preparation. Each PUT and DELETE addresses
 * the category its own POST created (a fixture category holds supplies or products, so its DELETE refuses), and the
 * manager's two Units of Measure writes are refused by the route's own authorize(ADMIN) - refusing IS their
 * representative answer. The set also measures GET /units-of-measure (it runs ensureStockSetup, so a read can write):
 * `referenceLists.controls.getAdminUnitsOfMeasure` is what that read changed on this fixture.
 */
const REF_ROUTERS = [
  "routes/admin/inventory/UnitsOfMeasure.Routes.ts#default",
  "routes/admin/supplier/Supplier.Routes.ts#default",
  "routes/admin/inventory/Inventory.Routes.ts#default",
  "routes/admin/pos/Product.Routes.ts#default",
];
const MANAGER_ADMIN_ONLY = "by design: the route's own authorize(UserRole.ADMIN) (UnitsOfMeasure.Routes.ts) refuses every manager after the manager mount's guards; refusing IS its representative answer";
const REF_STEPS: Step[] = (["admin", "manager"] as const).flatMap((as): Step[] => {
  const X = as === "admin" ? A : M;
  const tag = as === "admin" ? "A" : "M";
  const unit = as === "admin" ? "bag" : "roll";
  const supplier = as === "admin" ? "BECO" : "Mogadishu Water Agency";
  const cat = (kind: "inventory" | "shop"): Step[] => {
    const base = kind === "inventory" ? `${X}/inventory/categories` : `${X}/pos/products/categories`;
    const coll = kind === "inventory" ? "InventoryCategory" : "SaleProductCategory";
    const k = `${kind}${tag}`;
    const name = `P2-14 Observed ${kind} ${tag}`;
    return [
      { key: `POST ${base}`, as, url: () => base, body: () => ({ name, description: "observed" }),
        after: async (db, c) => { c[k] = await idOf(db, coll, { name }); } },
      { key: `PUT ${base}/:categoryId`, as, url: (c) => `${base}/${c[k]}`, body: () => ({ name: `${name}, renamed`, isActive: false }) },
      { key: `DELETE ${base}/:categoryId`, as, url: (c) => `${base}/${c[k]}` },
    ];
  };
  return [
    { key: `POST ${X}/units-of-measure`, as, url: () => `${X}/units-of-measure`, body: () => ({ name: `p2-14 observed ${tag}` }),
      ...(as === "manager" ? { expectRefusal: MANAGER_ADMIN_ONLY } : {}) },
    { key: `PATCH ${X}/units-of-measure/:unitId`, as, url: (c) => `${X}/units-of-measure/${c[`uom_${unit}`]}`, body: () => ({ isActive: false }),
      ...(as === "manager" ? { expectRefusal: MANAGER_ADMIN_ONLY } : {}) },
    { key: `POST ${X}/suppliers`, as, url: () => `${X}/suppliers`, body: () => ({ name: `P2-14 Observed ${tag}`, phone: "+252 61 0000000" }) },
    { key: `PATCH ${X}/suppliers/:supplierId`, as, url: (c) => `${X}/suppliers/${c[`sup_${supplier}`]}`, body: () => ({ notes: "observed", isActive: true }) },
    ...cat("inventory"),
    ...cat("shop"),
  ];
});
/**
 * #205 (P3 M01): CASH AND BANK CORE, observed in a run of their own (P2_OBSERVE_SET=cash-bank) and merged the way the
 * other sets are. Eighteen writes on the /financial router: the four /accounts writes, the three /payment-methods writes
 * and the two /bank-deposits writes, each on the admin and the manager mount. Each mount makes its own Cash & Bank
 * Account and walks it through every account write; a Transfer from the fixture's Cash box into that account is recorded
 * and deleted; a payment method is made, edited and deleted. POST /accounts/:accountId/opening-balance sets an Opening
 * Balance ONCE, on an account created before Opening Balances existed (no openingDate): the fixture has none, so one is
 * inserted per mount on the work copy before the steps (preparation). Dates fall after the fixture's Books Start Date
 * (2026-08-01), so every posting reaches the journal.
 */
const CASH_BANK_ROUTERS = ["routes/admin/financial/Financial.Routes.ts#default"];
const CASH_BANK_STEPS: Step[] = (["admin", "manager"] as const).flatMap((as): Step[] => {
  const F = `${as === "admin" ? A : M}/financial`;
  const tag = as === "admin" ? "A" : "M";
  const acct = `cbAcct${tag}`;
  const legacy = `cbLegacy${tag}`;
  const method = `cbMethod${tag}`;
  const dep = `cbDep${tag}`;
  return [
    { key: `POST ${F}/accounts`, as, url: () => `${F}/accounts`,
      body: () => ({ name: `M01 Observed ${tag}`, code: `M01-${tag}`, type: "BANK", bankName: "Observed Bank", openingBalance: 120.5, openingDate: "2026-09-01" }),
      after: async (db, c) => { c[acct] = await idOf(db, "Account", { name: `M01 Observed ${tag}` }); } },
    { key: `PUT ${F}/accounts/:accountId`, as, url: (c) => `${F}/accounts/${c[acct]}`, body: () => ({ description: "observed", accountNumber: "0000-M01" }) },
    { key: `POST ${F}/accounts/:accountId/opening-balance`, as, url: (c) => `${F}/accounts/${c[legacy]}/opening-balance`,
      body: () => ({ openingBalance: 40, openingDate: "2026-09-02" }) },
    { key: `POST ${F}/bank-deposits`, as, url: () => `${F}/bank-deposits`,
      body: (c) => ({ amount: 25.25, depositedAt: "2026-11-15", fromAccountId: c.cbCash, toAccountId: c[acct], referenceNumber: `M01-OBS-${tag}` }),
      after: async (db, c) => { c[dep] = await idOf(db, "BankDeposit", { referenceNumber: `M01-OBS-${tag}` }); } },
    { key: `DELETE ${F}/bank-deposits/:depositId`, as, url: (c) => `${F}/bank-deposits/${c[dep]}` },
    { key: `DELETE ${F}/accounts/:accountId`, as, url: (c) => `${F}/accounts/${c[acct]}` },
    { key: `POST ${F}/payment-methods`, as, url: () => `${F}/payment-methods`, body: () => ({ name: `M01 Observed ${tag}`, description: "observed" }),
      after: async (db, c) => { c[method] = await idOf(db, "PaymentMethod", { name: `M01 Observed ${tag}` }); } },
    { key: `PUT ${F}/payment-methods/:methodId`, as, url: (c) => `${F}/payment-methods/${c[method]}`, body: () => ({ description: "observed, edited", isActive: false }) },
    { key: `DELETE ${F}/payment-methods/:methodId`, as, url: (c) => `${F}/payment-methods/${c[method]}` },
  ];
});
/**
 * #207 (P3 M05): OWNERSHIP, FEE SETTINGS, ASSIGNMENT, observed in a run of their own (P2_OBSERVE_SET=ownership) and
 * merged the way the other sets are. Eight writes the walk had not observed, each on the admin and the manager mount:
 * PUT /units/:unitId/assignment (UnitOwnerExtras.Routes.ts#assignmentRouter), PUT /units/:unitId/fee-settings
 * (#feeSettingsRouter), POST /units/:unitId/owners/bootstrap (OwnerBootstrap.Routes.ts) and POST
 * /owners/:ownerId/ownerships/bulk (Owner.Routes.ts). Each mount works on one Unit of its own (the admin Hodan Towers'
 * last, the manager Waberi Heights' last): the Unit is assigned to the fixture's second owner, its fee terms are set,
 * and a new owner login is bootstrapped onto it; then a second Unit (the admin Bakara Plaza's first, the manager Waberi
 * Heights' first) is bulk-assigned to the second owner. POST /units/:unitId/ownerships, PUT and DELETE
 * /ownerships/:ownershipId and the handover were observed at P2-01 (STEPS above) and are not run again.
 */
const OWNERSHIP_ROUTERS = [
  "routes/admin/owner/UnitOwnerExtras.Routes.ts#assignmentRouter",
  "routes/admin/owner/UnitOwnerExtras.Routes.ts#feeSettingsRouter",
  "routes/admin/owner/OwnerBootstrap.Routes.ts#default",
  "routes/admin/owner/Owner.Routes.ts#default",
];
const OWNERSHIP_STEPS: Step[] = (["admin", "manager"] as const).flatMap((as): Step[] => {
  const P = as === "admin" ? A : M;
  const tag = as === "admin" ? "a" : "m";
  const unit = as === "admin" ? "unitHodanLast" : "unitWaberiLast";
  const bulkUnit = as === "admin" ? "unitBakaraFirst" : "unitWaberiFirst";
  return [
    { key: `PUT ${P}/units/:unitId/assignment`, as, url: (c) => `${P}/units/${c[unit]}/assignment`,
      body: (c) => ({ ownerId: as === "admin" ? c.owner4 : c.owner2, startDate: "2026-11-01T00:00:00.000Z" }) },
    { key: `PUT ${P}/units/:unitId/fee-settings`, as, url: (c) => `${P}/units/${c[unit]}/fee-settings`,
      body: () => ({ serviceFeeType: "PERCENTAGE", serviceFeeValue: 7.5, additionalFees: [{ name: "Cleaning", type: "FIXED", value: 12.25 }] }) },
    { key: `POST ${P}/units/:unitId/owners/bootstrap`, as, url: (c) => `${P}/units/${c[unit]}/owners/bootstrap`,
      body: () => ({ name: `M05 Observed Owner ${tag}`, email: `m05.observed.${tag}@hamarhomes.test`, password: "Observed-pass-1", startDate: "2026-11-15T00:00:00.000Z" }) },
    { key: `POST ${P}/owners/:ownerId/ownerships/bulk`, as, url: (c) => `${P}/owners/${c.owner2}/ownerships/bulk`,
      body: (c) => ({ unitIds: [c[bulkUnit]], startDate: "2026-11-20T00:00:00.000Z", confirmReassign: true }) },
  ];
});
/*
 * #203 (P2-16): PM'S TENANTS, observed in a run of their own (P2_OBSERVE_SET=tenants) and merged the way the sales-title
 * set is. Twelve writes, six per mount: a Tenant created, a bulk import of two, a portal login for the created Tenant, an
 * edit, a document upload (PASSPORT_PHOTO, the branch that also writes the Tenant's photo and its Person) and the delete,
 * all on Tenants the steps create (every fixture Tenant holds an active Lease, which refuses the delete).
 */
const TENANT_ROUTERS = ["routes/admin/tenant/Tenant.Routes.ts#default", "routes/admin/tenant/TenantDocuments.Routes.ts#default"];
const TENANT_STEPS: Step[] = (["admin", "manager"] as const).flatMap((as): Step[] => {
  const X = as === "admin" ? A : M;
  const tag = as === "admin" ? "A" : "M";
  const k = `ten${tag}`;
  const name = `P2-16 Observed ${tag}`;
  return [
    { key: `POST ${X}/tenants`, as, url: () => `${X}/tenants`, body: () => ({ displayName: name, contactPhone: "+252610000016", occupation: "Trader" }),
      after: async (db, c) => { c[k] = await idOf(db, "Tenant", { displayName: name }); } },
    { key: `POST ${X}/tenants/import`, as, url: () => `${X}/tenants/import`,
      body: () => ({ tenants: [{ displayName: `P2-16 Imported ${tag}1` }, { displayName: `P2-16 Imported ${tag}2`, contactEmail: `p2-16.imported.${tag.toLowerCase()}2@hamarhomes.test` }] }) },
    { key: `POST ${X}/tenants/:tenantId/create-user`, as, url: (c) => `${X}/tenants/${c[k]}/create-user`,
      body: () => ({ name, email: `p2-16.observed.${tag.toLowerCase()}@hamarhomes.test`, password: "observed-p2-16", phone: "+252610000017" }) },
    { key: `PUT ${X}/tenants/:tenantId`, as, url: (c) => `${X}/tenants/${c[k]}`, body: () => ({ notes: "observed", employer: "Hamar Port" }) },
    { key: `POST ${X}/tenants/:tenantId/documents`, as, url: (c) => `${X}/tenants/${c[k]}/documents`, upload: true,
      fields: { documentType: "PASSPORT_PHOTO", name: "Passport photo" } },
    { key: `DELETE ${X}/tenants/:tenantId`, as, url: (c) => `${X}/tenants/${c[k]}` },
  ];
});
/**
 * #204 (P3 M25): PLATFORM BILLING A, THE CATALOGUE - the fourteen writes of /global/plans and /global/promo-codes,
 * observed in a run of their own (P2_OBSERVE_SET=global-catalogue) as the fixture's GLOBAL_ADMIN and merged the way the
 * other sets are. One plan is made and walked through every plan write; one feature definition is added, relabelled and
 * removed; the fixture's one CompanyMembership (Enterprise, version 1) is moved onto version 1 again (the only version
 * Enterprise has: the write happens, nothing it decides changes); the fixture holds no promo code, so one is made,
 * amended, previewed (POST /:id/apply, which must write nothing) and deleted. No preparation.
 */
const G = "/api/v1/global";
const CATALOGUE_ROUTERS = ["routes/global/plansRoutes.ts#default", "routes/global/promoCodesRoutes.ts#default"];
const CATALOGUE_STEPS: Step[] = [
  { key: `POST ${G}/plans`, as: "global", url: () => `${G}/plans`,
    body: () => ({ name: "M25 Observed", monthlyPrice: 50, setupPrice: 100, pricePerExtraBuilding: 10, maxBuildings: 2, maxStaffUsers: 5 }),
    after: async (db, c) => { c.plan = await idOf(db, "SubscriptionPlan", { name: "M25 Observed" }); } },
  { key: `PUT ${G}/plans/:id`, as: "global", url: (c) => `${G}/plans/${c.plan}`, body: () => ({ sortOrder: 9 }) },
  { key: `PUT ${G}/plans/:id/pricing`, as: "global", url: (c) => `${G}/plans/${c.plan}/pricing`,
    body: () => ({ monthlyPrice: 60, setupPrice: 100, pricePerExtraBuilding: 10, maxBuildings: 2, maxStaffUsers: 5, reason: "M25 observed price change" }) },
  { key: `PUT ${G}/plans/:id/features`, as: "global", url: (c) => `${G}/plans/${c.plan}/features`,
    body: () => ({ features: [{ featureKey: "support", valueType: "TEXT", value: "Email" }] }) },
  { key: `POST ${G}/plans/:id/retire`, as: "global", url: (c) => `${G}/plans/${c.plan}/retire` },
  { key: `POST ${G}/plans/:id/unretire`, as: "global", url: (c) => `${G}/plans/${c.plan}/unretire` },
  { key: `POST ${G}/plans/features`, as: "global", url: () => `${G}/plans/features`, body: () => ({ featureKey: "m25_observed", label: "M25 observed" }) },
  { key: `PUT ${G}/plans/features/:key`, as: "global", url: () => `${G}/plans/features/m25_observed`, body: () => ({ label: "M25 observed, relabelled" }) },
  { key: `DELETE ${G}/plans/features/:key`, as: "global", url: () => `${G}/plans/features/m25_observed` },
  { key: `PUT ${G}/plans/memberships/:membershipId/version`, as: "global", url: (c) => `${G}/plans/memberships/${c.membership}/version`,
    body: (c) => ({ planVersionId: c.enterpriseV1, reason: "M25 observed move" }) },
  { key: `POST ${G}/promo-codes`, as: "global", url: () => `${G}/promo-codes`, body: () => ({ code: "m25obs", discountType: "FIXED", discountValue: 20 }),
    after: async (db, c) => { c.promo = await idOf(db, "PromoCode", { code: "M25OBS" }); } },
  { key: `PUT ${G}/promo-codes/:id`, as: "global", url: (c) => `${G}/promo-codes/${c.promo}`, body: () => ({ discountValue: 25 }) },
  { key: `POST ${G}/promo-codes/:id/apply`, as: "global", url: (c) => `${G}/promo-codes/${c.promo}/apply`, body: (c) => ({ companyId: c.company, amount: 100 }) },
  { key: `DELETE ${G}/promo-codes/:id`, as: "global", url: (c) => `${G}/promo-codes/${c.promo}` },
];
/*
 * #214 (P2-17): HRM PEOPLE, observed in a run of their own (P2_OBSERVE_SET=staff) and merged the way the tenants set is.
 * Six writes on the admin mount: a Designation created and edited; a staff member created WITH a login (the User, then the
 * Employee: two writes), then edited with a new password (the login, then the Employee); a FIXTURE staff member deleted -
 * Sahra Mohamed Ali, who has a login and three payroll lines, so the observation shows what the delete writes and that no
 * payroll row moves; and last the Designation deleted while the observed staff member still holds it.
 */
const STAFF_ROUTERS = ["routes/admin/hrm/Hrm.Routes.ts#default"];
const STAFF_STEPS: Step[] = [
  { key: `POST ${A}/hrm/designations`, as: "admin", url: () => `${A}/hrm/designations`, body: () => ({ name: "P2-17 Observed Designation", code: "P2-17-OBS", description: "observed" }),
    after: async (db, c) => { c.desig = await idOf(db, "Designation", { name: "P2-17 Observed Designation" }); } },
  { key: `PUT ${A}/hrm/designations/:designationId`, as: "admin", url: (c) => `${A}/hrm/designations/${c.desig}`, body: () => ({ description: "observed, edited" }) },
  { key: `POST ${A}/hrm/staff`, as: "admin", url: () => `${A}/hrm/staff`,
    body: (c) => ({ fullName: "P2-17 Observed Staff", email: "p2-17.observed@hamarhomes.test", phone: "+252610000017", employeeCode: "P2-17-OBS", designationId: c.desig, loginEnabled: true, password: "observed-p2-17", role: "MANAGER" }),
    after: async (db, c) => { c.staff = await idOf(db, "Employee", { fullName: "P2-17 Observed Staff" }); } },
  { key: `PUT ${A}/hrm/staff/:employeeId`, as: "admin", url: (c) => `${A}/hrm/staff/${c.staff}`, body: () => ({ phone: "+252610000018", password: "observed-p2-17-again" }) },
  { key: `DELETE ${A}/hrm/staff/:employeeId`, as: "admin", url: (c) => `${A}/hrm/staff/${c.sahra}` },
  { key: `DELETE ${A}/hrm/designations/:designationId`, as: "admin", url: (c) => `${A}/hrm/designations/${c.desig}` },
];
/*
 * #221 (P2-18): COMPANY SETTINGS A (e-mail, e-mail templates, SMS, WhatsApp), observed in a run of their own:
 *
 *   P2_OBSERVE_SET=settings-a P2_FAKE_PROVIDERS=1 P2_FAKE_WHATSAPP_START=ready \
 *   NODE_OPTIONS="--require ./scripts/p2/fake-providers/fake-providers.cjs" bash .../observe.sh <scratch-dir>
 *
 * Fifteen writes on the admin mount. The providers are fakes (fake-providers.cjs), so every route reaches its success and
 * nothing leaves the machine. The observed template is created ACTIVE, then the default of its type is activated in its
 * place, so the delete is the one Express allows: not a default, not active. Secrets are masked before they are recorded.
 */
const SETTINGS_A_ROUTERS = ["email", "email-templates", "sms", "whatsapp"].map((r) => `routes/admin/setting/${r}.Routes.ts#default`);
const S = `${A}/settings`;
const SETTINGS_A_STEPS: Step[] = [
  { key: `PUT ${S}/email`, as: "admin", url: () => `${S}/email`, body: () => ({ fromEmail: "observed@settings-a.test", fromName: "P2-18 Observed", apiKey: "re_FAKE_resend_key_not_real" }) },
  { key: `POST ${S}/email/test`, as: "admin", url: () => `${S}/email/test`, body: () => ({ to: "nobody@settings-a.test", message: "observed" }) },
  { key: `POST ${S}/email-templates`, as: "admin", url: () => `${S}/email-templates`,
    body: () => ({ name: "P2-18 Observed Template", type: "OTHER", subject: "Observed {{companyName}}", htmlBody: "<p>observed</p>", activate: true }),
    after: async (db, c) => {
      c.template = await idOf(db, "email_templates", { name: "P2-18 Observed Template" });
      c.templateDefault = await idOf(db, "email_templates", { type: "OTHER", isDefault: true });
    } },
  { key: `POST ${S}/email-templates/preview`, as: "admin", url: () => `${S}/email-templates/preview`, body: () => ({ type: "OTHER", subject: "Observed {{companyName}}", htmlBody: "<p>observed</p>" }) },
  { key: `PUT ${S}/email-templates/:id`, as: "admin", url: (c) => `${S}/email-templates/${c.template}`, body: () => ({ subject: "Observed, edited" }) },
  { key: `POST ${S}/email-templates/:id/activate`, as: "admin", url: (c) => `${S}/email-templates/${c.templateDefault}/activate` },
  { key: `POST ${S}/email-templates/:id/restore-default`, as: "admin", url: (c) => `${S}/email-templates/${c.templateDefault}/restore-default` },
  { key: `DELETE ${S}/email-templates/:id`, as: "admin", url: (c) => `${S}/email-templates/${c.template}` },
  { key: `PUT ${S}/sms`, as: "admin", url: () => `${S}/sms`, body: () => ({ username: "p2-18-observed", apiPassword: "FAKE-sms-password-not-real", senderId: "OBSERVED" }) },
  { key: `POST ${S}/sms/test`, as: "admin", url: () => `${S}/sms/test`, body: () => ({}) },
  { key: `POST ${S}/sms/send-test`, as: "admin", url: () => `${S}/sms/send-test`, body: () => ({ toPhone: "+252610000221", message: "observed" }) },
  { key: `POST ${S}/whatsapp/web/connect`, as: "admin", url: () => `${S}/whatsapp/web/connect` },
  { key: `PUT ${S}/whatsapp`, as: "admin", url: () => `${S}/whatsapp`, body: () => ({ enabled: false }) },
  { key: `POST ${S}/whatsapp/send-test`, as: "admin", url: () => `${S}/whatsapp/send-test`, body: () => ({ toPhone: "+252610000221", message: "observed" }) },
  { key: `POST ${S}/whatsapp/web/disconnect`, as: "admin", url: () => `${S}/whatsapp/web/disconnect` },
];

/*
 * #222 (P3 M02): INVOICES, observed in a run of their own (P2_OBSERVE_SET=invoices) and merged the way the cash-bank set
 * is. The three invoice writes that move to NestJS, on each mount: a reminder by SMS, an Invoice cancelled, and a DELETE,
 * which is refused by design (409 INVOICE_DELETE_NOT_ALLOWED) and must change nothing. Each mount takes two unpaid fixture
 * Invoices of Hodan Towers or Waberi Heights (the manager's Buildings): one reminded and then cancelled, one the DELETE is
 * refused on. Outbound calls are refused by this file, so no message can leave. The /financial router is also the
 * cash-bank set's; its other invoice writes stay carved out (module.ts).
 */
const INVOICE_STEPS: Step[] = (["admin", "manager"] as const).flatMap((as): Step[] => {
  const I = `${as === "admin" ? A : M}/financial/invoices`;
  const tag = as === "admin" ? "A" : "M";
  return [
    { key: `POST ${I}/:invoiceId/send-reminder`, as, url: (c) => `${I}/${c[`inv${tag}1`]}/send-reminder`, body: () => ({ channels: ["sms"], attachPdf: false }),
      expectRefusal: "the fixture Company has no SMS gateway: the one channel asked for fails, and the answer is 422" },
    { key: `POST ${I}/:invoiceId/cancel`, as, url: (c) => `${I}/${c[`inv${tag}1`]}/cancel`, body: () => ({ reason: "M02 observed" }) },
    { key: `DELETE ${I}/:invoiceId`, as, url: (c) => `${I}/${c[`inv${tag}2`]}`,
      expectRefusal: "deleteInvoice never deletes: 409 INVOICE_DELETE_NOT_ALLOWED, an Invoice is cancelled instead" },
  ];
});
/*
 * #233 (P2-19): COMPANY SETTINGS B AND THE UTILITY PORTAL'S SETTINGS, observed in a run of their own:
 *
 *   P2_OBSERVE_SET=settings-b P2_FAKE_PROVIDERS=1 P2_FAKE_WHATSAPP_START=ready \
 *   NODE_OPTIONS="--require ./scripts/p2/fake-providers/fake-providers.cjs" bash .../observe.sh <scratch-dir>
 *
 * Four writes on the admin mount and twelve on the utility portal. The fixture has no UTILITY_ADMIN, so the portal's
 * service providers and users are put into the work copy first (utility-portal-seed.cjs). The steps act as the outside
 * provider with no settings row, so each save is seen making one; the three "use the Company's settings" saves, which
 * REMOVE a row, and the reads that write are the controls. Secrets are masked before they are recorded.
 */
const SETTINGS_B_ROUTERS = [
  ...["notifications", "pdf", "job-demo", "company-profile"].map((r) => `routes/admin/setting/${r}.Routes.ts#default`),
  "routes/utility/index.ts#default", "routes/utility/settings-integration.Routes.ts#default", "routes/utility/pdf.Routes.ts#default",
];
const U = "/api/v1/utility";
const asWaste = (u: string) => `${u}?utilityCompanyId=${String(PORTAL.ext.company)}`;
const SETTINGS_B_STEPS: Step[] = [
  { key: `PUT ${S}/notifications`, as: "admin", url: () => `${S}/notifications`, body: () => ({ maintenanceAlertsEnabled: false }) },
  { key: `PUT ${S}/pdf`, as: "admin", url: () => `${S}/pdf`, body: () => ({ pdfSubtitle: "Observed", pdfBankDetails: "Observed bank details" }) },
  { key: `POST ${S}/job-demo`, as: "admin", url: () => `${S}/job-demo`, body: () => ({ scheduledAt: "2030-01-01T09:00:00.000Z", message: "P2-19 observed", emailTo: "nobody@settings-b.test", whatsappTo: "+252610000233" }) },
  { key: `POST ${S}/company-profile/logo`, as: "admin", url: () => `${S}/company-profile/logo`, upload: true },
  { key: `PUT ${U}/settings`, as: "utilityWaste", url: () => asWaste(`${U}/settings`), body: () => ({ fixedAmount: 7.5, ratePerUnit: 9, paymentInstructions: "Observed" }) },
  { key: `PUT ${U}/settings/email`, as: "utility", url: () => `${U}/settings/email`, body: () => ({ fromEmail: "observed@settings-b.test", fromName: "P2-19 Observed", apiKey: "re_FAKE_resend_key_not_real" }) },
  { key: `POST ${U}/settings/email/test`, as: "utility", url: () => `${U}/settings/email/test`, body: () => ({ to: "nobody@settings-b.test", message: "observed" }) },
  { key: `PUT ${U}/settings/sms`, as: "utility", url: () => `${U}/settings/sms`, body: () => ({ username: "p2-19-observed", apiPassword: "FAKE-sms-password-not-real", senderId: "OBSERVED" }) },
  { key: `POST ${U}/settings/sms/test`, as: "utility", url: () => `${U}/settings/sms/test`, body: () => ({}) },
  { key: `POST ${U}/settings/sms/send-test`, as: "utility", url: () => `${U}/settings/sms/send-test`, body: () => ({ toPhone: "+252610000233", message: "observed" }) },
  { key: `POST ${U}/settings/whatsapp/web/connect`, as: "utility", url: () => `${U}/settings/whatsapp/web/connect` },
  { key: `PUT ${U}/settings/whatsapp`, as: "utility", url: () => `${U}/settings/whatsapp`, body: () => ({ enabled: false }) },
  { key: `POST ${U}/settings/whatsapp/send-test`, as: "utility", url: () => `${U}/settings/whatsapp/send-test`, body: () => ({ toPhone: "+252610000233", message: "observed" }) },
  { key: `POST ${U}/settings/whatsapp/web/disconnect`, as: "utility", url: () => `${U}/settings/whatsapp/web/disconnect` },
  { key: `PUT ${U}/settings/pdf`, as: "utility", url: () => `${U}/settings/pdf`, body: () => ({ pdfSubtitle: "Observed" }) },
  { key: `PUT ${U}/active-company`, as: "utilityWaste", url: () => `${U}/active-company`, body: () => ({ utilityCompanyId: String(PORTAL.own.company) }) },
];
const SET = process.env.P2_OBSERVE_SET ?? "";
const DOORS = SET === "business-doors";
const MAINT = SET === "maintenance";
const REF = SET === "reference-lists";
const SALES_TITLE = SET === "sales-title";
const OWNERSHIP = SET === "ownership";
const TENANTS = SET === "tenants";
const CASH_BANK = SET === "cash-bank";
const CATALOGUE = SET === "global-catalogue";
const STAFF = SET === "staff";
const INVOICES = SET === "invoices";
const SETTINGS_A = SET === "settings-a";
const SETTINGS_B = SET === "settings-b";
const RUN_STEPS = DOORS ? DOOR_STEPS : MAINT ? MAINT_STEPS : REF ? REF_STEPS : SALES_TITLE ? SALES_TITLE_STEPS : TENANTS ? TENANT_STEPS : CATALOGUE ? CATALOGUE_STEPS : CASH_BANK ? CASH_BANK_STEPS : STAFF ? STAFF_STEPS : OWNERSHIP ? OWNERSHIP_STEPS : SETTINGS_A ? SETTINGS_A_STEPS : INVOICES ? INVOICE_STEPS : SETTINGS_B ? SETTINGS_B_STEPS : STEPS;
const SET_ROUTERS = DOORS ? DOOR_ROUTERS : MAINT ? MAINT_ROUTERS : REF ? REF_ROUTERS : SALES_TITLE ? SALES_TITLE_ROUTERS : TENANTS ? TENANT_ROUTERS : CATALOGUE ? CATALOGUE_ROUTERS : CASH_BANK ? CASH_BANK_ROUTERS : STAFF ? STAFF_ROUTERS : OWNERSHIP ? OWNERSHIP_ROUTERS : SETTINGS_A ? SETTINGS_A_ROUTERS : INVOICES ? CASH_BANK_ROUTERS : SETTINGS_B ? SETTINGS_B_ROUTERS : [];
const OTHER_SETS_ROUTERS = [...DOOR_ROUTERS, ...MAINT_ROUTERS, ...REF_ROUTERS, ...SALES_TITLE_ROUTERS, ...TENANT_ROUTERS, ...CATALOGUE_ROUTERS, ...CASH_BANK_ROUTERS, ...STAFF_ROUTERS, ...OWNERSHIP_ROUTERS, ...SETTINGS_A_ROUTERS, ...SETTINGS_B_ROUTERS];

/** #163: the money rows that point at a maintenance request, by collection (Expense and InventoryUsage by maintenanceRequestId; StockBatchDraw through its usage). */
async function pointingAt(db: Db, requestId: string): Promise<Record<string, number>> {
  const id = oid(requestId) as never;
  const usages = await db.collection("InventoryUsage").find({ maintenanceRequestId: id }).toArray();
  return {
    Expense: await db.collection("Expense").countDocuments({ maintenanceRequestId: id }),
    InventoryUsage: usages.length,
    StockBatchDraw: usages.length ? await db.collection("StockBatchDraw").countDocuments({ sourceId: { $in: usages.map((u) => u._id) } }) : 0,
  };
}

async function main() {
  const client = new MongoClient(WORK_URL);
  await client.connect();
  const db = await freshCopy(client);
  const c: Ctx = {};
  c.company = await idOf(db, "Company", {});
  c.admin = await idOf(db, "User", { role: "ADMIN", companyId: c.company, isDeleted: false });
  c.manager = await idOf(db, "User", { email: "hassan.manager@hamarhomes.test" });
  c.hodan = await idOf(db, "Building", { name: "Hodan Towers" });
  c.waberi = await idOf(db, "Building", { name: "Waberi Heights" });
  c.bakara = await idOf(db, "Building", { name: "Bakara Plaza" });
  c.type21 = await idOf(db, "UnitType", { name: "2+1" });
  c.owner2 = await idOf(db, "User", { email: "fadumo.owner@hamarhomes.test" });
  // #207: the admin mount's assignment moves Hodan Towers' last Unit (Fadumo's) to Khadija - to Fadumo it would be a no-op.
  c.owner4 = await idOf(db, "User", { email: "khadija.owner@hamarhomes.test" });
  const ownershipsIn = async (buildingId: string) => {
    const units = (await db.collection("Unit").find({ buildingId: oid(buildingId), isDeleted: false }).sort({ _id: 1 }).toArray()).map((u) => String(u._id));
    const owns = await db.collection("Ownership").find({ unitId: { $in: units.map(oid) }, isActive: true }).sort({ _id: 1 }).toArray();
    return { units, owns: owns.map((o) => ({ id: String(o._id), unitId: String(o.unitId) })) };
  };
  const h = await ownershipsIn(c.hodan);
  const w = await ownershipsIn(c.waberi);
  if (h.owns.length < 2 || w.owns.length < 2) die("the fixture has fewer than two active Ownerships in Hodan Towers or Waberi Heights");
  [c.ownHodan1, c.unitHodan1, c.ownHodan2] = [h.owns[0].id, h.owns[0].unitId, h.owns[1].id];
  c.unitHodan3 = h.units[h.units.length - 1];
  [c.ownWaberi1, c.unitWaberi1, c.ownWaberi2] = [w.owns[0].id, w.owns[0].unitId, w.owns[1].id];

  const secret = process.env.JWT_SECRET_KEY || die("JWT_SECRET_KEY is not set");
  const token = async (id: string) => {
    const u = await db.collection("User").findOne({ _id: oid(id) as never });
    if (!u) die(`no user ${id}`);
    return jwt.sign({ id, email: u.email, role: u.role, companyId: u.companyId ? String(u.companyId) : undefined }, secret, { expiresIn: "1h" });
  };
  c.global = await idOf(db, "User", { role: "GLOBAL_ADMIN", isDeleted: false });
  const tokens: Record<Step["as"], string> = { admin: await token(c.admin), manager: await token(c.manager), global: await token(c.global), utility: "", utilityWaste: "" };

  const walk = walkModule(buildApp());
  const walked = new Set(
    walk.writes.filter((w) => (SET_ROUTERS.length ? SET_ROUTERS.includes(w.router) : !OTHER_SETS_ROUTERS.includes(w.router))).map((w) => w.key),
  );
  const stepped = new Set(RUN_STEPS.map((s) => s.key));
  const noStep = [...walked].filter((k) => !stepped.has(k));
  const noRoute = [...stepped].filter((k) => !walked.has(k));
  if (noStep.length || noRoute.length || stepped.size !== RUN_STEPS.length) {
    process.stderr.write(`observe-core-writes: the steps and the walk disagree.\n  walked, no step: ${noStep.join("; ")}\n  step, not walked: ${noRoute.join("; ")}\n`);
    process.exit(1);
  }

  const app = buildApp();
  const server = await new Promise<http.Server>((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const send = async (s: Step) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${tokens[s.as]}` };
    let body: FormData | string | undefined;
    if (s.upload) {
      const fd = new FormData();
      for (const [k, v] of Object.entries(s.fields ?? {})) fd.append(k, v);
      fd.append("file", new Blob([PNG], { type: "image/png" }), "observed.png");
      body = fd;
    } else if (s.body) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(s.body(c));
    }
    const res = await fetch(base + s.url(c), { method: s.key.split(" ")[0], headers, body });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json };
  };

  // ---- the controls: nothing, and a GET, must change nothing --------------------------------
  const control: Record<string, unknown> = {};
  {
    const a = await settledSnapshot(db);
    await new Promise((r) => setTimeout(r, 1500));
    const b = await settledSnapshot(db);
    control.idle = diff(a, b);
    const res = await fetch(`${base}${A}/facilities`, { headers: { Authorization: `Bearer ${tokens.admin}` } });
    await res.text();
    const d = await settledSnapshot(db);
    control.getAdminFacilities = { status: res.status, changed: diff(b, d) };
  }
  let fixtureDocs = 0;
  const start = await snapshot(db);
  for (const v of start.values()) fixtureDocs += v.size;

  const preparation: Array<Record<string, unknown>> = [];
  if (DOORS) {
    c.afgooye = await idOf(db, "Building", { name: "Afgooye Homes" });
    c.abdirahman = await idOf(db, "core_persons", { name: "Abdirahman Warsame Ali" });
    c.document = await idOf(db, "Document", { companyId: c.company, isDeleted: false });
    for (const capability of ["assoc", "sales"]) {
      const r = await db.collection("platform_entitlements").updateOne({ companyId: oid(c.company) as never, capability }, { $set: { status: "active" } });
      preparation.push({ step: `Entitlement ${capability} set active on the work copy`, matched: r.matchedCount, modified: r.modifiedCount });
    }
    const d = await db.collection("Document").updateOne({ _id: oid(c.document) as never }, { $set: { visibility: "PRIVATE" } });
    preparation.push({ step: "one fixture Document set PRIVATE on the work copy (title evidence must be private)", matched: d.matchedCount, modified: d.modifiedCount });
    const waberiUnits = (await db.collection("Unit").find({ buildingId: oid(c.waberi), isDeleted: false }).sort({ _id: 1 }).toArray()).map((u) => ({ unitId: String(u._id) }));
    const prep = async (what: string, path: string, body: unknown) => {
      const res = await fetch(base + path, { method: "POST", headers: { Authorization: `Bearer ${tokens.admin}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const text = await res.text();
      preparation.push({ step: what, status: res.status });
      if (res.status >= 300) die(`preparation "${what}" answered ${res.status}: ${text.slice(0, 400)}`);
    };
    await prep("Waberi Heights attached to a new Association (money route, Express)", `${A}/associations/buildings/${c.waberi}/attachment`, {
      effectiveFrom: "2026-11-01", companyOwnsIt: true, association: { name: "P2-12 Waberi Owners" }, votingRule: "ONE_PER_UNIT", quotaBasis: { basis: "EQUAL", units: waberiUnits },
    });
    await prep("Bakara Plaza put into sales (money route, Express)", `${A}/sales/buildings/${c.bakara}/attachment`, { effectiveFrom: "2026-11-01", sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", companyOwnsIt: true });
  }

  const deleteMoneyCheck: Array<Record<string, unknown>> = [];
  if (MAINT) {
    c.fixLeak = await idOf(db, "MaintenanceRequest", { title: "Water leaking under bathroom sink" });
    c.fixTap = await idOf(db, "MaintenanceRequest", { title: "Kitchen tap dripping" });
    c.fixAc = await idOf(db, "MaintenanceRequest", { title: "Air conditioner not cooling" });
  }

  if (SALES_TITLE) {
    c.stInv = await idOf(db, "Unit", { buildingId: c.hodan, unitNumber: "301", isDeleted: false });
    c.stChain = await idOf(db, "Unit", { buildingId: c.hodan, unitNumber: "401", isDeleted: false });
    const r = await db.collection("platform_entitlements").updateOne({ companyId: oid(c.company) as never, capability: "sales" }, { $set: { status: "active" } });
    preparation.push({ step: "Entitlement sales set active on the work copy", matched: r.matchedCount, modified: r.modifiedCount });
    if (r.matchedCount !== 1) die("the fixture Company holds no sales Entitlement to set active");
  }

  const cashBankControls: Record<string, unknown> = {};
  if (CASH_BANK) {
    c.cbCash = await idOf(db, "Account", { companyId: c.company, code: "CASH" });
    for (const tag of ["A", "M"]) {
      // An account as the screens made it before Opening Balances existed: no openingBalance, no openingDate, no movement.
      const at = new Date("2026-07-15T09:00:00.000Z");
      const r = await db.collection("Account").insertOne({
        name: `M01 Legacy ${tag}`, type: "CASH", balance: 0, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, companyId: oid(c.company),
      } as never);
      c[`cbLegacy${tag}`] = String(r.insertedId);
      preparation.push({ step: `Account "M01 Legacy ${tag}" (no Opening Balance) inserted on the work copy`, inserted: 1 });
    }
    // GET /financial/accounts and GET /financial/bank-deposits: reads, which must change nothing.
    for (const [k, p] of [["getAdminAccounts", `${A}/financial/accounts`], ["getAdminBankDeposits", `${A}/financial/bank-deposits`]]) {
      const before = await settledSnapshot(db);
      const res = await fetch(base + p, { headers: { Authorization: `Bearer ${tokens.admin}` } });
      await res.text();
      cashBankControls[k] = { status: res.status, changed: diff(before, await settledSnapshot(db)) };
    }
  }
  if (CATALOGUE) {
    c.membership = await idOf(db, "CompanyMembership", { companyId: c.company });
    c.enterprise = await idOf(db, "SubscriptionPlan", { name: "Enterprise" });
    c.enterpriseV1 = await idOf(db, "SubscriptionPlanVersion", { planId: c.enterprise, version: 1 });
  }
  if (STAFF) c.sahra = await idOf(db, "Employee", { fullName: "Sahra Mohamed Ali" });
  if (INVOICES) {
    // The fixture has three unpaid Invoices in his Buildings (INV-26-000063, 76, 88), and DELETE refuses any live one.
    const live = { companyId: oid(c.company) as never, isDeleted: false, buildingId: { $in: [oid(c.hodan), oid(c.waberi)] } as never };
    const unpaid = await db.collection("Invoice").find({ ...live, status: { $in: ["PENDING", "OVERDUE"] }, paidAmount: 0 }).sort({ invoiceNumber: 1 }).limit(2).toArray();
    const paid = await db.collection("Invoice").find({ ...live, status: "PAID" }).sort({ invoiceNumber: 1 }).limit(2).toArray();
    if (unpaid.length < 2 || paid.length < 2) die("the fixture has fewer than two unpaid or two paid Invoices in Hodan Towers and Waberi Heights");
    [c.invA1, c.invM1, c.invA2, c.invM2] = [...unpaid, ...paid].map((i) => String(i._id));
  }

  if (OWNERSHIP) {
    const unitsOf = async (buildingId: string) => (await db.collection("Unit").find({ buildingId: oid(buildingId), isDeleted: false }).sort({ _id: 1 }).toArray()).map((u) => String(u._id));
    const hodan = await unitsOf(c.hodan);
    const waberi = await unitsOf(c.waberi);
    const bakara = await unitsOf(c.bakara);
    [c.unitHodanLast, c.unitWaberiLast, c.unitWaberiFirst, c.unitBakaraFirst] = [hodan[hodan.length - 1], waberi[waberi.length - 1], waberi[0], bakara[0]];
  }

  const settingsControls: Record<string, unknown> = {};
  if (SETTINGS_A) {
    if (process.env.P2_FAKE_PROVIDERS !== "1") die("the settings-a set calls outside providers: run it with P2_FAKE_PROVIDERS=1 and the fake-providers preload (see its header)");
    // Two reads that write: GET /settings/email makes a missing CompanySettings row, GET /settings/email-templates the
    // defaults. Each runs on a work copy without those rows, and the copy is put back after.
    const settings = db.collection("CompanySettings");
    const mine = { companyId: oid(c.company) } as never;
    const kept = await settings.findOne(mine);
    if (!kept) die("the fixture Company has no CompanySettings row");
    const readAfterRemoving = async (key: string, path: string) => {
      const before = await settledSnapshot(db);
      const res = await fetch(base + path, { headers: { Authorization: `Bearer ${tokens.admin}` } });
      await res.text();
      settingsControls[key] = { status: res.status, changed: diff(before, await settledSnapshot(db)) };
    };
    await settings.deleteOne(mine);
    await readAfterRemoving("getEmailWithNoCompanySettings", `${S}/email`);
    const made = await settings.findOne(mine);
    const { _id, createdAt, updatedAt, companyId, ...columns } = (made ?? {}) as Record<string, unknown>;
    settingsControls.companySettingsColumnsMade = columns;
    await settings.deleteOne(mine);
    await settings.insertOne(kept);
    const templatesBefore = (await db.collection("email_templates").find({}).toArray()).map((t) => t._id);
    await readAfterRemoving("getEmailTemplates", `${S}/email-templates`);
    await db.collection("email_templates").deleteMany({ _id: { $nin: templatesBefore } });
    preparation.push({ step: "the CompanySettings row put back, and the default templates the read made removed", templatesInTheFixture: templatesBefore.length });
  }

  if (SETTINGS_B) {
    if (process.env.P2_FAKE_PROVIDERS !== "1") die("the settings-b set calls outside providers: run it with P2_FAKE_PROVIDERS=1 and the fake-providers preload (see its header)");
    preparation.push({ step: "the utility portal's service providers, users and settings rows put into the work copy (utility-portal-seed.cjs)", ...(await seedUtilityPortal(db)) });
    tokens.utility = await token(String(PORTAL.bare.user));
    tokens.utilityWaste = await token(String(PORTAL.ext.user));
    const own = await token(String(PORTAL.own.user));
    const ask = async (key: string, bearer: string, method: string, path: string, body?: unknown) => {
      const before = await settledSnapshot(db);
      const res = await fetch(base + path, { method, headers: { Authorization: `Bearer ${bearer}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      await res.text();
      settingsControls[key] = { status: res.status, changed: diff(before, await settledSnapshot(db)) };
    };
    // The three saves that REMOVE a row: the Company's own service goes back to the Company's settings.
    for (const channel of ["email", "sms", "whatsapp"]) await ask(`${channel}UseCompanyDefaults`, own, "PUT", `${U}/settings/${channel}`, { useCompanyDefaults: true, ...(channel === "whatsapp" ? { enabled: false } : {}) });
    // The reads that write: a missing CompanySettings row is made, and a provider missing from the user's list is added.
    const settings = db.collection("CompanySettings");
    const mine = { companyId: oid(c.company) } as never;
    const kept = await settings.findOne(mine);
    if (!kept) die("the fixture Company has no CompanySettings row");
    for (const [key, bearer, path] of [["getNotificationsWithNoCompanySettings", tokens.admin, `${S}/notifications`], ["getUtilityEmailWithNoCompanySettings", tokens.utility, `${U}/settings/email`]]) {
      await settings.deleteOne(mine);
      await ask(key, bearer, "GET", path);
      await settings.deleteOne(mine);
      await settings.insertOne(kept);
    }
    const users = db.collection("User");
    const bare = { _id: PORTAL.bare.user } as never;
    await users.updateOne(bare, { $set: { utilityCompanyIds: [] } });
    await ask("getUtilitySettingsWithTheProviderNotInTheList", tokens.utility, "GET", `${U}/settings`);
    await ask("getUtilitySettings", tokens.utility, "GET", `${U}/settings`);
  }

  const refControls: Record<string, unknown> = {};
  if (REF) {
    for (const u of ["bag", "roll"]) c[`uom_${u}`] = await idOf(db, "UnitOfMeasure", { companyId: c.company, name: u });
    for (const n of ["BECO", "Mogadishu Water Agency"]) c[`sup_${n}`] = await idOf(db, "Supplier", { companyId: c.company, name: n });
    // GET /units-of-measure and GET /inventory/items run ensureStockSetup (a read that can write): what each changed here.
    for (const [k, p] of [["getAdminUnitsOfMeasure", `${A}/units-of-measure`], ["getAdminInventoryItems", `${A}/inventory/items`]]) {
      const before = await settledSnapshot(db);
      const res = await fetch(base + p, { headers: { Authorization: `Bearer ${tokens.admin}` } });
      await res.text();
      refControls[k] = { status: res.status, changed: diff(before, await settledSnapshot(db)) };
    }
  }

  const observations: Record<string, unknown> = {};
  // #214's staff set was observed at its pin (before #204 and #205 merged), where 6000 was free: its orders start at
  // 6001, as the catalogue's do. An order is unique within a set only; observations.json keys every step by its route.
  let order = DOORS ? 1000 : MAINT ? 2000 : REF ? 3000 : SALES_TITLE ? 4000 : TENANTS ? 5000 : CATALOGUE ? 6000 : CASH_BANK ? 7000 : STAFF ? 6000 : OWNERSHIP ? 8000 : SETTINGS_A ? 8000 : INVOICES ? 8000 : SETTINGS_B ? 9000 : 0;
  for (const s of RUN_STEPS) {
    order += 1;
    const before = await settledSnapshot(db);
    const outboundBefore = outbound.length;
    const pointing = MAINT && s.key.startsWith("DELETE ") ? await pointingAt(db, s.url(c).split("/").pop() as string) : null;
    const { status, json } = await send(s);
    const after = await settledSnapshot(db);
    const changed = diff(before, after);
    if (pointing) {
      const money = ["Expense", "InventoryUsage", "StockBatchDraw"];
      deleteMoneyCheck.push({ key: s.key, status, rowsPointingAtTheDeletedRequest: pointing, moneyModelsChanged: changed.filter((x) => money.includes(x.model)).map((x) => x.model) });
    }
    if (s.after && status < 300) await s.after(db, c);
    const succeeded = status >= 200 && status < 300;
    const refusal = succeeded ? null : { code: json.code ?? null, error: typeof json.error === "string" ? json.error : json.error ? canon(json.error) : null };
    observations[s.key] = {
      order,
      as: s.as,
      request: SETTINGS_A || (SETTINGS_B && !s.upload) ? (s.body ? maskSecrets(s.body({})) : null) : s.upload ? (s.fields ? { multipart: { ...s.fields, file: "one 1x1 PNG" } } : "multipart: one 1x1 PNG in field `file`") : s.body ? s.body(Object.fromEntries(Object.keys(c).map((k) => [k, `<${k}>`]))) : null,
      status,
      outcome: succeeded ? "succeeded" : "refused",
      ...(refusal ? { refusal } : {}),
      ...(s.expectRefusal ? { whyNoSuccess: s.expectRefusal } : {}),
      changed,
      outboundCallsRefused: outbound.slice(outboundBefore),
    };
    process.stderr.write(`${String(order).padStart(2)} ${status} ${s.key}  ->  ${changed.map((x) => `${x.model}(+${x.inserted}/~${x.modified}/-${x.deleted})`).join(" ") || "(nothing)"}\n`);
  }
  server.close();

  const unexpected = RUN_STEPS.filter((s) => {
    const o = observations[s.key] as { outcome: string };
    return (o.outcome === "succeeded") === Boolean(s.expectRefusal);
  }).map((s) => s.key);

  const report = {
    $comment:
      "P2-01 (issue #99): one representative request per buildings/core write registration, on Express-on-MongoDB, " +
      "every collection snapshotted (count + sha256 per document) before and after. Written by scripts/p2/core-writes/observe.ts; " +
      "ids of created rows are not recorded, so a re-run on the same fixture writes this file byte-identical.",
    fixture: {
      source: "sukaan_b23_test (127.0.0.1:27017, read only), copied by scripts/m2/copy-source-collections.mjs to this run's own mongod",
      collections: start.size,
      documents: fixtureDocs,
    },
    actors: { admin: "ahmed@gmail.com (ADMIN)", manager: "hassan.manager@hamarhomes.test (MANAGER; Hodan Towers, Waberi Heights)" },
    controls: control,
    stepsWhoseOutcomeWasNotTheOneStated: unexpected,
    observations,
  };
  if (INVOICES) {
    // Merged under the six writes' own keys, as the other sets are; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { invoices?: unknown };
    const ownKeys = new Set(INVOICE_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      invoices: {
        $comment: "#222 (P3 M02): the invoice writes that move to NestJS (send-reminder, cancel, and DELETE, which always refuses), on both mounts, observed in a run of their own (P2_OBSERVE_SET=invoices) and merged here; their orders start at 8001.",
        fixture: report.fixture,
        controls: report.controls,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} invoice steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (OWNERSHIP) {
    // Merged under the eight writes' own keys, as the other sets are; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { ownership?: unknown };
    const ownKeys = new Set(OWNERSHIP_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      ownership: {
        $comment: "#207 (P3 M05): the assignment, fee-settings, bootstrap and bulk-assignment writes, on both mounts, observed in a run of their own (P2_OBSERVE_SET=ownership) and merged here; their orders start at 8001. The ownership writes and the handover were observed at P2-01.",
        fixture: report.fixture,
        controls: report.controls,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} ownership steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (CASH_BANK) {
    // Merged under the eighteen writes' own keys, as the other sets are; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { cashAndBank?: unknown };
    const ownKeys = new Set(CASH_BANK_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      cashAndBank: {
        $comment: "#205 (P3 M01): the eighteen Cash & Bank writes of the /financial router (accounts, payment methods, bank deposits, on both mounts), observed in a run of their own (P2_OBSERVE_SET=cash-bank) and merged here; their orders start at 7001. preparation: what was changed on the work copy before the steps. controls.getAdminAccounts and getAdminBankDeposits: what two of the router's reads changed (nothing may change).",
        fixture: report.fixture,
        controls: { ...report.controls, ...cashBankControls },
        preparation,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} cash-bank steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (CATALOGUE) {
    // Merged under the fourteen writes' own keys, as the other sets are; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { globalCatalogue?: unknown };
    const ownKeys = new Set(CATALOGUE_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      globalCatalogue: {
        $comment: "#204 (P3 M25): the plans' and promo codes' fourteen writes, observed in a run of their own (P2_OBSERVE_SET=global-catalogue) as the fixture's GLOBAL_ADMIN and merged here; their orders start at 6001.",
        fixture: report.fixture,
        controls: report.controls,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} global-catalogue steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (SETTINGS_B) {
    // Merged under the sixteen writes' own keys, as the settings-a set is; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { settingsB?: unknown };
    const ownKeys = new Set(SETTINGS_B_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      settingsB: {
        $comment: "#233 (P2-19): the notification, document, job-demo and logo settings writes of the admin mount and the utility portal's twelve, observed in a run of their own (P2_OBSERVE_SET=settings-b) against fake providers and merged here; their orders start at 9001. `utility` is the outside provider with no settings row, `utilityWaste` the one with all of them. controls: the three saves that remove a row, and the reads that write. Secrets are masked by fake-providers.cjs maskSecrets.",
        fixture: report.fixture,
        controls: { ...report.controls, ...settingsControls },
        preparation,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} settings-b steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (SETTINGS_A) {
    // Merged under the fifteen writes' own keys, as the staff set is; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { settingsA?: unknown };
    const ownKeys = new Set(SETTINGS_A_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      settingsA: {
        $comment: "#221 (P2-18): the e-mail, e-mail template, SMS and WhatsApp settings writes, observed in a run of their own (P2_OBSERVE_SET=settings-a) against fake providers and merged here; their orders start at 8001. controls: the two reads that write, each on a work copy without the rows it makes. Secrets are masked by fake-providers.cjs maskSecrets.",
        fixture: report.fixture,
        controls: { ...report.controls, ...settingsControls },
        preparation,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} settings-a steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (STAFF) {
    // Merged under the six writes' own keys, as the tenants set is; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { staff?: unknown };
    const ownKeys = new Set(STAFF_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      staff: {
        $comment: "#214 (P2-17): HRM people's writes on the admin mount, observed in a run of their own (P2_OBSERVE_SET=staff) and merged here; their orders start at 6001. The delete takes the fixture's Sahra Mohamed Ali (a login, three payroll lines); every collection is snapshotted, payroll included.",
        fixture: report.fixture,
        controls: report.controls,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} staff steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (TENANTS) {
    // Merged under the twelve writes' own keys, as the sales-title set is; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { tenants?: unknown };
    const ownKeys = new Set(TENANT_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      tenants: {
        $comment: "#203 (P2-16): pm's tenant writes on both mounts, observed in a run of their own (P2_OBSERVE_SET=tenants) and merged here; their orders start at 5001. Each mount's six steps act on a Tenant its own first step created.",
        fixture: report.fixture,
        controls: report.controls,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} tenant steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (SALES_TITLE) {
    // Merged under the six writes' own keys, as the maintenance set is; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { salesTitle?: unknown };
    const ownKeys = new Set(SALES_TITLE_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      salesTitle: {
        $comment: "#194 (P2-15): sales' title chain and inventory-item writes, observed in a run of their own (P2_OBSERVE_SET=sales-title, ENABLED_MODULES=sales) and merged here; their orders start at 4001. preparation: what was changed on the work copy before the steps.",
        fixture: report.fixture,
        controls: report.controls,
        preparation,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} sales-title steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (REF) {
    // Merged under the reference lists' own keys, as the maintenance set is; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { referenceLists?: unknown };
    const ownKeys = new Set(REF_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      referenceLists: {
        $comment: "#189 (P2-14): the reference lists' twenty writes, observed in a run of their own (P2_OBSERVE_SET=reference-lists) and merged here; their orders start at 3001. controls.getAdminUnitsOfMeasure and getAdminInventoryItems: what the two reads that run ensureStockSetup changed on this fixture (the first of them in the process).",
        fixture: report.fixture,
        controls: { ...report.controls, ...refControls },
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} reference-list steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(unexpected.length ? 1 : 0);
  }
  if (MAINT) {
    // Merged under the maintenance writes' own keys, as the doors' set is; every other key is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { maintenance?: unknown };
    const ownKeys = new Set(MAINT_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !ownKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !ownKeys.has(k))), ...observations },
      maintenance: {
        $comment: "#163 (P2-13): pm's maintenance-request writes, observed in a run of their own (P2_OBSERVE_SET=maintenance) and merged here; their orders start at 2001. deleteMoneyCheck: for each DELETE, the Expense, InventoryUsage and StockBatchDraw rows that point at the request it deletes (read before it ran), and which of those models the DELETE changed (none may).",
        fixture: report.fixture,
        controls: report.controls,
        deleteMoneyCheck,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    const touched = deleteMoneyCheck.filter((d) => (d.moneyModelsChanged as string[]).length);
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} maintenance steps merged; ${unexpected.length} with an unstated outcome; ${touched.length} DELETE(s) changed a money model; written ${OUT}\n`);
    process.exit(touched.length ? 1 : 0);
  }
  if (DOORS) {
    // Merged under the doors' own keys; every other key of the committed file is kept as it was.
    const kept = JSON.parse(fs.readFileSync(OUT, "utf8")) as typeof report & { businessDoors?: unknown };
    const doorKeys = new Set(DOOR_STEPS.map((s) => s.key));
    const merged = {
      ...kept,
      stepsWhoseOutcomeWasNotTheOneStated: [...kept.stepsWhoseOutcomeWasNotTheOneStated.filter((k) => !doorKeys.has(k)), ...unexpected],
      observations: { ...Object.fromEntries(Object.entries(kept.observations).filter(([k]) => !doorKeys.has(k))), ...observations },
      businessDoors: {
        $comment: "#110 (P2-12): the doors' no-money writes, observed in a run of their own (P2_OBSERVE_SET=business-doors) and merged here; their orders start at 1001.",
        fixture: report.fixture,
        controls: report.controls,
        preparation,
      },
    };
    fs.writeFileSync(OUT, JSON.stringify(merged, null, 2) + "\n", "utf8");
    await client.close();
    process.stderr.write(`observe-core-writes: ${RUN_STEPS.length} business-door steps merged; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
    process.exit(0);
  }
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n", "utf8");
  await client.close();
  process.stderr.write(`observe-core-writes: ${STEPS.length} steps; ${unexpected.length} with an unstated outcome; written ${OUT}\n`);
  process.exit(0);
}

main().catch((e) => {
  process.stderr.write(`observe-core-writes: CANNOT RUN - ${(e as Error).stack}\n`);
  process.exit(2);
});
