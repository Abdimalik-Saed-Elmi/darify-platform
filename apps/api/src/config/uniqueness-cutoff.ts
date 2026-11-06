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

/** T from the environment (see the file comment). */
export function uniquenessCutoffFromEnv(env: NodeJS.ProcessEnv = process.env): Date {
  return parseUniquenessCutoff(env[UNIQUENESS_CUTOFF_ENV]);
}
