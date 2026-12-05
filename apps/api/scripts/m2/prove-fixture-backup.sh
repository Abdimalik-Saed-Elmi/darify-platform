#!/usr/bin/env bash
# TICKET 78 - THE SHARED FIXTURE'S BACKUP, AND ITS VERIFICATION BY RESTORE, taken immediately
# before the one irreversible write of this ticket.
#
# A BACKUP NOBODY HAS RESTORED IS NOT A BACKUP, and this is the backup that stands between
# `sukaan_b23_test` - the reference for every lane and every coverage claim in Phase 1 - and a
# mistake. So it is not taken and filed: it is taken, restored into a database of this ticket's
# own, and the restored copy is compared with the original on BOTH things a restore can lose:
#   - DOCUMENTS, by sha256 over canonical EJSON per collection, ordered by _id;
#   - INDEXES, per collection, normalised and sorted - which a document checksum cannot see, and
#     which the review found was an UNRUN ARM of the tool until this ticket planted three shapes
#     for it (the real fixture carries 452 indexes across 141 of 146 collections).
#
# The shared fixture is READ here and never written. The restore target must be empty and the
# restore refuses port 27017 and `sukaan_b23_test` outright.
#
#   bash apps/api/scripts/m2/prove-fixture-backup.sh <backupDir> <verifyUrl> <verifyDb> <outDir>
#
# Verdict is this script's exit code: 0 the backup restores to the same database, 1 it does not,
# 2 a step could not answer. NOTHING MAY BE WRITTEN TO THE FIXTURE UNLESS THIS EXITS 0.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
BACKUP="${1:?usage: prove-fixture-backup.sh <backupDir> <verifyUrl> <verifyDb> <outDir>}"
VURL="${2:?verify mongo url}"
VDB="${3:?verify db}"
OUT="${4:?outdir}"
SRC_URL="${SUKAAN_FIXTURE_URL:-mongodb://127.0.0.1:27017}"
SRC_DB="${SUKAAN_FIXTURE_DB:-sukaan_b23_test}"
mkdir -p "$OUT" "$BACKUP"; OUT="$(cd "$OUT" && pwd)"
EX="$OUT/exit-codes.txt"; : > "$EX"
bad=0
run() { local n="$1" w="$2"; shift 2; "$@"; local rc=$?; printf '%-56s exit %s (expected %s)%s\n' "$n" "$rc" "$w" "$([ "$rc" = "$w" ] || printf ' <- NOT AS EXPECTED')" >> "$EX"; [ "$rc" = "$w" ] || bad=$((bad+1)); }

indexes() { # indexes <url> <db> <out.json>
  node -e "
const {MongoClient}=require('mongodb');const fs=require('fs');
(async()=>{const c=new MongoClient(process.argv[1]);await c.connect();const db=c.db(process.argv[2]);
 const names=(await db.listCollections({type:'collection'},{nameOnly:true}).toArray()).map(x=>x.name).filter(n=>!n.startsWith('system.')).sort();
 const out={};let total=0;
 for(const n of names){const ix=(await db.collection(n).listIndexes().toArray()).filter(i=>i.name!=='_id_').map(({v,...r})=>JSON.stringify(r,Object.keys(r).sort())).sort();out[n]=ix;total+=ix.length;}
 fs.writeFileSync(process.argv[3],JSON.stringify({db:process.argv[2],collections:names.length,indexes:total,byCollection:out},null,1));
 console.error('INDEXES LISTED: '+total+' over '+names.length+' collection(s) of '+process.argv[2]);
 await c.close();
 if(!names.length){console.error('CANNOT ANSWER: no collection');process.exit(2);}
 process.exit(0);})().catch(e=>{console.error('INDEX LIST CANNOT ANSWER: '+e.message);process.exit(2)});
" "$1" "$2" "$3"
}

run "00 sha256 the FIXTURE (read-only)" 0 node "$HERE/sha256-collections.mjs" "$SRC_URL" "$SRC_DB" "$OUT/00-sha-fixture.json"
run "01 list the FIXTURE's indexes (read-only)" 0 indexes "$SRC_URL" "$SRC_DB" "$OUT/01-indexes-fixture.json"
run "02 DUMP the fixture to EJSON (read-only)" 0 env SUKAAN_BACKFILL_ALLOW_SHARED=yes node "$HERE/ejson-backup-database.mjs" --dump "$SRC_URL" "$SRC_DB" "$BACKUP"
run "03 RESTORE into this ticket's own database" 0 node "$HERE/ejson-backup-database.mjs" --restore "$VURL" "$VDB" "$BACKUP"
run "04 the restore REFUSES the fixture itself" 2 node "$HERE/ejson-backup-database.mjs" --restore "$SRC_URL" "$SRC_DB" "$BACKUP"
run "05 sha256 the RESTORED copy" 0 node "$HERE/sha256-collections.mjs" "$VURL" "$VDB" "$OUT/05-sha-restored.json"
run "06 list the RESTORED copy's indexes" 0 indexes "$VURL" "$VDB" "$OUT/06-indexes-restored.json"

node -e "
const fs=require('fs');const r=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const a=r(process.argv[1]).collection, b=r(process.argv[2]).collection;
const ia=r(process.argv[3]), ib=r(process.argv[4]);
const names=[...new Set([...Object.keys(a),...Object.keys(b)])].sort();
if(!names.length){console.error('CANNOT ANSWER: no collection compared');process.exit(2);}
const docDiff=names.filter(n=>!a[n]||!b[n]||a[n].sha256!==b[n].sha256||a[n].documents!==b[n].documents);
const inames=[...new Set([...Object.keys(ia.byCollection),...Object.keys(ib.byCollection)])].sort();
const ixDiff=inames.filter(n=>JSON.stringify(ia.byCollection[n]||[])!==JSON.stringify(ib.byCollection[n]||[]));
if(!ia.indexes){console.error('CANNOT ANSWER: the fixture reported 0 indexes, so the index arm would pass having compared nothing');process.exit(2);}
const out={verdict:(docDiff.length||ixDiff.length)?'BACKUP DOES NOT RESTORE THE SAME DATABASE':'BACKUP RESTORES THE SAME DATABASE',
 collectionsCompared:names.length,documentsDiffering:docDiff,indexesComparedOnTheFixture:ia.indexes,indexesComparedOnTheRestore:ib.indexes,collectionsWithDifferingIndexes:ixDiff};
fs.writeFileSync(process.argv[5],JSON.stringify(out,null,1));
console.error(out.verdict+': '+names.length+' collections, '+docDiff.length+' with differing documents; '+ia.indexes+' vs '+ib.indexes+' indexes, '+ixDiff.length+' collection(s) differing');
process.exit((docDiff.length||ixDiff.length)?1:0);
" "$OUT/00-sha-fixture.json" "$OUT/05-sha-restored.json" "$OUT/01-indexes-fixture.json" "$OUT/06-indexes-restored.json" "$OUT/07-verdict.json"
rc=$?; printf '%-56s exit %s (expected 0)%s\n' "07 documents AND indexes identical" "$rc" "$([ "$rc" = 0 ] || printf ' <- NOT AS EXPECTED')" >> "$EX"
[ "$rc" = 0 ] || bad=$((bad+1))

cat "$EX" >&2
[ "$bad" -gt 0 ] && { echo "PROVE-FIXTURE-BACKUP FAIL: $bad step(s) did not answer as expected - DO NOT WRITE TO THE FIXTURE" >&2; exit 1; }
echo "PROVE-FIXTURE-BACKUP PASS: the backup restores the same database, documents and indexes" >&2
exit 0
