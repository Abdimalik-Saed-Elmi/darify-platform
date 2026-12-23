import { OWNER_SHARE_WHOLE } from "@/business/core/ownership.service";

/**
 * Who held a Unit over a period, and in what exact proportion (ADR-004, ADR-042, ADR-046).
 *
 * Pure: no Prisma, no clock. Core, so every Module reads the same answer: Association Management
 * uses it now for levies (brief 8 B and C), and step 8's Management Mandate can use the same
 * `PeriodApportionment` setting and the same function, so the platform never holds two hard-coded
 * answers to "who owes a split period" (ADR-046 M6-Q3).
 *
 * The two settings (ADR-046):
 *   - WHOLE_PERIOD (the default): the period goes wholly to the Owner(s) holding the Unit on its
 *     first day. This is today's Management Charge rule (`ownersOnDay` in pm's
 *     owner-invoice-rules.ts), with the same day test.
 *   - PRO_RATA: each Owner owes for the days they held the Unit
 *     (`seller_share = levy x days_owned / days_in_period`).
 *
 * Exactness. Nothing here divides. Each Owner gets an integer `weight` = the sum, over the days of
 * the period they held the Unit, of their Owner's Share in basis points. The weights of a
 * well-formed period sum to exactly `denominator` = daysInPeriod x 10000. An Owner's fraction is
 * weight / denominator, and the money split is left to largest-remainder apportionment over these
 * integer weights (section C's `apportionLargestRemainder`), which keeps it exact to the cent.
 *
 * Days are the pm convention, so the two Modules agree on which day a sale falls in:
 *   - a period is `{ start, end }`, both INCLUSIVE calendar days (pm's `monthPeriod`: UTC midnight
 *     of the first and last day);
 *   - a day is its UTC `YYYY-MM-DD` key;
 *   - an Ownership covers the days from its start day up to, but not including, its end day (an
 *     Ownership ending on a day belongs to the next Owner), as `ownershipHeldOn` in pm;
 *   - an inactive Ownership with no end date ended at an unknown time and covers nothing;
 *   - a soft-deleted Ownership covers nothing.
 *
 * What it refuses to guess (it reports, the caller decides; a money path should refuse to post):
 *   - UNOWNED: days on which no Ownership covers the Unit;
 *   - SHARES_NOT_WHOLE: days on which the covering Owner's Shares do not sum to exactly 10000
 *     (overlapping single-owner rows, or a joint ownership entered incompletely). pm resolves an
 *     overlap by taking the latest Ownership; for a levy that would be a guess, so it is reported;
 *   - NO_PERSON: a covering Ownership with no core Person (`personId` null), so nobody can be named.
 * Weight on a day with an issue is assigned to nobody and counted in `unassignedWeight`.
 */

/** ADR-046's setting. The string values are the Prisma enum `PeriodApportionment`'s. */
export const PERIOD_APPORTIONMENTS = ["WHOLE_PERIOD", "PRO_RATA"] as const;
export type PeriodApportionmentMode = (typeof PERIOD_APPORTIONMENTS)[number];
/** ADR-046: `whole_period` is the default, and what the system does today. */
export const DEFAULT_PERIOD_APPORTIONMENT: PeriodApportionmentMode = "WHOLE_PERIOD";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The Ownership fields this needs (a subset of core `Ownership`). */
export type OwnershipSpanForPeriod = {
  id: string;
  personId: string | null;
  startDate: Date;
  endDate: Date | null;
  isActive: boolean;
  isDeleted: boolean;
  /** Basis points. Null only on a row not yet backfilled by step 6, which backfills 10000. */
  ownerShare: number | null;
};

/** Both days inclusive. */
export type OwnershipPeriod = { start: Date; end: Date };

export type PeriodOwner = {
  personId: string;
  /** Sum over held days of the Owner's Share in basis points. Fraction owed = weight / denominator. */
  weight: number;
  /** Days of the period on which this Person held a share (daysInPeriod under WHOLE_PERIOD). */
  days: number;
  /** The Ownerships that put this Person here, sorted. */
  ownershipIds: string[];
};

export type PeriodOwnershipIssueKind = "UNOWNED" | "SHARES_NOT_WHOLE" | "NO_PERSON";

export type PeriodOwnershipIssue = {
  kind: PeriodOwnershipIssueKind;
  /** First and last day affected (inclusive), as YYYY-MM-DD. */
  fromDay: string;
  toDay: string;
  /** Sum of the covering Owner's Shares on those days, in basis points. */
  shareSum: number;
  ownershipIds: string[];
};

export type PeriodOwnersResult = {
  mode: PeriodApportionmentMode;
  daysInPeriod: number;
  /** daysInPeriod x 10000. Weights of a well-formed period sum to exactly this. */
  denominator: number;
  /** Sorted by personId, so the output is stable for a ledger and a test. */
  owners: PeriodOwner[];
  /** denominator - sum of owners' weights. 0 exactly when `issues` is empty. */
  unassignedWeight: number;
  issues: PeriodOwnershipIssue[];
};

/** Days since the epoch of the UTC calendar day `date` falls on (the pm `dayKey` convention). */
export function utcDayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / DAY_MS);
}

function dayKeyOf(dayNumber: number): string {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

/** First and last covered day numbers (inclusive), or null when it covers no day at all. */
function coveredDays(o: OwnershipSpanForPeriod): { from: number; to: number } | null {
  if (o.isDeleted) return null;
  const from = utcDayNumber(o.startDate);
  if (o.endDate) {
    const to = utcDayNumber(o.endDate) - 1;
    return to >= from ? { from, to } : null;
  }
  return o.isActive ? { from, to: Number.POSITIVE_INFINITY } : null;
}

/** The Ownerships covering one day (the pm `ownershipHeldOn` test, for many rows). */
export function ownershipsHeldOn<T extends OwnershipSpanForPeriod>(ownerships: readonly T[], day: Date): T[] {
  const d = utcDayNumber(day);
  return ownerships.filter((o) => {
    const c = coveredDays(o);
    return !!c && c.from <= d && d <= c.to;
  });
}

const shareOf = (o: OwnershipSpanForPeriod) => (o.ownerShare == null ? OWNER_SHARE_WHOLE : o.ownerShare);

/**
 * For one Unit and one period: which Person(s) owe that Unit's share for the period, and what exact
 * fraction each owes (weight / denominator), under the Association's or Mandate's setting.
 * `ownerships` are the Unit's Ownership rows (all of them, or at least every one touching the period).
 */
export function ownersForPeriod(
  ownerships: readonly OwnershipSpanForPeriod[],
  period: OwnershipPeriod,
  mode: PeriodApportionmentMode,
): PeriodOwnersResult {
  if (!PERIOD_APPORTIONMENTS.includes(mode)) throw new Error(`Unknown period apportionment "${String(mode)}"`);
  const first = utcDayNumber(period.start);
  const last = utcDayNumber(period.end);
  if (last < first) throw new Error(`Period ends (${dayKeyOf(last)}) before it starts (${dayKeyOf(first)})`);
  for (const o of ownerships) {
    const s = shareOf(o);
    if (!Number.isInteger(s) || s < 0 || s > OWNER_SHARE_WHOLE) throw new Error(`Ownership ${o.id} has an Owner's Share of ${s}, not an integer from 0 to ${OWNER_SHARE_WHOLE} basis points`);
  }
  const daysInPeriod = last - first + 1;
  const denominator = daysInPeriod * OWNER_SHARE_WHOLE;

  // Segments of the period on which the set of covering Ownerships is constant.
  const spans = ownerships.map((o) => ({ o, c: coveredDays(o) })).filter((x): x is { o: OwnershipSpanForPeriod; c: { from: number; to: number } } => !!x.c);
  const cuts = new Set<number>([first, last + 1]);
  for (const { c } of spans) {
    if (c.from > first && c.from <= last) cuts.add(c.from);
    if (c.to + 1 > first && c.to + 1 <= last) cuts.add(c.to + 1);
  }
  const bounds = [...cuts].sort((a, b) => a - b);
  let segments = bounds.slice(0, -1).map((from, i) => ({ from, to: bounds[i + 1] - 1 }));
  // WHOLE_PERIOD: whoever holds the first day holds the whole period.
  if (mode === "WHOLE_PERIOD") segments = [{ from: first, to: last }];
  const coversDay = (c: { from: number; to: number }, d: number) => c.from <= d && d <= c.to;

  const owners = new Map<string, PeriodOwner>();
  const issues: PeriodOwnershipIssue[] = [];
  let assigned = 0;
  for (const seg of segments) {
    const len = seg.to - seg.from + 1;
    const covering = spans.filter(({ c }) => coversDay(c, seg.from)).map(({ o }) => o);
    const shareSum = covering.reduce((sum, o) => sum + shareOf(o), 0);
    const ids = covering.map((o) => o.id).sort();
    const issue = (kind: PeriodOwnershipIssueKind) => issues.push({ kind, fromDay: dayKeyOf(seg.from), toDay: dayKeyOf(seg.to), shareSum, ownershipIds: ids });
    if (!covering.length) {
      issue("UNOWNED");
      continue;
    }
    if (shareSum !== OWNER_SHARE_WHOLE) {
      issue("SHARES_NOT_WHOLE");
      continue;
    }
    if (covering.some((o) => !o.personId)) {
      issue("NO_PERSON");
      continue;
    }
    for (const o of covering) {
      const personId = o.personId as string;
      const cur = owners.get(personId) ?? { personId, weight: 0, days: 0, ownershipIds: [] };
      cur.weight += shareOf(o) * len;
      if (!cur.ownershipIds.includes(o.id)) cur.ownershipIds.push(o.id);
      owners.set(personId, cur);
      assigned += shareOf(o) * len;
    }
    // Days held: a Person with two rows on the same days (not possible once shares sum to 10000
    // per Person-row, but cheap to be exact about) is counted once per day.
    for (const personId of new Set(covering.map((o) => o.personId as string))) owners.get(personId)!.days += len;
  }

  const sorted = [...owners.values()]
    .map((o) => ({ ...o, ownershipIds: [...o.ownershipIds].sort() }))
    .sort((a, b) => (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));
  return { mode, daysInPeriod, denominator, owners: sorted, unassignedWeight: denominator - assigned, issues };
}
