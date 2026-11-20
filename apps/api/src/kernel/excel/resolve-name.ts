import { normaliseName } from "./sheet-declaration";

/**
 * ONE TYPED NAME AGAINST THE NAMES THAT EXIST (item Z, tickets 04 and 06).
 *
 * This was written inside `src/areas/core/excel/unit.import.ts`, where it resolved a building and a
 * unit type. Ticket 06 needed it for a third and fourth thing - a unit within its building, and an
 * owner by the email on their login - and the choice was to copy twenty lines or to put them where
 * machinery goes. It knows nothing about buildings or owners: it takes names and candidates, so it
 * is kernel, and a second caller is what proved it rather than a guess that it might be reusable.
 *
 * It compares with the kernel's VALUE normalisation, never the heading one. That matters: the
 * heading comparison folds hyphens, which would make unit "A-101" and unit "A 101" one door, and a
 * create-only import would then refuse a real unit as a duplicate.
 */

export interface Candidate {
  id: string;
  name: string;
}

export type Resolution = { ok: true; candidate: Candidate } | { ok: false; reason: string };

/**
 * Exact first (case and spacing ignored, which is what a person means). Two exact matches is
 * ambiguous and is refused rather than guessed, because picking one would silently attach records to
 * the wrong thing. Nothing exact, and the near matches are offered - a near match is a typo a person
 * can fix in a second, while "not found" on its own sends them hunting.
 */
export function resolveName(typed: string, candidates: readonly Candidate[], what: string): Resolution {
  const key = normaliseName(typed);
  const exact = candidates.filter((c) => normaliseName(c.name) === key);
  if (exact.length === 1) return { ok: true, candidate: exact[0] };
  if (exact.length > 1) {
    return {
      ok: false,
      reason: `There is more than one ${what} called "${typed}", so this row cannot say which. Rename one of them and try again.`,
    };
  }

  /*
   * Near matches have to see a TYPO, because that is what they exist for: "Barakah Apartments" for
   * "Baraka Apartments" shares no containment either way, so a contains-only check offered nothing
   * on the one case that matters. One or two characters out counts as near, on top of containment
   * for the person who typed half the name.
   */
  const near = candidates
    .filter((c) => {
      const other = normaliseName(c.name);
      if (other.includes(key) || key.includes(other)) return true;
      const allowed = Math.min(key.length, other.length) >= 5 ? 2 : 1;
      return editDistanceWithin(key, other, allowed);
    })
    .slice(0, 3)
    .map((c) => `"${c.name}"`);

  return {
    ok: false,
    reason: near.length
      ? `There is no ${what} called "${typed}". Did you mean ${near.join(" or ")}?`
      : `There is no ${what} called "${typed}". Check the spelling against the ${what} you already have.`,
  };
}

/**
 * Is one name within `allowed` single-character edits of the other? Bounded on purpose: it stops as
 * soon as the answer cannot be yes, so a company with five hundred buildings is not a quadratic
 * walk over every row.
 */
function editDistanceWithin(a: string, b: string, allowed: number): boolean {
  if (Math.abs(a.length - b.length) > allowed) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (current[j] < best) best = current[j];
    }
    if (best > allowed) return false;
    previous = current;
  }
  return previous[b.length] <= allowed;
}
