/**
 * Test-only: PROVE SAVE ROUTES BY REAL REQUESTS ON A REAL POSTGRESQL.
 *
 * A test file gives its routes as data (`proveSaveRoutes`, below). Each route is then, on every mount it is served on:
 *
 *   REFUSED  once per entry of `refuses` (a wrong body, an id of another Company ...) and once per stranger of the
 *            mount (another Company's user; on the manager mount also a manager of another Building) sending the very
 *            request that is valid: the 4xx expected, never a 5xx, and EVERY TABLE of the database as it was;
 *   SAVED    once with valid data: the status, then what changed in the WHOLE database, read back with SQL. `writes`
 *            names each table that changes and how many rows, so a row beside the one saved cannot change unseen; the
 *            audit entry; the route's own checks on the rows; and the money rules of `ledgerFaults`.
 *
 * What a request meets is what it meets in production: the NestJS gateway in front of the whole Express app, the
 * mount's own chain (sign-in, role, manager scope, module gate), the process's real client (src/lib/prisma.ts with
 * SUKAAN_DB=postgres) and every table, index, CHECK and FOREIGN KEY of migrations-postgres.
 *
 * Nothing leaves the machine: the object store is a server on 127.0.0.1, SMS is scripts/p2/fake-providers, WhatsApp
 * does not start, and any other connection is refused. The clock is fixed (NOW); only Date is faked, so timers run.
 *
 * `coverageProblems` is the gate: every route of the group, read from scripts/m2/route-inventory.json, must be tested
 * or named with a reason.
 */
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import type { INestApplication } from "@nestjs/common";
import jwt from "jsonwebtoken";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listRoutes } from "./express-routes";
import { listen, send } from "./gateway-arms";
import { dropScratchSchema, insertRow, makeScratchSchema, PG_URL, sqlStatements, type Raw } from "./pg-race";

const API = path.resolve(__dirname, "..", "..");
const JWT_SECRET = "save-routes-test-secret-32-characters-min";
export const NOW = new Date("2026-12-10T09:00:00.000Z");
export const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

export type Mount = "admin" | "manager";
export type Actor = { id: string; email: string; name: string; role: string; companyId: string };
export type Row = Record<string, unknown>;
/** Every row of every table that has one. */
export type Snapshot = Record<string, Row[]>;
export type Changes = Record<string, { added: Row[]; removed: Row[]; changed: Array<{ before: Row; after: Row }> }>;
export type Answer = { status: number; body: { success?: boolean; data?: any; error?: unknown; code?: string } | null };

// ------------------------------------------------------------------ the gate

type Inventory = { writesExcluded: string[]; nestServed: Array<{ route: string }> };
const inventory = (): Inventory => JSON.parse(fs.readFileSync(path.join(API, "scripts/m2/route-inventory.json"), "utf8"));

/**
 * Why the group is not covered; empty when it is. `group` picks the group's routes out of the inventory's save routes
 * still on Express, so a route added there is a problem until it is tested or named. A route that has moved to NestJS
 * may stay tested.
 */
export function coverageProblems(group: RegExp, tested: string[], named: Record<string, string>, inv: Inventory = inventory()): string[] {
  const routes = inv.writesExcluded.filter((r) => group.test(r));
  const known = new Set([...inv.writesExcluded, ...inv.nestServed.map((r) => r.route)]);
  const problems: string[] = [];
  if (!routes.length) problems.push(`no save route of the inventory matches ${group}`);
  for (const r of routes) if (!tested.includes(r) && !(r in named)) problems.push(`${r} is neither tested nor named`);
  for (const r of tested) {
    if (r in named) problems.push(`${r} is both tested and named`);
    if (!known.has(r)) problems.push(`${r} is tested but is not in the inventory`);
  }
  for (const [r, why] of Object.entries(named)) {
    if (!known.has(r)) problems.push(`${r} is named but is not in the inventory`);
    if (why.trim().length < 20) problems.push(`${r} is named without a reason`);
  }
  return problems;
}

// ------------------------------------------------------------------ money

const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);

/** Every money rule the rows break: debits and credits, and each stored balance against the rows it sums. */
export function ledgerFaults(s: Snapshot): string[] {
  const t = (name: string) => s[name] ?? [];
  const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
  const faults: string[] = [];
  const entries = new Map(t("journal_entry").map((e) => [e.id, e]));
  for (const l of t("journal_line")) {
    if (entries.get(l.journal_entry_id)?.company_id !== l.company_id) faults.push(`journal line ${l.id} is not its entry's Company's`);
  }
  for (const e of entries.values()) {
    const lines = t("journal_line").filter((l) => l.journal_entry_id === e.id);
    const [debit, credit] = [sum(lines, (l) => cents(l.debit)), sum(lines, (l) => cents(l.credit))];
    if (lines.length < 2 || debit !== credit || debit !== cents(e.total_amount)) {
      faults.push(`journal entry ${e.source_type} ${e.source_id}: ${lines.length} lines, debit ${debit}, credit ${credit}, total ${cents(e.total_amount)} (cents)`);
    }
  }
  for (const a of t("account")) {
    const moves = t("account_transaction").filter((m) => m.account_id === a.id);
    const net = sum(moves, (m) => (m.type === "CREDIT" ? 1 : -1) * cents(m.amount));
    if (net !== cents(a.balance)) faults.push(`Cash & Bank Account ${a.name}: balance ${cents(a.balance)}, its transactions ${net} (cents)`);
    if (moves.length && !moves.some((m) => cents(m.balance_after) === net)) faults.push(`Cash & Bank Account ${a.name}: no transaction carries its balance ${net} (cents)`);
    const own = new Set(t("ledger_account").filter((l) => l.cash_and_bank_account_id === a.id).map((l) => l.id));
    const books = sum(t("journal_line").filter((l) => own.has(l.ledger_account_id)), (l) => cents(l.debit) - cents(l.credit));
    if (books !== net) faults.push(`Cash & Bank Account ${a.name}: ${net} in its transactions, ${books} in the books (cents)`);
  }
  for (const i of t("invoice")) {
    const paid = sum(t("financial_payment").filter((p) => p.invoice_id === i.id && !p.is_deleted && p.status !== "REFUNDED"), (p) => cents(p.amount));
    if (paid !== cents(i.paid_amount) || cents(i.total_amount) - paid !== cents(i.balance)) {
      faults.push(`Invoice ${i.invoice_number}: total ${cents(i.total_amount)}, payments ${paid}, stored paid ${cents(i.paid_amount)} and balance ${cents(i.balance)} (cents)`);
    }
  }
  const IN = ["RENT_INCOME", "OWNER_TOP_UP", "DAMAGE_DEDUCTION", "DEPOSIT"];
  for (const owner of new Set(t("owner_ledger_transaction").map((o) => o.owner_id))) {
    const rows = t("owner_ledger_transaction").filter((o) => o.owner_id === owner && !o.is_deleted);
    const net = sum(rows, (o) => (IN.includes(String(o.type)) ? 1 : -1) * cents(o.amount));
    if (rows.length && !rows.some((o) => cents(o.running_balance) === net)) faults.push(`Owner ${owner}: no ledger row carries the balance ${net} (cents)`);
  }
  return faults;
}

// ------------------------------------------------------------------ the app on its own schema

export type SaveRouteApp = {
  raw: Raw;
  /** Adds a row by SQL; columns not given that must have a value get one. */
  insert(table: string, row: Row): Promise<void>;
  /** One request through the gateway, signed in as `actor`. `path` is below /api/v1. */
  request(actor: Actor, method: string, path: string, body?: unknown): Promise<Answer>;
  rows(): Promise<Snapshot>;
  /** What the stand-ins were handed since the last restore. */
  sent: Array<{ provider: string; to: string; message: string }>;
  stored: Array<{ path: string; bytes: Buffer }>;
};

/** A multipart body: the form's fields and one file. */
export class Upload {
  constructor(
    readonly fields: Record<string, string>,
    readonly file?: { field: string; name: string; type: string; bytes: Buffer },
  ) {}
  encode(): { type: string; body: Buffer } {
    const b = "save-routes-boundary";
    const parts = Object.entries(this.fields).map(([k, v]) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    if (this.file) {
      const f = this.file;
      parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${f.field}"; filename="${f.name}"\r\nContent-Type: ${f.type}\r\n\r\n`), f.bytes, Buffer.from("\r\n"));
    }
    return { type: `multipart/form-data; boundary=${b}`, body: Buffer.concat([...parts, Buffer.from(`--${b}--\r\n`)]) };
  }
}

type Started = SaveRouteApp & { restore(): Promise<void>; expressWrites(): string[]; close(): Promise<void> };

async function start(name: string, seed: (app: SaveRouteApp) => Promise<void>): Promise<Started> {
  const schema = `save_${name}_${process.pid}`;
  const undo: Array<() => unknown> = [];
  const close = async () => {
    for (const step of undo.reverse()) await step();
  };
  try {
    const { raw, url } = await makeScratchSchema(schema);
    undo.push(() => dropScratchSchema(raw, schema));
    // makeScratchSchema leaves the foreign keys out; a save must hold with them.
    const dir = path.join(API, "prisma", "migrations-postgres");
    const keys = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().flatMap((f) => sqlStatements(fs.readFileSync(path.join(dir, f), "utf8"))).filter((s) => /FOREIGN KEY/i.test(s));
    await raw.$executeRawUnsafe(`DO $fk$ BEGIN ${keys.join("\n")} END $fk$`);

    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    undo.push(() => vi.useRealTimers());
    const connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      const to = (typeof first === "object" && first ? first : {}) as { host?: string; path?: string };
      const host = to.host ?? (typeof args[1] === "string" ? args[1] : undefined);
      if (!to.path && !["127.0.0.1", "localhost", "::1"].includes(host ?? "")) {
        process.nextTick(() => this.destroy(new Error(`no connection leaves this test: ${host ?? "unknown"}`)));
        return this;
      }
      return (connect as (...a: unknown[]) => net.Socket).apply(this, args);
    } as typeof connect;
    undo.push(() => (net.Socket.prototype.connect = connect));

    const stored: SaveRouteApp["stored"] = [];
    const store = await listen((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        stored.push({ path: String(req.url).split("?")[0], bytes: Buffer.concat(chunks) });
        res.setHeader("ETag", '"stand-in"');
        res.end();
      });
    });
    undo.push(() => shut(store.server));
    const fake = createRequire(__filename)(path.join(API, "scripts/p2/fake-providers/fake-providers.cjs")) as { sent: SaveRouteApp["sent"]; reset(): void; installFetch(): () => void };
    for (const k of ["HORMUUD_API_BASE", "RESEND_BASE_URL", "SMS_CREDENTIALS_KEY"]) vi.stubEnv(k, ""); // installFetch sets them; unstub restores
    undo.push(() => vi.unstubAllEnvs());
    undo.push(fake.installFetch());
    vi.stubEnv("DO_SPACES_ENDPOINT", store.base);
    vi.stubEnv("DO_SPACES_ACCESS_KEY_ID", "stand-in");
    vi.stubEnv("DO_SPACES_SECRET_ACCESS_KEY", "stand-in");
    vi.stubEnv("DO_SPACES_BUCKET", "stand-in");
    vi.stubEnv("FRONTEND_URL", "https://app.example.test");
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", url);
    vi.stubEnv("JWT_SECRET_KEY", JWT_SECRET);

    // The whole app boots: no browser, and no shell command.
    vi.doMock("whatsapp-web.js", () => {
      class Client {
        on() { return this; }
        async initialize() { throw new Error("no browser in this test"); }
        async destroy() {}
        async logout() {}
      }
      class LocalAuth {}
      class MessageMedia {}
      return { Client, LocalAuth, MessageMedia, default: { Client, LocalAuth, MessageMedia } };
    });
    vi.doMock("child_process", async (importActual) => {
      const actual = await importActual<typeof import("child_process")>();
      const execSync = () => Buffer.alloc(0);
      return { ...actual, execSync, default: { ...actual, execSync } };
    });
    vi.resetModules();
    const prisma = (await import("@/lib/prisma")).default;
    undo.push(() => prisma.$disconnect());
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    const express = (await import("@/legacy-express-app")).createLegacyExpressApp().app;
    const gateway: INestApplication = await (await import("@/gateway/create-gateway")).createGateway(express as never, { logger: false });
    undo.push(() => gateway.close());
    const served = await listen(gateway.getHttpAdapter().getInstance());
    undo.push(() => shut(served.server));

    const columns = await raw.$queryRawUnsafe<Array<{ t: string; c: string }>>(
      `SELECT c.table_name AS t, string_agg(quote_ident(c.column_name), ',') AS c FROM information_schema.columns c JOIN information_schema.tables b USING (table_schema, table_name)
       WHERE c.table_schema = $1 AND b.table_type = 'BASE TABLE' AND c.is_generated = 'NEVER' GROUP BY 1`, schema);
    const readAll = columns.map(({ t }) => `SELECT '${t}' AS t, to_jsonb(x) AS r FROM "${t}" x`).join(" UNION ALL ");
    const rows = async () => {
      const out: Snapshot = {};
      for (const { t, r } of await raw.$queryRawUnsafe<Array<{ t: string; r: Row }>>(readAll)) (out[t] ??= []).push(r);
      return out;
    };
    let requests = 0;
    const app: SaveRouteApp = {
      raw,
      rows,
      sent: fake.sent,
      stored,
      insert: (table, row) => insertRow(raw, schema, table, row),
      async request(actor, method, to, body) {
        const token = jwt.sign({ id: actor.id, email: actor.email, role: actor.role, companyId: actor.companyId }, JWT_SECRET, { expiresIn: "1h" });
        const sent = body instanceof Upload ? body.encode() : { type: "application/json", body: JSON.stringify(body ?? {}) };
        requests++;
        // A client address of its own: the app allows 100 requests from one address in fifteen minutes.
        const from = `10.0.${requests >> 8}.${requests & 255}`;
        const answer = await send(served.base, { method, path: `/api/v1${to}`, headers: { authorization: `Bearer ${token}`, "content-type": sent.type, "x-forwarded-for": from, "content-length": Buffer.byteLength(sent.body) }, body: sent.body });
        return { status: answer.status, body: JSON.parse(answer.body.toString("utf8") || "null") };
      },
    };
    await seed(app);
    const seeded = await rows();
    const refill = columns
      .filter(({ t }) => seeded[t])
      .map(({ t, c }) => `INSERT INTO "${t}" (${c}) SELECT ${c} FROM jsonb_populate_recordset(NULL::"${t}", $seed$${JSON.stringify(seeded[t])}$seed$::jsonb);`)
      .join("\n");
    return {
      ...app,
      close,
      expressWrites: () => listRoutes((express as unknown as { _router: never })._router).filter((r) => r.method.toUpperCase() !== "GET").map((r) => `${r.method.toUpperCase()} ${r.path}`),
      async restore() {
        stored.length = 0;
        fake.reset();
        const now = await rows();
        if (!Object.keys(changesOf(seeded, now)).length) return;
        const clear = Object.keys(now).map((t) => `DELETE FROM "${t}";`).join(" ");
        // Foreign keys are off for this statement only: it puts back rows that already satisfied them, in any order.
        await raw.$executeRawUnsafe(`DO $do$ BEGIN SET LOCAL session_replication_role = 'replica'; ${clear} ${refill} END $do$`);
      },
    };
  } catch (err) {
    await close();
    throw err;
  }
}
const shut = (server: http.Server) => new Promise<void>((r) => server.close(() => r()));

/** The tables that differ and their rows, matched by id. */
export function changesOf(before: Snapshot, after: Snapshot): Changes {
  const out: Changes = {};
  const keyed = (rows: Row[] = []) => new Map(rows.map((r) => [String(r.id ?? JSON.stringify(r)), r]));
  for (const t of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [b, a] = [keyed(before[t]), keyed(after[t])];
    const c = {
      added: [...a].filter(([k]) => !b.has(k)).map(([, r]) => r),
      removed: [...b].filter(([k]) => !a.has(k)).map(([, r]) => r),
      changed: [...a].filter(([k, r]) => b.has(k) && JSON.stringify(b.get(k)) !== JSON.stringify(r)).map(([k, r]) => ({ before: b.get(k)!, after: r })),
    };
    if (c.added.length || c.removed.length || c.changed.length) out[t] = c;
  }
  return out;
}
/** Each journal entry added: its source, then "account debit" or "account -credit" for every line, in order of account. */
export async function booked(app: SaveRouteApp, changes: Changes): Promise<Record<string, string[]>> {
  const names = new Map((await app.raw.$queryRawUnsafe<Array<{ id: string; k: string }>>(`SELECT id, coalesce(system_key, code, name) AS k FROM ledger_account`)).map((l) => [l.id, l.k]));
  return Object.fromEntries((changes.journal_entry?.added ?? []).map((e) => [
    String(e.source_type),
    changes.journal_line.added.filter((l) => l.journal_entry_id === e.id).map((l) => `${names.get(String(l.ledger_account_id))} ${Number(l.debit ?? 0) - Number(l.credit ?? 0)}`).sort(),
  ]));
}
/** "+2" two rows added, "~1" one changed, "-1" one gone, in that order. */
const counted = (changes: Changes) =>
  Object.fromEntries(Object.entries(changes).map(([t, c]) => [t, [c.added.length && `+${c.added.length}`, c.changed.length && `~${c.changed.length}`, c.removed.length && `-${c.removed.length}`].filter(Boolean).join(" ")]));

// ------------------------------------------------------------------ the routes of a group

export type SaveRouteCase = {
  /** "PUT /leases/:leaseId", below the mount. */
  route: string;
  /** Default: both. */
  mounts?: Mount[];
  params?: Record<string, string>;
  body?: unknown;
  /** The status of the valid request. */
  status: number;
  /** Every table the valid request changes, as "+added ~changed -gone" (audit_log's one row is expected always). */
  writes: Record<string, string>;
  /** Columns of the one audit_log row. */
  audit: Row;
  /** It moves money: the journal must have gained an entry. */
  money?: boolean;
  saved(r: { changes: Changes; answer: Answer; actor: Actor; app: SaveRouteApp }): void | Promise<void>;
  /** `error` is looked for in the answer's body. */
  refuses: Array<{ why: string; params?: Record<string, string>; body?: unknown; status: number; error: string; mounts?: Mount[] }>;
  /** A stranger's status where it is not the mount's usual one. */
  strangers?: Record<string, number>;
};

export type SaveRouteGroup = {
  /** Short, for the schema's name. */
  name: string;
  /** Picks the group's routes out of the inventory ("POST /api/v1/admin/leases/..."). */
  group: RegExp;
  /** Who sends the valid request on each mount, and who must be refused it. */
  mounts: Partial<Record<Mount, { actor: Actor; strangers: Array<{ who: string; actor: Actor; status: number }> }>>;
  seed(app: SaveRouteApp): Promise<void>;
  cases: SaveRouteCase[];
  /** Full route -> why it is not tested. */
  named: Record<string, string>;
};

export function proveSaveRoutes(g: SaveRouteGroup): void {
  const runs = g.cases.flatMap((c) => (c.mounts ?? (Object.keys(g.mounts) as Mount[])).map((mount) => ({ c, mount, ...g.mounts[mount]! })));
  const [methodOf, pathOf] = [(c: SaveRouteCase) => c.route.split(" ")[0], (c: SaveRouteCase) => c.route.split(" ")[1]];
  const full = (c: SaveRouteCase, mount: Mount) => `${methodOf(c)} /api/v1/${mount}${pathOf(c)}`;

  it(`the gate: every save route of the group is tested or named: ${g.name}`, () => {
    expect(coverageProblems(g.group, runs.map((r) => full(r.c, r.mount)), g.named)).toEqual([]);
  });

  describe.skipIf(!PG_URL)(`save routes on a real PostgreSQL: ${g.name}`, { timeout: 60_000 }, () => {
    let app: Started;
    beforeAll(async () => {
      app = await start(g.name, g.seed);
    }, 180_000);
    afterAll(() => app?.close());

    it("the inventory holds exactly the save routes of the group that Express serves", () => {
      const ofGroup = (routes: string[]) => [...new Set(routes.filter((r) => g.group.test(r)))].sort();
      expect(ofGroup(inventory().writesExcluded)).toEqual(ofGroup(app.expressWrites()));
    });

    it("the rows the routes start from break no money rule", async () => expect(ledgerFaults(await app.rows())).toEqual([]));

    for (const { c, mount, actor, strangers } of runs) {
      const ask = (who: Actor, params = c.params, body = c.body) =>
        app.request(who, methodOf(c), `/${mount}${pathOf(c).replace(/:(\w+)/g, (_m, p: string) => ({ ...c.params, ...params })[p]!)}`, body);

      it(`${full(c, mount)}: refuses, and every table stays as it was`, async () => {
        await app.restore();
        const before = await app.rows();
        const check = async (why: string, status: number, error: string, answer: Answer) => {
          const text = JSON.stringify(answer.body);
          expect(answer.status, `${why}: ${text}`).toBe(status);
          expect(text, why).toContain(error);
          expect(counted(changesOf(before, await app.rows())), why).toEqual({});
          expect([...app.sent, ...app.stored], why).toEqual([]);
        };
        for (const s of strangers) await check(s.who, c.strangers?.[s.who] ?? s.status, '"success":false', await ask(s.actor));
        for (const r of c.refuses.filter((x) => !x.mounts || x.mounts.includes(mount))) {
          expect(r.status, `${r.why}: a refusal is a 4xx`).toSatisfy((n: number) => n >= 400 && n < 500);
          await check(r.why, r.status, r.error, await ask(actor, r.params, "body" in r ? r.body : c.body));
        }
      });

      it(`${full(c, mount)}: ${c.status}, and the rows it saved`, async () => {
        await app.restore();
        const before = await app.rows();
        const answer = await ask(actor);
        expect(answer.status, JSON.stringify(answer.body)).toBe(c.status);
        const after = await app.rows();
        const changes = changesOf(before, after);
        expect(counted(changes)).toEqual({ ...c.writes, audit_log: "+1" });
        expect(changes.audit_log.added[0]).toMatchObject({ company_id: actor.companyId, ...c.audit });
        await c.saved({ changes, answer, actor, app });
        if (c.money) expect(changes.journal_entry?.added.length ?? 0).toBeGreaterThan(0);
        expect(ledgerFaults(after)).toEqual([]);
      });
    }
  });
}
