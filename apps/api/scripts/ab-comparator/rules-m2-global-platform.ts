/*
 * M2 lane `m2-global-platform` (ticket 49): the normalisation allowlist and the money pointers.
 * The resolve-id rules are DERIVED by scripts/m2/derive-resolve-id-rules.mjs from a recording run,
 * never typed by hand: a rule exists only where every PostgreSQL id on that pointer resolves through
 * legacy_id to the row the MongoDB side names.
 */
import type { NormalisationRule } from "./normalisation";

export const GLOBAL_PLATFORM_RULES: NormalisationRule[] = [];

export const GLOBAL_PLATFORM_MONEY_POINTERS: Record<string, string> = {};
