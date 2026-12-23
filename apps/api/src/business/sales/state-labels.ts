/**
 * Plain labels for the listing and deal state codes a person reads in a refusal (round 10 H4).
 * The codes (UNDER_OFFER, FALLEN_THROUGH) stay in the data and in `code` fields for machines;
 * a sentence names the state in words: "Under offer", "Fallen through". Pure.
 */
export function plainStateLabel(code: string): string {
  const words = String(code).trim().toLowerCase().replace(/_/g, " ");
  return words ? words[0].toUpperCase() + words.slice(1) : words;
}
