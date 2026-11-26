/*
 * THE m2-hrm-branches LANE'S NORMALISATION RULES AND MONEY POINTERS.
 *
 * Its own module, as rules-accounting.ts is. Both lists start EMPTY by construction and are filled
 * only with pointers this lane's own run produced: a rule that matched nothing in a whole run fails
 * the run, so a rule written before the difference is seen is a guess.
 *
 * The provenance of every block is the committed comparator report it was generated from; see
 * docs/docs/findings/M2-hrm-branches/.
 */
import type { NormalisationRule } from "./normalisation";

export const HRM_BRANCHES_RULES: NormalisationRule[] = [
  // @@RULES@@
];

export const HRM_BRANCHES_MONEY_POINTERS: Record<string, string> = {
  // @@MONEY@@
};
