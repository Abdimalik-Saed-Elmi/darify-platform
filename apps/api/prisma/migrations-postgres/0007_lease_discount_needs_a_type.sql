-- =====================================================================================
-- 0007_lease_discount_needs_a_type.sql
--
-- A LEASE WITH NO DISCOUNT TYPE HOLDS NO DISCOUNT AMOUNT. Hand-written, not generated.
--
-- 0002 states this rule already, but its constraint lets the row through: with a missing type every
-- comparison gives NULL, the whole condition is then NULL and not false, and PostgreSQL refuses a row
-- only when the condition is false. This one asks about the missing type with IS NOT NULL, which is
-- never NULL, so it always answers. It stands beside the one of 0002, which still judges each type.
--
-- The four rules beside it in 0002 (financial_payment, promo_code, unit_fee_settings, company_override)
-- are written the same way, but their type column is NOT NULL, so a missing type never reaches them.
--
-- Rows already stored must satisfy it: a lease with an amount and no type stops this file, and nothing
-- is changed. Give that lease a type, or clear its amount, and run it again.
-- =====================================================================================

BEGIN;

ALTER TABLE "lease" ADD CONSTRAINT "lease_discount_amount_needs_a_type" CHECK (
  ("discount_type" IS NOT NULL) OR (COALESCE("discount_amount", 0) = 0)
);

COMMIT;
