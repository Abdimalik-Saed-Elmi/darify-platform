#!/usr/bin/env bash
# TICKET 78 - IS THE EJSON BACKUP FAITHFUL? Dump a database that holds every awkward BSON shape,
# restore it into an empty one, and compare the two with sha256-collections.mjs.
#
# AND IT CLOSES A HOLE THIS SCRIPT ITSELF OPENED. Its first run had the plant fail (the plant lived
# outside the worktree, so `mongodb` did not resolve), and everything below it then passed about
# nothing: the dump wrote a manifest naming 0 collections and the comparison answered "BACKUP
# FAITHFUL: 0 collections, 0 differing", exit 0. Four scripts now REFUSE an empty answer -
# ejson-backup-database.mjs (both directions), sha256-collections.mjs,
# compare-collection-sha256.mjs and the judge below - and the plant lives in scripts/m2 where its
# imports resolve.
#
# Synthetic, and deliberately so: the shapes that break a backup are type shapes, not row counts,
# and a synthetic database can hold all of them at once - an ObjectId, a Date, a Decimal128, a
# Long, a Binary, an explicit null, an ABSENT field, a nested document, an array, and a non-
# ObjectId _id. A plain JSON dump loses four of those; this ticket learned the ObjectId half of it
# from its own journal, which the down script's guard caught.
set -u
PORT="${1:?usage: prove-ejson-backup.sh <port> <dbpath> <workdir>}"
DBPATH="${2:?dbpath}"
WORK="${3:?workdir}"
HERE="$(cd "$(dirname "$0")" && pwd)"
URL="mongodb://127.0.0.1:$PORT"
EX="$WORK/exit-codes.txt"
mkdir -p "$WORK"; : > "$EX"
bad=0
run() { local n="$1" w="$2"; shift 2; "$@"; local rc=$?; printf '%-40s exit %s (expected %s)%s\n' "$n" "$rc" "$w" "$([ "$rc" = "$w" ] || printf ' <- NOT AS EXPECTED')" >> "$EX"; [ "$rc" = "$w" ] || bad=$((bad+1)); }

rm -rf "$DBPATH"; mkdir -p "$DBPATH"
"/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe" --port "$PORT" --dbpath "$DBPATH" --bind_ip 127.0.0.1 --logpath "$DBPATH/mongod.log" > "$WORK/mongod.log" 2>&1 &
for _ in $(seq 1 60); do (exec 3<>/dev/tcp/127.0.0.1/$PORT) 2>/dev/null && break; sleep 1; done

run "00 plant every awkward BSON shape" 0 node "$HERE/plant-bson-shapes.mjs" "$URL" t78_bson_src
run "01 sha256 the source" 0 node "$HERE/sha256-collections.mjs" "$URL" t78_bson_src "$WORK/01-sha-source.json"
run "02 dump" 0 node "$HERE/ejson-backup-database.mjs" --dump "$URL" t78_bson_src "$WORK/dump"
run "03 restore into an EMPTY database" 0 node "$HERE/ejson-backup-database.mjs" --restore "$URL" t78_bson_restored "$WORK/dump"
run "04 restore REFUSES a non-empty one" 2 node "$HERE/ejson-backup-database.mjs" --restore "$URL" t78_bson_restored "$WORK/dump"
run "05 restore REFUSES the shared fixture" 2 node "$HERE/ejson-backup-database.mjs" --restore mongodb://127.0.0.1:27017 sukaan_b23_test "$WORK/dump"
run "06 sha256 the restored copy" 0 node "$HERE/sha256-collections.mjs" "$URL" t78_bson_restored "$WORK/06-sha-restored.json"
node -e "
const fs=require('fs');
const a=JSON.parse(fs.readFileSync(process.argv[1],'utf8')).collection, b=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).collection;
const n=[...new Set([...Object.keys(a),...Object.keys(b)])].sort();
const d=n.filter(k=>!a[k]||!b[k]||a[k].sha256!==b[k].sha256||a[k].documents!==b[k].documents);
if(!n.length){console.error('CANNOT ANSWER: the two checksum sets name no collection between them - "faithful" would be a claim about nothing.');process.exit(2);}
const out={verdict:d.length?'BACKUP NOT FAITHFUL':'BACKUP FAITHFUL',collectionsCompared:n.length,differing:d,source:a,restored:b};
fs.writeFileSync(process.argv[3],JSON.stringify(out,null,1));
console.error(out.verdict+': '+n.length+' collection(s), '+d.length+' differing');
process.exit(d.length?1:0);
" "$WORK/01-sha-source.json" "$WORK/06-sha-restored.json" "$WORK/07-verdict.json"
rc=$?; printf '%-40s exit %s (expected 0)%s\n' "07 source and restored sha256 equal" "$rc" "$([ "$rc" = 0 ] || printf ' <- NOT AS EXPECTED')" >> "$EX"
[ "$rc" = 0 ] || bad=$((bad+1))
# THE INDEXES, judged separately, because sha256-collections.mjs hashes DOCUMENTS and an index is
# not a document: the arm the review found unrun is exactly the one a document checksum cannot see.
node -e "
const {MongoClient}=require('mongodb');const fs=require('fs');
(async()=>{
 const c=new MongoClient(process.argv[1]);await c.connect();
 const norm=(ix)=>ix.filter(i=>i.name!=='_id_').map(({v,...rest})=>JSON.stringify(rest,Object.keys(rest).sort())).sort();
 const out={verdict:'',collections:{}};let bad=0,total=0;
 const src=c.db(process.argv[2]), dst=c.db(process.argv[3]);
 const names=(await src.listCollections({},{nameOnly:true}).toArray()).map(x=>x.name).sort();
 for(const n of names){
  const a=norm(await src.collection(n).listIndexes().toArray());
  const b=norm(await dst.collection(n).listIndexes().toArray());
  const same=JSON.stringify(a)===JSON.stringify(b);
  out.collections[n]={source:a,restored:b,identical:same};
  total+=a.length; if(!same) bad++;
 }
 out.verdict=bad?'INDEXES NOT RESTORED':(total?'INDEXES RESTORED IDENTICALLY':'NO INDEX WAS PLANTED');
 out.indexesCompared=total;
 fs.writeFileSync(process.argv[4],JSON.stringify(out,null,1));
 console.error(out.verdict+': '+total+' index(es) over '+names.length+' collection(s), '+bad+' collection(s) differing');
 await c.close();
 process.exit(bad?1:(total?0:2));
})().catch(e=>{console.error('INDEX COMPARE CANNOT ANSWER: '+e.message);process.exit(2)});
" "$URL" t78_bson_src t78_bson_restored "$WORK/08-index-verdict.json"
rc=$?; printf '%-40s exit %s (expected 0)%s\n' "08 the indexes were restored identically" "$rc" "$([ "$rc" = 0 ] || printf ' <- NOT AS EXPECTED')" >> "$EX"
[ "$rc" = 0 ] || bad=$((bad+1))

node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient(process.argv[1],{directConnection:true});await c.connect();try{await c.db('admin').command({shutdown:1})}catch(e){}})().catch(()=>{})" "$URL" > /dev/null 2>&1
sleep 2
(exec 3<>/dev/tcp/127.0.0.1/$PORT) 2>/dev/null && printf 'port %s STILL LISTENS\n' "$PORT" >> "$EX" || printf 'port %s is FREE (asked the port)\n' "$PORT" >> "$EX"
rm -rf "$DBPATH"
[ -e "$DBPATH" ] && printf 'dbpath STILL EXISTS\n' >> "$EX" || printf 'dbpath is GONE\n' >> "$EX"
cat "$EX" >&2
[ "$bad" -gt 0 ] && { echo "PROVE-EJSON-BACKUP FAIL: $bad step(s) did not answer as expected" >&2; exit 1; }
echo "PROVE-EJSON-BACKUP PASS" >&2
exit 0
