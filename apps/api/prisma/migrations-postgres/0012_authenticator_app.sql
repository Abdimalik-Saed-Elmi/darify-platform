-- =====================================================================================
-- 0012_authenticator_app.sql
--
-- A LOGIN'S AUTHENTICATOR APP. Hand-written, not generated. Applied with the other raw DDL by
-- scripts/postgres-boot/apply-raw-ddl.js.
--
-- app_secret and app_pending_secret: the app's secret, sealed with AES-GCM under a key derived from
-- SMS_CREDENTIALS_KEY; the pending one counts for nothing until one right code moves it to app_secret. app_enabled_at:
-- when the app was confirmed; the app is on exactly when it is set. app_last_step: the 30-second step of the last code
-- accepted, so each code works once. app_recovery_codes: the HMAC of each unused recovery code; one is taken out as it
-- is used. MongoDB has the same fields (schema.prisma), optional there. src/areas/platform/authenticator-app/.
--
-- Administrators (the platform's and each Company's) may no longer sign in without the app. Their session version goes
-- up by one, so every session they have now ends and their next sign-in sets the app up (migration 0009 says what the
-- number is). Nobody else's sessions are touched.
-- =====================================================================================

BEGIN;

ALTER TABLE "user" ADD COLUMN "app_secret" TEXT;
ALTER TABLE "user" ADD COLUMN "app_pending_secret" TEXT;
ALTER TABLE "user" ADD COLUMN "app_enabled_at" TIMESTAMP(3);
ALTER TABLE "user" ADD COLUMN "app_last_step" INTEGER;
ALTER TABLE "user" ADD COLUMN "app_recovery_codes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "user" SET "session_version" = "session_version" + 1 WHERE "role" IN ('GLOBAL_ADMIN', 'ADMIN');

COMMIT;
