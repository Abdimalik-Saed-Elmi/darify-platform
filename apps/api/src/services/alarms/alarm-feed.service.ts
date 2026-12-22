/**
 * The alarm screens (the owner's ruling B, 14 November 2026; built 15 November).
 *
 *   "This is not a new feature. It finishes the ruling I gave last night: the catch must *raise an
 *    alert, not swallow quietly*. An alert written into a store that nobody reads is swallowing
 *    with extra steps, so B is the second half of a decision already taken."
 *
 * Two stores already exist and neither was read by anything until now:
 *
 *  - `PostingFailure` — a Company's alarm. Written by `raisePostingFailure` /
 *    `writePostingFailure` whenever a books posting, a WaafiPay settlement, a levy run, an
 *    association reconciliation or a Property Management start change failed in a step that did
 *    not fail the user's request. It carries a `companyId`.
 *  - `AuditLog` rows with action `PROCESS_FAULT` — the platform's alarm. Written by the
 *    process-wide catch (`src/lib/process-fault.ts`) for an escaped promise rejection or an
 *    uncaught exception. It carries NO `companyId`, deliberately: there is no request context in
 *    this codebase, so the Company of the flow that failed is unknown and none is invented.
 *
 * WHAT THIS FILE IS, AND WHAT IT IS NOT. It reads those two stores and records that a human has
 * seen a row. It is deliberately small, because the ruling is: "a way to mark one as seen, and
 * nothing else — no assignment, no comments, no e-mail". Resist adding a workflow here.
 *
 * THE TWO HARD RULES, and where each is enforced:
 *
 *  1. "A company's administrator sees only that company's alarms, never the platform's."
 *     `listCompanyAlarms` takes the companyId as an argument — the controller reads it from the
 *     session, never from the request — and it reads `PostingFailure` only. The platform's store
 *     is a different model and a different function, so a Company's list cannot reach it even by
 *     mistake. `markAlarmSeen` re-reads the alarm and refuses when it belongs to another Company:
 *     an id guessed from elsewhere marks nothing.
 *  2. "An alarm row must never carry another company's data, nor a secret — the redaction list
 *     you already have applies to this screen as it applies to the log."
 *     Every piece of free text leaving here goes through `redactText`, the same function the
 *     process-wide catch uses on the log and on the row it writes. It is applied on READ as well
 *     as on write, because `PostingFailure.errorMessage` is stored raw by a writer older than the
 *     redaction list: a message that reached the store with a key in it is redacted before it
 *     reaches a screen. Nothing else of the row is free text.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import { PROCESS_FAULT_AUDIT_ACTION, redactText } from "@/lib/process-fault";
import { POSTING_FAILURE_OPERATION } from "@/services/books/posting-failure.service";

/** A Company alarm that reports something for staff to decide, not a failure, in its own words. */
const NOT_A_FAILURE: Readonly<Record<string, string>> = {
  [POSTING_FAILURE_OPERATION.RENT_PERIOD_PART_BILLED]: "Rent period billed in part by hand",
};

/** Which store an alarm came from. An alarm's identity is this plus its row id. */
export const ALARM_SOURCE = {
  /** A Company's books / money alarm (`PostingFailure`). */
  POSTING_FAILURE: "POSTING_FAILURE",
  /** The platform's process fault (`AuditLog`, action PROCESS_FAULT). */
  PROCESS_FAULT: "PROCESS_FAULT",
} as const;
export type AlarmSource = (typeof ALARM_SOURCE)[keyof typeof ALARM_SOURCE];

/** The three facts the ruling asks for, plus whether someone has marked it seen. */
export interface AlarmRow {
  id: string;
  source: AlarmSource;
  /** What happened, in one line. */
  what: string;
  /** The rest of what is known, redacted. May be empty. */
  detail: string;
  /** Who or what raised it: the operation that failed, or the kind of process fault. */
  raisedBy: string;
  /** The record it was about, when there is one: "INVOICE 65f…". Empty for a process fault. */
  about: string;
  /** When it happened. */
  at: Date;
  seenAt: Date | null;
  seenById: string | null;
}

export interface AlarmPage {
  rows: AlarmRow[];
  /** Pass as `before` to read the next page; null when there is no next page. */
  nextBefore: string | null;
  /** Alarms in this list that nobody has marked seen. The bell's number. */
  unseen: number;
}

/** The default and the ceiling of one page. A list, not a feed. */
export const ALARM_PAGE_SIZE = 50;
export const ALARM_PAGE_MAX = 200;

const pageSize = (limit: number | undefined): number =>
  Math.min(ALARM_PAGE_MAX, Math.max(1, Math.floor(limit ?? ALARM_PAGE_SIZE)));

const before = (cursor: string | undefined): Date | null => {
  if (!cursor) return null;
  const at = new Date(cursor);
  return Number.isNaN(at.getTime()) ? null : at;
};

/** "INVOICE_SYNC" -> "Invoice sync". The operation names are the vocabulary of the writers. */
const humanise = (value: string): string => {
  const words = value.replace(/_/g, " ").trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : value;
};

type SeenKey = `${AlarmSource}:${string}`;
const seenKey = (source: AlarmSource, alarmId: string): SeenKey => `${source}:${alarmId}`;

/** The seen marks for one page of alarms, in one query. */
async function seenMarks(source: AlarmSource, alarmIds: string[]): Promise<Map<SeenKey, { seenAt: Date; seenById: string }>> {
  if (alarmIds.length === 0) return new Map();
  const marks = await prisma.alarmSeen.findMany({
    where: { source, alarmId: { in: alarmIds } },
    select: { alarmId: true, seenAt: true, seenById: true },
  });
  return new Map(marks.map((m) => [seenKey(source, m.alarmId), { seenAt: m.seenAt, seenById: m.seenById }]));
}

/**
 * One Company's alarms, newest first.
 *
 * `companyId` comes from the session. Nothing in this function widens it: there is no "all
 * companies" branch, and a falsy companyId would read nothing rather than everything.
 */
export async function listCompanyAlarms(args: { companyId: string; limit?: number; before?: string }): Promise<AlarmPage> {
  const take = pageSize(args.limit);
  const cursor = before(args.before);
  const where: Prisma.PostingFailureWhereInput = {
    companyId: args.companyId,
    ...(cursor ? { createdAt: { lt: cursor } } : {}),
  };
  const [found, unseenTotal] = await Promise.all([
    prisma.postingFailure.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: take + 1,
      select: { id: true, operation: true, sourceType: true, sourceId: true, errorName: true, errorMessage: true, createdAt: true },
    }),
    unseenCompanyAlarms(args.companyId),
  ]);
  const page = found.slice(0, take);
  const marks = await seenMarks(ALARM_SOURCE.POSTING_FAILURE, page.map((row) => row.id));
  return {
    rows: page.map((row) => {
      const mark = marks.get(seenKey(ALARM_SOURCE.POSTING_FAILURE, row.id));
      return {
        id: row.id,
        source: ALARM_SOURCE.POSTING_FAILURE,
        what: NOT_A_FAILURE[row.operation] ?? `${humanise(row.operation)} failed: ${row.errorName}`,
        detail: redactText(row.errorMessage ?? ""),
        raisedBy: row.operation,
        about: row.sourceId ? `${row.sourceType} ${row.sourceId}` : row.sourceType,
        at: row.createdAt,
        seenAt: mark?.seenAt ?? null,
        seenById: mark?.seenById ?? null,
      };
    }),
    nextBefore: found.length > take ? page[page.length - 1]!.createdAt.toISOString() : null,
    unseen: unseenTotal,
  };
}

/**
 * The platform's alarms, newest first.
 *
 * `companyId: null` is part of the filter and not only part of the writer's intent: a
 * PROCESS_FAULT row that somehow carried a Company would be a Company's data on the platform's
 * screen, so it is excluded here as well. (A Mongo document written before the field existed has
 * no `companyId` key at all, which is why the filter asks for null **or** unset.)
 */
export async function listPlatformAlarms(args: { limit?: number; before?: string } = {}): Promise<AlarmPage> {
  const take = pageSize(args.limit);
  const cursor = before(args.before);
  const where: Prisma.AuditLogWhereInput = {
    action: PROCESS_FAULT_AUDIT_ACTION,
    isDeleted: false,
    OR: nullOrUnsetArms("companyId", "AuditLog"),
    ...(cursor ? { timestamp: { lt: cursor } } : {}),
  };
  const [found, unseenTotal] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { timestamp: "desc" },
      take: take + 1,
      select: { id: true, entityId: true, description: true, timestamp: true },
    }),
    unseenPlatformAlarms(),
  ]);
  const page = found.slice(0, take);
  const marks = await seenMarks(ALARM_SOURCE.PROCESS_FAULT, page.map((row) => row.id));
  return {
    rows: page.map((row) => {
      const mark = marks.get(seenKey(ALARM_SOURCE.PROCESS_FAULT, row.id));
      const kind = row.entityId ?? "PROCESS_FAULT";
      return {
        id: row.id,
        source: ALARM_SOURCE.PROCESS_FAULT,
        what: humanise(kind),
        detail: redactText(row.description ?? ""),
        raisedBy: kind,
        about: "",
        at: row.timestamp,
        seenAt: mark?.seenAt ?? null,
        seenById: mark?.seenById ?? null,
      };
    }),
    nextBefore: found.length > take ? page[page.length - 1]!.timestamp.toISOString() : null,
    unseen: unseenTotal,
  };
}

/** How many of a Company's alarms nobody has marked seen. Counted, never guessed from one page. */
export async function unseenCompanyAlarms(companyId: string): Promise<number> {
  const [total, seen] = await Promise.all([
    prisma.postingFailure.count({ where: { companyId } }),
    prisma.alarmSeen.count({ where: { source: ALARM_SOURCE.POSTING_FAILURE, companyId } }),
  ]);
  return Math.max(0, total - seen);
}

/** The same count for the platform's own alarms. */
export async function unseenPlatformAlarms(): Promise<number> {
  const [total, seen] = await Promise.all([
    prisma.auditLog.count({
      where: { action: PROCESS_FAULT_AUDIT_ACTION, isDeleted: false, OR: nullOrUnsetArms("companyId", "AuditLog") },
    }),
    prisma.alarmSeen.count({ where: { source: ALARM_SOURCE.PROCESS_FAULT } }),
  ]);
  return Math.max(0, total - seen);
}

export class AlarmNotFoundError extends Error {
  constructor() {
    super("That alarm does not exist");
    this.name = "AlarmNotFoundError";
  }
}

/**
 * Mark one alarm as seen. Idempotent: marking a seen alarm again keeps the first mark, so the
 * screen never argues with itself about who saw it first.
 *
 * `companyId` is the caller's own, from the session, or null for platform staff. The alarm is
 * re-read and matched against it **before** anything is written: an administrator who sends
 * another Company's alarm id — or the id of a platform fault — gets the same "does not exist"
 * answer as for an id that was never real. That is rule 1 at the write end.
 */
export async function markAlarmSeen(args: {
  source: AlarmSource;
  alarmId: string;
  /** The caller's Company, or null when the caller is platform staff. */
  companyId: string | null;
  userId: string;
}): Promise<{ seenAt: Date; seenById: string }> {
  if (args.source === ALARM_SOURCE.POSTING_FAILURE) {
    if (!args.companyId) throw new AlarmNotFoundError();
    const alarm = await prisma.postingFailure.findFirst({
      where: { id: args.alarmId, companyId: args.companyId },
      select: { id: true },
    });
    if (!alarm) throw new AlarmNotFoundError();
  } else {
    if (args.companyId) throw new AlarmNotFoundError();
    const alarm = await prisma.auditLog.findFirst({
      where: {
        id: args.alarmId,
        action: PROCESS_FAULT_AUDIT_ACTION,
        isDeleted: false,
        OR: nullOrUnsetArms("companyId", "AuditLog"),
      },
      select: { id: true },
    });
    if (!alarm) throw new AlarmNotFoundError();
  }

  const existing = await prisma.alarmSeen.findFirst({
    where: { source: args.source, alarmId: args.alarmId },
    select: { seenAt: true, seenById: true },
  });
  if (existing) return existing;

  try {
    return await prisma.alarmSeen.create({
      data: {
        source: args.source,
        alarmId: args.alarmId,
        companyId: args.companyId,
        seenById: args.userId,
      },
      select: { seenAt: true, seenById: true },
    });
  } catch (e) {
    // Marked by someone else at the same moment: the unique (source, alarm) index kept their mark, and this answer is
    // that first mark, exactly as if this request had come a moment later.
    if ((e as { code?: unknown })?.code !== "P2002") throw e;
    const first = await prisma.alarmSeen.findFirst({
      where: { source: args.source, alarmId: args.alarmId },
      select: { seenAt: true, seenById: true },
    });
    if (!first) throw e;
    return first;
  }
}
