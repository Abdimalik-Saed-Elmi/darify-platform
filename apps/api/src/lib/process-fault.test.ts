import fs from "fs";
import path from "path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
  flushProcessFaults,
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
  it("repeats of one fault inside the window write no alert row again, but EACH has its own log line; the count is logged and alerted when the window ends", async () => {
    const { reporter, scheduled, advance } = harness();
    await reporter.unhandledRejection(prismaFault(ID_A));
    for (let i = 0; i < 4; i++) {
      advance(1_000);
      await reporter.unhandledRejection(prismaFault(i % 2 ? ID_A : ID_B)); // the id differs, the fault is the same
    }

    // The first occurrence is there in full, once. One row only.
    expect(h.lines[0]).toContain(ID_A);
    expect(h.lines.filter((l) => l.includes("stack:"))).toHaveLength(1);
    expect(h.rows).toHaveLength(1);
    // Ledger review M1: a repeat is never only a "+1". Each has one line, with ITS id.
    expect(h.lines).toHaveLength(5);
    const repeats = h.lines.slice(1);
    repeats.forEach((line, i) => {
      expect(line.startsWith(`${TAG} REPEAT ${i + 1} at=2026-11-13T10:00:0${i + 1}.000Z`)).toBe(true);
      expect(line).toContain(`Invoice ${i % 2 ? ID_A : ID_B} could not be written: transaction 4711 aborted`);
      // the cause chain's names and codes, and where it was thrown
      expect(line).toContain("chain: PrismaClientKnownRequestError(P2034) <- MongoServerSelectionError <- Error(ECONNRESET)");
      expect(line).toMatch(/\| at .*process-fault\.test\.ts/);
      expect(line.split("\n")).toHaveLength(1);
    });
    // One timer for the window's end, not one per fault.
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].ms).toBe(60_000);

    // The window ends: the timer fires.
    advance(60_000);
    scheduled[0].fn();
    await reporter.flush();

    expect(h.lines).toHaveLength(6);
    expect(h.lines[5].startsWith(`${TAG} REPEATED 4 more time(s) since 2026-11-13T10:00:00.000Z (window 60s)`)).toBe(true);
    expect(h.lines[5]).toContain("UNHANDLED_REJECTION PrismaClientKnownRequestError");
    expect(h.rows).toHaveLength(2);
    expect(h.rows[1].metadata).toMatchObject({ type: "SUMMARY", repeats: 4, windowMs: 60_000 });
    expect(h.rows[1].metadata.fingerprint).toBe(h.rows[0].metadata.fingerprint);

    // After the window the same fault is a first occurrence again: full log, full row.
    await reporter.unhandledRejection(prismaFault(ID_A));
    expect(h.lines).toHaveLength(7);
    expect(h.lines[6]).toContain("stack:");
    expect(h.rows).toHaveLength(3);
    expect(h.rows[2].metadata.type).toBe("OCCURRENCE");
  });

  it("a repeat's line is bounded in length, and says so", async () => {
    const { reporter } = harness();
    const long = (id: string) => Object.assign(new Error(`Invoice ${id} failed: ${"x".repeat(5_000)}`), { stack: "Error: long\n    at post (C:/app/src/services/books/books.service.ts:10:5)" });
    await reporter.unhandledRejection(long(ID_A));
    await reporter.unhandledRejection(long(ID_B));
    expect(h.lines).toHaveLength(2);
    expect(h.lines[1]).toContain(ID_B);
    expect(h.lines[1].length).toBeLessThan(2_000);
    expect(h.lines[1]).toContain("more characters, in full in the first occurrence's block");
  });

  it("faults that only look alike are NOT merged: another cause under the same wrapper, another call site behind Prisma's shared first frame", async () => {
    const { reporter } = harness();
    // The same wrapper error thrown from the same line, over two different causes.
    const wrapped = (cause: Error) => Object.assign(new Error("Posting failed"), { stack: "Error: Posting failed\n    at wrap (C:/app/src/services/books/books.service.ts:50:9)", cause });
    await reporter.unhandledRejection(wrapped(Object.assign(new Error("write conflict"), { code: "P2034" })));
    await reporter.unhandledRejection(wrapped(Object.assign(new Error("unique constraint"), { code: "P2002" })));
    expect(h.rows).toHaveLength(2);
    expect(h.rows[0].metadata.fingerprint).not.toBe(h.rows[1].metadata.fingerprint);

    // Two Prisma errors: the same first frame (Prisma's own), the same message once numbers are ignored, two call sites.
    const prismaAt = (ownFrame: string) =>
      Object.assign(new Error("Invalid `prisma.invoice.update()` invocation in line 10"), {
        name: "PrismaClientKnownRequestError",
        code: "P2025",
        stack: `PrismaClientKnownRequestError: Invalid\n    at $n.handleRequestError (C:/app/node_modules/@prisma/client/runtime/library.js:121:7315)\n    at async ${ownFrame}`,
      });
    await reporter.unhandledRejection(prismaAt("recordPayment (C:/app/src/services/financial/payment.service.ts:88:3)"));
    await reporter.unhandledRejection(prismaAt("voidInvoice (C:/app/src/services/financial/invoice.service.ts:412:3)"));
    expect(h.rows).toHaveLength(4);
    // and the same call site again IS a repeat: one line, no row
    await reporter.unhandledRejection(prismaAt("recordPayment (C:/app/src/services/financial/payment.service.ts:88:3)"));
    expect(h.rows).toHaveLength(4);
    expect(h.lines[h.lines.length - 1]).toContain("| at async recordPayment (C:/app/src/services/financial/payment.service.ts:88:3)");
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

  it("a fault's own log line never waits for the alert store (ledger re-check N1): its window ended, the summary row never settles, the fault is logged at once", async () => {
    const lines: string[] = [];
    const alerts: string[] = [];
    let nowMs = Date.parse("2026-11-13T10:00:00.000Z");
    let hang = false;
    const reporter = createProcessFaultReporter({
      now: () => nowMs,
      schedule: () => undefined,
      log: (text) => lines.push(text),
      // once `hang` is set, the alert store is down: a write never comes back
      writeAlert: (alert) => {
        alerts.push(alert.type);
        return hang ? new Promise(() => undefined) : Promise.resolve();
      },
    });
    await reporter.unhandledRejection(prismaFault(ID_A));
    await reporter.unhandledRejection(prismaFault(ID_A));
    expect(lines).toHaveLength(2);

    // The window ends, the database goes down, and the same fault comes again for another record.
    nowMs += 61_000;
    hang = true;
    void reporter.unhandledRejection(prismaFault(ID_B));

    // Synchronously, before anything is awaited: the old window's count, then the new fault in full.
    expect(lines).toHaveLength(4);
    expect(lines[2]).toContain("REPEATED 1 more time(s)");
    expect(lines[3].startsWith(`${TAG} UNHANDLED_REJECTION PrismaClientKnownRequestError (P2034): Invoice ${ID_B}`)).toBe(true);
    expect(lines[3]).toContain("stack:");
    // Both rows were attempted, neither was waited for.
    expect(alerts).toEqual(["OCCURRENCE", "SUMMARY", "OCCURRENCE"]);

    // And while those writes hang, the next one is still a logged repeat of the NEW window.
    void reporter.unhandledRejection(prismaFault(ID_A));
    expect(lines).toHaveLength(5);
    expect(lines[4].startsWith(`${TAG} REPEAT 1 `)).toBe(true);
    expect(lines[4]).toContain(ID_A);
  });

  it("the same holds when the limit of different faults is reached: the next fault is logged in full at once, with the store down", async () => {
    const lines: string[] = [];
    const reporter = createProcessFaultReporter({ schedule: () => undefined, log: (text) => lines.push(text), writeAlert: () => new Promise(() => undefined), maxDistinct: 1 });
    void reporter.unhandledRejection(new Error("fault one"));
    void reporter.unhandledRejection(new TypeError("fault two"));
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith(`${TAG} UNHANDLED_REJECTION TypeError: fault two`)).toBe(true);
    expect(lines[1]).toContain("stack: TypeError: fault two");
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
    // Ledger review L3: beyond the limit the log is still the full block; only the row is withheld.
    expect(h.lines[2].startsWith(`${TAG} UNHANDLED_REJECTION RangeError: fault three`)).toBe(true);
    expect(h.lines[2]).toContain("stack: RangeError: fault three");
    expect(h.lines[2]).toContain("(no alert row: more than 2 different faults in this window");
    expect(h.lines[3]).toContain("RangeError: fault three");

    await reporter.flush(true);
    expect(h.rows).toHaveLength(3);
    expect(h.rows[2].metadata).toMatchObject({ type: "SUMMARY", beyondMaxDistinct: 2, maxDistinct: 2 });
    expect(h.lines[4]).toContain("2 further fault(s)");
  });
});

describe("credentials are the one thing not written (ledger review M3)", () => {
  const API_KEY = "API-9f8e7d6c5b4a";
  const MERCHANT = "M0912345";
  const API_USER = "1007654";
  const WALLET = "252615550123";
  const SMS_PASSWORD = "hunter2-sms";
  const BEARER = "eyJhbGciOiJIUzI1NiJ9.payload.sig";

  /** Shaped like an axios 1.x AxiosError for the WaafiPay purchase call (waafipay.service.ts). */
  function waafiAxiosError(): Error {
    const body = {
      schemaVersion: "1.0",
      serviceName: "API_PURCHASE",
      serviceParams: { merchantUid: MERCHANT, apiUserId: API_USER, apiKey: API_KEY, payerInfo: { accountNo: WALLET }, transactionInfo: { referenceId: "REF-77", amount: "12.50" } },
    };
    return Object.assign(new Error("Request failed with status code 502"), {
      name: "AxiosError",
      code: "ERR_BAD_RESPONSE",
      isAxiosError: true,
      config: { method: "post", url: "https://api.waafipay.net/asm", timeout: 30_000, headers: { Authorization: `Bearer ${BEARER}`, "Content-Type": "application/json" }, data: JSON.stringify(body) },
      request: { _header: `POST /asm HTTP/1.1\r\nAuthorization: Bearer ${BEARER}\r\n`, socket: { remoteAddress: "10.0.0.1" } },
      response: { status: 502, statusText: "Bad Gateway", headers: { "set-cookie": ["session=abc123"] }, data: { responseMsg: "RCS_GATEWAY_DOWN", params: { accountNo: WALLET, state: "FAILED" } } },
    });
  }
  const SECRETS = [API_KEY, MERCHANT, API_USER, WALLET, BEARER, "abc123"];

  it("an axios error: the request body, the headers and the request object are in neither the log nor the row; what failed still is", async () => {
    const { reporter } = harness();
    await reporter.unhandledRejection(waafiAxiosError());
    await reporter.unhandledRejection(waafiAxiosError()); // and the repeat's line

    const logged = h.lines.join("\n");
    const stored = JSON.stringify(h.rows);
    for (const secret of SECRETS) {
      expect(logged, `log leaks ${secret}`).not.toContain(secret);
      expect(stored, `row leaks ${secret}`).not.toContain(secret);
    }
    // what is kept: the call that failed and the provider's answer
    for (const text of [logged, stored]) {
      expect(text).toContain("AxiosError");
      expect(text).toContain("ERR_BAD_RESPONSE");
      expect(text).toContain("Request failed with status code 502");
      expect(text).toContain("https://api.waafipay.net/asm");
      expect(text).toContain("RCS_GATEWAY_DOWN");
      expect(text).toContain("Bad Gateway");
      // and it is said that something was dropped, not passed over in silence
      expect(text).toContain("the request headers are dropped; in the body every secret-named value is redacted");
      // Ledger re-check N4: the money context of the failed call is kept: which payment, how much.
      expect(text).toContain("REF-77");
      expect(text).toContain("12.50");
      expect(text).toContain("API_PURCHASE");
      expect(text).toContain("<dropped: the axios request object>");
      expect(text).toContain("<redacted>");
    }
    expect(h.rows).toHaveLength(1);
  });

  it("a secret-named property is redacted at any depth, in an error, in a cause and in a thrown plain object; its name stays", async () => {
    const { reporter } = harness();
    const cause = Object.assign(new Error("token call refused"), { request: { form: { grant_type: "password", username: "sms-user", password: SMS_PASSWORD } } });
    await reporter.unhandledRejection(Object.assign(new Error("SMS not sent"), { apiKey: API_KEY, settings: { waafi: { ApiKey: API_KEY, merchant_uid: MERCHANT, list: [{ access_token: BEARER }] } }, meta: { clientSecret: "s3cr3t-value", modelName: "Sms" }, cause }));
    await reporter.unhandledRejection({ status: 401, credentials: { apiKey: API_KEY }, pin: "pin-9z9z", shipping: "kept", note: "kept too" });

    const logged = h.lines.join("\n");
    const stored = JSON.stringify(h.rows);
    for (const text of [logged, stored]) {
      for (const secret of [API_KEY, MERCHANT, BEARER, SMS_PASSWORD, "s3cr3t-value", "pin-9z9z"]) expect(text).not.toContain(secret);
      for (const kept of ["apiKey", "ApiKey", "merchant_uid", "access_token", "clientSecret", "password", "modelName", "Sms", "sms-user", "shipping", "kept too", "401"]) expect(text).toContain(kept);
    }
  });

  it("a secret written inside a message or a stack is redacted too; ids and ordinary values are not", async () => {
    const { reporter } = harness();
    const fault = new Error(`POST /token failed: grant_type=password&username=sms-user&password=${SMS_PASSWORD} for company ${ID_A}; header Authorization: Bearer ${BEARER}; body {"apiKey":"${API_KEY}","amount":"12.50"}`);
    await reporter.unhandledRejection(fault);
    await reporter.unhandledRejection(`apiKey: '${API_KEY}' rejected, footprint: 12`);

    const logged = h.lines.join("\n");
    const stored = JSON.stringify(h.rows);
    for (const text of [logged, stored]) {
      for (const secret of [SMS_PASSWORD, BEARER, API_KEY]) expect(text).not.toContain(secret);
      for (const kept of [ID_A, "username=sms-user", "12.50", "footprint: 12", "password=<redacted>"]) expect(text).toContain(kept);
    }
  });
});

describe("nothing is cut without saying so (ledger review L1)", () => {
  it("a cause chain deeper than the limit ends with a link that says how much is not shown", () => {
    let fault: Error = new Error("level 0");
    for (let i = 1; i <= 14; i++) fault = Object.assign(new Error(`level ${i}`), { cause: fault });
    const d = describeFault("UNHANDLED_REJECTION", fault);
    const last = d.chain[d.chain.length - 1];
    expect(last.name).toBe("(cut short)");
    expect(last.message).toContain("NOT shown");
    expect(formatFault(d)).toContain("(cut short)");
  });

  it("an inner error's own cause is followed", () => {
    const inner = Object.assign(new Error("inner"), { cause: new Error("the inner error's cause") });
    const d = describeFault("UNHANDLED_REJECTION", Object.assign(new Error("all failed"), { errors: [inner] }));
    expect(d.chain.map((l) => l.message)).toEqual(["all failed", "inner", "the inner error's cause"]);
  });
});

describe("what a window still holds is reported before the process exits (ledger review M2)", () => {
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  function install(extra: Record<string, unknown> = {}) {
    const rejectionListeners: Array<(reason: unknown) => void> = [];
    const exceptionListeners: Array<(error: Error, origin: string) => void> = [];
    const order: string[] = [];
    let failed = 0;
    const alerts: ProcessFaultAlert[] = [];
    const timers: Array<{ fn: () => void; ms: number }> = [];
    installProcessFaultHandlers({
      hooks: {
        onUnhandledRejection: (l) => {
          rejectionListeners.push(l);
        },
        onUncaughtException: (l) => {
          exceptionListeners.push(l);
        },
        exit: (code) => {
          order.push(`exit ${code}`);
        },
        markFailed: () => {
          failed++;
        },
      },
      schedule: (fn, ms) => {
        timers.push({ fn, ms });
      },
      log: (text) => order.push(`log ${text.split("\n")[0]}`),
      writeAlert: async (alert) => {
        order.push(`alert ${alert.type} ${alert.kind}`);
        alerts.push(alert);
      },
      ...extra,
    });
    return { rejectionListeners, exceptionListeners, order, alerts, timers, failedCount: () => failed };
  }

  it("a storm, then the uncaught exception it leads to: the count is logged and alerted before exit 1", async () => {
    const p = install();
    for (let i = 0; i < 4; i++) p.rejectionListeners[0](prismaFault(i % 2 ? ID_A : ID_B));
    await settle();
    p.order.length = 0;

    p.exceptionListeners[0](new Error("then it fell over"), "uncaughtException");
    await settle();

    expect(p.failedCount()).toBe(1); // the exit code is 1 whatever ends the process (L2)
    expect(p.order).toHaveLength(5);
    expect(p.order[0]).toContain("UNCAUGHT_EXCEPTION Error: then it fell over");
    expect(p.order[1]).toBe("alert OCCURRENCE UNCAUGHT_EXCEPTION");
    expect(p.order[2]).toContain("REPEATED 3 more time(s)");
    expect(p.order[3]).toBe("alert SUMMARY UNHANDLED_REJECTION");
    expect(p.order[4]).toBe("exit 1");
    expect(p.alerts[p.alerts.length - 1].metadata.repeats).toBe(3);
  });

  it("flushProcessFaults (what SIGTERM and SIGINT call): the count is logged and alerted, without waiting for the window", async () => {
    const p = install();
    for (let i = 0; i < 3; i++) p.rejectionListeners[0](prismaFault(ID_A));
    await settle();
    p.order.length = 0;

    await expect(flushProcessFaults()).resolves.toBeUndefined();
    expect(p.order).toHaveLength(2);
    expect(p.order[0]).toContain("REPEATED 2 more time(s)");
    expect(p.order[1]).toBe("alert SUMMARY UNHANDLED_REJECTION");
    // nothing is reported twice
    await flushProcessFaults();
    expect(p.order).toHaveLength(2);
  });

  it("every count is in the log before the first row is written, and a row that never settles cannot hold the shutdown", async () => {
    const hung = { writes: 0 };
    const p = install({
      writeAlert: () => {
        hung.writes++;
        return new Promise(() => undefined);
      },
      exitAfterMs: 3_000,
    });
    // each pair comes from one line, as a repeat does: the same fault is the same throw site
    const one = () => new Error("fault one");
    const two = () => new TypeError("fault two");
    p.rejectionListeners[0](one());
    p.rejectionListeners[0](one());
    p.rejectionListeners[0](two());
    p.rejectionListeners[0](two());
    await settle();
    p.order.length = 0;

    let done = false;
    const flushing = flushProcessFaults().then(() => {
      done = true;
    });
    await settle();
    // both counts are logged although the first row is still being written
    expect(p.order.filter((l) => l.includes("REPEATED 1 more time(s)"))).toHaveLength(2);
    expect(done).toBe(false);
    // the bound: the timer the flush set for itself
    const bound = p.timers.filter((t) => t.ms === 3_000);
    expect(bound.length).toBeGreaterThan(0);
    bound.forEach((t) => t.fn());
    await flushing;
    expect(done).toBe(true);
  });

  it("flushProcessFaults does nothing, and does not throw, when the handlers were never installed", async () => {
    await expect(flushProcessFaults()).resolves.toBeUndefined();
    expect(h.lines).toHaveLength(0);
    expect(h.rows).toHaveLength(0);
  });

  it("src/index.ts: SIGTERM and SIGINT both flush before they disconnect and exit", () => {
    const text = fs.readFileSync(path.resolve(__dirname, "..", "index.ts"), "utf8");
    for (const signal of ["SIGTERM", "SIGINT"]) {
      const start = text.indexOf(`process.on("${signal}"`);
      expect(start).toBeGreaterThan(-1);
      const body = text.slice(start, text.indexOf("\n});", start));
      const flush = body.indexOf("await flushProcessFaults();");
      const disconnect = body.indexOf("await prisma.$disconnect();");
      const exit = body.indexOf("process.exit(0);");
      expect(flush).toBeGreaterThan(-1);
      expect(disconnect).toBeGreaterThan(flush);
      expect(exit).toBeGreaterThan(disconnect);
      expect(body.slice(0, exit)).toContain("} finally {");
    }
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

  /*
   * READ THE TREE ONCE (18 November 2026), because reading it twice refused a landing.
   *
   * Both tests below walked src/ and read EVERY production file, each on its own. That day the first
   * took 6,012ms against vitest's 5,000ms default and failed the static gate - refusing seven
   * commits - while the second, doing the same work, took 2,572ms and passed. Nothing was wrong with
   * the code under test: the same gate had passed 2,759/0 on the identical worktree forty minutes
   * earlier, on a quieter machine.
   *
   * The hook's timeout is explicit and generous for the same reason: its duration is I/O across
   * hundreds of files and says nothing about the invariant being asserted. A gate that fails because
   * a laptop was busy teaches people to re-run it until it goes green, which is the one habit every
   * control in this repository exists to remove.
   */
  let sources: { file: string; text: string }[] = [];
  beforeAll(() => {
    sources = productionFiles(SRC).map((file) => ({ file: rel(file), text: fs.readFileSync(file, "utf8") }));
    expect(sources.length, "the scan found no production files, so neither test below proves anything").toBeGreaterThan(50);
  }, 120_000);

  it("src/index.ts installs them exactly once, and no other production file calls the installer", () => {
    const callers = sources
      .map(({ file, text }) => ({ file, calls: (text.match(/\binstallProcessFaultHandlers\(/g) ?? []).length }))
      .filter((f) => f.calls > 0 && f.file !== "lib/process-fault.ts");
    expect(callers).toEqual([{ file: "index.ts", calls: 1 }]);
  });

  it("the policy is one file: nothing else in src listens for unhandledRejection or uncaughtException", () => {
    const listeners = sources
      .filter(({ text }) => /["'`](unhandledRejection|uncaughtException)["'`]/.test(text))
      .map(({ file }) => file);
    expect(listeners).toEqual(["lib/process-fault.ts"]);
  });

  it("the tag is the fixed, searchable one", () => {
    expect(PROCESS_FAULT_TAG).toBe(TAG);
  });
});
