#!/usr/bin/env bash
# The Dayax Apartments acceptance walkthrough (Brief 16), from a fresh demo:
#
#   bash scripts/demo/dayax.sh all            reset the demo, seed the Dayax Holdings company (books from 1 Jan 2026) and the four buyers, click the whole story (about 40 minutes)
#   bash scripts/demo/dayax.sh up             only: reset + start the demo (the owner demo's run.sh) and seed Dayax Holdings and the four buyers
#   bash scripts/demo/dayax.sh click [--from N] [--to M]    only: the click-through, or some of its steps
#   bash scripts/demo/dayax.sh resume         start the API and the web app again on the data already there (no reset, no rebuild)
#   bash scripts/demo/dayax.sh stop           stop the demo (the web app, the API and mongod)
#
# On the 8 GB build machine every command must finish inside ten minutes, so run `up`, then `click --from 1 --to 8`,
# `click --from 9 --to 16`, `click --from 17` as separate commands rather than `all`.
# The story is clicked in its own company, Dayax Holdings (logins @dayaxholdings.test); the first company, Hamar Homes, is not touched.
# Ports: mongod 27215, API 4215, web 3215 (the owner demo's). Screenshots go to DAYAX_SHOTS (default docs/demo/dayax).
set -uo pipefail
API="$(cd "$(dirname "$0")/../.." && pwd)"
RUN="${DEMO_RUN_DIR:-/c/dev/sukaan-wt/.b14-owner-demo}"
WEB="${DEMO_WEB_DIR:-/c/dev/sukaan-wt/b13-land-web}"
export DEMO_MONGO_PORT=27215 DEMO_API_PORT=4215 DEMO_WEB_PORT=3215
export DEMO_MONGO_DBPATH="${DEMO_MONGO_DBPATH:-C:\\dev\\sukaan-wt\\.mongo-owner-demo}"
export CORS_ORIGIN=http://localhost:3215
export TS_NODE_PROJECT="$(cygpath -w "$API/tsconfig.json" 2>/dev/null || echo "$API/tsconfig.json")"
cmd="${1:-all}"; shift || true

seed() { (cd "$API" && timeout 300 npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/dayax-seed.ts); }
click() { (cd "$API" && node scripts/demo/dayax-click.cjs "$@"); }
resume() {
  for p in 4215 3215; do
    if netstat -ano | grep LISTEN | grep -q ":$p "; then echo "port $p is already listening"; return 3; fi
  done
  # 16 November 2026: the demo used to take the GATE's run slot and hold it for as long as it ran -
  # which, for a demo the owner leaves up overnight, means no gate can ever run. It cost 75 minutes
  # tonight: two gates sat silent on a lock that was the demo's, held on purpose, and looked exactly
  # like gates that were running. The port check below is the guard that actually matters (a second
  # demo cannot have 3215 and 4215), so the demo no longer touches the gate's slot. A gate beside an
  # idle demo was measured twice tonight: 174/174, 2490 passed, 205/205 live Mongo, golden master
  # unchanged. If the owner is clicking while a gate runs, the gate's verdict is computed from test
  # counts, not from a timing-sensitive exit code.
  (cd "$WEB" && NEXT_PUBLIC_API_URL=http://localhost:4215 NEXT_PUBLIC_APP_URL=http://localhost:3215 AUTH_URL=http://localhost:3215 AUTH_TRUST_HOST=true \
    AUTH_SECRET=sukaan-demo-web-auth-key-for-one-machine-only SESSION_JWT_SECRET=sukaan-demo-web-session-key-for-one-machine-only NEXT_TELEMETRY_DISABLED=1 \
    nohup npx next start -p 3215 > "$RUN/web.log" 2>&1 &)
  (cd "$API" && nohup npm run -s demo:start > "$RUN/api.log" 2>&1 &)
  for i in $(seq 1 60); do curl -sf http://127.0.0.1:4215/health >/dev/null && break; sleep 5; done
  curl -sf http://127.0.0.1:4215/health >/dev/null && echo "API up" || { echo "API did not come up"; tail -20 "$RUN/api.log"; return 1; }
  for i in $(seq 1 30); do curl -sf -o /dev/null http://127.0.0.1:3215/ && break; sleep 5; done
  curl -s -o /dev/null -w "web http %{http_code}\n" http://127.0.0.1:3215/
}

case "$cmd" in
  up) bash "$RUN/run.sh" && seed ;;
  click) click "$@" ;;
  resume) resume ;;
  stop) bash "$RUN/stop.sh" ;;
  all) bash "$RUN/run.sh" && seed && click "$@" ;;
  *) echo "usage: dayax.sh all|up|click|resume|stop"; exit 2 ;;
esac
