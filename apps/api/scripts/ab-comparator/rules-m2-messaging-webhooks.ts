/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-messaging-webhooks` (ticket 50), per route and
 * per JSON pointer. A LIST, not a pattern, and an entry that matches nothing in a whole run FAILS the run.
 *
 * EMPTY ON THE FIRST RUN BY CONSTRUCTION, then filled ONLY with what this lane's own run produced:
 * `resolve-id` rules DERIVED by scripts/m2/derive-resolve-id-rules.mjs from the first undeclared run,
 * never written by hand (the m2-leases rule).
 *
 * WHAT IS DELIBERATELY NOT HERE: anything on the three webhook routes (gateway responses are verbatim
 * records); anything inside a stored provider payload (SmsMessage.providerResponse / dlrPayload are Json
 * and compared byte-for-byte, ids inside them included); `legacyId` (the ADR-018 shim keeps it out of
 * bodies - one appearing is a SHIM GAP, declared, never normalised); timestamps.
 */
import type { NormalisationRule } from "./normalisation";

export const MESSAGING_WEBHOOKS_RULES: NormalisationRule[] = [];
