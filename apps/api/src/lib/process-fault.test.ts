import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 19: the process-wide catch (the owner's ruling of 13 November 2026).
 *
 * The handler is called directly. No real rejection is leaked: Vitest has its own
 * `unhandledRejection` listener, and the real handlers are installed by `src/index.ts` only,
 * which no test loads.
 */

const h = vi.hoisted(() => ({
  lines: [] as string[],
  rows: [] as Array<Record<string, any>>,
  failCreate: false,
  loggerThrows: false,
}));

vi.mock("@/lib/logger", () => {
  const logger = {
    error: (...args: unknown[]) => {
      if (h.loggerThrows) throw new Error("logger down");
      h.lines.push(args.map(String).join(" "));
    },
    warn: () => undefined,
    info: () => undefined,
    success: () => undefined,
    debug: () => undefined,
  };
  return { default: logger, logger };
});

vi.mock("@/lib/prisma", () => ({
  default: {
    auditLog: {
      create: async ({ data }: { data: Record<string, any> }) => {
        if (h.failCreate) throw new Error("alert store down");
        h.rows.push(data);
        return { id: `a${h.rows.length}`, ...data };
      },
    },
  },
}));

import {
  NO_REQUEST_CONTEXT,
  PROCESS_FAULT_TAG,
  createProcessFaultReporter,
  describeFault,
  formatFault,
  installProcessFaultHandlers,
  resetProcessFaultHandlersForTests,
  type ProcessFaultAlert,
  type ProcessFaultHooks,
} from "./process-fault";

const TAG = "[PROCESS_FAULT]";

/** A Prisma-shaped error with a cause chain two deep. Every call throws from this one line. */
function prismaFault(id: string): Error {
  const root = Object.assign(new Error("socket hang up"), { code: "ECONNRESET", errno: -4077, syscall: "read" });
  const middle = Object.assign(new Error("Server selection timeout: No available servers"), { name: "MongoServerSelectionError", cause: root });
  const fault = Object.assign(new Error(`Invoice ${id} could not be written: transaction 4711 aborted`), {
    name: "PrismaClientKnownRequestError",
    code: "P2034",
    meta: { modelName: "Invoice", target: ["companyId", "invoiceNumber"] },
    clientVersion: "6.19.0",
    cause: middle,
  });
  return fault;
}

const ID_A = "665f1c2ab3d4e5f6a7b8c9d0";
const ID_B = "665f1c2ab3d4e5f6a7b8c9d1";

/** A clock and a timer the test moves by hand. */
function harness(options: { windowMs?: number; maxDistinct?: number } = {}) {
  let nowMs = Date.parse("2026-11-13T10:00:00.000Z");
  const scheduled: Array<{ fn: () => void; ms: number }> = [];
  const reporter = createProcessFaultReporter({
    now: () => nowMs,
    schedule: (fn, ms) => {
      scheduled.push({ fn, ms });
    },
    windowMs: options.windowMs ?? 60_000,
    maxDistinct: options.maxDistinct,
  });
  return {
    reporter,
    scheduled,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}

beforeEach(() => {
  h.lines.length = 0;
  h.rows.length = 0;
  h.failCreate = false;
  h.loggerThrows = false;
  resetProcessFaultHandlersForTests();
  vi.restoreAllMocks();
});

describe("the process-wide catch logs everything", () => {
  it("name, message, full stack, code, meta, every other property and the whole cause chain", async () => {
    const { reporter } = harness();
    const fault = prismaFault(ID_A);
    await expect(reporter.unhandledRejection(fault)).resolves.toBeUndefined();

    expect(h.lines).toHaveLength(1);
    const line = h.lines[0];
    expect(line.startsWith(`${TAG} UNHANDLED_REJECTION PrismaClientKnownRequestError (P2034): Invoice ${ID_A} could not be written`)).toBe(true);
    // the error itself
    expect(line).toContain("name=PrismaClientKnownRequestError code=P2034");
    expect(line).toContain(fault.stack as string);
    expect(line).toContain("modelName: 'Invoice'");
    expect(line).toContain("'invoiceNumber'");
    expect(line).toContain("clientVersion: 6.19.0");
    // the cause, and the cause's cause, each with its own stack
    const middle = (fault as unknown as { cause: Error & { cause: Error } }).cause;
    expect(line).toContain("name=MongoServerSelectionError");
    expect(line).toContain("Server selection timeout: No available servers");
    expect(line).toContain(middle.stack as string);
    expect(line).toContain("code=ECONNRESET message=socket hang up");
    expect(line).toContain(middle.cause.stack as string);
    expect(line).toContain("errno: -4077");
    expect(line).toContain("syscall: read");
    // what is NOT known is said, not invented
    expect(line).toContain(NO_REQUEST_CONTEXT);
    expect(line).toMatch(/pid=\d+ uptime=\d+s node=v/);
  });

  it("a reason that is not an Error is logged whole: a string, an object, undefined, null", async () => {
    const { reporter } = harness();
    await reporter.unhandledRejection("plain text reason");
    await reporter.unhandledRejection({ status: 502, body: { error: "gateway" } });
    await reporter.unhandledRejection(undefined);
    await reporter.unhandledRejection(null);

    expect(h.lines).toHaveLength(4);
    expect(h.lines[0]).toContain("UNHANDLED_REJECTION string: plain text reason");
    expect(h.lines[1]).toContain("status: 502");
    expect(h.lines[1]).toContain("gateway");
    expect(h.lines[2]).toContain("UNHANDLED_REJECTION undefined: undefined");
    expect(h.lines[3]).toContain("UNHANDLED_REJECTION null: null");
    expect(h.rows).toHaveLength(4);
  });

  it("an AggregateError's inner errors and a cause that points back at itself are both survived", async () => {
    const { reporter } = harness();
    const inner = new Error("first inner");
    const aggregate = Object.assign(new Error("all failed"), { name: "AggregateError", errors: [inner, new Error("second inner")] });
    await reporter.unhandledRejection(aggregate);
    expect(h.lines[0]).toContain("first inner");
    expect(h.lines[0]).toContain("second inner");
    expect(h.lines[0]).toContain(inner.stack as string);

    const loop = new Error("points at itself") as Error & { cause?: unknown };
    loop.cause = loop;
    await expect(reporter.unhandledRejection(loop)).resolves.toBeUndefined();
    expect(h.lines[1]).toContain("points at itself");
  });

  it("describeFault and formatFault: the same fault with another id has the same fingerprint; another fault has another", () => {
    const a = describeFault("UNHANDLED_REJECTION", prismaFault(ID_A));
    const b = describeFault("UNHANDLED_REJECTION", prismaFault(ID_B));
    const c = describeFault("UNHANDLED_REJECTION", new Error("something else"));
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).not.toBe(c.fingerprint);
    expect(describeFault("UNCAUGHT_EXCEPTION", prismaFault(ID_A)).fingerprint).not.toBe(a.fingerprint);
    expect(a.chain).toHaveLength(3);
    expect(formatFault(a)).toContain(ID_A);
  });
});

describe("the process-wide catch raises an alert", () => {
  it("writes one audit row with no Company, for platform staff, carrying the whole chain", async () => {
    const { reporter } = harness();
    const fault = prismaFault(ID_A);
    await reporter.unhandledRejection(fault);

    expect(h.rows).toHaveLength(1);
    const row = h.rows[0];
    expect(row.action).toBe("PROCESS_FAULT");
    expect(row.entityType).toBe("PROCESS");
    expect(row.entityId).toBe("UNHANDLED_REJECTION");
    // No Company: a Company's own audit screen filters by its companyId and never shows this row.
    expect(row.companyId).toBeUndefined();
    expect(row.userId).toBeUndefined();
    expect(row.description.startsWith(`${TAG} UNHANDLED_REJECTION PrismaClientKnownRequestError (P2034)`)).toBe(true);
    expect(row.metadata.type).toBe("OCCURRENCE");
    expect(row.metadata.request).toBe(NO_REQUEST_CONTEXT);
    expect(row.metadata.chain).toHaveLength(3);
    expect(row.metadata.chain[0]).toMatchObject({ name: "PrismaClientKnownRequestError", code: "P2034", stack: fault.stack });
    expect(row.metadata.chain[0].meta).toContain("invoiceNumber");
    expect(row.metadata.chain[0].extra.clientVersion).toBe("6.19.0");
    expect(row.metadata.chain[1].name).toBe("MongoServerSelectionError");
    expect(row.metadata.chain[2]).toMatchObject({ code: "ECONNRESET", message: "socket hang up" });
    // storable as it stands: JSON in, JSON out, nothing lost
    expect(JSON.parse(JSON.stringify(row.metadata))).toEqual(row.metadata);
  });

  it("survives its own alert failing: nothing is thrown, the fault is still logged, and a second tagged line says the row was not written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined); // the audit writer's own line
    h.failCreate = true;
    const { reporter } = harness();
    await expect(reporter.unhandledRejection(prismaFault(ID_A))).resolves.toBeUndefined();

    expect(h.rows).toHaveLength(0);
    expect(h.lines).toHaveLength(2);
    expect(h.lines[0]).toContain("PrismaClientKnownRequestError");
    expect(h.lines[1].startsWith(`${TAG} NOT RECORDED (the alert row could not be written: Error: alert store down)`)).toBe(true);
    expect(h.lines[1]).toContain("UNHANDLED_REJECTION PrismaClientKnownRequestError");

    // and it does not loop: the alert's failure raised no further alert and no further line
    h.failCreate = false;
    expect(h.rows).toHaveLength(0);
    expect(h.lines).toHaveLength(2);
  });

  it("survives a writer that throws synchronously, a writer that rejects with a non-Error, and a logger that throws", async () => {
    const seen: string[] = [];
    const syncThrow = createProcessFaultReporter({
      writeAlert: () => {
        throw new Error("sync writer fault");
      },
      log: (text) => seen.push(text),
      schedule: () => undefined,
    });
    await expect(syncThrow.unhandledRejection(new Error("a"))).resolves.toBeUndefined();
    expect(seen[1]).toContain("NOT RECORDED (the alert row could not be written: Error: sync writer fault)");

    const oddReject = createProcessFaultReporter({ writeAlert: () => Promise.reject("just a string"), log: (text) => seen.push(text), schedule: () => undefined });
    await expect(oddReject.unhandledRejection(new Error("b"))).resolves.toBeUndefined();
    expect(seen[3]).toContain("NOT RECORDED (the alert row could not be written: just a string)");

    // The logger itself is down: the console is the last resort, and the alert is still written.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    h.loggerThrows = true;
    const { reporter } = harness();
    await expect(reporter.unhandledRejection(new Error("logger is down too"))).resolves.toBeUndefined();
    expect(consoleError.mock.calls.some((call) => String(call[0]).includes("logger is down too"))).toBe(true);
    expect(h.rows).toHaveLength(1);
  });
});

describe("a storm cannot flood the log or the alert store", () => {
  it("repeats of one fault inside the window are counted, not written again; the count is logged and alerted when the window ends", async () => {
    const { reporter, scheduled, advance } = harness();
    await reporter.unhandledRejection(prismaFault(ID_A));
    for (let i = 0; i < 4; i++) {
      advance(1_000);
      await reporter.unhandledRejection(prismaFault(i % 2 ? ID_A : ID_B)); // the id differs, the fault is the same
    }

    // The first occurrence is there in full; the four repeats wrote nothing yet.
    expect(h.lines).toHaveLength(1);
    expect(h.lines[0]).toContain(ID_A);
    expect(h.rows).toHaveLength(1);
    // One timer for the window's end, not one per fault.
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].ms).toBe(60_000);

    // The window ends: the timer fires.
    advance(60_000);
    scheduled[0].fn();
    await reporter.flush();

    expect(h.lines).toHaveLength(2);
    expect(h.lines[1].startsWith(`${TAG} REPEATED 4 more time(s) in 60s, counted and not written again: UNHANDLED_REJECTION PrismaClientKnownRequestError`)).toBe(true);
    expect(h.rows).toHaveLength(2);
    expect(h.rows[1].metadata).toMatchObject({ type: "SUMMARY", repeats: 4, windowMs: 60_000 });
    expect(h.rows[1].metadata.fingerprint).toBe(h.rows[0].metadata.fingerprint);

    // After the window the same fault is a first occurrence again: full log, full row.
    await reporter.unhandledRejection(prismaFault(ID_A));
    expect(h.lines).toHaveLength(3);
    expect(h.lines[2]).toContain("stack:");
    expect(h.rows).toHaveLength(3);
    expect(h.rows[2].metadata.type).toBe("OCCURRENCE");
  });

  it("with no timer at all, the count is still reported: by the next fault after the window", async () => {
    const { reporter, advance } = harness();
    await reporter.unhandledRejection(prismaFault(ID_A));
    await reporter.unhandledRejection(prismaFault(ID_A));
    await reporter.unhandledRejection(prismaFault(ID_A));
    advance(61_000);
    await reporter.unhandledRejection(prismaFault(ID_A));

    expect(h.rows.map((r) => r.metadata.type)).toEqual(["OCCURRENCE", "SUMMARY", "OCCURRENCE"]);
    expect(h.rows[1].metadata.repeats).toBe(2);
    expect(h.lines.filter((l) => l.includes("REPEATED 2 more time(s)"))).toHaveLength(1);
  });

  it("a fault that happened once leaves no summary", async () => {
    const { reporter, advance } = harness();
    await reporter.unhandledRejection(prismaFault(ID_A));
    advance(61_000);
    await reporter.flush();
    expect(h.lines).toHaveLength(1);
    expect(h.rows).toHaveLength(1);
  });

  it("different faults are each reported in full; beyond the limit each still gets a log line, and the number is alerted", async () => {
    const { reporter } = harness({ maxDistinct: 2 });
    await reporter.unhandledRejection(new Error("fault one"));
    await reporter.unhandledRejection(new TypeError("fault two"));
    await reporter.unhandledRejection(new RangeError("fault three"));
    await reporter.unhandledRejection(new RangeError("fault three"));

    expect(h.rows).toHaveLength(2);
    expect(h.lines).toHaveLength(4);
    expect(h.lines[2]).toContain("(no alert row: more than 2 different faults in this window) UNHANDLED_REJECTION RangeError: fault three");
    expect(h.lines[3]).toContain("RangeError: fault three");

    await reporter.flush(true);
    expect(h.rows).toHaveLength(3);
    expect(h.rows[2].metadata).toMatchObject({ type: "SUMMARY", beyondMaxDistinct: 2, maxDistinct: 2 });
    expect(h.lines[4]).toContain("2 further fault(s)");
  });
});

describe("the handlers are installed once, and the two events end differently", () => {
  function fakeProcess() {
    const rejectionListeners: Array<(reason: unknown) => void> = [];
    const exceptionListeners: Array<(error: Error, origin: string) => void> = [];
    const exits: number[] = [];
    const hooks: ProcessFaultHooks = {
      onUnhandledRejection: (listener) => {
        rejectionListeners.push(listener);
      },
      onUncaughtException: (listener) => {
        exceptionListeners.push(listener);
      },
      exit: (code) => {
        exits.push(code);
      },
    };
    return { hooks, rejectionListeners, exceptionListeners, exits };
  }
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

  it("installs each listener exactly once; a second call installs nothing", () => {
    const p = fakeProcess();
    expect(installProcessFaultHandlers({ hooks: p.hooks, schedule: () => undefined })).toBe(true);
    expect(installProcessFaultHandlers({ hooks: p.hooks, schedule: () => undefined })).toBe(false);
    expect(p.rejectionListeners).toHaveLength(1);
    expect(p.exceptionListeners).toHaveLength(1);
  });

  it("an unhandled rejection: logged, alerted, and the process is NOT ended", async () => {
    const p = fakeProcess();
    let stopped = 0;
    installProcessFaultHandlers({ hooks: p.hooks, schedule: () => undefined, stopAccepting: () => stopped++ });
    expect(() => p.rejectionListeners[0](prismaFault(ID_A))).not.toThrow();
    await settle();

    expect(h.lines).toHaveLength(1);
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0].entityId).toBe("UNHANDLED_REJECTION");
    expect(p.exits).toEqual([]);
    expect(stopped).toBe(0);
  });

  it("an uncaught exception: logged, the listener closed, alerted, then exit 1", async () => {
    const p = fakeProcess();
    const order: string[] = [];
    const alerts: ProcessFaultAlert[] = [];
    installProcessFaultHandlers({
      hooks: { ...p.hooks, exit: (code) => order.push(`exit ${code}`) },
      schedule: () => undefined,
      stopAccepting: () => order.push("stopAccepting"),
      log: () => order.push("log"),
      writeAlert: async (alert) => {
        order.push("alert");
        alerts.push(alert);
      },
    });
    p.exceptionListeners[0](new Error("thrown outside any promise"), "uncaughtException");
    await settle();

    expect(order).toEqual(["stopAccepting", "log", "alert", "exit 1"]);
    expect(alerts[0].kind).toBe("UNCAUGHT_EXCEPTION");
    expect(alerts[0].metadata.origin).toBe("uncaughtException");
    expect(alerts[0].description).toContain("thrown outside any promise");
  });

  it("an uncaught exception still exits when the alert fails, when the alert never settles, and when closing the listener throws", async () => {
    // the alert fails
    const failed = fakeProcess();
    installProcessFaultHandlers({ hooks: failed.hooks, schedule: () => undefined, log: () => undefined, writeAlert: () => Promise.reject(new Error("alert store down")) });
    failed.exceptionListeners[0](new Error("x"), "uncaughtException");
    await settle();
    expect(failed.exits).toEqual([1]);

    // the alert never settles: the timer is what ends the process
    resetProcessFaultHandlersForTests();
    const hung = fakeProcess();
    const timers: Array<{ fn: () => void; ms: number }> = [];
    installProcessFaultHandlers({
      hooks: hung.hooks,
      schedule: (fn, ms) => {
        timers.push({ fn, ms });
      },
      exitAfterMs: 3_000,
      log: () => undefined,
      writeAlert: () => new Promise(() => undefined),
    });
    hung.exceptionListeners[0](new Error("y"), "uncaughtException");
    await settle();
    expect(hung.exits).toEqual([]);
    const exitTimer = timers.find((t) => t.ms === 3_000);
    expect(exitTimer).toBeDefined();
    exitTimer?.fn();
    expect(hung.exits).toEqual([1]);

    // closing the listener throws
    resetProcessFaultHandlersForTests();
    const noisy = fakeProcess();
    installProcessFaultHandlers({
      hooks: noisy.hooks,
      schedule: () => undefined,
      log: () => undefined,
      writeAlert: async () => undefined,
      stopAccepting: () => {
        throw new Error("server was never started");
      },
    });
    expect(() => noisy.exceptionListeners[0](new Error("z"), "uncaughtException")).not.toThrow();
    await settle();
    expect(noisy.exits).toEqual([1]);
  });
});

describe("where the handlers live (read from the source)", () => {
  const SRC = path.resolve(__dirname, "..");
  const productionFiles = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === "test-support" ? [] : productionFiles(full);
      return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [full] : [];
    });
  const rel = (file: string) => path.relative(SRC, file).split(path.sep).join("/");

  it("src/index.ts installs them exactly once, and no other production file calls the installer", () => {
    const callers = productionFiles(SRC)
      .map((file) => ({ file: rel(file), calls: (fs.readFileSync(file, "utf8").match(/\binstallProcessFaultHandlers\(/g) ?? []).length }))
      .filter((f) => f.calls > 0 && f.file !== "lib/process-fault.ts");
    expect(callers).toEqual([{ file: "index.ts", calls: 1 }]);
  });

  it("the policy is one file: nothing else in src listens for unhandledRejection or uncaughtException", () => {
    const listeners = productionFiles(SRC)
      .filter((file) => /["'`](unhandledRejection|uncaughtException)["'`]/.test(fs.readFileSync(file, "utf8")))
      .map(rel);
    expect(listeners).toEqual(["lib/process-fault.ts"]);
  });

  it("the tag is the fixed, searchable one", () => {
    expect(PROCESS_FAULT_TAG).toBe(TAG);
  });
});
