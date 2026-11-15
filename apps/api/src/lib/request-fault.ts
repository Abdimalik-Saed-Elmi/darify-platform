/**
 * THE FAULT THAT IS CAUGHT AT THE EDGE OF A REQUEST (the owner's phase 4, 15 November 2026).
 *
 *   "Five places leave a request hanging when an error escapes. The request must end — with a
 *    refusal the client can read — and the escape must reach the alarm store."
 *
 * WHY THIS FILE EXISTS. Express 4 does not follow a handler's promise, and this codebase installs
 * no error middleware. When an `await` rejects where no `try` covers it, the client is sent
 * nothing at all: it waits for the proxy's timeout. The process-wide catch
 * (`src/lib/process-fault.ts`) sees the rejection and writes the platform alarm, but it cannot
 * answer the request — it does not know which request it was.
 *
 * So the edge has to catch it. And catching it has a cost that must be paid in the same breath:
 * **a caught fault is one the process-wide catch will never see.** Catching without raising would
 * make the system quieter, which is the opposite of what this phase is for. Every use of this file
 * therefore does two things: it answers the request, and it writes the same kind of row, into the
 * same store, that the escape would have written.
 *
 * WHERE THE ROW GOES, AND WHY NOT TO THE COMPANY. It is an `AuditLog` row with action
 * `PROCESS_FAULT` and no `companyId` — the platform's alarm store, which ruling B put on a screen.
 * A fault like this is a technical failure (a database read, a browser session), its text can carry
 * record ids and stack frames, and ruling B's own rule is that a company's administrator sees only
 * that company's alarms. A company screen is the wrong place for it even when the company is known.
 *
 * WHAT THE CLIENT IS TOLD. One sentence, the same for every fault, with no internals in it. The
 * detail is in the log and in the alarm row, where staff read it.
 *
 * RAISING NEVER THROWS. Every path is inside a try. If the row cannot be written, a second tagged
 * line says so and the request is still answered.
 */
import { createAuditLog } from "@/lib/audit-log-writer";
import { PROCESS_FAULT_AUDIT_ACTION, PROCESS_FAULT_AUDIT_ENTITY, redactText } from "@/lib/process-fault";
import logger from "@/utils/logger";

/** Fixed and searchable, like the books' and the process's own tags. */
export const REQUEST_FAULT_TAG = "[REQUEST_FAULT]";

/** The `entityId` of the alarm row, which is what the platform alarm screen shows as its heading. */
export const REQUEST_FAULT_KIND = "CAUGHT_REQUEST_FAULT";

/** What the client reads. No internals, and it says what it does not know. */
export const REQUEST_FAULT_MESSAGE =
  "Something failed on our side and this request was stopped. It has been raised as an alarm for staff. Nothing you typed was saved by this request.";

/** The status of a fault. A fault is not a refusal: a refusal has its own status and its own words. */
export const REQUEST_FAULT_STATUS = 500;

interface Named {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  stack?: unknown;
}

const text = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  try {
    return String(value);
  } catch {
    return "<unreadable>";
  }
};

/** The first stack frame that belongs to this codebase: a Prisma error's own first frame is Prisma's. */
const ownFrame = (stack: string): string => {
  const frames = stack
    .split("\n")
    .filter((line) => /^\s*at\s/.test(line))
    .map((line) => line.trim());
  return frames.find((frame) => !/node_modules|node:internal|\(node:/.test(frame)) ?? frames[0] ?? "";
};

export interface RequestFaultFacts {
  /** The place, as a person would name it: `requireManagerScope`, `POST /admin/settings/whatsapp/web/connect`. */
  where: string;
  name: string;
  code: string;
  message: string;
  frame: string;
  /** The one line that is logged and stored. */
  headline: string;
}

/** What is known about the fault, redacted, as plain text. Never throws. */
export function describeRequestFault(where: string, fault: unknown): RequestFaultFacts {
  const error = (fault ?? {}) as Named;
  const name = text(error.name) || (fault instanceof Error ? "Error" : typeof fault);
  const code = text(error.code);
  const message = redactText(text(error.message) || text(fault));
  const frame = redactText(ownFrame(text(error.stack)));
  return {
    where,
    name,
    code,
    message,
    frame,
    headline: `${REQUEST_FAULT_TAG} ${where} failed: ${name}${code ? ` (${code})` : ""}: ${message}${frame ? ` | ${frame}` : ""}`,
  };
}

export interface ReportRequestFaultOptions {
  /** Where the alarm row goes. Default: the platform alarm row. Tests pass their own. */
  writeAlert?: (facts: RequestFaultFacts) => Promise<unknown>;
  /** Default: the logger's highest level. */
  log?: (message: string) => void;
}

const defaultWriteAlert = (facts: RequestFaultFacts): Promise<unknown> =>
  createAuditLog({
    action: PROCESS_FAULT_AUDIT_ACTION,
    entityType: PROCESS_FAULT_AUDIT_ENTITY,
    entityId: REQUEST_FAULT_KIND,
    description: facts.headline.slice(0, 2_000),
    metadata: { where: facts.where, name: facts.name, code: facts.code, frame: facts.frame },
  });

/**
 * Log the fault and write the alarm row. **Never throws, and never rejects**, so a caller can
 * await it on the way to answering the request.
 */
export async function reportRequestFault(
  where: string,
  fault: unknown,
  options: ReportRequestFaultOptions = {},
): Promise<RequestFaultFacts> {
  const log = options.log ?? ((message: string) => logger.error(message));
  const facts = describeRequestFault(where, fault);
  try {
    log(facts.headline);
    const stack = text(((fault ?? {}) as Named).stack);
    if (stack) log(`${REQUEST_FAULT_TAG}   stack: ${redactText(stack)}`);
  } catch {
    // The logger itself threw. The row below is the durable half and is attempted anyway.
  }
  try {
    await (options.writeAlert ?? defaultWriteAlert)(facts);
  } catch (alertError) {
    try {
      log(`${REQUEST_FAULT_TAG} NOT RECORDED (${text((alertError as Named)?.message) || "the alarm row could not be written"}): ${facts.headline}`);
    } catch {
      // Nothing is left to try. The request is still answered by the caller.
    }
  }
  return facts;
}

/** The minimum of a response this file needs, so a test can pass a plain object. */
export interface FaultAnswerable {
  headersSent?: boolean;
  status: (code: number) => { json: (body: unknown) => unknown };
}

/**
 * Raise the alarm, then **answer the request**: the whole point of this phase. A response that has
 * already been sent is left alone (the fault is still raised), because a second write would throw
 * inside the very catch that exists to stop a throw.
 */
export async function answerRequestFault(
  res: FaultAnswerable,
  where: string,
  fault: unknown,
  options: ReportRequestFaultOptions = {},
): Promise<void> {
  await reportRequestFault(where, fault, options);
  if (res.headersSent) return;
  try {
    res.status(REQUEST_FAULT_STATUS).json({ success: false, error: REQUEST_FAULT_MESSAGE });
  } catch {
    // The connection is gone. The alarm row is written, which is what outlives the request.
  }
}
