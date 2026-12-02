/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-messaging-webhooks` (ticket 50), per route and
 * per JSON pointer. A LIST, not a pattern, and an entry that matches nothing in a whole run FAILS the run.
 *
 * EMPTY ON THE FIRST RUN BY CONSTRUCTION, then filled ONLY with what this lane's own run produced
 * (13 resolve-id rules from the first undeclared run's 56 differences, every request status-agreeing):
 * `resolve-id` rules DERIVED by scripts/m2/derive-resolve-id-rules.mjs from the first undeclared run,
 * never written by hand (the m2-leases rule).
 *
 * WHAT IS DELIBERATELY NOT HERE: anything on the three webhook routes (gateway responses are verbatim
 * records); anything inside a stored provider payload (SmsMessage.providerResponse / dlrPayload are Json
 * and compared byte-for-byte, ids inside them included); `legacyId` (the ADR-018 shim keeps it out of
 * bodies - one appearing is a SHIM GAP, declared, never normalised); timestamps.
 */
import type { NormalisationRule } from "./normalisation";

export const MESSAGING_WEBHOOKS_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/admin/communication/monitor", pointer: "/data/recent/[]/id", model: "SmsMessage", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the SmsMessage row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/messages/:id", pointer: "/data/companyId", model: "Company", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/messages/:id", pointer: "/data/id", model: "OutboundMessage", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the OutboundMessage row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/messages/:id", pointer: "/data/sentBy/id", model: "User", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/messages/:id", pointer: "/data/sentById", model: "User", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/messages", pointer: "/data/[]/companyId", model: "Company", reason: "5 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/messages", pointer: "/data/[]/id", model: "OutboundMessage", reason: "5 id(s) on this route; every PostgreSQL value resolves through legacy_id to the OutboundMessage row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/messages", pointer: "/data/[]/sentBy/id", model: "User", reason: "5 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/messages", pointer: "/data/[]/sentById", model: "User", reason: "5 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/sms/messages", pointer: "/data/[]/createdBy/id", model: "User", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/sms/messages", pointer: "/data/[]/id", model: "SmsMessage", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the SmsMessage row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/sms/recipients", pointer: "/data/[]/id", model: "User", reason: "21 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/sms/recipients", pointer: "/data/[]/id", model: "User", reason: "5 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
];
