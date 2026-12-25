#!/usr/bin/env bash
# The first install and every update with Docker, as one command (deploy/DEPLOYMENT.md). From the repository's root:
#
#   deploy/docker/deploy.sh [VERSION]          check the settings, build, back up, migrate, start, wait until healthy
#   deploy/docker/deploy.sh --check            the settings check alone; changes nothing
#   deploy/docker/deploy.sh --rollback TAG     start an earlier version's images again; nothing is built
#   deploy/docker/deploy.sh --releases         the versions kept for going back, newest first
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
  --rollback) mode=rollback; target="${2:-}"; [ -n "$target" ] || stop "say which version: --rollback TAG (--releases lists them)" ;;
  -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
  -*) stop "unknown option $1" ;;
  "") ;;
  *) target="$1" ;;
esac

# The versions kept: the tags of darify-api other than "local", newest first.
releases() { docker image ls darify-api --format '{{.CreatedAt}}\t{{.Tag}}' | sort -r | cut -f2 | grep -vx -e local -e '<none>' || true; }
if [ "$mode" = releases ]; then releases; exit 0; fi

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

for need in c:POSTGRES_PASSWORD c:NEXT_PUBLIC_API_URL a:JWT_SECRET_KEY a:FRONTEND_URL w:AUTH_SECRET; do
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

# ---- Going back ----------------------------------------------------------------------------------------------------------
if [ "$mode" = rollback ]; then
  for image in "darify-api:$target" "darify-web:$target"; do
    docker image inspect "$image" >/dev/null 2>&1 || stop "there is no image $image here (--releases lists the versions kept)"
  done
  use "$target"
  state="$(database_state)"
  if [ "$state" != 0 ]; then
    stop "version $target cannot run on the database as it is now (the database step answers $state): the update changed it.
Going back means restoring the backup made just before the update, which loses what was entered since:
  $(newest_backup)
deploy/DEPLOYMENT.md, \"Roll back\", has the steps."
  fi
  say "going back to $target; nothing is built"
  start
  point_local "$target"
  say "$target is running and healthy"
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

if db_running; then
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
fi

start
point_local "$release"
say "$release is running and healthy"

# Keep the newest $KEEP versions for going back; never the running one.
releases | tail -n +$((KEEP + 1)) | while read -r old; do
  [ "$old" = "$release" ] && continue
  docker image rm "darify-api:$old" "darify-web:$old" >/dev/null 2>&1 || true
done
