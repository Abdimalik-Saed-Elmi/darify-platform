#!/usr/bin/env bash
# The first install and every update with Docker, as one command (deploy/DEPLOYMENT.md). From the repository's root:
#
#   deploy/docker/deploy.sh [VERSION]          check the settings, build, back up, migrate, start, wait until healthy
#   deploy/docker/deploy.sh --check            the settings check alone; changes nothing
#   deploy/docker/deploy.sh --rollback TAG     start an earlier version's images again; nothing is built
#   deploy/docker/deploy.sh --rollback TAG FILE  the same after an update that changed the database: FILE, the backup made
#                                              before it, takes the database's place (kept, as with --restore)
#   deploy/docker/deploy.sh --releases         the versions kept for going back, newest first
#   deploy/docker/deploy.sh --backup           the nightly backup: made, copied to the other machine, reported
#   deploy/docker/deploy.sh --restore FILE     put a backup in place of the database in use, which is kept
#
# VERSION is a tag, a commit or a branch: the checkout moves to it first. Without it, what is checked out is deployed.
# Each build is named after its time and commit, such as 20261228-0930-1a2b3c4d: that name is what --rollback takes.
#
# It refuses to go on when a needed setting is empty, a secret is short or the same as another, a settings file can be
# read by others, a setting is also set in this shell (compose would take that one), or, with HTTPS on, an address is
# not https://. Then it builds images named after the version, so the one before stays here for going back. When the new
# version brings a database change, the website and the API are stopped first and a backup is made, so the backup holds
# everything up to the change; otherwise the backup is made while they run and nothing stops. The database step runs
# before the API starts, and the command waits until everything is healthy. The newest five versions' images are kept.
#
# --restore loads the backup into a new database while everything runs, and checks every row count and total against
# the backup. Only then do the website and the API stop for a moment: the database in use is renamed darify_before_<time>
# (kept, never dropped), the restored one takes its name, and everything starts again. FILE is a path in the backups
# volume, such as /backups/nightly/darify-2026-12-27T02-15-00Z.dump. Each restore is written to /backups/restores.log.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/../.."

KEEP=5
BACKUPS=/backups/before-update
say() { echo "deploy: $*"; }
stop() { echo "deploy: $*" >&2; exit 1; }

mode=deploy target=
case "${1:-}" in
  --check) mode=check ;;
  --releases) mode=releases ;;
  --rollback) mode=rollback; target="${2:-}"; backup="${3:-}"
    [ -n "$target" ] || stop "say which version: --rollback TAG (--releases lists them)"
    [ -z "$backup" ] || [[ "$backup" == /backups/*.dump ]] || stop "say which backup, by its path in the backups volume: --rollback TAG /backups/before-update/FILE.dump" ;;
  --backup) mode=backup ;;
  --restore) mode=restore; target="${2:-}"
    [[ "$target" == /backups/*.dump ]] || stop "say which backup, by its path in the backups volume: --restore /backups/nightly/FILE.dump
(docker compose run --rm tools ls /backups/nightly lists them)" ;;
  -h|--help) sed -n '2,25p' "$0"; exit 0 ;;
  -*) stop "unknown option $1" ;;
  "") ;;
  *) target="$1" ;;
esac

# The versions kept: the tags of darify-api other than "local", newest first.
releases() { docker image ls darify-api --format '{{.CreatedAt}}\t{{.Tag}}' | sort -r | cut -f2 | grep -vx -e local -e '<none>' || true; }
if [ "$mode" = releases ]; then releases; exit 0; fi

# The nightly backup runs from the server's scheduler and needs no settings check: a backup is never held back.
if [ "$mode" = backup ]; then
  exec docker compose run --rm --no-deps -T tools node scripts/install/backup.js --nightly /backups/nightly
fi

# ---- The settings check ------------------------------------------------------------------------------------------------
problems=()
refuse() { problems+=("$1"); }
declare -A seen=()
# Reads a settings file without running it: NAME=value lines, quotes taken off.
read_settings() { # <file> <prefix>
  local file="$1" line key value
  [ -f "$file" ] || { refuse "$file is missing (copy it from its .example and fill it in)"; return; }
  local rights; rights="$(stat -c %a "$file")"
  case "$rights" in 600|400) ;; *) refuse "$file holds secrets and others can read it (chmod 600 $file)" ;; esac
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|\#*) continue ;; esac
    key="${line%%=*}"; value="${line#*=}"
    value="${value%\"}"; value="${value#\"}"; value="${value%\'}"; value="${value#\'}"
    [ -z "${seen[$2$key]+set}" ] || refuse "$key is written twice in $file"
    seen[$2$key]="$value"
  done <"$file"
}
read_settings .env c:
read_settings deploy/docker/api.env a:
read_settings deploy/docker/web.env w:
get() { printf '%s' "${seen[$1]:-}"; }

# Compose takes a setting from this shell before its .env file: the file would be silently overruled.
for key in "${!seen[@]}"; do
  [[ "$key" == c:* ]] || continue
  name="${key#c:}"
  [ -z "${!name+set}" ] || refuse "$name is also set in this shell and would overrule .env (unset $name)"
done
for name in API_IMAGE WEB_IMAGE; do
  [ -z "$(get "c:$name")" ] || refuse "$name is set in .env; this command names the images itself (remove the line)"
done

for need in c:POSTGRES_PASSWORD c:NEXT_PUBLIC_API_URL a:JWT_SECRET_KEY a:FRONTEND_URL a:SMS_CREDENTIALS_KEY w:AUTH_SECRET; do
  [ -n "$(get "$need")" ] || refuse "${need#*:} is empty"
done
[[ "$(get c:POSTGRES_PASSWORD)" =~ ^[A-Za-z0-9]*$ ]] || refuse "POSTGRES_PASSWORD may hold letters and digits only (openssl rand -hex 24)"
for secret in a:JWT_SECRET_KEY w:AUTH_SECRET a:SMS_CREDENTIALS_KEY; do
  value="$(get "$secret")"
  [ -z "$value" ] || [ "${#value}" -ge 32 ] || refuse "${secret#*:} is shorter than 32 characters (openssl rand -hex 32)"
done
[ -z "$(get a:JWT_SECRET_KEY)" ] || [ "$(get a:JWT_SECRET_KEY)" != "$(get w:AUTH_SECRET)" ] ||
  refuse "JWT_SECRET_KEY and AUTH_SECRET are the same; each secret must be its own"
if [[ ",$(get c:COMPOSE_PROFILES)," == *,https,* ]]; then
  for address in c:NEXT_PUBLIC_API_URL c:NEXT_PUBLIC_APP_URL a:FRONTEND_URL a:API_PUBLIC_URL; do
    value="$(get "$address")"
    # A trial on one machine keeps its http://localhost addresses.
    [ -z "$value" ] || [[ "$value" == https://* ]] || [[ "$value" =~ ^http://(localhost|127\.0\.0\.1)(:|/|$) ]] ||
      refuse "${address#*:} must be an https:// address on a server with HTTPS ($value)"
  done
  for name in WEB_ADDRESS API_ADDRESS; do [ -n "$(get "c:$name")" ] || refuse "$name is empty, and HTTPS is on"; done
fi
case "$(get a:AUTOMATION_ENABLED)" in
  true) ;;
  *) say "note: AUTOMATION_ENABLED is not true in api.env, so automatic Invoices and reminders do not run" ;;
esac
for name in BACKUP_COPY_TO BACKUP_PING_URL; do
  [ -n "$(get "a:$name")" ] || say "note: $name is empty in api.env, so $( [ $name = BACKUP_COPY_TO ] && echo "the backups stay on this server only" || echo "nobody is told when a nightly backup is missing")"
done
if [ "$mode" = restore ] || [ -n "${backup:-}" ]; then
  [ -z "$(get c:DATABASE_URL_POSTGRES)" ] ||
    refuse "DATABASE_URL_POSTGRES is set in .env: the database is on another machine, and --restore swaps this machine's only"
fi
docker compose config --quiet 2>/dev/null || refuse "docker compose config fails: run it to see why"

if [ ${#problems[@]} -gt 0 ]; then
  echo "deploy: refused, nothing was changed:" >&2
  printf '  - %s\n' "${problems[@]}" >&2
  exit 1
fi
say "settings checked"
[ "$mode" = check ] && exit 0

# ---- Helpers -------------------------------------------------------------------------------------------------------------
use() { export API_IMAGE="darify-api:$1" WEB_IMAGE="darify-web:$1"; }
# "local" follows the running version, so a plain docker compose command (logs, tools, a restart) uses the same images.
point_local() { docker tag "darify-api:$1" darify-api:local && docker tag "darify-web:$1" darify-web:local; }
# What the database step of the images in use says: 0 up to date, 3 the database is newer, 10 behind, 11 empty.
database_state() {
  local code=0
  docker compose run --rm --no-deps -T tools node scripts/install/migrate.js --status >&2 || code=$?
  echo "$code"
}
newest_backup() { docker compose run --rm --no-deps -T tools sh -c "ls -1t $BACKUPS/*.dump 2>/dev/null | head -1" || true; }
db_running() { [ -n "$(docker compose ps --status running -q db 2>/dev/null)" ]; }
start() {
  docker compose up --detach --no-build --remove-orphans --wait --wait-timeout 300 ||
    stop "the stack did not come up healthy; docker compose ps and docker compose logs api say why"
}

# ---- Restoring a backup --------------------------------------------------------------------------------------------------
# FILE in place of the database, with the images in use (API_IMAGE, WEB_IMAGE). Sets $before, the name the database that
# was in use is kept under.
restore_backup() { # <file>
  local file="$1" stamp restored code
  db_running || stop "the database is not running (docker compose up --detach --wait db)"
  docker compose run --rm --no-deps -T tools test -f "$file" ||
    stop "there is no $file in the backups volume (docker compose run --rm tools ls /backups/nightly lists them)"
  stamp="$(date -u +%Y%m%d%H%M%S)"
  restored="darify_restored_$stamp" before="darify_before_$stamp"
  say "restoring $file into a new database, $restored; what runs is not touched"
  docker compose run --rm --no-deps -T tools node scripts/install/backup.js --restore "$file" --into "$restored" ||
    stop "the restore failed; what runs was not touched"
  # The restored database through the running version's eyes: older is fine (the database step brings it up to date).
  code=0
  docker compose run --rm --no-deps -T tools sh -c \
    'DATABASE_URL_POSTGRES="$(printf %s "$DATABASE_URL_POSTGRES" | sed "s|/darify?|/$0?|")" exec node scripts/install/migrate.js --status' \
    "$restored" >&2 || code=$?
  case "$code" in
    0|10) ;;
    3) stop "the backup is newer than the version running here; deploy that version first. $restored is kept, nothing else changed" ;;
    *) stop "the database step could not read the restored database (it answered $code). $restored is kept, nothing else changed" ;;
  esac
  say "the website and the API stop; $restored becomes darify, and the database in use is kept as $before"
  docker compose stop web api
  if ! docker compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U darify -d postgres' <<SQL >/dev/null
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'darify' AND pid <> pg_backend_pid();
ALTER DATABASE darify RENAME TO $before;
ALTER DATABASE $restored RENAME TO darify;
SQL
  then
    docker compose start api web || true
    stop "the databases could not be renamed; the database in use was started again, unchanged. $restored is kept"
  fi
  docker compose up --detach --no-build --wait --wait-timeout 300 ||
    stop "the restored database is in place but the stack did not come up healthy (docker compose logs migrate api).
The database from before is kept as $before: deploy/DEPLOYMENT.md, \"Restore\", says how to put it back"
  docker compose run --rm --no-deps -T tools sh -c 'echo "$0" >>/backups/restores.log' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ) restored $file; the database before is kept as $before" || true
}

# ---- Going back ----------------------------------------------------------------------------------------------------------
if [ "$mode" = rollback ]; then
  for image in "darify-api:$target" "darify-web:$target"; do
    docker image inspect "$image" >/dev/null 2>&1 || stop "there is no image $image here (--releases lists the versions kept)"
  done
  use "$target"
  state="$(database_state)"
  # A backup is put in place only when it is needed: when $target runs on the database as it is, nothing is lost.
  if [ -n "$backup" ] && [ "$state" = 0 ]; then
    say "$target runs on the database as it is: $backup is not needed and is not put in place"
    backup=
  fi
  if [ -n "$backup" ]; then
    say "going back to $target with $backup in place of the database; what was entered since that backup is not in it"
    restore_backup "$backup"
    point_local "$target"
    say "$target is running and healthy on $backup; the database from before is kept as $before"
    exit 0
  fi
  if [ "$state" != 0 ]; then
    stop "version $target cannot run on the database as it is now (the database step answers $state): the update changed it.
Going back then puts the backup made just before the update in place of the database, which loses what was entered since:
  deploy/docker/deploy.sh --rollback $target $(newest_backup)
deploy/DEPLOYMENT.md, \"Roll back\", says more."
  fi
  say "going back to $target; nothing is built"
  start
  point_local "$target"
  say "$target is running and healthy"
  exit 0
fi

if [ "$mode" = restore ]; then
  restore_backup "$target"
  say "$target is in use and everything is healthy; the database from before is kept as $before"
  exit 0
fi

# ---- Deploying -----------------------------------------------------------------------------------------------------------
if [ -n "$target" ]; then
  [ -z "$(git status --porcelain --untracked-files=no)" ] || stop "the checkout has changes of its own; commit or remove them first"
  git fetch --tags origin
  git -c advice.detachedHead=false checkout --detach "$target"
fi
# The version's name, and its images' tag: when it was built and from which commit, so --releases reads in order.
release="$(date -u +%Y%m%d-%H%M)-$(git rev-parse --short HEAD 2>/dev/null || echo build)"
[ -z "$(git status --porcelain --untracked-files=no 2>/dev/null)" ] || release="$release-changed"
use "$release"
say "building $release"
docker compose build

# A stopped database is started first, so that the backup before the update is never left out.
if ! db_running; then
  say "the database is not running: it starts first, so that a backup can be made before the update"
  docker compose up --detach --no-build --wait --wait-timeout 120 db || stop "the database did not start; nothing was changed"
fi
state="$(database_state)"
case "$state" in
  0)
    say "no database change: a backup while everything runs"
    docker compose run --rm --no-deps -T tools node scripts/install/backup.js --before-update "$BACKUPS" ||
      stop "the backup failed; nothing was changed"
    ;;
  10)
    say "a database change: the website and the API stop, then a backup holds everything up to it"
    docker compose stop web api
    if ! docker compose run --rm --no-deps -T tools node scripts/install/backup.js --before-update "$BACKUPS"; then
      docker compose start api web || true
      stop "the backup failed; the running version was started again and nothing was changed"
    fi
    ;;
  11) say "the database is empty: nothing to back up" ;;
  3) stop "the database is newer than $release: this version is older than the one that ran here (use --rollback, or a newer version)" ;;
  *) stop "the database step could not say where the database stands (it answered $state); docker compose logs db says more" ;;
esac

start
point_local "$release"
say "$release is running and healthy"

# Keep the newest $KEEP versions for going back; never the running one.
releases | tail -n +$((KEEP + 1)) | while read -r old; do
  [ "$old" = "$release" ] && continue
  docker image rm "darify-api:$old" "darify-web:$old" >/dev/null 2>&1 || true
done
