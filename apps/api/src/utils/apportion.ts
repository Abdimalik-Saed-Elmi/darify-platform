/**
 * Largest-remainder apportionment (Hamilton's method) in integer minor units
 * (ADR-004, ADR-010; brief 8 contract §2). Pure: no model, no Module meaning.
 *
 *   apportionLargestRemainder(100, [{key:"a",weight:1},{key:"b",weight:1},{key:"c",weight:1}])
 *     -> a 34 (residual 1), b 33, c 33
 *
 * - Every share is the floor of its exact share, total × weight ÷ Σweight,
 *   computed in BigInt, so nothing is lost to floating point at any size.
 * - The cents left over (fewer than the number of weighted keys) go one each
 *   to the largest fractional parts. The shares sum to the total exactly.
 * - **Ties rotate.** Where fractional parts are equal (equal quotas, exact
 *   thirds), the tied keys are taken in a cycle over the keys in sorted order,
 *   starting just after the last key that took a residual cent last time
 *   (`tieBreak.lastResidualKeys`, in the order they were awarded, which is
 *   what `residualKeys` returns). So the same key does not carry the cent
 *   every period by accident, and the order is reproducible from the record.
 * - A key with weight 0 gets 0 and never takes a residual cent.
 *
 * This is the rule for a PERIODIC apportionment (a levy run): ties rotate.
 * It is NOT the rule for a standing Owner's Share. ADR-004 as amended in
 * Brief 9 (round 6 R6-C-1) withdrew "the same method as levy apportionment":
 * a standing share's leftover basis point goes to a RECORDED designated holder
 * and never rotates. That rule is src/business/core/ownership-shares.ts, a
 * separate function; neither file imports the other
 * (src/business/core/ownership-shares.test.ts holds them apart).
 */

export type ApportionWeight = { key: string; weight: number };
export type ApportionShare = { key: string; amountMinor: number; residualMinor: number };
export type ApportionTieBreak = { lastResidualKeys?: string[] };

export class ApportionError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "ApportionError";
  }
}

const isWholeNumber = (n: number) => Number.isSafeInteger(n) && n >= 0;

/**
 * The full result: the shares in input order, and the keys that took a
 * residual cent in the order they were awarded (record it as the next
 * period's `lastResidualKeys`).
 */
export function apportionLargestRemainderDetailed(
  totalMinor: number,
  weights: ApportionWeight[],
  tieBreak: ApportionTieBreak = {},
): { shares: ApportionShare[]; residualKeys: string[] } {
  if (!isWholeNumber(totalMinor)) throw new ApportionError("The amount to apportion must be a whole number of minor units, 0 or more");
  const seen = new Set<string>();
  for (const w of weights) {
    if (!w.key) throw new ApportionError("Every weight needs a key");
    if (seen.has(w.key)) throw new ApportionError(`Duplicate key ${w.key}`);
    seen.add(w.key);
    if (!isWholeNumber(w.weight)) throw new ApportionError(`The weight of ${w.key} must be a whole number, 0 or more`);
  }
  const sumWeight = weights.reduce((s, w) => s + BigInt(w.weight), 0n);
  if (sumWeight === 0n) {
    if (totalMinor === 0) return { shares: weights.map((w) => ({ key: w.key, amountMinor: 0, residualMinor: 0 })), residualKeys: [] };
    throw new ApportionError("Nothing to apportion by: every weight is 0");
  }

  const total = BigInt(totalMinor);
  const exact = weights.map((w) => {
    const product = total * BigInt(w.weight);
    return { key: w.key, weight: w.weight, floor: product / sumWeight, fraction: product % sumWeight };
  });
  let left = total - exact.reduce((s, e) => s + e.floor, 0n);

  // Rotation order over the weighted keys: sorted, starting after the last
  // key that took a residual cent (by sort position, so it works even when
  // that key is no longer present).
  const sorted = exact.filter((e) => e.weight > 0).map((e) => e.key).sort();
  const last = tieBreak.lastResidualKeys?.length ? tieBreak.lastResidualKeys[tieBreak.lastResidualKeys.length - 1] : undefined;
  const pivot = last === undefined ? 0 : sorted.findIndex((k) => k > last);
  const start = pivot < 0 ? 0 : pivot;
  const rank = new Map(sorted.map((k, i) => [k, (i - start + sorted.length) % sorted.length]));

  const candidates = exact
    .filter((e) => e.weight > 0)
    .sort((a, b) => (a.fraction === b.fraction ? rank.get(a.key)! - rank.get(b.key)! : a.fraction > b.fraction ? -1 : 1));
  const residualKeys: string[] = [];
  for (const c of candidates) {
    if (left === 0n) break;
    residualKeys.push(c.key);
    left -= 1n;
  }
  if (left !== 0n) throw new Error("apportionLargestRemainder: remainder not exhausted"); // cannot happen: left < count

  const took = new Set(residualKeys);
  const shares = exact.map((e) => {
    const residualMinor = took.has(e.key) ? 1 : 0;
    return { key: e.key, amountMinor: Number(e.floor) + residualMinor, residualMinor };
  });
  return { shares, residualKeys };
}

/**
 * Contract §2: apportion `totalMinor` by `weights`, summing to it exactly.
 * Returns `{key, amountMinor, residualMinor}` in input order; `residualMinor`
 * is 1 for each key that took a leftover cent, else 0.
 */
export function apportionLargestRemainder(
  totalMinor: number,
  weights: ApportionWeight[],
  tieBreak: ApportionTieBreak = {},
): ApportionShare[] {
  return apportionLargestRemainderDetailed(totalMinor, weights, tieBreak).shares;
}
