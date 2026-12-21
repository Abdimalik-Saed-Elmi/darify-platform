#!/usr/bin/env bash
# Installs or updates the API and the web app. The first install and every update are this one command.
#
#   deploy/release.sh <commit, tag or branch>      for example: deploy/release.sh origin/main
#
# The folder it stands in is the copy of the program that root fetched: this command, which runs as the service's user,
# reads it and cannot change it.
#
# It builds a new folder releases/<commit>-<its NEXT_PUBLIC_ settings> beside the running one, checks the settings, brings the database up to date
# (after a backup, if there is anything to change), then switches to the new folder, restarts and checks that both
# answer. Until the switch the running version is untouched. See deploy/README.md.
source "$(dirname "$(readlink -f "$0")")/common.sh"

SOURCE="$(dirname "$HERE")"
source_git() { git -c safe.directory="$SOURCE" -C "$SOURCE" "$@"; } # git asks for this when the folder is another user's
[ $# = 1 ] || stop "say which version: deploy/release.sh <commit, tag or branch>"

theirs="$(find "$SOURCE" -writable ! -type l -print -quit)"
[ -z "$theirs" ] || stop "$theirs can be changed by the user $(id -un); only root may: sudo chown -R root: $SOURCE; sudo chmod -R go-w $SOURCE"
for program in git node pnpm curl tar pg_dump pg_restore sudo systemctl; do
  command -v "$program" >/dev/null || stop "$program is not installed"
done
case "$(node --version)" in v22.*) ;; *) stop "Node 22 is needed, this is $(node --version)" ;; esac
case "$(pnpm --version)" in 9.*) ;; *) stop "pnpm 9 is needed, this is $(pnpm --version)" ;; esac
for name in PORT AUTH_SECRET NEXT_PUBLIC_API_URL; do
  [ -n "$(setting "$WEB_ENV" "$name")" ] || stop "$name is not set in $WEB_ENV"
done
[ -n "$(setting "$API_ENV" PORT)" ] || stop "PORT is not set in $API_ENV"

mkdir -p "$SUKAAN_HOME/releases" "$SUKAAN_HOME/shared/whatsapp-session"
exec 9>"$SUKAAN_HOME/.release-lock"
flock -n 9 || stop "another release or rollback is running"

commit="$(source_git rev-parse --verify --quiet "$1^{commit}")" || stop "there is no version called $1 in $SOURCE"
# NEXT_PUBLIC_ settings are written into the web app when it is built, so they are part of the folder's name: a changed
# one is a new folder beside the running one, which runs until the switch.
public="$(env -i "$(command -v node)" --env-file="$WEB_ENV" -p 'const k = Object.keys(process.env).filter((n) => n.startsWith("NEXT_PUBLIC_")).sort();
  require("crypto").createHash("sha256").update(JSON.stringify(k.map((n) => [n, process.env[n]]))).digest("hex").slice(0, 8)')"
release="$SUKAAN_HOME/releases/$commit-$public"
running="$(readlink -e "$CURRENT" || true)" # empty on the first install, and when the folder it names is gone

if [ ! -e "$release/.built" ]; then
  # A folder is only ever built afresh when nothing runs from it.
  [ "$release" != "$running" ] || stop "$release is the running version and has lost its mark .built; it is left as it is. Put the mark back: touch $release/.built"
  say "building $commit"
  rm -rf "$release"
  mkdir -p "$release"
  source_git archive "$commit" | tar -x -C "$release"
  (
    cd "$release"
    pnpm install --frozen-lockfile --prod=false
    cd apps/api
    pnpm exec prisma generate
    pnpm exec prisma generate --schema prisma/schema.postgres.prisma
    node scripts/postgres-boot/assert-postgres-client.js >/dev/null
    pnpm run build
    # The WhatsApp sign-in is kept in the API's own folder: one folder for every release, so it outlives an update.
    ln -s "$SUKAAN_HOME/shared/whatsapp-session" .wwebjs_auth
    cd ../web
    # NEXT_PUBLIC_ settings are written into the web app here, so changing one needs a new build.
    # Through a child process: Next hands its own node options to its workers, and they refuse --env-file.
    NODE_ENV=production node -e '
      process.loadEnvFile(process.argv[1]);
      const { status } = require("child_process").spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { stdio: "inherit" });
      process.exit(status ?? 1);
    ' "$WEB_ENV"
  )
  touch "$release/.built"
fi

say "checking the API's settings"
api "$release" -e 'require("./dist/lib/config"); require("./dist/lib/env-validation").validateEnvironmentVariables()'

# The database step stopped: start the version before again if the database is still one it knows, or say why not.
database_step_stopped() {
  trap - EXIT
  if [ -z "$running" ]; then
    echo "STOPPED in the database step. The services stay stopped. Mend what it says above and run this command again." >&2
  elif api "$running" scripts/install/migrate.js --status >/dev/null 2>&1; then
    say "STOPPED in the database step. The database was not changed, so the version before is started again"
    restart_and_check || true
  else
    echo "STOPPED in the database step. The database is part of the way to the new version, or cannot be read, so the version before" >&2
    echo "must not run on it and the services stay stopped. Nothing is lost. Run this command again once what it says above is" >&2
    echo "mended; or go back with the backup $(newest_update_backup): deploy/README.md, \"An update that stopped half way\"." >&2
  fi
  exit 1
}

say "checking the database"
missing=0
api "$release" scripts/install/migrate.js --status || missing=$?
case "$missing" in
  0) ;;
  11) api "$release" scripts/install/migrate.js ;; # an empty database: nothing to keep
  10)
    # What the database holds decides this, never whether $CURRENT is there. Only one answer of the version before
    # skips the backup: exit 3, "the database is newer than this release", which is an update that stopped half way.
    # A second backup would hold that half changed database, which the version before cannot use. Any other failure
    # to read the database stops here, before anything is changed.
    half_way=""
    if [ -n "$running" ] && [ -n "$(newest_update_backup)" ]; then
      known=0
      api "$running" scripts/install/migrate.js --status >/dev/null 2>&1 || known=$?
      case "$known" in
        0 | 10 | 11) ;;
        3) half_way=yes ;;
        *) stop "the running version could not read the database (exit $known), so this command changed nothing. Run this command again; if it says the same, the API's log says why: sudo journalctl -u sukaan-api -n 50" ;;
      esac
    fi
    # Nothing may be written between the backup and the new tables, or going back would lose it.
    say "stopping the services for the database step"
    trap database_step_stopped EXIT
    services stop
    if [ -n "$half_way" ]; then
      say "going on with an update that stopped half way; its backup is $(newest_update_backup)"
    else
      api "$release" scripts/install/backup.js --before-update "$UPDATE_BACKUPS"
    fi
    api "$release" scripts/install/migrate.js
    trap - EXIT
    ;;
  *) stop "the database step refused; the running version was not touched" ;;
esac

say "switching to $commit"
# Releasing the running version again (a first start that failed, a changed setting) keeps the version before it.
[ -z "$running" ] || [ "$running" = "$release" ] || point "$PREVIOUS" "$running"
point "$CURRENT" "$release"
if restart_and_check; then
  say "done: $commit is running"
  notes="$(
    [ -n "$(setting "$API_ENV" BACKUP_PING_URL)" ] || echo "BACKUP_PING_URL is empty: nobody will be told when a backup is missing."
    [ -n "$(setting "$API_ENV" BACKUP_COPY_TO)" ] || echo "BACKUP_COPY_TO is empty: the backups are lost if this server is lost."
    systemctl is-active --quiet sukaan-backup.timer || echo "There is no nightly backup: sudo systemctl enable --now sukaan-backup.timer"
    api "$release" -e 'require("./dist/services/otp-delivery.service").signInCodeProblems().then((p) => { p.forEach((x) => console.log(x)); process.exit(0); }, () => { console.log("Whether sign-in codes can be sent could not be checked."); process.exit(0); })' |
      grep -E '^(LOGIN_ENV|The platform|Whether)' || true
  )"
  [ -z "$notes" ] || printf '\nSTILL TO DO (deploy/README.md says how):\n%s\n' "$(sed 's/^/  - /' <<<"$notes")"
  exit 0
fi
[ ! -e "$PREVIOUS" ] || echo "To go back: deploy/rollback.sh" >&2
exit 1
