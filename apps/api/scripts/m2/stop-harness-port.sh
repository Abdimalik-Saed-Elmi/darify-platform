#!/usr/bin/env bash
#
# STOP WHATEVER IS LISTENING ON A HARNESS PORT, BY ASKING THE PORT — not by trusting a PID file.
#
#   bash apps/api/scripts/m2/stop-harness-port.sh 4631 [4632 ...]
#
# Exit 0 = every named port is free afterwards (including ports that were already free).
# Exit 1 = a port is still held after the attempt. Never exits 0 with a port still bound.
#
# ---------------------------------------------------------------------------------------------
# WHY THIS EXISTS, measured on 26 November 2026 rather than reasoned about.
#
# Five M2 lanes each leaked their harness servers. Every lane's `serve-both.sh stop` reported
# success; the ports stayed bound; two lanes stated in their reports that they had stopped servers
# that were still running hours later, and one lane's comparator then answered from ANOTHER lane's
# surviving server and reported `28 uncompared / 6 foreign plans` — which, in its own words,
# "reads exactly like M1c having moved."
#
# The first diagnosis was "SIGTERM from MSYS bash does not reach a detached node on Windows." That
# is true and it is not the fault. THE FAULT IS THE PID FILE. Measured, with a stand-in listener:
#
#   bash's $!                     = 19208        <- what `echo $! > mongo.pid` records
#   the PID actually holding 4699 = 19068        <- a different process
#
#   case 1  kill 19208                    -> exit 0, and curl still answers HTTP 200
#   case 2  taskkill //PID 19208 //T //F  -> "ERROR: The process 19208 not found", port still held
#   case 3  taskkill //PID 19068 //T //F  -> SUCCESS, port free, curl 000
#
# So: MSYS bash forks an intermediate, `$!` is that intermediate, and by stop time it is gone. The
# script was recording one process, killing it successfully, and reporting that it had stopped
# another. **Swapping `kill` for `taskkill` fixes nothing** — case 2 is that fix, and it fails.
#
# A stop that returns 0 without stopping anything is the same fault class as a gate that is green
# because it ran nothing, and it cost this project four hours of port collisions and two false
# "M1c has moved" reports.
#
# THE RULE THIS EARNS: ask the resource, not the bookkeeping. A PID file records what we believed
# we started; the port records what is actually running. Only one of those can be wrong.
# ---------------------------------------------------------------------------------------------

set -uo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: stop-harness-port.sh <port> [port ...]" >&2
  exit 1
fi

is_windows() { case "$(uname -s 2>/dev/null)" in MINGW*|MSYS*|CYGWIN*) return 0 ;; *) return 1 ;; esac; }

# The PID(s) holding a port, asked of the operating system.
holders() {
  local port="$1"
  if is_windows; then
    powershell.exe -NoProfile -Command \
      "Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique" \
      2>/dev/null | tr -d '\r' | grep -E '^[0-9]+$' || true
  else
    # lsof is the portable answer off Windows; absent, say so rather than guess.
    if command -v lsof >/dev/null 2>&1; then
      lsof -ti ":$port" -sTCP:LISTEN 2>/dev/null || true
    else
      echo "stop-harness-port: no lsof on this platform, cannot ask the port" >&2
      return 2
    fi
  fi
}

kill_tree() {
  local pid="$1"
  if is_windows; then
    # /T takes the children with it: ts-node spawns, and the listener is often the child.
    #
    # AND THE FLAG FORM MATTERS, WHICH IS A FAULT THIS SCRIPT SHIPPED WITH. An earlier version
    # wrote `taskkill //PID`, because MSYS path conversion turns a leading `/` into a Windows
    # path and `//` is the usual escape. But EVERY M2 RUNNER EXPORTS MSYS_NO_PATHCONV=1, and
    # with conversion off `//PID` is passed through literally, so taskkill answers
    #
    #     ERROR: Invalid argument/option - '//PID'.
    #
    # into /dev/null and the process lives. Measured: with MSYS_NO_PATHCONV=1, `//PID` left the
    # listener up and `/PID` terminated it. So the call PINS the variable for itself - under
    # MSYS_NO_PATHCONV=1 a single-slash `/PID` is safe whether or not the caller set it.
    #
    # The first proof of this script missed it because it ran from an interactive shell, which
    # is the one environment where that variable is NOT set. A judge proves only where it is
    # pure; this one is now proved in both environments (prove-stop-harness-port.sh).
    MSYS_NO_PATHCONV=1 taskkill /PID "$pid" /T /F >/dev/null 2>&1
  else
    kill -TERM "$pid" 2>/dev/null
    sleep 2
    kill -KILL "$pid" 2>/dev/null
  fi
}

failed=0
for port in "$@"; do
  mapfile -t pids < <(holders "$port")
  if [ "${#pids[@]}" -eq 0 ] || [ -z "${pids[0]:-}" ]; then
    echo "stop-harness-port: $port was already free"
    continue
  fi
  for pid in "${pids[@]}"; do
    [ -n "$pid" ] || continue
    kill_tree "$pid"
    echo "stop-harness-port: $port -> asked the OS to end PID $pid (and its children)"
  done

  # VERIFY BY ASKING THE PORT AGAIN. The whole point is that the attempt's own exit code is not
  # the verdict — the port is.
  freed=0
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    sleep 1
    mapfile -t still < <(holders "$port")
    if [ "${#still[@]}" -eq 0 ] || [ -z "${still[0]:-}" ]; then freed=1; break; fi
  done
  if [ "$freed" -eq 1 ]; then
    echo "stop-harness-port: $port is FREE (asked the port, not the exit code)"
  else
    echo "stop-harness-port: $port is STILL HELD by ${still[*]} - NOT stopped" >&2
    failed=1
  fi
done

exit "$failed"
