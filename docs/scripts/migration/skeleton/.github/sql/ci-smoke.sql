-- Applied by .github/workflows/ci.yml only while apps/api/prisma/migrations does not yet exist.
-- P3 creates the real Prisma migrations; the workflow prefers them the moment they appear and
-- never runs both.
--
-- This is not a placeholder that passes by doing nothing. It writes, reads back and asserts, so a
-- Postgres service that is up but unusable - wrong database, no permission, read-only - fails the
-- step rather than being reported as a pass.
\set ON_ERROR_STOP on

BEGIN;

CREATE TABLE IF NOT EXISTS ci_smoke (
  id            bigserial PRIMARY KEY,
  ran_at        timestamptz NOT NULL DEFAULT now(),
  -- Money is integer minor units (ADR-010). Even the smoke table says so, so that nobody
  -- copies a `double precision` money column out of this file.
  amount_minor  bigint      NOT NULL,
  CONSTRAINT ci_smoke_amount_nonnegative CHECK (amount_minor >= 0)
);

INSERT INTO ci_smoke (amount_minor) VALUES (1050);

DO $$
DECLARE
  n bigint;
BEGIN
  SELECT count(*) INTO n FROM ci_smoke WHERE amount_minor = 1050;
  IF n < 1 THEN
    RAISE EXCEPTION 'ci-smoke: wrote a row and could not read it back; the Postgres verdict would be meaningless';
  END IF;
END
$$;

-- The CHECK must actually be enforced, or the migration ran against something that is not
-- PostgreSQL behaving as PostgreSQL.
DO $$
BEGIN
  BEGIN
    INSERT INTO ci_smoke (amount_minor) VALUES (-1);
    RAISE EXCEPTION 'ci-smoke: a negative amount was accepted; the CHECK constraint is not enforced';
  EXCEPTION
    WHEN check_violation THEN NULL;
  END;
END
$$;

DROP TABLE ci_smoke;

COMMIT;
