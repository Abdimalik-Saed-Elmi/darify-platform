-- =====================================================================================
-- 0010_one_active_platform_email_template.sql
--
-- ONE PLATFORM E-MAIL TEMPLATE OF A TYPE IS IN USE. Hand-written, not generated. Applied with the other raw DDL by
-- scripts/postgres-boot/apply-raw-ddl.js.
--
-- one_active_platform_email_template_per_type: at most one row of platform_email_templates per type has is_active
-- true. Switching one on switches the others of its type off in the same transaction
-- (src/services/integration/platform-email-template.service.ts); of two switched on at the same moment, the second is
-- refused with 409 ANOTHER_TEMPLATE_ACTIVATED. Rows already stored must satisfy it: two active templates of one type
-- are refused here.
-- =====================================================================================

BEGIN;

CREATE UNIQUE INDEX "one_active_platform_email_template_per_type" ON "platform_email_templates" ("type") WHERE "is_active" = true;

COMMIT;
