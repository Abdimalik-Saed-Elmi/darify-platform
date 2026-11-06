/**
 * The cutoff instant T for the Tier 2 partial unique indexes (ADR-037,
 * BASELINE-CUTOVER-plan.md §3 D1 and §7).
 *
 * Historical data may already hold duplicates that customers hold (receipt
 * numbers, M2) or that a defect created (WaafiPay gateway references, M1).
 * Those are never renumbered or removed. Each new uniqueness rule therefore
 * covers only documents created at or after T:
 *
 *   partialFilterExpression: { createdAt: { $gte: T }, ... }
 *
 * T is configuration, not a constant. It is read from the environment variable
 * UNIQUENESS_CUTOFF, only by the index script (scripts/indexes-up.ts) and the
 * golden-master hook that stands in for it. There is NO default: a missing or
 * malformed value is refused. It must be an ISO 8601 instant with an explicit
 * zone (Z or ±hh:mm), e.g. 2026-12-04T06:00:00Z, chosen as D1 says: later than
 * the last historical duplicate, and no later than the start of the release
 * window.
 */

export const UNIQUENESS_CUTOFF_ENV = "UNIQUENESS_CUTOFF";

export class UniquenessCutoffError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UniquenessCutoffError";
  }
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** Parse and validate T. Throws UniquenessCutoffError; never falls back to a default. */
export function parseUniquenessCutoff(raw: string | undefined | null): Date {
  const value = (raw ?? "").trim();
  if (!value) {
    throw new UniquenessCutoffError(
      `${UNIQUENESS_CUTOFF_ENV} is not set. It has no default: set it to the cutoff instant T decided before the cutover (BASELINE-CUTOVER-plan.md D1), e.g. 2026-12-04T06:00:00Z.`,
    );
  }
  if (!ISO_INSTANT.test(value)) {
    throw new UniquenessCutoffError(
      `${UNIQUENESS_CUTOFF_ENV}="${value}" is not an ISO 8601 instant with an explicit zone (Z or ±hh:mm).`,
    );
  }
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) {
    throw new UniquenessCutoffError(`${UNIQUENESS_CUTOFF_ENV}="${value}" is not a valid date.`);
  }
  return at;
}

/**
 * Release condition 3 (ledger review of M2): T must not be later than now.
 * With a T in the future, receipts and gateway references created between the
 * release and T would not be covered by the unique indexes. The index script
 * calls this before it connects, so a refusal changes nothing. (The
 * golden-master hook does not: it runs under the harness's frozen clock and
 * places T after the seed's own history.)
 */
export function assertCutoffNotInFuture(cutoff: Date, now: Date = new Date()): void {
  if (cutoff.getTime() > now.getTime()) {
    throw new UniquenessCutoffError(
      `${UNIQUENESS_CUTOFF_ENV}=${cutoff.toISOString()} is later than now (${now.toISOString()}). ` +
        `A cutoff in the future leaves receipts and gateway references created before it unprotected. ` +
        `Set it to the decided instant T, no later than now (BASELINE-CUTOVER-plan.md D1).`,
    );
  }
}

/**
 * Round 4 Q4-6: the start of the release window (BASELINE-CUTOVER-plan.md D1)
 * is explicit configuration, read from RELEASE_WINDOW_START by the index
 * script only. Like T it has NO default and must be an ISO 8601 instant with
 * an explicit zone. It is the instant payment entry is paused for the release.
 */
export const RELEASE_WINDOW_START_ENV = "RELEASE_WINDOW_START";

/** Parse and validate the release window start. Throws UniquenessCutoffError; never falls back to a default. */
export function parseReleaseWindowStart(raw: string | undefined | null): Date {
  const value = (raw ?? "").trim();
  if (!value) {
    throw new UniquenessCutoffError(
      `${RELEASE_WINDOW_START_ENV} is not set. It has no default: set it to the instant the release window opened ` +
        `(payment entry paused; BASELINE-CUTOVER-plan.md D1), e.g. 2026-12-04T06:00:00Z.`,
    );
  }
  if (!ISO_INSTANT.test(value)) {
    throw new UniquenessCutoffError(
      `${RELEASE_WINDOW_START_ENV}="${value}" is not an ISO 8601 instant with an explicit zone (Z or ±hh:mm).`,
    );
  }
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) {
    throw new UniquenessCutoffError(`${RELEASE_WINDOW_START_ENV}="${value}" is not a valid date.`);
  }
  return at;
}

/**
 * Round 4 Q4-6: T must not be earlier than the start of the release window.
 * A T earlier than the window would leave the partial indexes covering
 * receipts and gateway references the old code wrote before the release, and
 * a T far in the past defeats the cutoff's purpose. With
 * assertCutoffNotAfterReleaseWindowStart (below), T equals the window start,
 * and assertCutoffNotInFuture then also requires the window to have opened.
 * There is no upper bound on the window's age, so a later deploy re-running
 * the script with the same T and window start still reports EXISTS.
 */
export function assertCutoffNotBeforeReleaseWindow(cutoff: Date, windowStart: Date): void {
  if (cutoff.getTime() < windowStart.getTime()) {
    throw new UniquenessCutoffError(
      `${UNIQUENESS_CUTOFF_ENV}=${cutoff.toISOString()} is earlier than the release window start ` +
        `${RELEASE_WINDOW_START_ENV}=${windowStart.toISOString()}. T must be the instant the release window opened ` +
        `(BASELINE-CUTOVER-plan.md D1), i.e. equal to ${RELEASE_WINDOW_START_ENV}.`,
    );
  }
}

/**
 * Ledger review of Q4-6 (brief 6, item 3 edge): D1 says T is "no later than
 * the start of the release window". With assertCutoffNotBeforeReleaseWindow,
 * T must therefore EQUAL the window start: the same instant, compared to the
 * millisecond after parsing (so 2026-12-04T09:00:00+03:00 equals
 * 2026-12-04T06:00:00Z). There is no tolerance: both values are the one
 * instant recorded in BASELINE-CUTOVER-plan.md §7.1, and a T after the start
 * would leave payments recorded between the two outside the indexes.
 */
export function assertCutoffNotAfterReleaseWindowStart(cutoff: Date, windowStart: Date): void {
  if (cutoff.getTime() > windowStart.getTime()) {
    throw new UniquenessCutoffError(
      `${UNIQUENESS_CUTOFF_ENV}=${cutoff.toISOString()} is later than the release window start ` +
        `${RELEASE_WINDOW_START_ENV}=${windowStart.toISOString()}. T must be the instant the release window opened ` +
        `(BASELINE-CUTOVER-plan.md D1), i.e. equal to ${RELEASE_WINDOW_START_ENV}.`,
    );
  }
}

/** T from the environment (see the file comment). */
export function uniquenessCutoffFromEnv(env: NodeJS.ProcessEnv = process.env): Date {
  return parseUniquenessCutoff(env[UNIQUENESS_CUTOFF_ENV]);
}
