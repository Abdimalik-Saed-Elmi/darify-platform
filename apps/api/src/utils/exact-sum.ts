/**
 * The correctly rounded sum of finite doubles: the double nearest the EXACT mathematical sum, ties
 * to even. The answer does not depend on the order of `values`.
 *
 * WHY IT EXISTS (ticket 92). Adding doubles left to right is not associative: the same journal-line
 * amounts summed in two orders can land a few ulps apart (32611.46 against 32611.459999999992). On
 * MongoDB `$group`/`$sum` already returns the correctly rounded sum (measured on all 62 per-account
 * debit and credit totals of the shared fixture); PostgreSQL's `SUM(float8)` adds left to right in
 * whatever order its scan meets the rows, and a from-nothing build does not fix that order. This
 * gives the PostgreSQL arm the same answer MongoDB gives, whatever the order.
 *
 * The algorithm is Shewchuk's (the one behind Python's `math.fsum`): keep a list of non-overlapping
 * partial sums that together hold the running total exactly, then round them once, with the
 * half-way correction so the single rounding is the correct one.
 */
export function exactSum(values: Iterable<number>): number {
  const partials: number[] = [];
  for (let x of values) {
    if (!Number.isFinite(x)) throw new Error(`exactSum: ${x} is not a finite number`);
    let i = 0;
    for (let j = 0; j < partials.length; j++) {
      let y = partials[j];
      if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
      const hi = x + y;
      const lo = y - (hi - x);
      if (lo !== 0) partials[i++] = lo;
      x = hi;
    }
    partials.length = i;
    partials.push(x);
  }
  let n = partials.length;
  if (n === 0) return 0;
  let hi = partials[--n];
  let lo = 0;
  while (n > 0) {
    const x = hi;
    const y = partials[--n];
    hi = x + y;
    lo = y - (hi - x);
    if (lo !== 0) break;
  }
  // Half-way case: the rounding of hi + lo went to even, but the partials below say the exact sum
  // lies beyond the half-way point, so round the other way.
  if (n > 0 && ((lo < 0 && partials[n - 1] < 0) || (lo > 0 && partials[n - 1] > 0))) {
    const y = lo * 2;
    const x = hi + y;
    if (y === x - hi) hi = x;
  }
  // -0 and +0 are the same total; return +0 so a JSON body never carries "-0".
  return hi === 0 ? 0 : hi;
}
