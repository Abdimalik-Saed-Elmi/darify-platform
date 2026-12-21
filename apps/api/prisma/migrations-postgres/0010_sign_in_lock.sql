-- =====================================================================================
-- 0010_sign_in_lock.sql
--
-- FIVE WRONG PASSWORDS LOCK A LOGIN FOR FIFTEEN MINUTES. Hand-written, not generated. Applied with the other raw DDL by
-- scripts/postgres-boot/apply-raw-ddl.js.
--
-- failed_sign_ins: wrong passwords (and wrong authenticator codes) in a row. sign_in_locked_until: set by the fifth,
-- fifteen minutes on; until then no password of the login is compared. A correct sign-in, a password set and an unlock
-- put both back. Kept in the login's own row so a restart forgets nothing (src/lib/sign-in-lock.ts). Rows already
-- stored start with no try spent and no lock. MongoDB has the same fields (schema.prisma), optional there.
-- =====================================================================================

BEGIN;

ALTER TABLE "user" ADD COLUMN "failed_sign_ins" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "user" ADD COLUMN "sign_in_locked_until" TIMESTAMP(3);

COMMIT;
