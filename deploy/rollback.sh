#!/usr/bin/env bash
# Goes back to the version that ran before the last release.
#
#   deploy/rollback.sh
#
# The database is not changed. When the last release changed it, the version before does not know the new tables, so
# this stops and says which backup was made just before; deploy/README.md, "Going back", has the steps.
source "$(dirname "$(readlink -f "$0")")/common.sh"

exec 9>"$SUKAAN_HOME/.release-lock"
flock -n 9 || stop "another release or rollback is running"
[ -e "$PREVIOUS" ] || stop "there is no version to go back to"
target="$(readlink -f "$PREVIOUS")"
running="$(readlink -f "$CURRENT")"
[ "$target" != "$running" ] || stop "the version before is the running one"

known=0
api "$target" scripts/install/migrate.js --status || known=$?
if [ "$known" != 0 ]; then
  newest="$(find "$SUKAAN_HOME/backups" -name '*.dump' 2>/dev/null | sort | tail -1)"
  stop "the version before cannot use the database as it is now. The newest backup is ${newest:-missing}. See \"Going back\" in deploy/README.md"
fi

point "$CURRENT" "$target"
point "$PREVIOUS" "$running"
restart_and_check || exit 1
say "done: $(basename "$target") is running again"
