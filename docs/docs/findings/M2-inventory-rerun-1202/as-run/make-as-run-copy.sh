#!/usr/bin/env bash
# mk.sh <lane-script-basename> <tag> <attempt> <mongo-port> <harness-mongo-port> <harness-pg-port>
# Writes an as-run copy of the committed retake script with ONLY its resources renamed
# (ticket 60's own dbpath, PostgreSQL database, ports, replica set and container temp names).
set -eu
SRC="/c/dev/m2-rrw-wt/apps/api/scripts/m2/$1"
TAG="$2"; ATT="$3"; MP="$4"; HM="$5"; HP="$6"
DST="/c/Users/hp/AppData/Local/Temp/claude/9038ca9e1ad8ef66/652865d3-99e3-4e45-bb6e-12bda5ce00e1/scratchpad/asrun-$TAG-$ATT.sh"
sed -e "s|^HERE=.*|HERE=\"/c/dev/m2-rrw-wt/apps/api/scripts/m2\"|" \
    -e "s|^MONGO_PORT=.*|MONGO_PORT=$MP|" \
    -e "s|^REPLSET=.*|REPLSET=rrw$TAG|" \
    -e "s|^DBPATH=.*|DBPATH=\"C:/dev/m2-rrw-$TAG-$ATT-mongo\"|" \
    -e "s|^PG_DB=.*|PG_DB=rrw_${TAG}_${ATT}_pg|" \
    -e "s|^HARNESS_MONGO_PORT=.*|HARNESS_MONGO_PORT=$HM|" \
    -e "s|^HARNESS_PG_PORT=.*|HARNESS_PG_PORT=$HP|" \
    -e "s|/tmp/m2[a-z0-9]*-|/tmp/rrw-$TAG-$ATT-|g" \
    "$SRC" > "$DST"
diff --strip-trailing-cr "$SRC" "$DST" || true
echo "$DST"
