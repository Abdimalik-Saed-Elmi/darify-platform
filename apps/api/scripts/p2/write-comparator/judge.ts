/*
 * P2-02 (issue #100) - THE WRITE COMPARATOR'S JUDGE. PURE: no database, no network, no clock.
 * run.ts gathers each arm's responses and row deltas and hands them here; everything the verdict
 * depends on is decided in this file, and judge.test.ts proves each oracle rule both ways.
 *
 * THE ORACLE RULES (plan docs/docs/plans/phase-2/01-buildings-core.md section 4), each implemented here:
 *
 *   R1 FIVE-XX-NEVER-IDENTICAL  A 5xx on both arms is never "identical": it fails the scenario, even
 *      when the two bodies agree. The one exception is a DECLARED FAULT - a scenario that injects a
 *      failure through the harness hook (arm-hooks.ts) to compare the partial state it leaves - and
 *      only when that hook is proven to have fired on BOTH arms; the response is then classed
 *      `declared-fault-5xx`, never `identical`. An undeclared 5xx is a failure by name.
 *   R2 ABSENT-EQUALS-NULL       In the row translation a field the document lacks and a NULL column are
 *      one value (owner ruling, 5 Dec; RUN.md section 4, ticket 78). Responses are compared strictly.
 *   R3 IDS-BY-NATURAL-KEY       A fixture row is named by its MongoDB _id on both arms (PostgreSQL
 *      carries it in legacy_id). A row the run created is named by its model's declared NATURAL KEY,
 *      never by creation order, and that name replaces the raw id everywhere it appears: in columns,
 *      in response bodies, and inside Json columns (the AuditLog's newData / oldData images) - and, #205, as a
 *      colon-separated SEGMENT of a string (the books' postingKey and uniqueKey embed the ids they key on).
 *   R4 DB-CLOCK                 A column whose value the database side produces (@default(now()) or
 *      @updatedAt, read from BOTH generated clients' DMMF) is masked BY THIS NAMED RULE and no other:
 *      the instant is replaced by a token naming every (row, column) that holds that same instant, so
 *      "createdAt equals updatedAt" and "the audit image carries the row's own createdAt" are still
 *      compared; and every masked instant must lie inside the scenario's measured wall-clock window plus
 *      DB_CLOCK_TOLERANCE_MS, so a value a frozen Node clock (or anything else) produced is caught - bar (#205) an
 *      instant a request of the scenario SENT, held identically by both arms on the same row (sentInstants).
 *   R5 SCOPE                    A change to any model outside the write's declared set is a failure by
 *      model name, on either arm.
 *   R6 TRANSLATION-ADDED        Columns PostgreSQL has and MongoDB never had are not compared ONLY when
 *      a committed register names them (translation-added.json, checked by run.ts against both DMMFs);
 *      a row the run CREATED must carry legacyId = NULL and a MODIFIED row must keep its legacyId.
 *   R7 RESPONSE HEADERS         compared, except the register HEADERS_NOT_COMPARED below.
 *   R10 LINK LISTS (#204)       A MongoDB scalar list that PostgreSQL keeps as a join table (the seam's
 *      LINK_LISTS) is compared as a SET of id names: run.ts folds the join rows into their owner row on
 *      PostgreSQL (and into its hash), and the two lists are compared in canonical order, length included.
 *   Nothing else is masked. Every other field of every inserted, modified or deleted row of the declared
 *   set is compared, whether or not any response returns it.
 */
import crypto from "crypto";

export type ArmName = "mongo" | "postgres";
export const ARMS: ArmName[] = ["mongo", "postgres"];

/** A row in Prisma field-name space; dates are ISO strings, ids are strings, Json is plain JSON. */
export type Row = Record<string, unknown>;

export type ModelShape = {
  name: string;
  /** Scalar and enum fields of the model on each arm (relation fields excluded). */
  fields: { mongo: string[]; postgres: string[] };
  /** R4: the fields both clients say the database side produces. */
  clockFields: string[];
  /** R6: fields only the PostgreSQL client has. */
  translationAdded: string[];
  /** R10 (#204): MongoDB scalar lists PostgreSQL keeps as a join table (LINK_LISTS), compared as sets. */
  linkLists?: string[];
};

export type ArmDelta = {
  /** Declared models: inserted / deleted rows and modified (before, after) pairs, by raw id. */
  declared: Record<string, { inserted: Row[]; deleted: Row[]; modified: Array<{ before: Row; after: Row }> }>;
  /** Every model that changed, declared or not, with counts. */
  changedModels: Record<string, { inserted: number; deleted: number; modified: number }>;
};

export type ArmResponse = { status: number; body: unknown; hooksFired: string[]; headers: Record<string, string> };

/**
 * R7 RESPONSE HEADERS: every header either arm sends is compared (names lower-cased, values through the
 * same id and clock naming as bodies) EXCEPT these, each with its reason. A header on one arm only is a
 * difference. This is a register, not an allowlist, so a header nobody thought of is still compared.
 */
export const HEADERS_NOT_COMPARED: Record<string, string> = {
  date: "the wall clock at the moment of answering",
  etag: "a hash of the body BYTES, which carry raw ids; the body itself is compared after id naming",
  "content-length": "the length of the body bytes, which carry raw ids of different lengths (ObjectId vs cuid); the body is compared",
  connection: "transport, set by Node's http server, not by the application",
  "keep-alive": "transport, set by Node's http server, not by the application",
  "ratelimit-reset": "seconds left in the limiter's 15-minute window, counted from each arm's own first request; RateLimit-Policy/-Limit/-Remaining are compared",
  "x-p2-hooks-fired": "this harness's own report of its hooks (arm-hooks.ts); judged separately for faults and plants",
};

export type ScenarioRequestSpec = { expect: { status: number; code?: string; reason?: string }; body?: unknown };
export type ScenarioSpec = {
  name: string;
  covers: string[];
  fault?: string;
  requests: ScenarioRequestSpec[];
};

export type ArmObservation = {
  responses: ArmResponse[];
  delta: ArmDelta;
  /** The scenario's wall-clock window on the comparator's own (unfrozen) clock, ms since epoch. */
  window: { from: number; to: number };
};

export type Difference = { where: string; rule: string; mongo: unknown; postgres: unknown };

export type ScenarioJudgement = {
  name: string;
  covers: string[];
  verdict: "PASS" | "FAIL";
  requests: Array<{ status: { mongo: number; postgres: number }; response: "identical" | "declared-fault-5xx" | "different" | "5xx-on-both"; matchesExpectation: boolean; headersCompared: string[] }>;
  delta: { declared: Record<string, { inserted: string[]; deleted: string[]; modified: string[] }>; undeclaredChanged: string[] };
  twoXxWithDelta: boolean;
  differences: Difference[];
};

// ---- R3: names for rows --------------------------------------------------------------------------

/** The cumulative id -> name map of one arm. Fixture rows are added by run.ts; new rows by nameNewRows. */
export type IdNames = Map<string, string>;

export const fixtureName = (model: string, mongoId: string) => `${model}:${mongoId}`;

const stableJson = (v: unknown): string => JSON.stringify(sortDeep(v));
function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]));
  }
  return v;
}
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

/**
 * Replace every string that is a known id (or a masked instant) with its name, deeply. #205 (R3, embedded ids): a
 * string that is not itself an id but is made of colon-separated segments, one or more of which IS a known id, has
 * each such segment replaced by its name - the books' keys are built that way (JournalEntry.postingKey
 * `<companyId>:TRANSFER:<depositId>`, `...:reversal:<entryId>`; LedgerAccount.uniqueKey `<companyId>:cash:<accountId>`).
 * Naming, not masking: a segment naming the wrong row still names a different row, and an unknown segment is kept raw.
 */
export function canon(v: unknown, ids: IdNames, clocks: Map<string, string> = new Map()): unknown {
  if (typeof v === "string") {
    const whole = ids.get(v) ?? clocks.get(v);
    if (whole !== undefined) return whole;
    if (v.includes(":")) {
      const parts = v.split(":");
      if (parts.some((p) => ids.has(p))) return parts.map((p) => ids.get(p) ?? p).join(":");
    }
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => canon(x, ids, clocks));
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, canon((v as Record<string, unknown>)[k], ids, clocks)]),
    );
  }
  return v;
}

/**
 * Name every row the run created by its model's natural key. A key column that holds the raw id of
 * another new row waits until that row is named (an AuditLog's entityId names the Facility it audits),
 * so the names are resolved to a fixpoint. Two new rows of one model with one key are told apart by
 * the sha of their canonical content, never by creation order, and the collision is returned. R11 (#204):
 * that sha leaves out the model's clock columns (clockFields) - a database clock differs run to run, so
 * hashing it ordered two rows sharing a key (a deleted code and its live reuse) at random between runs.
 */
export function nameNewRows(
  inserted: Record<string, Row[]>,
  naturalKeys: Record<string, string[]>,
  ids: IdNames,
  clockFields: Record<string, string[]> = {},
): { unnamed: string[]; collisions: string[] } {
  const pending: Array<{ model: string; row: Row }> = [];
  for (const [model, rows] of Object.entries(inserted)) for (const row of rows) pending.push({ model, row });
  const rawNewIds = new Set(pending.map((p) => String(p.row.id)));
  const collisions: string[] = [];
  let progress = true;
  while (pending.length && progress) {
    progress = false;
    const ready: Array<{ model: string; row: Row; key: string }> = [];
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      const { model, row } = pending[i];
      const keys = naturalKeys[model];
      if (!keys || !keys.length) continue;
      const values = keys.map((k) => (row[k] === undefined ? null : row[k]));
      const unnamedNew = (x: string) => rawNewIds.has(x) && !ids.has(x);
      if (values.some((v) => typeof v === "string" && (unnamedNew(v) || (v.includes(":") && v.split(":").some(unnamedNew))))) continue;
      const key = `${model}{${keys.map((k, j) => `${k}=${stableJson(canon(values[j], ids))}`).join(",")}}`;
      ready.push({ model, row, key });
      pending.splice(i, 1);
    }
    const byKey = new Map<string, Array<{ model: string; row: Row }>>();
    for (const r of ready) byKey.set(r.key, [...(byKey.get(r.key) ?? []), { model: r.model, row: r.row }]);
    for (const [key, rows] of byKey) {
      if (rows.length === 1) {
        ids.set(String(rows[0].row.id), key);
      } else {
        collisions.push(key);
        const withSha = rows.map((r) => {
          const clock = new Set(clockFields[r.model] ?? []);
          const rest = Object.fromEntries(Object.entries(r.row).filter(([k]) => k !== "id" && !clock.has(k)));
          return { r, sha: sha256(stableJson(canon(rest, ids))) };
        });
        withSha.sort((a, b) => (a.sha < b.sha ? -1 : a.sha > b.sha ? 1 : 0));
        withSha.forEach((w, n) => ids.set(String(w.r.row.id), `${key}#${n + 1}`));
      }
      progress = true;
    }
  }
  return { unnamed: pending.map((p) => `${p.model}:${String(p.row.id)}`), collisions };
}

// ---- R4: the db-clock rule -------------------------------------------------------------------------

/**
 * Every instant the database side produced in this delta, mapped to a token naming the (row, column)
 * pairs holding it. Only clock columns of INSERTED rows and clock columns that CHANGED on a modified
 * row are produced by this write; an unchanged clock value is fixture data and is compared raw.
 */
export function clockTokens(delta: ArmDelta, shapes: Record<string, ModelShape>, ids: IdNames): { tokens: Map<string, string>; instants: Array<{ where: string; iso: string }> } {
  const holders = new Map<string, string[]>();
  const instants: Array<{ where: string; iso: string }> = [];
  const add = (model: string, row: Row, field: string) => {
    const iso = row[field];
    if (typeof iso !== "string") return;
    const where = `${ids.get(String(row.id)) ?? `${model}:${String(row.id)}`}.${field}`;
    holders.set(iso, [...(holders.get(iso) ?? []), where]);
    instants.push({ where, iso });
  };
  for (const [model, d] of Object.entries(delta.declared)) {
    const clock = shapes[model]?.clockFields ?? [];
    for (const row of d.inserted) for (const f of clock) add(model, row, f);
    for (const m of d.modified) for (const f of clock) if (m.before[f] !== m.after[f]) add(model, m.after, f);
  }
  const tokens = new Map<string, string>();
  for (const [iso, where] of holders) tokens.set(iso, `<db-clock ${[...where].sort().join(" = ")}>`);
  return { tokens, instants };
}

/**
 * The stated tolerance either side of the scenario's measured window [first request sent, last answer
 * received], on the comparator's clock: it absorbs the comparator-vs-database clock offset (the
 * PostgreSQL container's clock, MongoDB's engine clock) and the millisecond rounding of both stores.
 * A value outside it was not produced by the database during this scenario.
 */
export const DB_CLOCK_TOLERANCE_MS = 2_000;

/**
 * #205: the instants the scenario's own requests SENT - every string leaf of every request body that is an ISO day
 * (`2026-09-01`) or an ISO instant, as ms since epoch. A clock column the app writes FROM the client's value (the
 * books' Opening Balance movement: `createdAt: openingDate`, cash-and-bank-posting.service.ts) holds one of these,
 * not a clock reading. R4 lets such an instant stand outside the window ONLY when both arms hold that same instant on
 * the same named row and column; a Node clock (frozen or not) is never a value a request sent, so it is still caught.
 */
export function sentInstants(spec: ScenarioSpec): Set<number> {
  const out = new Set<number>();
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(v)) {
        const t = Date.parse(v);
        if (!Number.isNaN(t)) out.add(t);
      }
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  for (const r of spec.requests) walk(r.body);
  return out;
}

// ---- the comparison ---------------------------------------------------------------------------------

const is5xx = (s: number) => s >= 500;
const is2xx = (s: number) => s >= 200 && s < 300;

function diffDeep(a: unknown, b: unknown, path: string, out: Array<{ path: string; a: unknown; b: unknown }>) {
  if (stableJson(a) === stableJson(b)) return;
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const k of [...keys].sort()) diffDeep((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    a.forEach((x, i) => diffDeep(x, b[i], `${path}[${i}]`, out));
    return;
  }
  out.push({ path, a, b });
}

/**
 * R10 (#204): a link list (a MongoDB scalar list PostgreSQL keeps as a join table) is a set: compared in the order of
 * its canonical values (id names), since neither arm's raw id order means anything. Its length still counts.
 */
function linkOrder(row: Record<string, unknown>, shape: ModelShape): Record<string, unknown> {
  for (const f of shape.linkLists ?? []) {
    const v = row[f];
    if (Array.isArray(v)) row[f] = [...v].sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : JSON.stringify(x) > JSON.stringify(y) ? 1 : 0));
  }
  return row;
}

/** R2: a row as compared - every compared field present, absent read as null. */
function comparedRow(row: Row, fields: string[], ids: IdNames, clocks: Map<string, string>): Record<string, unknown> {
  return Object.fromEntries(fields.map((f) => [f, canon(row[f] === undefined ? null : row[f], ids, clocks)]));
}

export function judgeScenario(
  spec: ScenarioSpec,
  obs: Record<ArmName, ArmObservation>,
  ids: Record<ArmName, IdNames>,
  shapes: Record<string, ModelShape>,
  declaredModels: string[],
): ScenarioJudgement {
  const differences: Difference[] = [];
  const clocks = {
    mongo: clockTokens(obs.mongo.delta, shapes, ids.mongo),
    postgres: clockTokens(obs.postgres.delta, shapes, ids.postgres),
  };

  // R4: every instant the write produced lies inside the scenario's window - bar one the request itself sent (#205).
  const sent = sentInstants(spec);
  for (const arm of ARMS) {
    const { from, to } = obs[arm].window;
    const other = arm === "mongo" ? clocks.postgres.instants : clocks.mongo.instants;
    for (const { where, iso } of clocks[arm].instants) {
      const t = Date.parse(iso);
      if (!Number.isNaN(t) && sent.has(t) && other.some((o) => o.where === where && o.iso === iso)) continue;
      if (Number.isNaN(t) || t < from - DB_CLOCK_TOLERANCE_MS || t > to + DB_CLOCK_TOLERANCE_MS) {
        differences.push({
          where: `row ${where}`,
          rule: "R4 db-clock: an instant outside the scenario's wall-clock window is not a database-side clock value",
          mongo: arm === "mongo" ? iso : "(in window)",
          postgres: arm === "postgres" ? iso : "(in window)",
        });
      }
    }
  }

  // ---- responses --------------------------------------------------------------------------------
  const requests: ScenarioJudgement["requests"] = [];
  const n = Math.max(obs.mongo.responses.length, obs.postgres.responses.length);
  if (obs.mongo.responses.length !== obs.postgres.responses.length || n !== spec.requests.length) {
    differences.push({ where: "requests", rule: "every request answered on both arms", mongo: obs.mongo.responses.length, postgres: obs.postgres.responses.length });
  }
  for (let i = 0; i < n; i += 1) {
    const a = obs.mongo.responses[i];
    const b = obs.postgres.responses[i];
    if (!a || !b) continue;
    const want = spec.requests[i]?.expect;
    const codeOf = (body: unknown) => (body && typeof body === "object" ? (body as Record<string, unknown>).code : undefined);
    const reasonOf = (body: unknown) => (body && typeof body === "object" ? (body as Record<string, unknown>).reason : undefined);
    const matches =
      Boolean(want) &&
      a.status === want.status &&
      b.status === want.status &&
      (want.code === undefined || (codeOf(a.body) === want.code && codeOf(b.body) === want.code)) &&
      (want.reason === undefined || (reasonOf(a.body) === want.reason && reasonOf(b.body) === want.reason));
    if (!matches) {
      differences.push({
        where: `request[${i}].expectation`,
        rule: "the scenario must exercise what it states (status, and code when stated) on both arms",
        mongo: { status: a.status, code: codeOf(a.body) ?? null, expected: want ?? null },
        postgres: { status: b.status, code: codeOf(b.body) ?? null, expected: want ?? null },
      });
    }
    const ca = canon(a.body, ids.mongo, clocks.mongo.tokens);
    const cb = canon(b.body, ids.postgres, clocks.postgres.tokens);
    const bodyDiffs: Array<{ path: string; a: unknown; b: unknown }> = [];
    if (a.status !== b.status) bodyDiffs.push({ path: "status", a: a.status, b: b.status });
    diffDeep(ca, cb, "body", bodyDiffs);
    const headerNames = [...new Set([...Object.keys(a.headers), ...Object.keys(b.headers)])].filter((h) => !(h in HEADERS_NOT_COMPARED)).sort();
    for (const h of headerNames) {
      const ha = a.headers[h] === undefined ? "(absent)" : canon(a.headers[h], ids.mongo, clocks.mongo.tokens);
      const hb = b.headers[h] === undefined ? "(absent)" : canon(b.headers[h], ids.postgres, clocks.postgres.tokens);
      if (ha !== hb) bodyDiffs.push({ path: `header.${h}`, a: ha, b: hb });
    }
    for (const d of bodyDiffs) differences.push({ where: `request[${i}].${d.path}`, rule: "response", mongo: d.a ?? null, postgres: d.b ?? null });

    let response: ScenarioJudgement["requests"][number]["response"] = bodyDiffs.length ? "different" : "identical";
    if (is5xx(a.status) || is5xx(b.status)) {
      const faultFired = (r: ArmResponse) => Boolean(spec.fault) && r.hooksFired.includes(`fault:${spec.fault}`);
      if (is5xx(a.status) && is5xx(b.status) && spec.fault && faultFired(a) && faultFired(b) && !bodyDiffs.length) {
        response = "declared-fault-5xx";
      } else {
        if (is5xx(a.status) && is5xx(b.status) && !bodyDiffs.length) response = "5xx-on-both";
        differences.push({
          where: `request[${i}].status`,
          rule: "R1 a 5xx is never identical (only a declared fault, proven fired on both arms, is classed declared-fault-5xx)",
          mongo: { status: a.status, hooksFired: a.hooksFired },
          postgres: { status: b.status, hooksFired: b.hooksFired },
        });
      }
    }
    requests.push({ status: { mongo: a.status, postgres: b.status }, response, matchesExpectation: matches, headersCompared: headerNames });
  }

  if (spec.fault) {
    const fired = (arm: ArmName) => obs[arm].responses.some((r) => r.hooksFired.includes(`fault:${spec.fault}`));
    if (!fired("mongo") || !fired("postgres")) {
      differences.push({ where: "fault", rule: "a declared fault must be proven to have fired on both arms", mongo: obs.mongo.responses.map((r) => r.hooksFired), postgres: obs.postgres.responses.map((r) => r.hooksFired) });
    }
  }

  // ---- R5: scope --------------------------------------------------------------------------------
  const declared = new Set(declaredModels);
  const undeclaredChanged = [...new Set([...Object.keys(obs.mongo.delta.changedModels), ...Object.keys(obs.postgres.delta.changedModels)])]
    .filter((m) => !declared.has(m))
    .sort();
  for (const m of undeclaredChanged) {
    differences.push({ where: `scope ${m}`, rule: "R5 a write into a model outside the declared set", mongo: obs.mongo.delta.changedModels[m] ?? null, postgres: obs.postgres.delta.changedModels[m] ?? null });
  }

  // ---- the row delta of the declared set ----------------------------------------------------------
  const deltaNames: ScenarioJudgement["delta"]["declared"] = {};
  let nonEmpty = false;
  for (const model of [...declared].sort()) {
    const shape = shapes[model];
    if (!shape) {
      differences.push({ where: `model ${model}`, rule: "every declared model has a shape on both clients", mongo: null, postgres: null });
      continue;
    }
    const fields = [...new Set([...shape.fields.mongo, ...shape.fields.postgres])].filter((f) => !shape.translationAdded.includes(f)).sort();
    const sideRows = (arm: ArmName, kind: "inserted" | "deleted" | "modified") => {
      const d = obs[arm].delta.declared[model] ?? { inserted: [], deleted: [], modified: [] };
      const out = new Map<string, { row: Row; before?: Row }>();
      if (kind === "modified") for (const m of d.modified) out.set(ids[arm].get(String(m.after.id)) ?? `(unnamed ${model}:${String(m.after.id)})`, { row: m.after, before: m.before });
      else for (const r of d[kind]) out.set(ids[arm].get(String(r.id)) ?? `(unnamed ${model}:${String(r.id)})`, { row: r });
      return out;
    };
    const entry = { inserted: [] as string[], deleted: [] as string[], modified: [] as string[] };
    for (const kind of ["inserted", "deleted", "modified"] as const) {
      const A = sideRows("mongo", kind);
      const B = sideRows("postgres", kind);
      const keys = [...new Set([...A.keys(), ...B.keys()])].sort();
      entry[kind] = keys;
      if (keys.length) nonEmpty = true;
      for (const k of keys) {
        const ra = A.get(k);
        const rb = B.get(k);
        if (!ra || !rb) {
          differences.push({ where: `row ${k}`, rule: `${kind} on one arm only`, mongo: ra ? kind : "(absent)", postgres: rb ? kind : "(absent)" });
          continue;
        }
        if (k.startsWith("(unnamed ")) {
          differences.push({ where: `row ${k}`, rule: "R3 a created row must be named by its natural key", mongo: null, postgres: null });
        }
        // The shape's fields AND any key either row carries that the shape does not name: nothing is dropped silently.
        const rowFields = [...new Set([...fields, ...Object.keys(ra.row), ...Object.keys(rb.row)])].filter((f) => !shape.translationAdded.includes(f)).sort();
        const ca = linkOrder(comparedRow(ra.row, rowFields, ids.mongo, clocks.mongo.tokens), shape);
        const cb = linkOrder(comparedRow(rb.row, rowFields, ids.postgres, clocks.postgres.tokens), shape);
        const rowDiffs: Array<{ path: string; a: unknown; b: unknown }> = [];
        for (const f of rowFields) diffDeep(ca[f], cb[f], f, rowDiffs);
        for (const d of rowDiffs) differences.push({ where: `row ${k}.${d.path}`, rule: `${kind} row content (R2 absent = null)`, mongo: d.a ?? null, postgres: d.b ?? null });
        if (kind === "modified" && rb.before && shape.translationAdded.includes("legacyId") && rb.before.legacyId !== rb.row.legacyId) {
          differences.push({ where: `row ${k}.legacyId`, rule: "R6 a write must never change legacyId (only the import writes it)", mongo: "(no such column)", postgres: { before: rb.before.legacyId ?? null, after: rb.row.legacyId ?? null } });
        }
        if (kind === "inserted" && shape.translationAdded.includes("legacyId") && rb.row.legacyId != null) {
          differences.push({ where: `row ${k}.legacyId`, rule: "R6 a row the run created must carry legacyId = NULL", mongo: "(no such column)", postgres: rb.row.legacyId });
        }
        if (kind === "modified" && ra.before && rb.before) {
          const pa = linkOrder(comparedRow(ra.before, rowFields, ids.mongo, new Map()), shape);
          const pb = linkOrder(comparedRow(rb.before, rowFields, ids.postgres, new Map()), shape);
          const beforeDiffs: Array<{ path: string; a: unknown; b: unknown }> = [];
          for (const f of rowFields) diffDeep(pa[f], pb[f], f, beforeDiffs);
          for (const d of beforeDiffs) differences.push({ where: `row ${k} (before).${d.path}`, rule: "the starting state of a modified row", mongo: d.a ?? null, postgres: d.b ?? null });
        }
      }
    }
    deltaNames[model] = entry;
  }

  const twoXxWithDelta = nonEmpty && requests.some((r) => is2xx(r.status.mongo) && is2xx(r.status.postgres));
  return {
    name: spec.name,
    covers: spec.covers,
    verdict: differences.length ? "FAIL" : "PASS",
    requests,
    delta: { declared: deltaNames, undeclaredChanged },
    twoXxWithDelta,
    differences,
  };
}
