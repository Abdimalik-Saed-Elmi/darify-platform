import { ownersForPeriod, utcDayNumber, type OwnershipSpanForPeriod } from "@/business/core/ownership-period";

/**
 * Pure rules for the Management Mandate (Phase 0 step 8; ADR-007, ADR-023, ADR-025, ADR-030). No Prisma.
 *
 * WHAT A MANDATE MIRRORS. A Unit's Mandates are a function of its Ownership rows:
 *   - every Ownership row has one Mandate (keyed by `ownershipId`): same start and end dates, open
 *     while the Ownership is active, soft-deleted when the Ownership is (ADR-030). A change of Owner
 *     therefore closes one Mandate and opens the next (ADR-025), because that is what the core
 *     Ownership service does to the rows;
 *   - every span of days on which no Ownership covers the Unit, from the Unit's first date (ADR-023:
 *     the earliest Ownership or Lease date, else the Unit's creation date), has a Mandate with the
 *     Company as Representative Owner (`ownershipId` null). The last such span, when nothing covers
 *     the Unit today, is the Unit's open Mandate. The spans come from core's `ownersForPeriod`
 *     (its UNOWNED issues), so "which days nobody owned" has one implementation (ADR-046).
 * The function is a reconciliation: given the rows and the Mandates that exist, it returns the
 * Mandates to create and the fields to change. Applied twice, the second plan is empty.
 *
 * ORIGIN AND ASSUMED FEES (ADR-023, ADR-025). The backfill marks what it writes: BACKFILL for a
 * Mandate mirroring a recorded Ownership, BACKFILL_ASSUMED where the Company represents the Unit
 * only because no Owner was recorded; application code writes RECORDED. Every closed Mandate the
 * backfill writes carries `feesAreAssumed` (its fee terms are today's, copied back); nothing else does.
 *
 * THE UNIT'S FIRST DATE NEVER MOVES LATER (ledger review D3). ADR-023's rule gives a Unit with no
 * Ownership and no Lease its creation date; once its first Owner is entered, the rule alone would
 * give that Ownership's start, and the Company's span before it would vanish. So the first date is
 * the earlier of ADR-023's date and the earliest Mandate that already exists: a span once recorded
 * stays recorded, and the Company Mandate over it closes on the Ownership's start instead.
 *
 * ONE OPEN MANDATE PER UNIT, AND ALWAYS ONE (ledger review D4). The plan opens the Company's tail
 * Mandate only when no Ownership is active, and never materialises a span that begins after today;
 * when no Ownership is active and no span reaches today either (an Ownership made inactive with an
 * end date still to come), the Company's Mandate opens from today, because somebody must hold the
 * Unit's open Mandate and no Owner does. The open Company Mandate is matched by identity, not by
 * its start day, so a later sync never withdraws it for having started on a different day. Two active Ownerships on one Unit
 * (which the core service prevents) would plan two open Mandates, and the partial unique index
 * (mandate-index.ts) rejects the second: a data fault is reported, not papered over.
 */

export type MandateOriginValue = "RECORDED" | "BACKFILL" | "BACKFILL_ASSUMED";
export type SyncOrigin = "RECORDED" | "BACKFILL";

export type OwnershipForMandate = OwnershipSpanForPeriod & { ownerId: string };

export type MandateForPlan = {
  id: string;
  ownershipId: string | null;
  startDate: Date;
  endDate: Date | null;
  isActive: boolean;
  isDeleted: boolean;
};

export type MandateDraft = {
  ownershipId: string | null;
  representativeOwnerUserId: string | null;
  representativePersonId: string | null;
  startDate: Date;
  endDate: Date | null;
  isActive: boolean;
  isDeleted: boolean;
  origin: MandateOriginValue;
  feesAreAssumed: boolean;
};

export type MandateChange = { id: string; endDate: Date | null; isActive: boolean; isDeleted: boolean };

export type MandatePlan = {
  /** Closed ones first, then the open one, so the unique index is never crossed. */
  create: MandateDraft[];
  /** Closings first, for the same reason. */
  change: MandateChange[];
  /** Data states the plan could not mirror faithfully; the caller reports them. */
  notes: string[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
export const dayKeyOf = (d: Date) => d.toISOString().slice(0, 10);
const dateOfDayKey = (key: string) => new Date(`${key}T00:00:00.000Z`);
const nextDayKey = (key: string) => dayKeyOf(new Date(dateOfDayKey(key).getTime() + DAY_MS));
const sameInstant = (a: Date | null, b: Date | null) => (a === null ? b === null : b !== null && a.getTime() === b.getTime());

/** ADR-023: the earliest Ownership or Lease date, or failing that the Unit's creation date. */
export function unitFirstDate(input: { unitCreatedAt: Date; ownershipStarts: Date[]; leaseStarts: Date[] }): Date {
  const dates = [...input.ownershipStarts, ...input.leaseStarts];
  if (!dates.length) return input.unitCreatedAt;
  return new Date(Math.min(...dates.map((d) => d.getTime())));
}

export function planMandates(input: {
  ownerships: OwnershipForMandate[];
  mandates: MandateForPlan[];
  unitStart: Date;
  now: Date;
  origin: SyncOrigin;
  /** A deleted Unit keeps the Mandates that mirror its Ownerships but gets no Company Mandate. */
  unitDeleted: boolean;
}): MandatePlan {
  const create: MandateDraft[] = [];
  const change: MandateChange[] = [];
  const notes: string[] = [];
  const backfill = input.origin === "BACKFILL";
  const ownerships = [...input.ownerships].sort((a, b) => a.startDate.getTime() - b.startDate.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const recorded = input.mandates.filter((m) => !m.isDeleted).map((m) => m.startDate.getTime());
  const unitStart = recorded.length ? new Date(Math.min(input.unitStart.getTime(), ...recorded)) : input.unitStart;

  // ---- 1. One Mandate per Ownership row.
  for (const o of ownerships) {
    const isActive = o.isActive && !o.isDeleted;
    const existing = input.mandates.find((m) => m.ownershipId === o.id);
    if (existing) {
      if (!sameInstant(existing.endDate, o.endDate) || existing.isActive !== isActive || existing.isDeleted !== o.isDeleted) {
        change.push({ id: existing.id, endDate: o.endDate, isActive, isDeleted: o.isDeleted });
      }
      continue;
    }
    create.push({
      ownershipId: o.id,
      representativeOwnerUserId: o.ownerId,
      representativePersonId: o.personId,
      startDate: o.startDate,
      endDate: o.endDate,
      isActive,
      isDeleted: o.isDeleted,
      origin: backfill ? "BACKFILL" : "RECORDED",
      feesAreAssumed: backfill && !isActive,
    });
  }

  // ---- 2. The Company's Mandates over the days no Ownership covers.
  const companyMandates = input.mandates.filter((m) => m.ownershipId === null);
  const wanted = new Map<string, Omit<MandateDraft, "origin" | "feesAreAssumed">>();
  if (!input.unitDeleted) {
    const anyActive = ownerships.some((o) => o.isActive && !o.isDeleted);
    const todayKey = dayKeyOf(input.now);
    const days = [utcDayNumber(input.now), ...ownerships.flatMap((o) => [utcDayNumber(o.startDate), ...(o.endDate ? [utcDayNumber(o.endDate)] : [])])];
    const horizonKey = dayKeyOf(new Date((Math.max(...days) + 1) * DAY_MS));
    const startKey = dayKeyOf(unitStart);
    if (startKey <= horizonKey) {
      const covered = ownersForPeriod(ownerships, { start: unitStart, end: dateOfDayKey(horizonKey) }, "PRO_RATA");
      for (const issue of covered.issues) {
        if (issue.kind !== "UNOWNED") continue;
        const isTail = issue.toDay === horizonKey;
        if (issue.fromDay > todayKey) {
          notes.push(`span from ${issue.fromDay} with no Owner begins after today; no Mandate until then`);
          continue;
        }
        if (isTail && anyActive) {
          notes.push(`an active Ownership has ended by its dates (from ${issue.fromDay} nobody covers the Unit); the Mandate follows the active flag, as rent does today`);
          continue;
        }
        const startDate = issue.fromDay === startKey ? unitStart : ownerships.find((o) => o.endDate && dayKeyOf(o.endDate) === issue.fromDay && !o.isDeleted)?.endDate ?? dateOfDayKey(issue.fromDay);
        const endDate = isTail ? null : ownerships.find((o) => dayKeyOf(o.startDate) === nextDayKey(issue.toDay) && !o.isDeleted)?.startDate ?? dateOfDayKey(nextDayKey(issue.toDay));
        wanted.set(dayKeyOf(startDate), {
          ownershipId: null,
          representativeOwnerUserId: null,
          representativePersonId: null,
          startDate,
          endDate,
          isActive: isTail,
          isDeleted: false,
        });
      }
    }
    if (!anyActive && ![...wanted.values()].some((w) => w.isActive)) {
      wanted.set(`today:${todayKey}`, {
        ownershipId: null,
        representativeOwnerUserId: null,
        representativePersonId: null,
        startDate: input.now,
        endDate: null,
        isActive: true,
        isDeleted: false,
      });
      notes.push(`no Ownership is active and none has ended yet by its dates; the Company's Mandate opens from today (${todayKey})`);
    }
  }
  const matched = new Set<string>();
  const openCompany = companyMandates.find((m) => m.isActive && !m.isDeleted);
  for (const [key, w] of wanted) {
    // The open tail is matched by identity (the Unit has at most one open Company Mandate); closed spans by their first day.
    const existing = w.isActive && openCompany ? openCompany : companyMandates.find((m) => dayKeyOf(m.startDate) === key && !matched.has(m.id));
    if (existing) {
      matched.add(existing.id);
      if (!sameInstant(existing.endDate, w.endDate) || existing.isActive !== w.isActive || existing.isDeleted) {
        change.push({ id: existing.id, endDate: w.endDate, isActive: w.isActive, isDeleted: false });
      }
      continue;
    }
    create.push({ ...w, origin: backfill ? "BACKFILL_ASSUMED" : "RECORDED", feesAreAssumed: backfill && !w.isActive });
  }
  // A Company Mandate whose span an Ownership now covers (a back-dated Owner) is withdrawn, not removed.
  for (const m of companyMandates) {
    if (matched.has(m.id) || m.isDeleted) continue;
    change.push({ id: m.id, endDate: m.endDate ?? m.startDate, isActive: false, isDeleted: true });
    notes.push(`Company Mandate from ${dayKeyOf(m.startDate)} is now covered by an Ownership; withdrawn (soft-deleted)`);
  }

  const closedFirst = <T extends { isActive: boolean }>(a: T, b: T) => Number(a.isActive) - Number(b.isActive);
  return { create: create.sort(closedFirst), change: change.sort(closedFirst), notes };
}
