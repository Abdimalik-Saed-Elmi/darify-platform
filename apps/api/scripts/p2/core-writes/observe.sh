#!/usr/bin/env bash
# P2-01 (issue #99): run observe.ts on this run's OWN mongod, against its own copy of the fixture.
#
#   bash apps/api/scripts/p2/core-writes/observe.sh <scratch-dir> [port]
#
# <scratch-dir> must not exist (or be empty): it becomes the mongod dbpath. The port (default 27707,
# inside 27700-27720) must be free. The shared fixture sukaan_b23_test on 127.0.0.1:27017 is READ by
# scripts/m2/copy-source-collections.mjs and never written. The mongod this starts is stopped by its
# own PID (recorded in <scratch-dir>/mongod.pid) and by nothing else.
# Exit: observe.ts's own (0 written, 1 steps and walk disagree, 2 could not run).
set -u
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../../.." && pwd)"
SCRATCH="${1:?usage: observe.sh <scratch-dir> [port]}"
PORT="${2:-27707}"
MONGOD="${P201_MONGOD:-/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe}"
[ "$PORT" -ge 27700 ] && [ "$PORT" -le 27720 ] || { echo "port $PORT is outside 27700-27720" >&2; exit 2; }
if [ -e "$SCRATCH" ] && [ -n "$(ls -A "$SCRATCH" 2>/dev/null)" ]; then echo "$SCRATCH exists and is not empty" >&2; exit 2; fi
mkdir -p "$SCRATCH/db"
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

# Start mongod and record ITS Windows PID (a Git-Bash $! is not one).
powershell.exe -NoProfile -Command "\$p = Start-Process -FilePath '$(winpath "$MONGOD")' -ArgumentList '--port','$PORT','--replSet','p201','--dbpath','$(winpath "$SCRATCH/db")','--bind_ip','127.0.0.1','--logpath','$(winpath "$SCRATCH/db/mongod.log")' -PassThru -WindowStyle Hidden; \$p.Id" | tr -d '\r' > "$SCRATCH/mongod.pid"
PID="$(cat "$SCRATCH/mongod.pid")"
[ -n "$PID" ] || { echo "mongod did not start" >&2; exit 2; }
stop() { powershell.exe -NoProfile -Command "Stop-Process -Id $PID -ErrorAction SilentlyContinue" > /dev/null 2>&1; }
trap stop EXIT

ok=0
for _ in $(seq 1 60); do if (exec 3<>/dev/tcp/127.0.0.1/$PORT) 2>/dev/null; then ok=1; break; fi; sleep 1; done
[ "$ok" -eq 1 ] || { echo "mongod (PID $PID) never listened on $PORT" >&2; exit 2; }

cd "$API"
M2_LANE_MONGO_HOST="127.0.0.1:$PORT" M2_LANE_REPLSET=p201 node scripts/m2/init-lane-replica-set.mjs >&2 || exit 2
COLS="$(node -e "
const { MongoClient } = require('mongodb');
(async () => { const c = new MongoClient('mongodb://127.0.0.1:27017/?directConnection=true'); await c.connect();
  const n = (await c.db('sukaan_b23_test').listCollections({}, { nameOnly: true }).toArray()).filter((x) => x.type !== 'view').map((x) => x.name).sort();
  console.log(n.join(' ')); await c.close(); })().catch((e) => { console.error(e.message); process.exit(2); });")" || exit 2
M2_SOURCE_MONGO_URI='mongodb://127.0.0.1:27017/?directConnection=true' M2_SOURCE_MONGO_DB=sukaan_b23_test \
M2_LANE_MONGO_URI="mongodb://127.0.0.1:$PORT/?replicaSet=p201" M2_LANE_MONGO_SRC_DB=p201_core_writes_src \
  node scripts/m2/copy-source-collections.mjs $COLS > "$SCRATCH/source-copy.txt" 2>&1 || { tail -5 "$SCRATCH/source-copy.txt" >&2; exit 2; }

DATABASE_URL="mongodb://127.0.0.1:$PORT/p201_core_writes?replicaSet=p201" \
SUKAAN_DB=mongo \
JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}" \
DO_SPACES_ACCESS_KEY_ID= DO_SPACES_SECRET_ACCESS_KEY= DO_SPACES_BUCKET= DO_SPACES_ENDPOINT= \
NODE_ENV=test \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/core-writes/observe.ts "${3:-$(winpath "$HERE/observations.json")}" > "$SCRATCH/observe.out" 2> "$SCRATCH/observe.log"
rc=$?
grep -v '^\s*$' "$SCRATCH/observe.log" | grep -E '^ ?[0-9]+ [0-9]{3} |observe-core-writes' >&2
exit $rc
