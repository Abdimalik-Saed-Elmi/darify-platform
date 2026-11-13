/**
 * The process-wide catch (Brief 19; the owner's ruling of 13 November 2026):
 *
 *   "A blanket catch is how a system stops crashing and starts lying. So it must log the whole
 *    context loudly, hiding nothing; raise an alert, not swallow quietly; never let a money
 *    operation that failed half-way continue silently: it ends in a known state or it is refused."
 *
 * THE POLICY. This file is the only place it is written, and `src/index.ts` is the only place it
 * is installed.
 *
 *  1. `unhandledRejection` (a promise rejected and nothing was waiting for it):
 *     LOG everything, ALERT, KEEP SERVING.
 *     Why keep serving: a rejection that escaped has already ended its own flow at the line that
 *     threw. No statement after that line runs, so nothing of that flow "continues". What it wrote
 *     before is either inside a database transaction (rolled back, or committed whole) or a step
 *     that was recorded first and is retried (the stored WaafiPay approval; the books' catch-up).
 *     Stopping the process undoes none of that; it only cuts every other Company's request in two
 *     as well. The enumeration of every dropped promise in `src` behind this sentence is in
 *     `docs/briefs/b17/catch-report.md`. If a dropped promise that writes money without its own
 *     catch is ever added, this sentence stops being true and the policy must be read again.
 *
 *  2. `uncaughtException` (a synchronous throw outside any promise):
 *     LOG everything, stop taking new connections, ALERT (waiting at most `exitAfterMs`), EXIT 1.
 *     Node's own guidance: the process state is unknown after it, so it must not keep serving. The
 *     supervisor starts a fresh process (pm2 in production, `scripts/deploy.sh`).
 *
 *  3. A storm cannot flood the ALERT STORE; the LOG is never capped (ledger review M1). The first
 *     occurrence of a fault is logged in full and alerted. Each repeat of the same fault inside
 *     the window writes no alert row, but always one log line of its own: its raw message with
 *     its ids, the names and codes of its whole cause chain, and where it was thrown. The count is
 *     logged and alerted when the window ends. Beyond `maxDistinct` different faults in one
 *     window, each further one is still logged in full, gets no row, and the number is in the
 *     window's summary alert. Whatever a window still holds is logged and alerted before the
 *     process exits: on an uncaught exception and on SIGTERM / SIGINT (ledger review M2).
 *
 *  4. One exception to "hiding nothing": credentials. See `REDACTED_KEY_PATTERN` below.
 *
 * THE ALERT. The books' alarm row (`PostingFailure`, tag `[BOOKS_POSTING_FAILED]`) needs a Company,
 * and an escaped rejection has none: there is no request context in this codebase (no
 * AsyncLocalStorage), so the Company and the request are not discoverable here and none is
 * invented. The platform-level durable place that exists without a schema change is the audit log
 * (`AuditLog`, kernel; `companyId` optional). The row carries no `companyId`, so it is seen by
 * platform staff only (`GET /api/v1/global/audit-logs?action=PROCESS_FAULT`) and never by a
 * Company's own audit screen, which filters by its `companyId`. Every row has a twin log line that
 * starts with the fixed, searchable tag `[PROCESS_FAULT]`.
 *
 * Shape copied from `src/services/books/posting-failure.service.ts`: a tagged line plus a durable
 * row; raising never throws; when the row cannot be written a second tagged line says so.
 *
 * Kernel machinery: it imports the logger and the audit writer only.
 */
import { inspect } from "util";
import logger from "./logger";
import { createAuditLog } from "./audit-log-writer";

export const PROCESS_FAULT_TAG = "[PROCESS_FAULT]";
export const PROCESS_FAULT_AUDIT_ACTION = "PROCESS_FAULT";
export const PROCESS_FAULT_AUDIT_ENTITY = "PROCESS";

export const PROCESS_FAULT_KIND = {
  UNHANDLED_REJECTION: "UNHANDLED_REJECTION",
  UNCAUGHT_EXCEPTION: "UNCAUGHT_EXCEPTION",
} as const;
export type ProcessFaultKind = (typeof PROCESS_FAULT_KIND)[keyof typeof PROCESS_FAULT_KIND];

/** The policy's numbers, in one place. */
export const PROCESS_FAULT_POLICY = {
  /** Repeats of one fault inside this window are counted, not written again. */
  windowMs: 60_000,
  /** Different faults fully reported (log + alert row) in one window. */
  maxDistinct: 20,
  /** After an uncaught exception: how long the alert may take before the process exits anyway. */
  exitAfterMs: 3_000,
  /** How far a `cause` chain is followed. */
  maxCauseDepth: 10,
} as const;

/** One error in the chain: the fault itself first, then each `cause`. */
export interface FaultLink {
  name: string;
  message: string;
  stack: string | null;
  /** `code` as text (Prisma's P2002, Node's ECONNRESET, a Mongo number), or null. */
  code: string | null;
  /** `meta` (Prisma) rendered as text, or null. */
  meta: string | null;
  /** Every other own property of the error, rendered as text. Nothing is dropped. */
  extra: Record<string, string>;
}

export interface FaultDescription {
  kind: ProcessFaultKind;
  at: string;
  /** Node's origin for an uncaught exception; null for a rejection. */
  origin: string | null;
  chain: FaultLink[];
  /** The same fault again has the same fingerprint (ids and numbers in the message are ignored). */
  fingerprint: string;
  process: { pid: number; uptimeSeconds: number; node: string; env: string };
  /** Always the same sentence today: there is no request context to read. Kept so nobody assumes otherwise. */
  request: string;
}

export const NO_REQUEST_CONTEXT = "not discoverable: the codebase has no request context (no AsyncLocalStorage), so the Company, the user and the route of the flow that failed are unknown";

/**
 * THE ONE DELIBERATE EXCEPTION TO "HIDING NOTHING" (ledger review M3). The context of a fault is
 * never hidden; a credential is not context. An error can carry the request that failed (an axios
 * error holds the WaafiPay body: `apiKey`, `merchantUid`, `apiUserId`, the payer's wallet number),
 * and the alert row is a second durable store that every platform admin can read through the API.
 * So, in the log and in the row alike:
 *
 *  - the VALUE of any property whose NAME matches `REDACTED_KEY_PATTERN` is replaced by
 *    `<redacted>`, at any depth. The name itself stays, so it is visible that something was there;
 *  - in any text (a message, a stack, a rendered value) `name: value` / `name=value` with such a
 *    name, and `Bearer <token>` / `Basic <token>`, lose the value the same way;
 *  - of an axios error, `config` keeps only `method`, `url`, `baseURL`, `timeout` and `data` (the
 *    request body, parsed when it is JSON and redacted by name like everything else, so a failed
 *    payment keeps its referenceId, amount and currency); `response` keeps `status`,
 *    `statusText` and `data`; `config.headers`, the response headers and the whole `request`
 *    object are dropped, and the line says so.
 *
 * The names, matched anywhere in a property name, any case, with `-` or `_` allowed between the
 * words: apiKey, apiUser(Id), merchantUid / merchantId, secret, password / passwd, passphrase,
 * token, authorization / authorisation, cookie, credential, signature, privateKey, accountNo /
 * accountNumber, msisdn, cardNo / cardNumber, cvv, and a property named exactly `otp`, `pin`, `otpCode` or `pinCode` (those two words are too
 * short to match inside other names: "footprint", "shipping").
 */
export const REDACTED = "<redacted>";
const REDACTED_NAMES = "api[-_]?key|api[-_]?user|merchant[-_]?u?id|secret|passw(?:or)?d|passphrase|token|authori[sz]ation|cookie|credential|signature|private[-_]?key|account[-_]?(?:no|number)|msisdn|card[-_]?(?:no|number)|cvv";
export const REDACTED_KEY_PATTERN = new RegExp(`${REDACTED_NAMES}|^(?:otp|pin)(?:[-_]?code)?$`, "i");
const REDACTED_IN_TEXT = new RegExp(`((?:["']?)[\\w-]*(?:${REDACTED_NAMES})[\\w-]*(?:["']?)\\s*[:=]\\s*)("[^"]*"|'[^']*'|[^\\s,;&})\\]]+)`, "gi");
const REDACTED_AUTH_SCHEME = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g;

/** Text with the value of every secret-named `name: value` removed. */
export const redactText = (text: string): string => text.replace(REDACTED_AUTH_SCHEME, `$1 ${REDACTED}`).replace(REDACTED_IN_TEXT, `$1${REDACTED}`);

const isObject = (value: unknown): value is Record<string, unknown> => (typeof value === "object" && value !== null) || typeof value === "function";

/** A copy that is safe to render: secret-named values replaced, cycles and depth ended with a marker. */
function redact(value: unknown, depth = 0, seen: Set<unknown> = new Set()): unknown {
  if (typeof value === "string") return redactText(value);
  if (!isObject(value) || typeof value === "function" || value instanceof Date || value instanceof RegExp) return value;
  if (seen.has(value)) return "<circular>";
  if (depth >= 6) return "<deeper than 6 levels: not shown>";
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) return `<Buffer of ${value.length} bytes: not shown>`;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const items = value.slice(0, 100).map((item) => redact(item, depth + 1, seen));
      if (value.length > 100) items.push(`<${value.length - 100} more item(s) not shown>`);
      return items;
    }
    const out: Record<string, unknown> = {};
    if (value instanceof Error) {
      out.name = value.name;
      out.message = redactText(String(value.message));
      if (typeof value.stack === "string") out.stack = redactText(value.stack);
    }
    for (const key of Object.keys(value)) {
      let item: unknown;
      try {
        item = value[key];
      } catch (readError) {
        item = `<reading ${key} threw: ${readError instanceof Error ? readError.message : String(readError)}>`;
      }
      out[key] = REDACTED_KEY_PATTERN.test(key) && item !== undefined && item !== null ? REDACTED : redact(item, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

/** Always through `redact`: nothing reaches the log or the row any other way. */
const render = (value: unknown): string => {
  try {
    const safe = redact(value);
    return typeof safe === "string" ? safe : inspect(safe, { depth: 8, breakLength: 160, maxArrayLength: 101, maxStringLength: 10_000 });
  } catch (renderError) {
    return `<could not be rendered: ${renderError instanceof Error ? renderError.message : String(renderError)}>`;
  }
};

const KNOWN_KEYS = new Set(["name", "message", "stack", "code", "meta", "cause", "errors"]);

const pick = (value: unknown, keys: readonly string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  if (!isObject(value)) return out;
  for (const key of keys) {
    try {
      if (value[key] !== undefined) out[key] = value[key];
    } catch {
      // a getter that throws is simply not shown
    }
  }
  return out;
};

/** A request body as an object when it is JSON text, so that `redact` can see its property names. */
const parsedBody = (data: unknown): unknown => {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
};

function describeLink(value: unknown): FaultLink {
  if (!isObject(value)) {
    return { name: value === null ? "null" : typeof value, message: render(value), stack: null, code: null, meta: null, extra: {} };
  }
  const read = (key: string): unknown => {
    try {
      return value[key];
    } catch (readError) {
      return `<reading ${key} threw: ${readError instanceof Error ? readError.message : String(readError)}>`;
    }
  };
  const isError = value instanceof Error;
  const name = read("name");
  const message = read("message");
  const stack = read("stack");
  const code = read("code");
  const meta = read("meta");
  // An axios error carries the request it sent (see the redaction rules above).
  const isAxios = read("isAxiosError") === true || (isObject(read("config")) && (isObject(read("request")) || isObject(read("response"))));
  const extra: Record<string, string> = {};
  for (const key of Object.keys(value)) {
    if (KNOWN_KEYS.has(key)) continue;
    if (REDACTED_KEY_PATTERN.test(key)) extra[key] = REDACTED;
    // The body is kept, parsed and redacted by name (ledger re-check N4): for a failed payment its referenceId, amount and currency are what is needed.
    else if (isAxios && key === "config") extra[key] = `${render({ ...pick(read(key), ["method", "url", "baseURL", "timeout"]), data: parsedBody(pick(read(key), ["data"]).data) })} (the request headers are dropped; in the body every secret-named value is redacted)`;
    else if (isAxios && key === "request") extra[key] = "<dropped: the axios request object>";
    else if (isAxios && key === "response") extra[key] = `${render(pick(read(key), ["status", "statusText", "data"]))} (the response headers are dropped)`;
    else extra[key] = render(read(key));
  }
  return {
    name: typeof name === "string" && name ? name : isError ? "Error" : "object",
    // An object that is not an Error has no message of its own: the whole of it is the message.
    message: typeof message === "string" ? redactText(message) : message === undefined || message === null ? (isError ? "" : render(value)) : render(message),
    stack: typeof stack === "string" && stack ? redactText(stack) : null,
    code: code === undefined || code === null ? null : render(code),
    meta: meta === undefined || meta === null ? null : render(meta),
    extra,
  };
}

/** How many links one fault may have in all (the fault, its causes, its inner errors and theirs). */
const MAX_CHAIN_LINKS = 30;

/**
 * The fault, then (for an AggregateError) each of its `errors` with their own causes, then each
 * `cause`. Cycles end the walk. Where the walk is cut short, a last link says so (ledger review L1).
 */
function describeChain(fault: unknown): FaultLink[] {
  const chain: FaultLink[] = [];
  const seen = new Set<unknown>();
  let cut = 0;
  const walk = (value: unknown, depth: number): void => {
    if (chain.length >= MAX_CHAIN_LINKS || depth > PROCESS_FAULT_POLICY.maxCauseDepth) {
      cut++;
      return;
    }
    chain.push(describeLink(value));
    if (!isObject(value)) return;
    seen.add(value);
    let errors: unknown;
    let cause: unknown;
    try {
      errors = value.errors;
      cause = value.cause;
    } catch {
      return;
    }
    if (Array.isArray(errors)) {
      for (const inner of errors) {
        if (!seen.has(inner)) walk(inner, depth + 1);
      }
    }
    if (cause !== undefined && cause !== null && !seen.has(cause)) walk(cause, depth + 1);
  };
  walk(fault, 0);
  if (cut) {
    chain.push({
      name: "(cut short)",
      message: `at least ${cut} more error(s) in the cause chain or the inner errors are NOT shown (limits: ${MAX_CHAIN_LINKS} links, depth ${PROCESS_FAULT_POLICY.maxCauseDepth})`,
      stack: null,
      code: null,
      meta: null,
      extra: {},
    });
  }
  return chain;
}

/** Ids, numbers and quoted values change from one occurrence to the next; the fault is the same. */
const normalise = (text: string): string =>
  text
    .replace(/[0-9a-f]{24}/gi, "<id>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
    .replace(/\d+/g, "<n>")
    .slice(0, 300);

const frames = (stack: string | null): string[] => (stack ? stack.split("\n").filter((line) => /^\s*at\s/.test(line)).map((line) => line.trim()) : []);

const firstFrame = (stack: string | null): string => frames(stack)[0] ?? "";

/** The first frame in this codebase: a Prisma error's own first frame is Prisma's, the same for every query. */
const firstOwnFrame = (stack: string | null): string => frames(stack).find((frame) => !/node_modules|node:internal|\(node:/.test(frame)) ?? firstFrame(stack);

/** `Name(code) <- Name(code)`: the fault, then each cause and inner error. */
const chainNames = (chain: readonly FaultLink[]): string => chain.map((link) => `${link.name}${link.code ? `(${link.code})` : ""}`).join(" <- ");

export function describeFault(kind: ProcessFaultKind, fault: unknown, origin: string | null = null, now: Date = new Date()): FaultDescription {
  const chain = describeChain(fault);
  const head = chain[0];
  return {
    kind,
    at: now.toISOString(),
    origin,
    chain,
    // Two faults are "the same" only when the whole chain's names and codes agree, and the first
    // frame in this codebase (ledger review M1: Prisma's own first frame is shared by every query).
    fingerprint: `${kind}|${chainNames(chain)}|${normalise(head.message)}|${firstOwnFrame(head.stack)}`,
    process: {
      pid: process.pid,
      uptimeSeconds: Math.round(process.uptime()),
      node: process.version,
      env: process.env.NODE_ENV ?? "",
    },
    request: NO_REQUEST_CONTEXT,
  };
}

const headline = (d: FaultDescription): string => {
  const head = d.chain[0];
  return `${d.kind} ${head.name}${head.code ? ` (${head.code})` : ""}: ${head.message}`;
};

/** Everything, as the one block that is logged. */
export function formatFault(d: FaultDescription): string {
  const lines: string[] = [`${PROCESS_FAULT_TAG} ${headline(d)}`];
  lines.push(`  at=${d.at} pid=${d.process.pid} uptime=${d.process.uptimeSeconds}s node=${d.process.node} env=${d.process.env}${d.origin ? ` origin=${d.origin}` : ""}`);
  lines.push(`  request: ${d.request}`);
  d.chain.forEach((link, index) => {
    lines.push(`  ${index === 0 ? "error" : `cause/inner ${index}`}: name=${link.name} code=${link.code ?? "-"} message=${link.message}`);
    if (link.meta) lines.push(`    meta: ${link.meta}`);
    for (const key of Object.keys(link.extra)) lines.push(`    ${key}: ${link.extra[key]}`);
    lines.push(`    stack: ${link.stack ?? "(none)"}`);
  });
  return lines.join("\n");
}

const cap = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}... (${text.length - max} more characters, in full in the first occurrence's block)` : text);

/**
 * The one line every repeat gets (ledger review M1). A repeat writes no alert row, but it is never
 * only a "+1": the raw message with its ids (they are the only clue to which Company or record it
 * was), the name and code of every link in the chain, and the first frame in this codebase.
 */
export function formatRepeat(d: FaultDescription, repeat: number): string {
  return `${PROCESS_FAULT_TAG} REPEAT ${repeat} at=${d.at} (logged in full at its first occurrence; no alert row of its own) ${cap(headline(d), 1_000)} | chain: ${cap(chainNames(d.chain), 500)} | ${firstOwnFrame(d.chain[0].stack) || "no stack"}`;
}

/** What is handed to the alert store. Plain text and numbers only, so it is always storable. */
export interface ProcessFaultAlert {
  /** OCCURRENCE: a fault, reported in full. SUMMARY: what one window collapsed. */
  type: "OCCURRENCE" | "SUMMARY";
  kind: ProcessFaultKind;
  /** One line, starting with the tag. */
  description: string;
  metadata: Record<string, unknown>;
}

export type ProcessFaultAlertWriter = (alert: ProcessFaultAlert) => Promise<unknown>;

/** The alert row: an `AuditLog` row with no Company, for platform staff. Throws when it cannot be written; the reporter catches. */
export const writeProcessFaultAuditRow: ProcessFaultAlertWriter = (alert) =>
  createAuditLog({
    action: PROCESS_FAULT_AUDIT_ACTION,
    entityType: PROCESS_FAULT_AUDIT_ENTITY,
    entityId: alert.kind,
    description: alert.description.slice(0, 2_000),
    metadata: alert.metadata,
  });

interface WindowEntry {
  startedAt: number;
  repeats: number;
  kind: ProcessFaultKind;
  headline: string;
}

export interface ProcessFaultReporterOptions {
  /** Where an alert goes. Default: the audit row. */
  writeAlert?: ProcessFaultAlertWriter;
  /** The logger's highest level. Default: `logger.error`. */
  log?: (text: string) => void;
  now?: () => number;
  /** Run `fn` after `ms` without keeping the process alive. Default: an unref'd timer. */
  schedule?: (fn: () => void, ms: number) => void;
  windowMs?: number;
  maxDistinct?: number;
}

export interface ProcessFaultReporter {
  /** A rejection nothing handled. Resolves once it is logged and alerted (or collapsed). Never rejects, never throws. */
  unhandledRejection(reason: unknown): Promise<void>;
  /** An uncaught exception: logged in full and alerted, never collapsed. Never rejects, never throws. */
  uncaughtException(error: unknown, origin?: string | null): Promise<void>;
  /** Close every window that has ended (all of them with `force`): log and alert what was collapsed. Never rejects. */
  flush(force?: boolean): Promise<void>;
}

export function createProcessFaultReporter(options: ProcessFaultReporterOptions = {}): ProcessFaultReporter {
  const writeAlert = options.writeAlert ?? writeProcessFaultAuditRow;
  const now = options.now ?? (() => Date.now());
  const windowMs = options.windowMs ?? PROCESS_FAULT_POLICY.windowMs;
  const maxDistinct = options.maxDistinct ?? PROCESS_FAULT_POLICY.maxDistinct;
  const schedule =
    options.schedule ??
    ((fn: () => void, ms: number) => {
      const timer = setTimeout(fn, ms);
      if (typeof timer.unref === "function") timer.unref();
    });

  /** The last resort is the console itself: the log must never be the reason nothing is seen. */
  const log = (text: string): void => {
    try {
      (options.log ?? ((line: string) => logger.error(line)))(text);
    } catch (logError) {
      try {
        console.error(text);
        console.error(`${PROCESS_FAULT_TAG} the logger itself threw:`, logError);
      } catch {
        // nothing left to tell it to
      }
    }
  };

  const windows = new Map<string, WindowEntry>();
  let overflow = 0;
  let overflowSince = 0;
  let flushScheduled = false;

  /**
   * No loop. The write is awaited inside this try, so its failure is caught here and logged: it is
   * never thrown and never a rejection of its own. If a writer ever dropped a promise that then
   * rejected, that rejection would come back as a fault like any other and the window bounds it:
   * one row for its first occurrence and one summary row per window, never a row per row.
   */
  const alert = async (type: ProcessFaultAlert["type"], kind: ProcessFaultKind, description: string, metadata: Record<string, unknown>): Promise<void> => {
    try {
      await writeAlert({ type, kind, description, metadata: { ...metadata, type } });
    } catch (alertError) {
      const reason = alertError instanceof Error ? `${alertError.name}: ${alertError.message}` : render(alertError);
      log(`${PROCESS_FAULT_TAG} NOT RECORDED (the alert row could not be written: ${reason}) ${description}`);
    }
  };

  const scheduleFlush = (): void => {
    if (flushScheduled) return;
    flushScheduled = true;
    try {
      schedule(() => {
        flushScheduled = false;
        void flush(false);
      }, windowMs);
    } catch (scheduleError) {
      flushScheduled = false;
      log(`${PROCESS_FAULT_TAG} the window's end could not be scheduled (${render(scheduleError)}); repeats are reported when the next fault arrives`);
    }
  };

  const flush = async (force = false): Promise<void> => {
    try {
      const at = now();
      const ended: Array<[string, WindowEntry]> = [];
      for (const [fingerprint, entry] of windows) {
        if (force || at - entry.startedAt >= windowMs) ended.push([fingerprint, entry]);
      }
      // Forget them first: a fault that arrives while the summaries are written opens a new window.
      for (const [fingerprint] of ended) windows.delete(fingerprint);
      const overflowed = force || (overflow > 0 && at - overflowSince >= windowMs) ? overflow : 0;
      if (overflowed) overflow = 0;

      // Every count is logged before the first row is written: a row that hangs (the database is
      // often why there was a storm) must not keep the other counts out of the log, least of all
      // when the process is about to exit.
      const summaries: Array<{ kind: ProcessFaultKind; description: string; metadata: Record<string, unknown> }> = [];
      for (const [fingerprint, entry] of ended) {
        if (!entry.repeats) continue;
        const description = `${PROCESS_FAULT_TAG} REPEATED ${entry.repeats} more time(s) since ${new Date(entry.startedAt).toISOString()} (window ${Math.round(windowMs / 1000)}s): each repeat has its own log line and no alert row of its own: ${entry.headline}`;
        log(description);
        summaries.push({ kind: entry.kind, description, metadata: { fingerprint, repeats: entry.repeats, windowMs, windowStartedAt: new Date(entry.startedAt).toISOString() } });
      }
      if (overflowed) {
        const description = `${PROCESS_FAULT_TAG} ${overflowed} further fault(s) were beyond the ${maxDistinct} different faults alerted per window (${Math.round(windowMs / 1000)}s): each is logged in full and has no alert row`;
        log(description);
        summaries.push({ kind: PROCESS_FAULT_KIND.UNHANDLED_REJECTION, description, metadata: { beyondMaxDistinct: overflowed, maxDistinct, windowMs } });
      }
      if (windows.size || overflow) scheduleFlush();
      for (const summary of summaries) await alert("SUMMARY", summary.kind, summary.description.slice(0, 2_000), summary.metadata);
    } catch (flushError) {
      log(`${PROCESS_FAULT_TAG} the window summary itself failed: ${render(flushError)}`);
    }
  };

  const occurrence = (d: FaultDescription): Promise<void> =>
    alert("OCCURRENCE", d.kind, `${PROCESS_FAULT_TAG} ${headline(d)}`.slice(0, 2_000), {
      at: d.at,
      origin: d.origin,
      fingerprint: d.fingerprint,
      chain: d.chain,
      process: d.process,
      request: d.request,
    });

  const unhandledRejection = async (reason: unknown): Promise<void> => {
    try {
      const at = now();
      const d = describeFault(PROCESS_FAULT_KIND.UNHANDLED_REJECTION, reason, null, new Date(at));

      const open = windows.get(d.fingerprint);
      if (open && at - open.startedAt < windowMs) {
        open.repeats++;
        log(formatRepeat(d, open.repeats));
        return;
      }
      // A window that has ended is closed before a new one opens. NOT awaited (ledger re-check N1):
      // `flush` forgets the ended windows and logs their counts before its first await, so the
      // state below is already right, and this fault's own log line must never wait for the alert
      // store (a slow or dead database is the usual cause of a storm). `flush` never rejects; the
      // catch is only so that this can never become an unhandled rejection of its own.
      if (open || overflow || windows.size >= maxDistinct) void flush(false).catch(() => undefined);

      if (windows.size >= maxDistinct) {
        if (!overflow) overflowSince = at;
        overflow++;
        // The log is not the bounded store: in full, like any first occurrence (ledger review L3).
        log(`${formatFault(d)}\n  (no alert row: more than ${maxDistinct} different faults in this window; counted in the window's summary row)`);
        scheduleFlush();
        return;
      }

      windows.set(d.fingerprint, { startedAt: at, repeats: 0, kind: d.kind, headline: headline(d) });
      scheduleFlush();
      log(formatFault(d));
      await occurrence(d);
    } catch (handlerError) {
      log(`${PROCESS_FAULT_TAG} the handler itself failed (${render(handlerError)}) while reporting: ${render(reason)}`);
    }
  };

  const uncaughtException = async (error: unknown, origin: string | null = null): Promise<void> => {
    try {
      const d = describeFault(PROCESS_FAULT_KIND.UNCAUGHT_EXCEPTION, error, origin, new Date(now()));
      log(formatFault(d));
      await occurrence(d);
    } catch (handlerError) {
      log(`${PROCESS_FAULT_TAG} the handler itself failed (${render(handlerError)}) while reporting: ${render(error)}`);
    }
  };

  return { unhandledRejection, uncaughtException, flush };
}

/** How the handlers reach the process. Replaced in tests; the default is the real process. */
export interface ProcessFaultHooks {
  onUnhandledRejection(listener: (reason: unknown) => void): void;
  onUncaughtException(listener: (error: Error, origin: string) => void): void;
  exit(code: number): void;
  /** Make the exit code 1 even if the process ends by itself before `exit` is reached. */
  markFailed?(): void;
}

const realProcessHooks: ProcessFaultHooks = {
  onUnhandledRejection: (listener) => {
    process.on("unhandledRejection", listener);
  },
  onUncaughtException: (listener) => {
    process.on("uncaughtException", listener);
  },
  exit: (code) => {
    process.exit(code);
  },
  markFailed: () => {
    process.exitCode = 1;
  },
};

export interface InstallProcessFaultHandlersOptions extends ProcessFaultReporterOptions {
  hooks?: ProcessFaultHooks;
  /** Called once, before the alert, after an uncaught exception: stop taking new connections. */
  stopAccepting?: () => void;
  exitAfterMs?: number;
}

let installed = false;
/** The installed reporter's flush, bounded in time. Null until the handlers are installed. */
let flushInstalled: (() => Promise<void>) | null = null;

/**
 * Log and alert whatever the windows still hold, before the process exits (ledger review M2).
 * Called by the shutdown handlers in `src/index.ts`. Never rejects; waits at most `exitAfterMs`
 * for the rows (the counts are in the log before the first row is written). Does nothing when the
 * handlers were never installed.
 */
export async function flushProcessFaults(): Promise<void> {
  try {
    if (flushInstalled) await flushInstalled();
  } catch {
    // the flush never rejects; this is only so that a shutdown can never be stopped by it
  }
}

/**
 * Install the two handlers on this process. Once: a second call installs nothing and returns
 * false. Called by `src/index.ts` only; scripts and tests keep Node's (and Vitest's) own behaviour.
 */
export function installProcessFaultHandlers(options: InstallProcessFaultHandlersOptions = {}): boolean {
  if (installed) return false;
  installed = true;
  const hooks = options.hooks ?? realProcessHooks;
  const reporter = createProcessFaultReporter(options);
  const exitAfterMs = options.exitAfterMs ?? PROCESS_FAULT_POLICY.exitAfterMs;
  const schedule =
    options.schedule ??
    ((fn: () => void, ms: number) => {
      const timer = setTimeout(fn, ms);
      if (typeof timer.unref === "function") timer.unref();
    });

  const boundedFlush = (): Promise<void> =>
    new Promise<void>((resolve) => {
      try {
        schedule(resolve, exitAfterMs);
      } catch {
        // without a timer the flush itself still resolves
      }
      reporter.flush(true).then(resolve, resolve);
    });
  flushInstalled = boundedFlush;

  // Policy 1: log, alert, keep serving.
  hooks.onUnhandledRejection((reason) => {
    void reporter.unhandledRejection(reason);
  });

  // Policy 2: log, stop taking connections, alert, report what the windows hold (all bounded), exit 1.
  let exiting = false;
  hooks.onUncaughtException((error, origin) => {
    const exit = () => {
      try {
        hooks.exit(1);
      } catch {
        // the exit hook is the last line; there is nothing after it
      }
    };
    if (exiting) {
      // A second one while the first is being reported: log it, the exit is already on its way.
      void reporter.uncaughtException(error, origin);
      return;
    }
    exiting = true;
    try {
      // Whatever ends the process from here on, the code is 1 (ledger review L2).
      hooks.markFailed?.();
    } catch {
      // the explicit exit(1) below is still there
    }
    try {
      schedule(exit, exitAfterMs);
    } catch {
      // without a timer the exit below still runs once the alert settles
    }
    try {
      options.stopAccepting?.();
    } catch {
      // closing the listener is best effort; the exit is what matters
    }
    // The fault first, then whatever the windows still hold (the storm before it), then the exit.
    void reporter
      .uncaughtException(error, origin)
      .then(() => reporter.flush(true))
      .then(exit, exit);
  });
  return true;
}

/** Tests only: forget that the handlers were installed. */
export function resetProcessFaultHandlersForTests(): void {
  installed = false;
  flushInstalled = null;
}
