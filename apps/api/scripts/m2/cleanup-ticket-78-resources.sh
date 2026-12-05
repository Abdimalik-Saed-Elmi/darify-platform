#!/usr/bin/env bash
# TICKET 78 - RELEASE EVERY RESOURCE THIS TICKET TOOK, and prove it by ASKING, not by an exit code
# from the thing that released it. The port is asked whether it listens; the container is asked
# which databases it holds; the filesystem is asked whether the dbpath is there.
set -u
OUT="${1:?usage: cleanup.sh <out.txt>}"
#
# THE LOG MUST NOT LIVE IN A DIRECTORY THIS SCRIPT DELETES, and it did. The first run that included
# the evidence-directory section wrote its own log into C:/dev/t78-evidence and then removed the
# directory: the log vanished mid-run, and the copy taken afterwards silently picked up the
# PREVIOUS run's file - a record of a run that did not happen, produced by the cleanup of a ticket
# whose whole subject is evidence that measures nothing. Refused outright rather than worked around.
case "$(cd "$(dirname "$OUT")" 2>/dev/null && pwd)" in
  */t78-evidence|*/t78-evidence/*)
    echo "CLEANUP REFUSES: the log path $OUT is inside C:/dev/t78-evidence, which this script DELETES. Write it somewhere that survives the cleanup." >&2
    exit 2 ;;
esac
: > "$OUT"
say() { printf '%s\n' "$*" | tee -a "$OUT"; }

say "TICKET 78 CLEANUP - $(date -u +%Y-%m-%dT%H:%M:%SZ)"
say ""
say "-- 1. the mongods: shutdown, then the PORT is asked ------------------------------------------"
# A /dev/tcp probe of a CLOSED port can sit on a SYN timeout for minutes on Windows, so every
# probe gets a three-second ceiling. The first run of this script spent twenty minutes in it.
listens() { timeout 3 bash -c "(exec 3<>/dev/tcp/127.0.0.1/$1)" 2>/dev/null; }
for p in 27451 27452 27453 27454 27455 27456 27457 27458; do
  if listens "$p"; then
    # `timeout 10`, and process.exit rather than falling off the end: after shutdown:1 the
    # connection drops, the client is never closed, and node keeps the event loop alive forever.
    # The first version of this script sat in this loop for twenty minutes.
    timeout 10 node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient('mongodb://127.0.0.1:'+process.argv[1],{directConnection:true,serverSelectionTimeoutMS:4000});await c.connect();try{await c.db('admin').command({shutdown:1})}catch(e){};process.exit(0)})().catch(()=>process.exit(0))" "$p" > /dev/null 2>&1
    sleep 2
  fi
  if listens "$p"; then say "  port $p STILL LISTENS"; else say "  port $p is FREE (asked the port, not an exit code)"; fi
done

say ""
say "-- 2. the dbpaths: removed, then the FILESYSTEM is asked -------------------------------------"
for d in C:/dev/t78-dbs/mongo C:/dev/t78-dbs/p66-ar-a C:/dev/t78-dbs/p66-ar-b C:/dev/t78-dbs/p66-ar-c C:/dev/t78-dbs/p66-ar-d C:/dev/t78-dbs/p66-hrm-e C:/dev/t78-dbs/p66-hrm-e2 C:/dev/t78-dbs/p66-hrm-f; do
  rm -rf "$d" 2>/dev/null
  if [ -e "$d" ]; then say "  $d STILL EXISTS"; else say "  $d is GONE"; fi
done
rm -rf C:/dev/t78-dbs 2>/dev/null
[ -e C:/dev/t78-dbs ] && say "  C:/dev/t78-dbs STILL EXISTS" || say "  C:/dev/t78-dbs is GONE"

say ""
say "-- 3. the PostgreSQL databases: dropped, then the CONTAINER is asked -------------------------"
BEFORE="$(docker exec sukaan-pg psql -U sukaan -d postgres -t -A -c "select count(*) from pg_database where datname like 't78\_%'" | tr -d '\r')"
say "  t78_* databases before: $BEFORE"
for db in $(docker exec sukaan-pg psql -U sukaan -d postgres -t -A -c "select datname from pg_database where datname like 't78\_%'" | tr -d '\r'); do
  docker exec sukaan-pg psql -U sukaan -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $db WITH (FORCE)" > /dev/null 2>&1
  say "  dropped $db (exit $?)"
done
AFTER="$(docker exec sukaan-pg psql -U sukaan -d postgres -t -A -c "select count(*) from pg_database where datname like 't78\_%'" | tr -d '\r')"
say "  t78_* databases after:  $AFTER   <- asked the container, not the drop command's exit code"

say ""
say "-- 4. the scratch evidence directory --------------------------------------------------------"
# THE REVIEW'S FINDING 7: C:/dev/t78-evidence held 42 MB and this script claimed every resource was
# released without ever naming it. Everything worth keeping out of it is COMMITTED under
# docs/docs/findings/M2-ticket78-backfill-1205; what is left is lane logs, loaded-database dumps and
# intermediate reports. A resource a cleanup does not name is a resource a cleanup does not release.
EV_BEFORE="$(du -sm C:/dev/t78-evidence 2>/dev/null | cut -f1)"
say "  C:/dev/t78-evidence before: ${EV_BEFORE:-0} MB"
rm -rf C:/dev/t78-evidence 2>/dev/null
[ -e C:/dev/t78-evidence ] && say "  C:/dev/t78-evidence STILL EXISTS" || say "  C:/dev/t78-evidence is GONE"

say ""
say "-- 5. the throwaway gate clone --------------------------------------------------------------"
rm -rf C:/dev/t78-gate 2>/dev/null
[ -e C:/dev/t78-gate ] && say "  C:/dev/t78-gate STILL EXISTS" || say "  C:/dev/t78-gate is GONE"

say ""
if [ "$AFTER" = "0" ]; then say "CLEANUP: every t78 PostgreSQL database is gone."; else say "CLEANUP INCOMPLETE: $AFTER t78_* database(s) remain."; exit 1; fi
say ""
say "-- KEPT ON PURPOSE, and named so the next reader does not delete it ------------------------"
say "  C:/dev/t78-fixture-backup/ejson - the EJSON dump of sukaan_b23_test as it was BEFORE the"
say "  backfill, $(du -sm C:/dev/t78-fixture-backup 2>/dev/null | cut -f1) MB, verified BY RESTORE (146 collections, 452 indexes, 0 differences)."
say "  The committed journal reverses the backfill's 8438 writes and is the normal way back; this"
say "  dump is the way back from anything the journal cannot describe. It is NOT committed - it is"
say "  the whole fixture - so it lives on disk and it is named here rather than quietly kept."
[ -d C:/dev/t78-fixture-backup ] && say "  present" || say "  MISSING - the only rollback left is the committed journal"
say ""
say "The worktree C:/dev/t78-wt and its node_modules are KEPT: the shared-fixture step still has to"
say "run from it, and they are this worktree's own (never a junction or a symlink to a shared one)."
exit 0
