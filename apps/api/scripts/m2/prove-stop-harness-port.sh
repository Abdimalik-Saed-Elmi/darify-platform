#!/usr/bin/env bash
#
# PROVE stop-harness-port.sh IN BOTH ENVIRONMENTS, which is the control the first proof lacked.
#
# The script shipped with `taskkill //PID`. That works from an interactive MSYS shell and FAILS
# under MSYS_NO_PATHCONV=1, which every M2 runner exports - so the one environment the script is
# actually used in was the one environment it was never proved in. This runs each case twice: once
# with the variable unset, once with it exported.
#
# Exit 0 = every case passed in both environments.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
STOP="$HERE/stop-harness-port.sh"
PORT=4697
pass=0; total=0

spawn() {
  node -e "require('http').createServer((q,r)=>r.end('ok')).listen($PORT,'127.0.0.1');setInterval(()=>{},1<<30)" >/dev/null 2>&1 &
  for _ in 1 2 3 4 5 6 7 8; do
    sleep 1
    if powershell.exe -NoProfile -Command "if (Get-NetTCPConnection -State Listen -LocalPort $PORT -EA SilentlyContinue) { exit 0 } else { exit 1 }" >/dev/null 2>&1; then return 0; fi
  done
  return 1
}
held() { powershell.exe -NoProfile -Command "if (Get-NetTCPConnection -State Listen -LocalPort $PORT -EA SilentlyContinue) { exit 0 } else { exit 1 }" >/dev/null 2>&1; }

check() {
  local name="$1" want="$2"; shift 2
  total=$((total+1))
  if [ "$want" = "stops" ]; then
    spawn || { echo "SKIP  $name - could not start a listener"; return; }
    "$@" bash "$STOP" "$PORT" >/dev/null 2>&1; local code=$?
    sleep 1
    if [ "$code" -eq 0 ] && ! held; then echo "PASS  $name"; pass=$((pass+1));
    else echo "FAIL  $name (exit $code, port $(held && echo STILL_HELD || echo free))"; fi
  else
    # a free port must exit 0 and say so, in both environments
    "$@" bash "$STOP" "$PORT" >/dev/null 2>&1; local code=$?
    if [ "$code" -eq 0 ]; then echo "PASS  $name"; pass=$((pass+1)); else echo "FAIL  $name (exit $code)"; fi
  fi
}

echo "--- environment A: MSYS_NO_PATHCONV unset (an interactive shell)"
check "A1 a held port is stopped"        stops env -u MSYS_NO_PATHCONV
check "A2 an already-free port exits 0"  free  env -u MSYS_NO_PATHCONV
echo "--- environment B: MSYS_NO_PATHCONV=1 (what every M2 runner exports)"
check "B1 a held port is stopped"        stops env MSYS_NO_PATHCONV=1
check "B2 an already-free port exits 0"  free  env MSYS_NO_PATHCONV=1

echo
echo "$pass of $total cases pass"
[ "$pass" -eq "$total" ]
