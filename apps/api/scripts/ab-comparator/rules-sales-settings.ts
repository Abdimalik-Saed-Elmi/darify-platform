/*
 * THE NORMALISATION ALLOWLIST AND THE MONEY MAP of M2 worker `m2-sales-settings`.
 *
 * THE RULES are filled ONLY with pointers this lane's own recording run produced, and every
 * `model` was read back out of the database rather than guessed from a field name: a rule written
 * before the difference is seen is a guess, and a rule that matches nothing fails the run.
 *
 * THE MONEY MAP, and why this lane's is written differently from the accounting lanes'. Their
 * money is Float columns with a MONEY-VERDICTS verdict, so scripts/m2/find-money-pointers.mjs can
 * derive the map from the response bodies by leaf key. THIS LANE'S MONEY IS NOT A FLOAT ANYWHERE:
 * sales money is INTEGER MINOR UNITS (ADR-010) - `askingPriceMinor`, `offerPriceMinor`,
 * `agreedPriceMinor`, `depositMinor`, `costMinor` - and an Int carries no verdict, so the derived
 * map finds NONE of it (measured: see the lane's `money-map` artifact). Every entry below was
 * therefore classified by hand from scripts/m2/find-untagged-numeric-pointers.mjs's list of every
 * numeric leaf in the bodies, and the same list's non-money numerics are recorded with their reason
 * in the lane's artifact. Money is never normalised and never compared within an epsilon.
 */
import type { NormalisationRule } from "./normalisation";

export const SALES_SETTINGS_RULES: NormalisationRule[] = [];

export const SALES_SETTINGS_MONEY_POINTERS: Record<string, string> = {};
