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
 *  3. A storm cannot flood the log or the alert store. The first occurrence of a fault is always
 *     logged in full and alerted. Repeats of the same fault inside the window are counted, not
 *     written again, and the count is logged and alerted when the window ends. Beyond
 *     `maxDistinct` different faults in one window, each further one gets one log line (never
 *     nothing) and the number is in the window's summary alert.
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

const render = (value: unknown): string => {
  try {
    return typeof value === "string" ? value : inspect(value, { depth: 6, breakLength: 160, maxArrayLength: 100, maxStringLength: 10_000 });
  } catch (renderError) {
    return `<could not be rendered: ${renderError instanceof Error ? renderError.message : String(renderError)}>`;
  }
};

const isObject = (value: unknown): value is Record<string, unknown> => (typeof value === "object" && value !== null) || typeof value === "function";

const KNOWN_KEYS = new Set(["name", "message", "stack", "code", "meta", "cause", "errors"]);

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
  const extra: Record<string, string> = {};
  for (const key of Object.keys(value)) {
    if (!KNOWN_KEYS.has(key)) extra[key] = render(read(key));
  }
  return {
    name: typeof name === "string" && name ? name : isError ? "Error" : "object",
    // An object that is not an Error has no message of its own: the whole of it is the message.
    message: typeof message === "string" ? message : message === undefined || message === null ? (isError ? "" : render(value)) : render(message),
    stack: typeof stack === "string" && stack ? stack : null,
    code: code === undefined || code === null ? null : render(code),
    meta: meta === undefined || meta === null ? null : render(meta),
    extra,
  };
}

/** The fault, then each `cause`, then (for an AggregateError) each of its `errors`. Cycles end the walk. */
function describeChain(fault: unknown): FaultLink[] {
  const chain: FaultLink[] = [];
  const seen = new Set<unknown>();
  let current: unknown = fault;
  for (let depth = 0; depth <= PROCESS_FAULT_POLICY.maxCauseDepth; depth++) {
    chain.push(describeLink(current));
    if (!isObject(current)) break;
    seen.add(current);
    let errors: unknown;
    let cause: unknown;
    try {
      errors = current.errors;
      cause = current.cause;
    } catch {
      break;
    }
    if (Array.isArray(errors)) {
      for (const inner of errors.slice(0, PROCESS_FAULT_POLICY.maxCauseDepth)) chain.push(describeLink(inner));
    }
    if (cause === undefined || cause === null || seen.has(cause)) break;
    current = cause;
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

const firstFrame = (stack: string | null): string => {
  if (!stack) return "";
  const frame = stack.split("\n").find((line) => /^\s*at\s/.test(line));
  return frame ? frame.trim() : "";
};

export function describeFault(kind: ProcessFaultKind, fault: unknown, origin: string | null = null, now: Date = new Date()): FaultDescription {
  const chain = describeChain(fault);
  const head = chain[0];
  return {
    kind,
    at: now.toISOString(),
    origin,
    chain,
    fingerprint: `${kind}|${head.name}|${head.code ?? ""}|${normalise(head.message)}|${firstFrame(head.stack)}`,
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

      for (const [fingerprint, entry] of ended) {
        if (!entry.repeats) continue;
        const description = `${PROCESS_FAULT_TAG} REPEATED ${entry.repeats} more time(s) in ${Math.round(windowMs / 1000)}s, counted and not written again: ${entry.headline}`;
        log(description);
        await alert("SUMMARY", entry.kind, description, { fingerprint, repeats: entry.repeats, windowMs, windowStartedAt: new Date(entry.startedAt).toISOString() });
      }
      if (overflowed) {
        const description = `${PROCESS_FAULT_TAG} ${overflowed} further fault(s) in ${Math.round(windowMs / 1000)}s were beyond the ${maxDistinct} different faults alerted per window: each has its own log line and no alert row`;
        log(description);
        await alert("SUMMARY", PROCESS_FAULT_KIND.UNHANDLED_REJECTION, description, { beyondMaxDistinct: overflowed, maxDistinct, windowMs });
      }
      if (windows.size || overflow) scheduleFlush();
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
        return;
      }
      // A window that has ended is closed (its count logged and alerted) before a new one opens.
      if (open || overflow || windows.size >= maxDistinct) await flush(false);
      const reopened = windows.get(d.fingerprint);
      if (reopened) {
        // The same fault arrived again while the summaries were being written.
        reopened.repeats++;
        return;
      }

      if (windows.size >= maxDistinct) {
        if (!overflow) overflowSince = at;
        overflow++;
        log(`${PROCESS_FAULT_TAG} (no alert row: more than ${maxDistinct} different faults in this window) ${headline(d)} | ${firstFrame(d.chain[0].stack) || "no stack"}`);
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
};

export interface InstallProcessFaultHandlersOptions extends ProcessFaultReporterOptions {
  hooks?: ProcessFaultHooks;
  /** Called once, before the alert, after an uncaught exception: stop taking new connections. */
  stopAccepting?: () => void;
  exitAfterMs?: number;
}

let installed = false;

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

  // Policy 1: log, alert, keep serving.
  hooks.onUnhandledRejection((reason) => {
    void reporter.unhandledRejection(reason);
  });

  // Policy 2: log, stop taking connections, alert (bounded), exit 1.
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
      schedule(exit, exitAfterMs);
    } catch {
      // without a timer the exit below still runs once the alert settles
    }
    try {
      options.stopAccepting?.();
    } catch {
      // closing the listener is best effort; the exit is what matters
    }
    void reporter.uncaughtException(error, origin).then(exit, exit);
  });
  return true;
}

/** Tests only: forget that the handlers were installed. */
export function resetProcessFaultHandlersForTests(): void {
  installed = false;
}
