/*
 * M2 lane `m2-accounting` - TICKET 66's resolve-id RULES, kept apart from rules-accounting.ts (which
 * is the Nov-26 branch's file, byte-for-byte) so the port's additions are visible as additions.
 *
 * WHY THERE ARE NEW RULES AT ALL: on the branch these routes answered 500 on PostgreSQL (the isSet
 * translation had not landed and the posting key was carried verbatim), so their ids never reached a
 * comparison. On main they answer 200, and each id below differs only by its spelling. Every rule was
 * DERIVED, not typed: scripts/m2/derive-resolve-id-rules.mjs read the m2-accounting port's contact-2
 * report (docs/docs/findings/M2-accounting-port66-1202/contact-2-loader-repaired/comparator-report-run1.json)
 * and kept a (route, pointer) only when EVERY one of its PostgreSQL values resolved through legacy_id to
 * the MongoDB side's value, in ONE model. A wrong record's id is still a difference.
 */
import type { NormalisationRule } from "./normalisation";

export const ACCOUNTING_PORT66_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/admin/accounting/chart", pointer: "/data/groups/[]/accounts/[]/cashAndBankAccountId", model: "Account", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Account row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/chart", pointer: "/data/groups/[]/accounts/[]/id", model: "LedgerAccount", reason: "36 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LedgerAccount row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/ledger-accounts", pointer: "/data/[]/cashAndBankAccountId", model: "Account", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Account row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/ledger-accounts", pointer: "/data/[]/id", model: "LedgerAccount", reason: "36 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LedgerAccount row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/opening-balances", pointer: "/data/entry/createdById", model: "User", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/opening-balances", pointer: "/data/entry/id", model: "JournalEntry", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the JournalEntry row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/opening-balances", pointer: "/data/lines/[]/ledgerAccountId", model: "LedgerAccount", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LedgerAccount row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/reports/balance-sheet", pointer: "/data/openingEntryId", model: "JournalEntry", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the JournalEntry row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/reports/expenses", pointer: "/data/buildingId", model: "Building", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/reports/expenses", pointer: "/data/openingEntryId", model: "JournalEntry", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the JournalEntry row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/reports/health-check", pointer: "/data/openingEntryId", model: "JournalEntry", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the JournalEntry row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/reports/health-check", pointer: "/data/rows/[]/ledgerAccountId", model: "LedgerAccount", reason: "13 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LedgerAccount row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/reports/profit-and-loss", pointer: "/data/openingEntryId", model: "JournalEntry", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the JournalEntry row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/accounting/reports/trial-balance", pointer: "/data/openingEntryId", model: "JournalEntry", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the JournalEntry row the MongoDB side names." },
];
