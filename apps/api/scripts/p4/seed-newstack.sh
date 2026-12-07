#!/usr/bin/env bash
# M3 (Phase 4 started) - THE SCRATCH POSTGRESQL DATABASE THE NEW-STACK PREVIEW SERVES, built the way the
# write comparator's lanes build theirs, then ONE login made usable.
#
#   bash apps/api/scripts/p4/seed-newstack.sh <workdir>
#
# Called by scripts/dev-newstack.mjs (`pnpm dev:newstack`) when the database does not exist yet, or with
# `--reseed`. It runs the write comparator's own lane steps (scripts/p2/write-comparator/run-lane.sh,
# invoked, not copied or edited):
#
#   mongod replset   a SCRATCH mongod on NEWSTACK_MONGO_PORT (default 27815) with a fresh dbpath under
#                    <workdir>, its PID recorded - the shared fixture on 27017 is only READ, by the next step
#   source           the facilities model set copied out of sukaan_b23_test (27017, READ ONLY)
#   pgdb ddl         NEWSTACK_PG_DB (default p202_m3, must start with p202_) dropped, created from empty in
#                    the sukaan-pg container, the committed baseline and the raw DDL applied
#   load             fixture-lane.ts: the copied rows into PostgreSQL (and the scratch mongod's own arm DB)
#   stop             the scratch mongod stopped BY ITS RECORDED PID; its dbpath is then removed
#
# THE MINIMUM ADDED FOR A BROWSER LOGIN (there is no other seed path for one on PostgreSQL): the fixture is
# anonymised, so nobody knows any password in it. The comparator never logs in - it mints tokens. This sets
# the password of ONE user, the comparator's own admin actor (ahmed@gmail.com), to NEWSTACK_PASSWORD
# (default "Newstack-M3-preview") and clears that user's two-factor flag, IN THE SCRATCH DATABASE ONLY.
#
# Exit code: 0 seeded, non-zero not (the failing step says why on stderr).
set -u
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
WORK="${1:?usage: seed-newstack.sh <workdir>}"
mkdir -p "$WORK"
WORK="$(cd "$WORK" && pwd)"
PG_DB="${NEWSTACK_PG_DB:-p202_m3}"
MONGO_PORT="${NEWSTACK_MONGO_PORT:-27815}"
LOGIN_EMAIL="${NEWSTACK_LOGIN_EMAIL:-ahmed@gmail.com}"
LOGIN_PASSWORD="${NEWSTACK_PASSWORD:-Newstack-M3-preview}"
case "$PG_DB" in p202_*) ;; *) echo "NEWSTACK_PG_DB must start with p202_" >&2; exit 2 ;; esac

DBPATH="$WORK/mongod-scratch"
LANE_OUT="$WORK/lane"
if [ -e "$DBPATH" ]; then
  # A dbpath left by an interrupted seed. Never follow a reparse point (junction/symlink) when deleting.
  if [ -L "$DBPATH" ] || powershell.exe -NoProfile -Command "if ((Get-Item -LiteralPath '$(cygpath -w "$DBPATH")' -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 1 } else { exit 0 }" < /dev/null; [ $? -ne 0 ]; then
    echo "$DBPATH is a reparse point; refusing to delete it" >&2; exit 2
  fi
  rm -rf "$DBPATH"
fi
rm -rf "$LANE_OUT"

P2_PG_DB="$PG_DB" P2_MONGO_PORT="$MONGO_PORT" \
  bash "$API/scripts/p2/write-comparator/run-lane.sh" "$LANE_OUT" "$DBPATH" mongod replset source pgdb ddl load stop
rc=$?
# The scratch mongod is stopped by the lane's own `stop` step on success. On failure stop it here, by PID.
if [ -s "$LANE_OUT/pids" ]; then
  while read -r pid label; do
    [ -n "$pid" ] || continue
    powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null
    echo "stopped $label (PID $pid)" >&2
  done < "$LANE_OUT/pids"
fi
[ "$rc" -eq 0 ] || { echo "seed: the lane steps failed (exit $rc); logs in $LANE_OUT" >&2; exit "$rc"; }
for _ in $(seq 1 30); do (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null || break; sleep 1; done
[ -L "$DBPATH" ] || rm -rf "$DBPATH"

HASH="$(cd "$API" && node -e "process.stdout.write(require('bcryptjs').hashSync(process.argv[1], 12))" "$LOGIN_PASSWORD")" || exit 2
USER_TABLE="$(docker exec sukaan-pg psql -U sukaan -d "$PG_DB" -Atc "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename IN ('User','users','user') LIMIT 1")"
[ -n "$USER_TABLE" ] || { echo "seed: no user table in $PG_DB" >&2; exit 2; }
n="$(docker exec sukaan-pg psql -U sukaan -d "$PG_DB" -v ON_ERROR_STOP=1 -qAtc \
  "UPDATE \"$USER_TABLE\" SET password = '$HASH', two_factor_enabled = false WHERE email = '$LOGIN_EMAIL' RETURNING id" | grep -c .)"
[ "$n" = "1" ] || { echo "seed: expected exactly one $LOGIN_EMAIL in $PG_DB, updated $n" >&2; exit 2; }
echo "seed: $PG_DB ready; login $LOGIN_EMAIL / $LOGIN_PASSWORD" >&2
exit 0
