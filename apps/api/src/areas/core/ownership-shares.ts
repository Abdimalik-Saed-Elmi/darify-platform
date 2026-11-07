/**
 * Brief 9 B1, ADR-004 as amended (round 6 R6-C-1): a STANDING share set, the Owner's Shares of a
 * jointly owned Unit, computed by largest remainder with ties to a RECORDED designated holder.
 *
 * Two rules, two functions, no shared code path (ADR-004 amendment, Brief 9):
 *   - this file: a standing share is a fact of record. The leftover basis point of a split that does
 *     not divide (three siblings: 3333 + 3333 + 3333 = 9999) goes to the Owner recorded on the
 *     Ownership as `residualShareHolder`, and stays there. It never rotates: a rotating share would be
 *     an ownership percentage that changes with no transaction behind it.
 *   - src/utils/apportion.ts: a PERIODIC apportionment (a levy run) rotates its ties across periods
 *     (`residualHistory`). That is a different problem, and this file must not import it (a test
 *     holds the two apart: ownership-shares.test.ts).
 *
 * Pure: no Prisma, no clock, integers only (basis points, ADR-004 Q4-11; ADR-010's reason).
 *
 * The method, for parts p_i (positive integers: 1:1:1 for thirds, 2:1 for two-thirds and a third)
 * over WHOLE = 10000 basis points:
 *   1. each Owner gets floor(WHOLE * p_i / P), P = sum of parts, with remainder r_i = WHOLE * p_i mod P;
 *   2. the L = WHOLE - sum(floors) leftover basis points (L < number of Owners) go one each to the
 *      largest remainders;
 *   3. among equal remainders, the designated holder comes first; any further tie (only possible with
 *      two or more leftovers among four or more tied Owners) is broken by the Owner key, ascending, so
 *      the set is reproducible from what is recorded (parts + holder) and nothing else.
 */

export const SHARE_WHOLE = 10_000;

export type ShareParts = { key: string; parts: number };
export type StandingShare = { key: string; parts: number; basisPoints: number; residual: boolean };

export class StandingShareError extends Error {
  constructor(
    public readonly code: "BAD_PARTS" | "HOLDER_NOT_IN_SET" | "DUPLICATE_KEY",
    message: string,
  ) {
    super(message);
    this.name = "StandingShareError";
  }
}

/** The basis points of each Owner, in input order. Sums to exactly 10000. */
export function standingSharesWithDesignatedHolder(set: readonly ShareParts[], residualShareHolder: string): StandingShare[] {
  if (!set.length) throw new StandingShareError("BAD_PARTS", "A share set needs at least one Owner.");
  const seen = new Set<string>();
  for (const s of set) {
    if (seen.has(s.key)) throw new StandingShareError("DUPLICATE_KEY", `Owner ${s.key} appears twice.`);
    seen.add(s.key);
    if (!Number.isSafeInteger(s.parts) || s.parts < 1) throw new StandingShareError("BAD_PARTS", `The parts of ${s.key} must be a whole number, 1 or more.`);
  }
  if (!seen.has(residualShareHolder)) throw new StandingShareError("HOLDER_NOT_IN_SET", "The designated residual holder must be one of the Owners.");

  const P = BigInt(set.reduce((n, s) => n + s.parts, 0));
  const W = BigInt(SHARE_WHOLE);
  const exact = set.map((s, i) => ({ i, key: s.key, parts: s.parts, floor: (W * BigInt(s.parts)) / P, rem: (W * BigInt(s.parts)) % P }));
  let left = Number(W - exact.reduce((n, e) => n + e.floor, 0n));
  const order = [...exact].sort((a, b) => {
    if (a.rem !== b.rem) return a.rem > b.rem ? -1 : 1;
    if (a.key === residualShareHolder) return -1;
    if (b.key === residualShareHolder) return 1;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  const extra = new Set<number>();
  for (const e of order) {
    if (left <= 0) break;
    if (e.rem === 0n) break; // an exact share never takes a leftover (and then none is left)
    extra.add(e.i);
    left -= 1;
  }
  return exact.map((e) => ({ key: e.key, parts: e.parts, basisPoints: Number(e.floor) + (extra.has(e.i) ? 1 : 0), residual: extra.has(e.i) }));
}
