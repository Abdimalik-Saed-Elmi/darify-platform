/**
 * Basis points for a sentence (round 10 H4). Pure, module-neutral: shares (core, ADR-004) and
 * Participation Quotas (assoc, ADR-042) are both held as integer basis points, 10000 = 100%,
 * and a refusal shows them as the percent a person typed, with up to two decimals.
 */

/** 7000 -> "70%", 3333 -> "33.33%", 1250 -> "12.5%", 10001 -> "100.01%". */
export function formatBasisPointsPercent(basisPoints: number): string {
  const n = Number.isFinite(basisPoints) ? Number((basisPoints / 100).toFixed(2)) : 0;
  return `${n}%`;
}
