/**
 * Brief 9 B1, ADR-004 as amended (round 6 R6-C-1): a STANDING share set computed by largest remainder
 * with ties to a RECORDED designated holder.
 *
 * TWO CALLERS, and the names below ("Owner", `residualShareHolder`) are the first one's:
 *   - core's Ownership writer (ownership.service.ts): the Owner's Shares of a jointly owned Unit;
 *   - the quota tool (src/business/assoc/quota-basis.ts, since 18 November 2026): the Participation
 *     Quotas of a building's Units, where a "part" is a Unit's weight in thousandths (up to 1e15) and
 *     the "designated holder" is the first Unit by unit number.
 * Both are standing facts of record, which is why both use this file and neither uses the rotation.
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

  // THE DIVISOR IS SUMMED AS BigInt. Each part is checked to be a safe integer; their SUM is not
  // checked and need not be one. Nothing bounds `parts` from above - not the quota tool (thousandths,
  // up to 1e15 a Unit) and not the handover door either (its request schema is a positive integer
  // with no maximum) - so "the parts are small" was never the reason this was safe, and is not one now.
  //
  // What the float sum did, exactly (it was `BigInt(set.reduce((n, s) => n + s.parts, 0))` until
  // 18 November 2026): past 2^53 a float sum of integers is rounded but still integer-valued, so
  // BigInt() accepted it WITHOUT THROWING and the divisor was silently off by a few units.
  //   - It never produced a wrong total: the set still summed to exactly 10000.
  //   - What it got wrong was WHO WAS NAMED: a holder of an exact share lost a point to the wrong
  //     divisor's floor and was handed it back as a "leftover", so `residual` was true on a row that
  //     took nothing.
  //   - For the quota tool that is now a save REFUSED OUTRIGHT, not a wrong bill: its post-write
  //     count re-derives the leftover from the stored weights and finds one more row marked than
  //     points left. "The figures were always right" and "the building could not have been saved"
  //     are both true.
  // Pinned in this area by ownership-shares.test.ts, and again from the quota tool's own tests.
  const P = set.reduce((n, s) => n + BigInt(s.parts), 0n);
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
