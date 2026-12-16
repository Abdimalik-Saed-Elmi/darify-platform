#!/usr/bin/env bash
# P3 F1: apply-raw-ddl.js's new partial-unique read-back must go RED when a guard is not there.
# Plant: declare one 0005 statement (one_active_mandate_per_unit) as a skipped exception, so the
# runner does not apply it; on a fresh database with 0001 the read-back must report it missing and the
# runner must exit 1. Note a declared skip alone does NOT fail the runner - only the read-back can.
# The exceptions file is restored and its sha256 checked. Verdict: apply-raw-ddl-plant-report.json.
#   prove-readback-red.sh <scratch database name on sukaan-pg>
set -u
DB="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../../../../apps/api" && pwd)"
EXC="$API/scripts/postgres-boot/raw-ddl-exceptions.json"
ORIG="$(mktemp)"; cp "$EXC" "$ORIG"; SHA="$(sha256sum "$EXC" | cut -d' ' -f1)"
restore() { cp "$ORIG" "$EXC"; [ "$(sha256sum "$EXC" | cut -d' ' -f1)" = "$SHA" ] || { echo "RESTORE FAILED" >&2; exit 2; }; }
trap restore EXIT
STMT_SHA="$(node -e '
const fs=require("fs"),c=require("crypto");
const t=fs.readFileSync(process.argv[1],"utf8").split(/\r?\n/).find(l=>l.startsWith("CREATE UNIQUE INDEX \"one_active_mandate_per_unit\""));
console.log(c.createHash("sha256").update(t.trim().replace(/;\s*$/,"")).digest("hex"));' "$(cygpath -w "$API/prisma/migrations-postgres/0005_money_guards_partial_unique.sql")")"
node -e '
const fs=require("fs");const p=process.argv[1];const j=JSON.parse(fs.readFileSync(p,"utf8"));
j.statements[process.argv[2]]={reason:"F1 PLANT: skip one_active_mandate_per_unit to prove the read-back goes red"};
fs.writeFileSync(p,JSON.stringify(j,null,2));' "$(cygpath -w "$EXC")" "$STMT_SHA"
MSYS_NO_PATHCONV=1 docker exec sukaan-pg psql -U sukaan -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB" >/dev/null || exit 2
MSYS_NO_PATHCONV=1 docker cp "$(cygpath -w "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" sukaan-pg:/tmp/$DB-0001.sql >/dev/null
MSYS_NO_PATHCONV=1 docker exec sukaan-pg psql -U sukaan -d $DB -v ON_ERROR_STOP=1 -q -f /tmp/$DB-0001.sql >/dev/null 2>&1 || exit 2
MSYS_NO_PATHCONV=1 docker exec sukaan-pg rm -f /tmp/$DB-0001.sql
( cd "$API" && DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$DB" node scripts/postgres-boot/apply-raw-ddl.js --report="$(cygpath -m "$HERE/apply-raw-ddl-plant-report.json")" >/dev/null 2>&1 )
rc=$?
MSYS_NO_PATHCONV=1 docker exec sukaan-pg psql -U sukaan -d postgres -c "DROP DATABASE $DB" >/dev/null
echo "planted apply-raw-ddl exit $rc (required: 1)"
node -e '
const j=require(process.argv[1]);const m=j.partialUniqueIndexes.missing.map(x=>x.index);
const ok=j.verdict==="FAIL"&&j.counts.failed===0&&j.counts.declaredSkip===1&&m.length===1&&m[0]==="one_active_mandate_per_unit";
console.log(JSON.stringify({readbackRed:ok,verdict:j.verdict,missing:m,declaredSkip:j.counts.declaredSkip,failed:j.counts.failed}));process.exit(ok?0:1);' "$(cygpath -w "$HERE/apply-raw-ddl-plant-report.json")" && [ "$rc" = "1" ]
