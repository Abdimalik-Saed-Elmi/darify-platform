-- =====================================================================================
-- 0005_money_guards_partial_unique.sql
--
-- Phase 3 F1 (docs/plans/phase-3/02-remaining-money.md, Finding A; owner ruling 1 of §7,
-- approved 16 December 2026: "PostgreSQL gets the six unique guards MongoDB already has, over
-- live rows"). Hand-written, not generated: the six indexes below are declared in application
-- code on MongoDB (they were never in schema.prisma), so no generator holds them. It runs after
-- 0004_text_search_folded_companions.sql and is applied by scripts/postgres-boot/apply-raw-ddl.js
-- with 0002..0004, statement by statement.
--
-- WHAT WAS MISSING, MEASURED (not read). A scratch database with 0001..0004 applied has NO unique
-- index on any of these six column sets, and a double insert of each guarded duplicate was
-- ACCEPTED (both rows landed): docs/docs/findings/P3-F1-pg-money-guards/before-0005-finding-a.json.
-- With this file applied, every one of the six is REFUSED by the index named here:
-- after-0005-finding-a.json in the same folder.
--
-- THE PREDICATE IS MONGODB'S, MINUS THE DATE. Each MongoDB filter is copied term for term,
-- translated to columns, except `createdAt >= UNIQUENESS_CUTOFF` (Tier 2's four, partial-unique-
-- indexes.ts). That clause is ADR-049 D1/D2's partial BY DATE, which 0002 §3 and ADR-055 put
-- back at T-IMPORT, when imported historical rows exist to be tolerated; on a fresh database
-- there is nothing to partition, so the index is full over live rows. It is not built here.
--
-- THE TWO FinancialPayment INDEXES HAVE NO DELETION TERM, EXACTLY AS ON MONGODB. A soft-deleted
-- payment keeps its gateway reference and its receipt number, and no new payment may take either.
-- This is NOT ADR-055's soft-delete partial (0002 §2), on purpose; the ruling is "the six guards
-- MongoDB already has", and a live-only form was measured to be weaker where money is concerned
-- (Fable's review of #196):
--   - the gateway reference: a WaafiPay payment that was REFUNDED may then be cancelled
--     (payment-delete.service.ts allows a gateway payment once REFUNDED), which soft-deletes it.
--     The finalize's own lookups read `isDeleted: false` (waafi-invoice-payment.service.ts), so a
--     redelivered authorization webhook would record the same gateway money a SECOND time. Only
--     the index refuses it, and only if the deleted row still counts;
--   - the receipt number: the application's rule is "held by ANY receipt of the Company, deleted
--     or not" (account-ledger.service.ts, generateReceiptNumber / ReceiptNumberTakenError). A
--     live-only index would leave the concurrent form of that rule open.
-- The other four carry their own liveness term on MongoDB (isDeleted, state, isActive, isVoided),
-- so theirs is copied as it is.
--
-- NAMES. The two that already had snake-case names on MongoDB keep them, so one name reads on
-- both engines. The four Tier 2 names are camelCase Prisma-style names on MongoDB; here they
-- follow 0002's naming: `<table>_<columns>_key` for the two FinancialPayment ones, which cover deleted
-- rows too, and `_live_key` / `_held_key` where the predicate is a liveness term. The P2002 recognisers match both
-- (src/lib/unique-violation.ts), from what Prisma was MEASURED to report for a raw PostgreSQL
-- index: docs/docs/findings/P3-F1-pg-money-guards/p2002-meta.json.
--
-- NOT IN schema.postgres.prisma, ON PURPOSE. Prisma's schema language cannot state a partial
-- index, and none of the six was ever an @@unique in either schema; declaring one would make the
-- generated client's 0001 create a FULL unique that this file would then have to drop, as 0002
-- §2 does. The deliberate drift is the same as 0002's.
-- =====================================================================================

BEGIN;

-- 1. M1: one WaafiPay transaction gives at most one payment.
--    MongoDB: FinancialPayment_companyId_gatewayReference_key, { companyId, gatewayReference },
--    partial { gatewayReference: { $type: "string" } } (lib/partial-unique-indexes.ts).
--    No deletion term: a refunded-then-cancelled payment's reference stays taken (see the header).
CREATE UNIQUE INDEX "financial_payment_company_id_gateway_reference_key" ON "financial_payment" ("company_id", "gateway_reference") WHERE "gateway_reference" IS NOT NULL;

-- 2. M2: no two receipts of a Company share a number.
--    MongoDB: FinancialPayment_companyId_receiptNumber_key, { companyId, receiptNumber }, no filter
--    besides the date, so here no filter at all: a FULL unique over every row, deleted or not
--    (receipt_number is NOT NULL, so nothing is left out).
CREATE UNIQUE INDEX "financial_payment_company_id_receipt_number_key" ON "financial_payment" ("company_id", "receipt_number");

-- 3. M14: one Utility Charge per Unit, utility type and period start (not deleted).
--    MongoDB: UtilityCharge_companyId_unitId_type_periodStart_key, partial { isDeleted: false }.
CREATE UNIQUE INDEX "utility_charge_company_id_unit_id_type_period_start_live_key" ON "utility_charge" ("company_id", "unit_id", "type", "period_start") WHERE "is_deleted" = false;

-- 4. Brief 14 D: one HELD reservation per Unit (lapsed or live: a partial filter cannot compare
--    with today, and the service agrees - reservation.service.ts).
--    MongoDB: Reservation_companyId_unitId_key on pm_reservations, partial { state: "HELD" }.
CREATE UNIQUE INDEX "pm_reservations_company_id_unit_id_held_key" ON "pm_reservations" ("company_id", "unit_id") WHERE "state" = 'HELD';

-- 5. Phase 0 step 8: one active Mandate per Unit.
--    MongoDB: one_active_mandate_per_unit, { unitId }, partial { isActive: true, isDeleted: false }
--    (areas/pm/mandate/mandate-index.ts).
CREATE UNIQUE INDEX "one_active_mandate_per_unit" ON "pm_management_mandates" ("unit_id") WHERE "is_active" = true AND "is_deleted" = false;

-- 6. Ticket 81: one live bill per Unit and billing period.
--    MongoDB: one_live_bill_per_unit_period, { unitId, billingPeriodStart, billingPeriodEnd },
--    partial { unitId: $type objectId, billingPeriodStart: $type date, billingPeriodEnd: $type
--    date, isVoided: false } (areas/utility/bill-index.ts). PostgreSQL already treats NULLs as
--    distinct in a unique index; the IS NOT NULL terms are kept so the predicate reads as
--    MongoDB's does.
CREATE UNIQUE INDEX "one_live_bill_per_unit_period" ON "utility_bill" ("unit_id", "billing_period_start", "billing_period_end") WHERE "unit_id" IS NOT NULL AND "billing_period_start" IS NOT NULL AND "billing_period_end" IS NOT NULL AND "is_voided" = false;

COMMIT;
