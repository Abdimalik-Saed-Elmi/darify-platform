#!/usr/bin/env bash
# TICKET 78 - THE ONE WRITE TO sukaan_b23_test, with everything that has to be true before it
# asserted BY THIS SCRIPT rather than remembered by whoever runs it.
#
# The owner released the fixture on 5 December 2026 once ticket 64's step-3 worker confirmed it had
# only ever READ it. This is the step the whole ticket exists for, and it is the only irreversible
# one, so the preconditions are code:
#
#   1 the VERIFIED backup exists - prove-fixture-backup.sh's own verdict file says the dump
#     restores the same database, documents AND indexes (452 of them), and this script reads that
#     verdict rather than trusting that somebody ran it;
#   2 the DRY RUN's figures are the expected ones - 247 sites and 8438 field-writes. The brief said
#     STOP and report rather than proceed if the audit disagrees, so a disagreement is exit 1 here;
#   3 the fixture is RAGGED before the write (if it is already normalised, this script has nothing
#     to do and says so rather than writing);
#   4 after the write: 0 ragged, 0 absent-everywhere, the fixture gate GREEN, the collections the
#     backfill does not claim byte-identical, and THE INDEXES UNCHANGED - 452 before and after.
#
# The journal it writes is the ONLY way back. It is written to the backup directory, beside the
# EJSON dump, and committed.
#
#   bash apps/api/scripts/m2/apply-backfill-to-fixture.sh <outDir> <backupProofDir> <journalDir>
#
# Verdict is this script's exit code: 0 the fixture is normalised and every check passed, 1 a check
# failed, 2 a step could not answer. It writes nothing until steps 1-3 have passed.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?usage: apply-backfill-to-fixture.sh <outDir> <backupProofDir> <journalDir>}"
PROOF="${2:?the directory prove-fixture-backup.sh wrote}"
JDIR="${3:?where the journal goes - beside the EJSON dump}"
URL="${SUKAAN_FIXTURE_URL:-mongodb://127.0.0.1:27017}"
DB="${SUKAAN_FIXTURE_DB:-sukaan_b23_test}"
mkdir -p "$OUT" "$JDIR"; OUT="$(cd "$OUT" && pwd)"; JDIR="$(cd "$JDIR" && pwd)"
EX="$OUT/exit-codes.txt"; : > "$EX"
export SUKAAN_BACKFILL_ALLOW_SHARED=yes   # meant, on the command line, as the refusal requires
bad=0
note() { printf '%s\n' "$*" | tee -a "$EX"; }
run() { local n="$1" w="$2"; shift 2; "$@"; local rc=$?; printf '%-58s exit %s (expected %s)%s\n' "$n" "$rc" "$w" "$([ "$rc" = "$w" ] || printf ' <- NOT AS EXPECTED')" >> "$EX"; [ "$rc" = "$w" ] || bad=$((bad+1)); return 0; }
stop() { note "STOPPING WITHOUT WRITING: $*"; cat "$EX" >&2; exit "${2:-1}"; }

note "TICKET 78 - the write to $DB on $URL, $(date -u +%Y-%m-%dT%H:%M:%SZ)"

# -- 1. the verified backup -------------------------------------------------------------------
V="$PROOF/07-verdict.json"
[ -f "$V" ] || stop "no backup verdict at $V - run prove-fixture-backup.sh first" 2
node -e "
const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));
if(r.verdict!=='BACKUP RESTORES THE SAME DATABASE'){console.error('backup verdict is '+r.verdict);process.exit(1);}
if(!r.indexesComparedOnTheFixture){console.error('the backup proof compared 0 indexes');process.exit(1);}
if(r.documentsDiffering.length||r.collectionsWithDifferingIndexes.length){console.error('the backup proof found differences');process.exit(1);}
console.error('backup verified: '+r.collectionsCompared+' collections, '+r.indexesComparedOnTheFixture+' indexes, 0 differences');
" "$V"
[ $? -eq 0 ] || stop "the backup is not verified" 1
note "precondition 1: the backup restores the same database (documents AND indexes)"

# -- 2. the state BEFORE, and the dry run's figures ---------------------------------------------
run "10 the fixture is RAGGED before the write" 1 node "$HERE/gate-fixture-normalised.mjs" "$URL" "$DB" "--report=$OUT/10-gate-before.json"
run "11 sha256 before" 0 node "$HERE/sha256-collections.mjs" "$URL" "$DB" "$OUT/11-sha-before.json"
run "12 DRY RUN (the backfill takes its own audit)" 0 node "$HERE/backfill-optional-nulls.mjs" "$URL" "$DB" "$OUT/12-audit.json" --dry-run "$OUT/12-dry-run.json"
[ "$bad" -eq 0 ] || stop "a pre-write step did not answer as expected" 1

EXPECT_SITES="${T78_EXPECT_SITES:-247}"
EXPECT_WRITES="${T78_EXPECT_WRITES:-8438}"
node -e "
const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));
const sites=Number(process.argv[2]), writes=Number(process.argv[3]);
if(r.scopeSites!==sites||r.wouldWriteDocuments!==writes){
  console.error('THE DRY RUN DISAGREES WITH THE EXPECTED SCOPE: '+r.scopeSites+' sites and '+r.wouldWriteDocuments+' writes, expected '+sites+' and '+writes+'. The brief says STOP and report rather than proceed.');
  process.exit(1);
}
console.error('dry run agrees: '+r.scopeSites+' sites, '+r.wouldWriteDocuments+' field-writes');
" "$OUT/12-dry-run.json" "$EXPECT_SITES" "$EXPECT_WRITES"
[ $? -eq 0 ] || stop "the dry run's figures are not the expected ones" 1
note "precondition 2: the dry run names $EXPECT_SITES sites and $EXPECT_WRITES field-writes"

# -- 3. THE WRITE ------------------------------------------------------------------------------
note "writing now - the journal is $JDIR/fixture-backfill-journal.json and it is the only way back"
run "20 APPLY to $DB" 0 node "$HERE/backfill-optional-nulls.mjs" "$URL" "$DB" "$OUT/20-audit.json" --apply "$JDIR/fixture-backfill-journal.json"
run "21 APPLY AGAIN (idempotency, must write 0)" 0 node "$HERE/backfill-optional-nulls.mjs" "$URL" "$DB" "$OUT/21-audit.json" --apply "$OUT/21-journal-run2.json"

# -- 4. the state AFTER -------------------------------------------------------------------------
run "30 the fixture gate is GREEN" 0 node "$HERE/gate-fixture-normalised.mjs" "$URL" "$DB" "--report=$OUT/30-gate-after.json"
run "31 sha256 after" 0 node "$HERE/sha256-collections.mjs" "$URL" "$DB" "$OUT/31-sha-after.json"
run "32 only the claimed collections changed" 0 node "$HERE/compare-collection-sha256.mjs" "$OUT/11-sha-before.json" "$OUT/31-sha-after.json" "$JDIR/fixture-backfill-journal.json" "$OUT/32-untouched-verdict.json"

node -e "
const {MongoClient}=require('mongodb');const fs=require('fs');
(async()=>{const c=new MongoClient(process.argv[1]);await c.connect();const db=c.db(process.argv[2]);
 const names=(await db.listCollections({type:'collection'},{nameOnly:true}).toArray()).map(x=>x.name).filter(n=>!n.startsWith('system.')).sort();
 const out={};let total=0;
 for(const n of names){const ix=(await db.collection(n).listIndexes().toArray()).filter(i=>i.name!=='_id_').map(({v,...r})=>JSON.stringify(r,Object.keys(r).sort())).sort();out[n]=ix;total+=ix.length;}
 const before=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
 const diff=[...new Set([...Object.keys(before.byCollection),...Object.keys(out)])].filter(n=>JSON.stringify(before.byCollection[n]||[])!==JSON.stringify(out[n]||[]));
 const rep={verdict:diff.length?'THE BACKFILL CHANGED AN INDEX':'EVERY INDEX UNCHANGED',indexesBefore:before.indexes,indexesAfter:total,collectionsDiffering:diff};
 fs.writeFileSync(process.argv[4],JSON.stringify(rep,null,1));
 console.error(rep.verdict+': '+before.indexes+' before, '+total+' after, '+diff.length+' collection(s) differing');
 await c.close();
 if(!total){console.error('CANNOT ANSWER: 0 indexes after');process.exit(2);}
 process.exit(diff.length?1:0);})().catch(e=>{console.error('INDEX CHECK CANNOT ANSWER: '+e.message);process.exit(2)});
" "$URL" "$DB" "$PROOF/01-indexes-fixture.json" "$OUT/33-index-verdict.json"
rc=$?; printf '%-58s exit %s (expected 0)%s\n' "33 the backfill changed NO index" "$rc" "$([ "$rc" = 0 ] || printf ' <- NOT AS EXPECTED')" >> "$EX"
[ "$rc" = 0 ] || bad=$((bad+1))

node -e "
const fs=require('fs');const r=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const dry=r(process.argv[1]), ap=r(process.argv[2]), again=r(process.argv[3]), gate=r(process.argv[4]), un=r(process.argv[5]), ix=r(process.argv[6]);
const claims=[
 ['the apply wrote exactly what the dry run named', ap.verdict==='BACKFILL APPLIED' && ap.writtenDocuments===dry.wouldWriteDocuments],
 ['every site wrote exactly its own absent count', ap.sites.every(s=>s.modified===s.absentBefore && s.absentAfter===0)],
 // NON-VACUITY FIRST, the rule this ticket learned three times: a claim about an empty scope is
 // not a claim. The apply must have had something to do, or everything below says nothing.
 ['the scope was NOT EMPTY - 0 sites would make every claim here vacuous', ap.scopeSites>0 && ap.writtenDocuments>0 && dry.wouldWriteDocuments>0],
 // AND THIS ONE IS VACUOUS BY CONSTRUCTION ON THE FIXTURE, labelled rather than quietly counted.
 // The backfill TAKES ITS OWN AUDIT (the review's finding 6), and after a successful write that
 // audit is clean - so the second run's scope is 0 and "wrote 0" is true for the wrong reason. It
 // is kept because a NON-zero second write would still be a real failure, but genuine idempotency
 // is proved where the scope is non-empty on both runs: the standalone round trip, 247 sites, where
 // run 1 wrote 8438 and run 2 wrote 0 against THE SAME audited scope.
 ['a SECOND apply wrote 0 (vacuous here by construction - the real proof is the standalone round trip at 247 sites)', again.verdict==='BACKFILL APPLIED' && again.writtenDocuments===0],
 ['the fixture gate is GREEN', gate.verdict==='FIXTURE NORMALISED' && gate.raggedSites===0 && gate.absentFromEveryDocumentSites===0],
 ['the gate measured the same sites it measured before', gate.measuredSites===r(process.argv[7]).measuredSites],
 ['only the collections the backfill claims changed', un.verdict==='AS CLAIMED'],
 ['every index is unchanged', ix.verdict==='EVERY INDEX UNCHANGED' && ix.indexesBefore===ix.indexesAfter],
 ['the journal can reverse every write it made', ap.sites.reduce((a,s)=>a+(s.ids?s.ids.length:0),0)===ap.writtenDocuments],
];
const failed=claims.filter(([,ok])=>!ok);
for(const [c,ok] of claims) console.log('  '+(ok?'HOLDS    ':'DOES NOT ')+c);
fs.writeFileSync(process.argv[8],JSON.stringify({verdict:failed.length?'FIXTURE WRITE NOT PROVEN':'FIXTURE NORMALISED AND PROVEN',claims:claims.map(([claim,holds])=>({claim,holds})),wroteDocuments:ap.writtenDocuments,scopeSites:ap.scopeSites},null,1));
console.error((failed.length?'FIXTURE WRITE NOT PROVEN':'FIXTURE NORMALISED AND PROVEN')+': '+(claims.length-failed.length)+' of '+claims.length+' claims hold');
process.exit(failed.length?1:0);
" "$OUT/12-dry-run.json" "$JDIR/fixture-backfill-journal.json" "$OUT/21-journal-run2.json" "$OUT/30-gate-after.json" "$OUT/32-untouched-verdict.json" "$OUT/33-index-verdict.json" "$OUT/10-gate-before.json" "$OUT/34-judge.json" >> "$EX" 2>>"$OUT/34-judge.err"
rc=$?; printf '%-58s exit %s (expected 0)%s\n' "34 the write's judge" "$rc" "$([ "$rc" = 0 ] || printf ' <- NOT AS EXPECTED')" >> "$EX"
[ "$rc" = 0 ] || bad=$((bad+1))

cat "$EX" >&2
[ "$bad" -gt 0 ] && { echo "APPLY-TO-FIXTURE FAIL: $bad step(s) did not answer as expected. The journal at $JDIR reverses the write: backfill-optional-nulls-down.mjs" >&2; exit 1; }
echo "APPLY-TO-FIXTURE PASS: $DB is normalised, reversible by the committed journal" >&2
exit 0
