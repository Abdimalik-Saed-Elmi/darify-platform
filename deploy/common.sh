# Sourced by release.sh, rollback.sh and run.sh. Where things are, and the few steps they share.
set -euo pipefail

HERE="$(dirname "$(readlink -f "$0")")"
SUKAAN_HOME="${SUKAAN_HOME:-/opt/sukaan}"
SUKAAN_ETC="${SUKAAN_ETC:-/etc/sukaan}"
API_ENV="$SUKAAN_ETC/api.env"
WEB_ENV="$SUKAAN_ETC/web.env"
CURRENT="$SUKAAN_HOME/current"
PREVIOUS="$SUKAAN_HOME/previous"
SERVICES="sukaan-api sukaan-web"
UPDATE_BACKUPS="$SUKAAN_HOME/backups/before-update" # apart from the nightly ones, which may be newer than the update

say() { echo "==> $*"; }
stop() { echo "STOPPED: $*" >&2; exit 1; }

[ "$(id -u)" != 0 ] || stop "put 'sudo -u sukaan' before this command: it does not run as root"
for file in "$API_ENV" "$WEB_ENV"; do
  [ -r "$file" ] || stop "$file is missing or cannot be read (see deploy/README.md)"
  case "$(stat -c %a "$file")" in *0) ;; *) stop "$file holds secrets and everybody can read it: sudo chmod 640 $file" ;; esac
done

# One setting of a settings file, read the way the services read it. Only used for ports and for "is it set".
setting() { env -i "$(command -v node)" --env-file="$1" -p "process.env['$2'] ?? ''"; }

# A command of a release's API, with the API's settings.
api() { local release="$1"; shift; (cd "$release/apps/api" && node --env-file="$API_ENV" "$@"); }

cd "$SUKAAN_HOME" # pnpm reads the folder it is started in, which may be one this user cannot open

point() { ln -sfn "$2" "$1.new" && mv -T "$1.new" "$1"; }

newest_update_backup() { find "$UPDATE_BACKUPS" -name '*.dump' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-; }

# Word for word what deploy/sudoers allows, and nothing else.
services() { sudo -n /usr/bin/systemctl "$1" sukaan-api sukaan-web; }

answers() { curl --silent --fail --max-time 10 --output /dev/null "$1"; }

# Restarts both services and waits until both answer. The API only listens once it has opened its database.
restart_and_check() {
  local api_port web_port i
  api_port="$(setting "$API_ENV" PORT)"
  web_port="$(setting "$WEB_ENV" PORT)"
  say "restarting"
  services restart
  for i in $(seq 1 60); do
    if answers "http://127.0.0.1:$api_port/health" && answers "http://127.0.0.1:$web_port/auth/sign-in"; then
      # shellcheck disable=SC2086
      systemctl is-active --quiet $SERVICES && { say "both services answer"; return 0; }
    fi
    sleep 1
  done
  echo "A service does not answer. Its log: sudo journalctl -u sukaan-api -u sukaan-web -n 100" >&2
  return 1
}
