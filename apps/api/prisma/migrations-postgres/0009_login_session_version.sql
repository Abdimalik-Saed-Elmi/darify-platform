-- =====================================================================================
-- 0009_login_session_version.sql
--
-- A LOGIN'S SESSIONS END TOGETHER. Hand-written, not generated. Applied with the other raw DDL by
-- scripts/postgres-boot/apply-raw-ddl.js.
--
-- session_version: every token the app signs carries the login's session_version at that moment. A password set or
-- changed adds one, in the same write as the password, and the sign-in check refuses a token whose number is not the
-- login's current one. So every session the login had before the change ends, on every device, and a new sign-in
-- works at once. Rows already stored start at 0, which is also what a token without the number is read as.
-- MongoDB has the same field (schema.prisma), optional there; a document without it is read as 0.
-- =====================================================================================

BEGIN;

ALTER TABLE "user" ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 0;

COMMIT;
