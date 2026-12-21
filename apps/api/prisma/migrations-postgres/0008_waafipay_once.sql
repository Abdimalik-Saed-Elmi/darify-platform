-- =====================================================================================
-- 0008_waafipay_once.sql
--
-- WAAFIPAY CHARGES AN INVOICE ONCE AND REVERSES A PAYMENT ONCE. Hand-written, not generated. Applied with the other
-- raw DDL by scripts/postgres-boot/apply-raw-ddl.js.
--
-- one_waafi_attempt_per_invoice: at most one attempt in flight (PENDING or PROCESSING) per Invoice. Creating the
-- attempt is the claim: the second of two requests is refused before WaafiPay is called. MongoDB has the same index by
-- the same name (src/lib/partial-unique-indexes.ts). An attempt that ended does not count, so it can be tried again.
-- Rows already stored must satisfy it: an Invoice with two attempts in flight is refused here.
--
-- refund_claimed_at: set by one conditional write before a reversal is sent (schema.postgres.prisma has it too).
--
-- outcome_unknown_at, on both tables: when WaafiPay's answer to an attempt became unknown. While it is set, nothing ends
-- the attempt and it blocks the next one; only WaafiPay's signed message or an administrator's settlement clears it.
--
-- one_platform_waafi_attempt_per_company: the same rule for the platform's own subscription payments, per Company
-- (PlatformWaafiPayController.paySubscriptionWaafi). MongoDB has the same index by the same name.
-- =====================================================================================

BEGIN;

ALTER TABLE "waafipay_transactions" ADD COLUMN "refund_claimed_at" TIMESTAMP(3);

ALTER TABLE "waafipay_transactions" ADD COLUMN "outcome_unknown_at" TIMESTAMP(3);

ALTER TABLE "platform_waafipay_transactions" ADD COLUMN "outcome_unknown_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "one_waafi_attempt_per_invoice" ON "waafipay_transactions" ("company_id", "invoice_id") WHERE ("status" = 'PENDING') OR ("status" = 'PROCESSING');

CREATE UNIQUE INDEX "one_platform_waafi_attempt_per_company" ON "platform_waafipay_transactions" ("company_id") WHERE ("status" = 'PENDING') OR ("status" = 'PROCESSING');

COMMIT;
