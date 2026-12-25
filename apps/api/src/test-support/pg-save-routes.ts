/**
 * Test-only: PROVE SAVE ROUTES BY REAL REQUESTS ON A REAL POSTGRESQL.
 *
 * A test file gives its routes as data (`proveSaveRoutes`, below). Each route is then, on every mount it is served on:
 *
 *   REFUSED  once per entry of `refuses` (a wrong body, an id of another Company ...) and once per stranger of the
 *            mount (another Company's user; on the manager mount also a manager of another Building) sending the very
 *            request that is valid: the 4xx expected, never a 5xx, the rule's own words, and EVERY TABLE of the
 *            database as it was;
 *   SAVED    once with valid data: the status, then what changed in the WHOLE database, read back with SQL. `writes`
 *            names each table that changes and how many rows, so a row beside the one saved cannot change unseen; the
 *            audit entries; the route's own checks on the rows; and the money rules of `ledgerFaults`;
 *   ALSO     what takes more than one request (paid and cancelled, the same request twice): `also`.
 *
 * What a request meets is what it meets in production: the NestJS gateway as src/index.ts builds it, the
 * mount's own chain (sign-in, role, manager scope, module gate), the process's real client (src/lib/prisma.ts with
 * SUKAAN_DB=postgres) and every table, index, CHECK and FOREIGN KEY of migrations-postgres.
 *
 * Nothing leaves the machine: the object store and WaafiPay are servers on 127.0.0.1, SMS is scripts/p2/fake-providers,
 * WhatsApp does not start, and any other connection is refused. The clock is fixed (NOW); only Date is faked, so timers
 * run. A column PostgreSQL or Prisma fills by default has the real time: a check may order rows by it, never compare it
 * with NOW.
 *
 * `coverageProblems` is the gate: every route of the group, read from scripts/m2/route-inventory.json, must be tested
 * or named with a reason.
 */
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { isDeepStrictEqual } from "node:util";
import type { INestApplication } from "@nestjs/common";
import jwt from "jsonwebtoken";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listRoutes } from "./express-routes";
import { listen, send } from "./gateway-arms";
import { dropScratchSchema, insertRow, makeScratchSchema, PG_URL, sqlStatements, type Raw } from "./pg-race";
import { askProblems, loadRecording, readCoverageProblems, readKey, realNow, recordable, RECORDING_READS, saveRecording, withListsInTextOrder, type ReadRouteCase, type ReadRoutes, type Recorded } from "./pg-read-routes";

const API = path.resolve(__dirname, "..", "..");
/** How long a snapshot waits for the app to end what it began, and a case for the rows it names. */
const QUIET_LIMIT_MS = 10_000;
export const JWT_SECRET = "save-routes-test-secret-32-characters-min";
export const NOW = new Date("2026-12-10T09:00:00.000Z");
export const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

export type Mount = "admin" | "manager" | "tenant" | "property-owner" | "global" | "webhooks" | "utility" | "auth" | "settings";
export type Actor = { id: string; email: string; name: string; role: string; companyId: string | null };
export type Row = Record<string, unknown>;
/** Every row of every table that has one. */
export type Snapshot = Record<string, Row[]>;
export type Changes = Record<string, { added: Row[]; removed: Row[]; changed: Array<{ before: Row; after: Row }> }>;
/** `text` is the answer as sent; `body` is null when it is not JSON (a webhook answers "OK"). */
export type Answer = { status: number; text: string; body: { success?: boolean; data?: any; error?: unknown; message?: string; code?: string; warning?: any } | null };
/** What an answer says went wrong: its `error` (as JSON when it names fields), or the whole text when it is not JSON. */
export const said = (a: Answer): string => (a.body === null ? a.text : typeof a.body.error === "string" ? a.body.error : JSON.stringify(a.body.error ?? a.body));

// ------------------------------------------------------------------ the gate

type Inventory = { nestServed: Array<{ route: string }> };
const inventory = (): Inventory => JSON.parse(fs.readFileSync(path.join(API, "scripts/m2/route-inventory.json"), "utf8"));

const isSaveRoute = (route: string) => !route.startsWith("GET ");

/**
 * Why the group is not covered; empty when it is. `group` picks the group's routes out of the save routes NestJS serves
 * (every route of the inventory's `nestServed` but a GET), so a route added there is a problem until it is tested or named.
 * A pattern that matches none is a problem too.
 */
export function coverageProblems(group: RegExp, tested: string[], named: Record<string, string>, inv: Inventory = inventory()): string[] {
  const served = inv.nestServed.map((r) => r.route);
  const routes = served.filter((r) => isSaveRoute(r) && group.test(r));
  const known = new Set(served);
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
  for (const [bills, payments, key] of BILLS) {
    for (const b of t(bills)) {
      const paid = sum(t(payments).filter((p) => p[key] === b.id && !p.is_cancelled), (p) => cents(p.amount));
      if (paid !== cents(b.paid_amount) || (b.status !== "CANCELLED" && cents(b.total_amount) - paid !== cents(b.balance))) {
        faults.push(`${bills} ${b.id}: total ${cents(b.total_amount)}, payments ${paid}, stored paid ${cents(b.paid_amount)} and balance ${cents(b.balance)} (cents)`);
      }
    }
  }
  // A rent period is paid what the live payments of its month's Invoice put on rent (the seeds bill one month at a time).
  const month = (d: unknown) => String(d).slice(0, 7);
  for (const r of t("rent_schedule").filter((x) => !x.is_deleted)) {
    const bills = t("invoice").filter((i) => i.lease_id === r.lease_id && !i.is_deleted && !i.is_utility_only && i.status !== "CANCELLED" && month(i.period_start_date) === month(r.period_start_date));
    const rent = sum(t("financial_payment").filter((p) => bills.some((i) => i.id === p.invoice_id) && !p.is_deleted && p.status !== "REFUNDED"), (p) => cents(p.allocated_rent));
    if (Math.min(rent, cents(r.expected_amount)) !== cents(r.paid_amount)) faults.push(`rent period ${r.id}: stored paid ${cents(r.paid_amount)}, payments put ${rent} on its rent (cents)`);
  }
  // Holding deposits: what the open reservations hold is what account 2070 holds.
  const onAccount = (is: (l: Row) => boolean, company: unknown, of: (l: Row) => boolean = () => true) => {
    const ids = new Set(t("ledger_account").filter((l) => l.company_id === company && is(l)).map((l) => l.id));
    return sum(t("journal_line").filter((l) => ids.has(l.ledger_account_id) && of(l)), (l) => cents(l.credit) - cents(l.debit));
  };
  for (const company of new Set([...t("pm_reservations"), ...t("ledger_account")].map((r) => r.company_id))) {
    const held = sum(t("pm_reservations").filter((r) => r.company_id === company && r.state === "HELD"), (r) => Number(r.deposit_minor));
    const booked = onAccount((l) => l.code === "2070", company);
    if (held !== booked) faults.push(`Company ${company}: reservations hold ${held}, account 2070 holds ${booked} (cents)`);
  }
  // An Owner's ledger: every row's running balance follows from the rows before it, and the last is what the books owe.
  const IN = ["RENT_INCOME", "OWNER_TOP_UP", "DAMAGE_DEDUCTION", "DEPOSIT"];
  const owners = new Map([...t("owner_ledger_transaction"), ...t("journal_line").filter((l) => l.owner_id)].map((o) => [`${o.company_id} ${o.owner_id}`, o]));
  for (const { company_id: company, owner_id: owner } of owners.values()) {
    const rows = t("owner_ledger_transaction").filter((o) => o.owner_id === owner && o.company_id === company && !o.is_deleted).sort((a, b) => (`${a.created_at} ${a.id}` < `${b.created_at} ${b.id}` ? -1 : 1));
    let balance = 0;
    for (const o of rows) {
      balance += (IN.includes(String(o.type)) ? 1 : -1) * cents(o.amount);
      if (cents(o.running_balance) !== balance) faults.push(`Owner ${owner}: the row ${o.type} ${o.amount} carries the balance ${cents(o.running_balance)}, the rows so far come to ${balance} (cents)`);
    }
    const owed = onAccount((l) => l.system_key === "OWNER_FUNDS_PAYABLE", company, (l) => l.owner_id === owner);
    if (owed !== balance) faults.push(`Owner ${owner}: the Owner Ledger comes to ${balance}, the books owe ${owed} (cents)`);
  }
  return faults;
}
const BILLS = [
  ["owner_invoice", "owner_invoice_payment", "owner_invoice_id"],
  ["supplier_bill", "supplier_payment", "supplier_bill_id"],
  ["bulk_utility_bill", "bulk_utility_bill_payment", "bulk_utility_bill_id"],
] as const;

/**
 * Every figure of money the rows hold, by name: what is paid, owed and held. Two snapshots with the same figures are the
 * same to every reader of money, whatever rows were added in between (a payment and its reversal).
 */
export function figures(s: Snapshot): Record<string, unknown> {
  const t = (name: string) => s[name] ?? [];
  const out: Record<string, unknown> = {};
  for (const bills of ["invoice", ...BILLS.map(([b]) => b)]) for (const b of t(bills)) out[`${bills} ${b.id}`] = `paid ${cents(b.paid_amount)}, balance ${cents(b.balance)}, ${b.status}`;
  for (const r of t("rent_schedule")) out[`rent period ${r.id}`] = `paid ${cents(r.paid_amount)}, ${r.status}`;
  for (const a of t("account")) out[`Cash & Bank ${a.id}`] = cents(a.balance);
  for (const l of t("ledger_account")) {
    const net = t("journal_line").filter((j) => j.ledger_account_id === l.id).reduce((n, j) => n + cents(j.debit) - cents(j.credit), 0);
    if (net) out[`ledger ${l.system_key ?? l.code ?? l.name} ${l.company_id}`] = net;
  }
  const last = [...t("owner_ledger_transaction")].filter((o) => !o.is_deleted).sort((a, b) => (`${a.created_at} ${a.id}` < `${b.created_at} ${b.id}` ? -1 : 1));
  for (const o of last) out[`Owner ${o.owner_id}`] = cents(o.running_balance);
  for (const k of Object.keys(out)) if (k.startsWith("Owner ") && !out[k]) delete out[k];
  for (const sale of t("pos_sale").filter((x) => !x.is_deleted)) out[`shop ${sale.tenant_id}`] = Number(out[`shop ${sale.tenant_id}`] ?? 0) + cents(sale.amount_owed);
  for (const p of t("pos_tenant_payment").filter((x) => !x.is_deleted)) out[`shop ${p.tenant_id}`] = Number(out[`shop ${p.tenant_id}`] ?? 0) - cents(p.amount);
  return out;
}

// ------------------------------------------------------------------ the app on its own schema

export type SaveRouteApp = {
  raw: Raw;
  /** Adds a row by SQL; columns not given that must have a value get one. */
  insert(table: string, row: Row): Promise<void>;
  /** One request through the gateway, signed in as `actor` (null: nobody). `path` is below /api/v1. */
  request(actor: Actor | null, method: string, path: string, body?: unknown, headers?: Headers): Promise<Answer>;
  /**
   * Requests that overlap, on every run: no transaction can write `table` until each of them has read what it needed and
   * waits to write it. `waited` is how many did wait: a test that says "at once" must find it equal to its requests.
   */
  atOnce(table: string, requests: Array<() => Promise<Answer>>): Promise<{ waited: number; answers: Answer[] }>;
  rows(): Promise<Snapshot>;
  waafi: Waafi;
  /** What the stand-ins were handed since the last restore. */
  sent: Array<{ provider: string; to: string; message: string }>;
  stored: Array<{ path: string; bytes: Buffer }>;
};

/** Headers of a request, given its body as sent (a webhook signs it). */
export type Headers = (raw: string) => Record<string, string>;

/** The WaafiPay stand-in: put `url` in a settings row's api_url. Set what it answers, read what it was asked. */
export type Waafi = {
  url: string;
  /** "cut": the request arrives and the line goes dead. "waiting": taken, the payer has not answered yet. */
  answers: "approved" | "declined" | "waiting" | "cut";
  /** Set it, and nothing is answered until it resolves. */
  holds?: Promise<void>;
  asked: Array<{ service: string; params: Record<string, any> }>;
};
function waafiAnswer(how: Waafi["answers"], service: string, params: Record<string, any>) {
  const referenceId = params.transactionInfo?.referenceId;
  if (how === "declined") {
    return service === "API_GETSERVICES"
      ? { responseCode: "5301", errorCode: "E10101", responseMsg: "RCS_INVALID_CREDENTIALS" }
      : { responseCode: "5310", errorCode: "E10205", responseMsg: "RCS_USER_REJECTED", params: { state: "DECLINED", referenceId } };
  }
  if (how === "waiting") return { responseCode: "2001", errorCode: "0", responseMsg: "RCS_SUCCESS", params: { state: "PENDING", referenceId } };
  return { responseCode: "2001", errorCode: "0", responseMsg: "RCS_SUCCESS", params: { state: "APPROVED", referenceId, transactionId: "waafi-tx-1", requestId: "waafi-rq-1" } };
}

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

type Started = SaveRouteApp & { restore(): Promise<void>; lastStepWrites(): string[]; gatewayWrites(): string[]; close(): Promise<void> };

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
    const waafi: Waafi = { url: "", answers: "approved", asked: [] };
    const provider = await listen((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const { serviceName, serviceParams } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        waafi.asked.push({ service: serviceName, params: serviceParams });
        if (waafi.answers === "cut") return void req.socket.destroy();
        if (waafi.holds) return void waafi.holds.then(() => res.end(JSON.stringify(waafiAnswer(waafi.answers, serviceName, serviceParams))));
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(waafiAnswer(waafi.answers, serviceName, serviceParams)));
      });
    });
    waafi.url = `${provider.base}/asm`;
    undo.push(() => shut(provider.server));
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
    /*
     * What the app is still doing. It answers before some of its writes are done (the log of a sent message), so a
     * snapshot waits for every call of its client to end, and for that log, which is named here because it may do other
     * work before it calls the client.
     */
    const running = new Map<Promise<unknown>, string>();
    const track = <T>(what: string, work: Promise<T>): Promise<T> => {
      running.set(work, what);
      const done = () => void running.delete(work);
      work.then(done, done);
      return work;
    };
    vi.doMock("@/services/messaging/outbound-message-record", async (importActual) => {
      const actual = await importActual<typeof import("@/services/messaging/outbound-message-record")>();
      return { ...actual, recordOutboundMessage: (input: Parameters<typeof actual.recordOutboundMessage>[0]) => track("recordOutboundMessage", actual.recordOutboundMessage(input)) };
    });
    undo.push(() => vi.doUnmock("@/services/messaging/outbound-message-record"));
    const quiet = async () => {
      const until = performance.now() + QUIET_LIMIT_MS;
      for (let still = 0; still < 3; still = running.size ? 0 : still + 1) {
        if (performance.now() > until) throw new Error(`the app was not quiet within ${QUIET_LIMIT_MS} ms; still running: ${[...running.values()].join(", ")}`);
        await new Promise((r) => setTimeout(r, 2));
      }
    };
    vi.resetModules();
    const prisma = (await import("@/lib/prisma")).default;
    type Call = { model?: string; action: string };
    (prisma as unknown as { _middlewares: { use(m: (call: Call, next: (call: Call) => Promise<unknown>) => Promise<unknown>): void } })._middlewares.use((call, next) => track(`${call.model ?? ""}.${call.action}`, next(call)));
    undo.push(() => prisma.$disconnect());
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    const input = (await import("@/routes/gateway-input")).createGatewayInput();
    const gateway: INestApplication = await (await import("@/gateway/create-gateway")).createGateway(input, { logger: false });
    undo.push(() => gateway.close());
    const served = await listen(gateway.getHttpAdapter().getInstance());
    undo.push(() => shut(served.server));

    const columns = await raw.$queryRawUnsafe<Array<{ t: string; c: string }>>(
      `SELECT c.table_name AS t, string_agg(quote_ident(c.column_name), ',') AS c FROM information_schema.columns c JOIN information_schema.tables b USING (table_schema, table_name)
       WHERE c.table_schema = $1 AND b.table_type = 'BASE TABLE' AND c.is_generated = 'NEVER' GROUP BY 1`, schema);
    const readAll = columns.map(({ t }) => `SELECT '${t}' AS t, to_jsonb(x) AS r FROM "${t}" x`).join(" UNION ALL ");
    const rows = async () => {
      await quiet();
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
      waafi,
      insert: (table, row) => insertRow(raw, schema, table, row),
      async request(actor, method, to, body, headers) {
        const signedIn = actor && { authorization: `Bearer ${jwt.sign({ id: actor.id, email: actor.email, role: actor.role, companyId: actor.companyId }, JWT_SECRET, { expiresIn: "1h" })}` };
        const sent = body instanceof Upload ? body.encode() : { type: "application/json", body: JSON.stringify(body ?? {}) };
        requests++;
        // A client address of its own: the app allows 100 requests from one address in fifteen minutes.
        const from = `10.0.${requests >> 8}.${requests & 255}`;
        const answer = await send(served.base, { method, path: `/api/v1${to}`, headers: { ...signedIn, "content-type": sent.type, "x-forwarded-for": from, "content-length": Buffer.byteLength(sent.body), ...headers?.(String(sent.body)) }, body: sent.body });
        const text = answer.body.toString("utf8");
        return { status: answer.status, text, body: /^\s*[[{]/.test(text) ? JSON.parse(text) : null };
      },
      async atOnce(table, requests) {
        const waiting = `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%"${schema}".%'`;
        let [waited, answers] = [0, [] as Array<Promise<Answer>>];
        await (raw as unknown as { $transaction(work: (tx: Raw) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`LOCK TABLE "${table}" IN EXCLUSIVE MODE`); // reads pass, writes and row locks wait
          answers = requests.map((r) => r());
          for (let i = 0; i < 400 && waited < requests.length; i++) {
            await new Promise((r) => setTimeout(r, 10));
            [{ n: waited }] = await raw.$queryRawUnsafe<Array<{ n: number }>>(waiting);
          }
        }, { timeout: 30_000 });
        return { waited, answers: await Promise.all(answers) };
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
      gatewayWrites: () => {
        const { stack } = (gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router;
        return [...new Set(stack.flatMap(({ route }) => (route ? Object.keys(route.methods).map((m) => `${m.toUpperCase()} ${route.path}`) : [])))].filter(isSaveRoute);
      },
      lastStepWrites: () => listRoutes((input.lastStep as unknown as { _router: never })._router).filter((r) => r.method.toUpperCase() !== "GET").map((r) => `${r.method.toUpperCase()} ${r.path}`),
      async restore() {
        stored.length = 0;
        fake.reset();
        waafi.answers = "approved";
        waafi.holds = undefined;
        waafi.asked.length = 0;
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
/**
 * Each journal entry added: its source, then "account debit" or "account -credit" for every line, in order of account.
 * A second entry of one source (a reversal) is under "SOURCE 2"; entries of one source are in order of their lines, not
 * of time, which two of one request can share.
 */
export async function booked(app: SaveRouteApp, changes: Changes): Promise<Record<string, string[]>> {
  const names = new Map((await app.raw.$queryRawUnsafe<Array<{ id: string; k: string }>>(`SELECT id, coalesce(system_key, code, name) AS k FROM ledger_account`)).map((l) => [l.id, l.k]));
  const seen: Record<string, number> = {};
  const entries = (changes.journal_entry?.added ?? []).map((e) => ({
    source: String(e.source_type),
    lines: changes.journal_line.added.filter((l) => l.journal_entry_id === e.id).map((l) => `${names.get(String(l.ledger_account_id))} ${Number(l.debit ?? 0) - Number(l.credit ?? 0)}`).sort(),
  }));
  entries.sort((a, b) => (a.lines.join() < b.lines.join() ? -1 : 1));
  return Object.fromEntries(entries.map(({ source, lines }) => [(seen[source] = (seen[source] ?? 0) + 1) > 1 ? `${source} ${seen[source]}` : source, lines]));
}
/** "+2" two rows added, "~1" one changed, "-1" one gone, in that order. */
const counted = (changes: Changes) =>
  Object.fromEntries(Object.entries(changes).map(([t, c]) => [t, [c.added.length && `+${c.added.length}`, c.changed.length && `~${c.changed.length}`, c.removed.length && `-${c.removed.length}`].filter(Boolean).join(" ")]));

// ------------------------------------------------------------------ the routes of a group

/** What one request is made of; what a refusal leaves out is the valid request's. `waafi` is how WaafiPay answers it. */
type Ask = { params?: Record<string, string>; query?: string; body?: unknown; headers?: Headers; waafi?: Waafi["answers"] };

export type SaveRouteCase = Ask & {
  /** "PUT /leases/:leaseId", below the mount. */
  route: string;
  /** Default: admin and manager, which share their handlers. */
  mounts?: Mount[];
  /** Who sends the valid request, where it is not the mount's usual sender. */
  actor?: Actor;
  /** The status of the valid request. */
  status: number;
  /** Every table the valid request changes but audit_log, as "+added ~changed -gone". */
  writes: Record<string, string>;
  /** Columns of each audit_log row it adds, in order; `[]` when it adds none. The Company is the sender's unless given. */
  audit: Row | Row[];
  /** It moves money: the journal must have gained an entry. */
  money?: boolean;
  /** A money rule not asked of this case. */
  notCovered?: RegExp;
  saved(r: { changes: Changes; answer: Answer; actor: Actor | null; app: SaveRouteApp }): void | Promise<void>;
  /** `error` is what the answer says went wrong, in full (`said`). `asks`: a provider was asked before the refusal. */
  refuses: Array<Ask & { why: string; status: number; error: string | RegExp; mounts?: Mount[]; asks?: boolean }>;
  /** A stranger's answer where it is not the mount's usual one: its status and what it says. null: not asked of this route. */
  strangers?: Record<string, [status: number, error: string | RegExp] | null>;
};

export type SaveRouteGroup = {
  /** Short, for the schema's name. */
  name: string;
  /** Picks the group's routes out of the inventory ("POST /api/v1/admin/leases/..."). */
  group: RegExp;
  /** Who sends the valid request on each mount (null: nobody is signed in), and who must be refused it. */
  mounts: Partial<Record<Mount, { actor: Actor | null; strangers: Array<{ who: string; actor: Actor | null; status: number; error: string }> }>>;
  seed(app: SaveRouteApp): Promise<void>;
  cases: SaveRouteCase[];
  /** What takes more than one request. Each starts from the seeded rows. In proveSaveRoutes it must leave no money rule broken; proveReadRoutes does not check that. */
  also?: Array<{ title: string; run(app: SaveRouteApp): Promise<void> }>;
  /** Full route -> why it is not tested. */
  named: Record<string, string>;
  /** Optional. The group's read routes, each answer compared with the one recorded from Express (pg-read-routes.ts). */
  reads?: ReadRoutes;
  /**
   * Optional. Reads every answer the app gives in this group - a case's, a refusal's, a stranger's, an `also` entry's and
   * each answer of a race - and fails the test that asked for it (a group's check that no answer carries a secret).
   */
  scan?: (answer: Answer) => void;
  /** Optional. Runs after every `restore()`: puts back what the app keeps in its own process (not in a table). */
  reset?: () => void | Promise<void>;
};

export function proveSaveRoutes(g: SaveRouteGroup): void {
  const runs = g.cases.flatMap((c) => (c.mounts ?? (["admin", "manager"] as const)).map((mount) => ({ c, mount, ...g.mounts[mount]!, ...(c.actor && { actor: c.actor }) })));
  const [methodOf, pathOf] = [(c: SaveRouteCase) => c.route.split(" ")[0], (c: SaveRouteCase) => c.route.split(" ")[1]];
  const full = (c: SaveRouteCase, mount: Mount) => `${methodOf(c)} /api/v1/${mount}${pathOf(c)}`;

  describe.skipIf(!PG_URL)(`save routes on a real PostgreSQL: ${g.name}`, { timeout: 60_000 }, () => {
    // In here, so that without a database the whole file is skipped: scripts/suite-shards.js fails a file that ran nothing.
    it("the gate: every save route of the group is tested or named", () => {
      expect(coverageProblems(g.group, runs.map((r) => full(r.c, r.mount)), g.named)).toEqual([]);
    });

    let app: Started;
    beforeAll(async () => {
      app = await start(g.name, g.seed);
      const [request, restore, scan, reset] = [app.request, app.restore, g.scan, g.reset];
      if (scan) app.request = async (...asked) => {
        const answer = await request(...asked);
        scan(answer);
        return answer;
      };
      if (reset) app.restore = async () => {
        await restore();
        await reset();
      };
      await reset?.();
    }, 180_000);
    afterAll(() => app?.close());

    it("the gateway serves exactly the save routes of the group that the inventory lists, and its last step serves none", () => {
      const ofGroup = (routes: string[]) => routes.filter((r) => isSaveRoute(r) && g.group.test(r)).sort();
      const listed = ofGroup(inventory().nestServed.map((r) => r.route));
      expect(listed).not.toEqual([]);
      expect(ofGroup(app.gatewayWrites())).toEqual(listed);
      expect(app.lastStepWrites()).toEqual([]);
    });

    it("the rows the routes start from break no money rule", async () => expect(ledgerFaults(await app.rows())).toEqual([]));

    for (const { c, mount, actor, strangers } of runs) {
      const ask = async (who: Actor | null, r: Ask = {}) => {
        const of = <K extends keyof Ask>(k: K): Ask[K] => (k in r ? r[k] : c[k]);
        app.waafi.answers = of("waafi") ?? "approved";
        const query = of("query");
        const to = pathOf(c).replace(/:(\w+)/g, (_m, p: string) => ({ ...c.params, ...r.params })[p]!);
        return app.request(who, methodOf(c), `/${mount}${to}${query ? `?${query}` : ""}`, of("body"), of("headers"));
      };

      it(`${full(c, mount)}: refuses, and every table stays as it was`, async () => {
        await app.restore();
        const before = await app.rows();
        const check = async (why: string, status: number, error: string | RegExp, answer: Answer, asks = false) => {
          expect({ status: answer.status, error: said(answer) }, why).toEqual({ status, error: typeof error === "string" ? error : expect.stringMatching(error) });
          expect(counted(changesOf(before, await app.rows())), why).toEqual({});
          expect([...app.sent, ...app.stored, ...(asks ? [] : app.waafi.asked)], why).toEqual([]);
        };
        for (const s of strangers) {
          const usual: [number, string] = [s.status, s.error];
          const answer = c.strangers && s.who in c.strangers ? c.strangers[s.who] : usual;
          if (answer) await check(s.who, ...answer, await ask(s.actor));
        }
        for (const r of c.refuses.filter((x) => !x.mounts || x.mounts.includes(mount))) {
          expect(r.status, `${r.why}: a refusal is a 4xx`).toSatisfy((n: number) => n >= 400 && n < 500);
          await check(r.why, r.status, r.error, await ask(actor, r), r.asks);
          app.waafi.asked.length = 0;
        }
      });

      it(`${full(c, mount)}: ${c.status}, and the rows it saved`, async () => {
        await app.restore();
        const before = await app.rows();
        const answer = await ask(actor);
        expect(answer.status, answer.text).toBe(c.status);
        const audit = [c.audit].flat();
        const named = { ...c.writes, ...(audit.length && { audit_log: `+${audit.length}` }) };
        // A row the case names may be written after the answer: it is waited for. One it does not name fails the case.
        const until = performance.now() + QUIET_LIMIT_MS;
        let after = await app.rows();
        const missing = () => Object.keys(named).some((t) => !(t in changesOf(before, after)));
        while (missing() && performance.now() < until) {
          await new Promise((r) => setTimeout(r, 25));
          after = await app.rows();
        }
        const changes = changesOf(before, after);
        expect(counted(changes)).toEqual(named);
        // The rows of one request can carry one time, so each entry named takes the first row left that fits it.
        const left = [...(changes.audit_log?.added ?? [])];
        for (const row of audit) {
          const wanted = { company_id: actor?.companyId, ...row };
          const at = left.findIndex((r) => Object.entries(wanted).every(([k, v]) => isDeepStrictEqual(r[k], v)));
          if (at < 0) expect(left).toContainEqual(expect.objectContaining(wanted));
          expect(at, "the audit row named").toBeGreaterThanOrEqual(0);
          left.splice(at, 1);
        }
        await c.saved({ changes, answer, actor, app });
        if (c.money) expect(changes.journal_entry?.added.length ?? 0).toBeGreaterThan(0);
        expect(ledgerFaults(after).filter((f) => !c.notCovered?.test(f))).toEqual([]);
      });
    }

    for (const { title, run } of g.also ?? []) {
      it(title, async () => {
        await app.restore();
        await run(app);
        expect(ledgerFaults(await app.rows())).toEqual([]);
      });
    }

    if (g.reads) readTests(g.group, g.mounts, g.reads, () => app);
  });
}

// ------------------------------------------------------------------ the reads of a group (ADR-060; pg-read-routes.ts)

type Senders = Partial<Record<Mount, { actor: Actor | null }>>;

/** One test per read route and mount: every ask answers what was recorded from Express, and the tables change only as the case says. */
function readTests(group: RegExp, senders: Senders, reads: ReadRoutes, app: () => Started): void {
  const runs = reads.cases.flatMap((c) => (c.mounts ?? (["admin", "manager"] as const)).map((mount) => ({ c, mount })));
  const pathOf = (c: ReadRouteCase) => c.route.split(" ")[1];
  const full = (c: ReadRouteCase, mount: Mount) => `GET /api/v1/${mount}${pathOf(c)}`;
  const recorded = loadRecording(reads.recording);
  const since = realNow();
  const answers: Record<string, Recorded> = {};

  it("the gate: every read of the group that NestJS serves is asked or named", () => {
    expect(reads.cases.filter((c) => !c.route.startsWith("GET /")).map((c) => c.route)).toEqual([]);
    expect(reads.cases.flatMap(askProblems)).toEqual([]);
    expect(readCoverageProblems(group, runs.map((r) => full(r.c, r.mount)), reads.named ?? {}, inventory() as never)).toEqual([]);
  });

  for (const { c, mount } of runs) {
    it(`${full(c, mount)}: answers what Express answered`, async () => {
      await app().restore();
      const before = await app().rows();
      for (const ask of c.asks.filter((a) => !a.mounts || a.mounts.includes(mount))) {
        const who = "actor" in ask ? (ask.actor ?? null) : (senders[mount]?.actor ?? null);
        const to = (ask.path ?? pathOf(c)).replace(/:(\w+)/g, (m, p: string) => ask.params?.[p] ?? m);
        const answer = withListsInTextOrder(recordable(await app().request(who, "GET", `/${mount}${to}${ask.query ? `?${ask.query}` : ""}`), since), c.unordered);
        const key = readKey(mount, c.route, ask.why);
        answers[key] = answer;
        if (!RECORDING_READS) expect(answer, key).toEqual(recorded[key] ?? "not recorded: record it on Express first (pg-read-routes.ts)");
      }
      expect(counted(changesOf(before, await app().rows())), "the tables a read changed").toEqual(c.writes ?? {});
    });
  }

  it("the recording holds exactly the asks of the group", () => {
    if (RECORDING_READS) return saveRecording(reads.recording, answers);
    expect(Object.keys(recorded).sort()).toEqual(Object.keys(answers).sort());
  });
}

export type ReadRouteGroup = Pick<SaveRouteGroup, "name" | "group" | "seed" | "reset" | "also"> & { mounts: Senders; reads: ReadRoutes };

/** A group that has reads only (reports, dashboards): the same app and schema as proveSaveRoutes, with the read tests and the group's `also` entries. */
export function proveReadRoutes(g: ReadRouteGroup): void {
  describe.skipIf(!PG_URL)(`read routes on a real PostgreSQL: ${g.name}`, { timeout: 60_000 }, () => {
    let app: Started;
    beforeAll(async () => {
      app = await start(g.name, g.seed);
      const [restore, reset] = [app.restore, g.reset];
      if (reset) app.restore = async () => {
        await restore();
        await reset();
      };
      await reset?.();
    }, 180_000);
    afterAll(() => app?.close());
    for (const { title, run } of g.also ?? []) {
      it(title, async () => {
        await app.restore();
        await run(app);
      });
    }
    readTests(g.group, g.mounts, g.reads, () => app);
  });
}
