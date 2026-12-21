#!/usr/bin/env bash
# Runs one of the running version's own commands with the API's settings, for example:
#
#   sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/backup.js --test <file.dump>
source "$(dirname "$(readlink -f "$0")")/common.sh"
[ $# -gt 0 ] || stop "say which command: deploy/run.sh <file> [what it needs]"
[ -e "$CURRENT" ] || stop "no version is installed yet"
api "$CURRENT" "$@"
