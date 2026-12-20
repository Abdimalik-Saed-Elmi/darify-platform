-- =====================================================================================
-- 0008_waafipay_once.sql
--
-- WAAFIPAY CHARGES AN INVOICE ONCE AND REVERSES A PAYMENT ONCE. Hand-written, not generated. Applied with the other
-- raw DDL by scripts/postgres-boot/apply-raw-ddl.js. (0007 belongs to another branch; the two touch no common table.)
--
-- one_waafi_attempt_per_invoice: at most one attempt in flight (PENDING or PROCESSING) per Invoice. Creating the
-- attempt is the claim: the second of two requests is refused before WaafiPay is called. MongoDB has the same index by
-- the same name (src/lib/partial-unique-indexes.ts). An attempt that ended does not count, so it can be tried again.
-- Rows already stored must satisfy it: an Invoice with two attempts in flight is refused here.
--
-- refund_claimed_at: set by one conditional write before a reversal is sent (schema.postgres.prisma has it too).
-- =====================================================================================

BEGIN;

ALTER TABLE "waafipay_transactions" ADD COLUMN "refund_claimed_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "one_waafi_attempt_per_invoice" ON "waafipay_transactions" ("company_id", "invoice_id") WHERE ("status" = 'PENDING') OR ("status" = 'PROCESSING');

COMMIT;
