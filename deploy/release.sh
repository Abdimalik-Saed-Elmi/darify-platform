#!/usr/bin/env bash
# Installs or updates the API and the web app. The first install and every update are this one command.
#
#   deploy/release.sh <commit, tag or branch>      for example: deploy/release.sh origin/main
#
# It builds a new folder releases/<commit> beside the running one, checks the settings, brings the database up to date
# (after a backup, if there is anything to change), then switches to the new folder, restarts and checks that both
# answer. Until the switch the running version is untouched. See deploy/README.md.
source "$(dirname "$(readlink -f "$0")")/common.sh"

SOURCE="$(git -C "$HERE" rev-parse --show-toplevel)"
[ $# = 1 ] || stop "say which version: deploy/release.sh <commit, tag or branch>"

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

git -C "$SOURCE" fetch --quiet --tags origin
commit="$(git -C "$SOURCE" rev-parse --verify --quiet "$1^{commit}")" || stop "there is no version called $1"
release="$SUKAAN_HOME/releases/$commit"
running="$(readlink -e "$CURRENT" || true)" # empty on the first install

if [ ! -e "$release/.built" ]; then
  say "building $commit"
  rm -rf "$release"
  mkdir -p "$release"
  git -C "$SOURCE" archive "$commit" | tar -x -C "$release"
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
[ "$(setting "$API_ENV" SUKAAN_DB)" = postgres ] || stop "SUKAAN_DB must be postgres in $API_ENV"

say "checking the database"
missing=0
api "$release" scripts/install/migrate.js --status || missing=$?
case "$missing" in
  0) ;;
  10)
    if [ -n "$running" ]; then
      # Nothing may be written between the backup and the new tables, or going back would lose it.
      say "stopping the services for the database step"
      # shellcheck disable=SC2086
      sudo systemctl stop $SERVICES
      trap 'echo "The services were stopped for the database step. To start the version before it: sudo systemctl start $SERVICES" >&2' EXIT
      api "$release" scripts/install/backup.js --to "$SUKAAN_HOME/backups"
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
  exit 0
fi
[ ! -e "$PREVIOUS" ] || echo "To go back: deploy/rollback.sh" >&2
exit 1
