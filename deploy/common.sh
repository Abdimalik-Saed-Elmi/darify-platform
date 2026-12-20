# Sourced by release.sh and rollback.sh. Where things are, and the few steps both take.
set -euo pipefail

HERE="$(dirname "$(readlink -f "$0")")"
SUKAAN_HOME="${SUKAAN_HOME:-/opt/sukaan}"
SUKAAN_ETC="${SUKAAN_ETC:-/etc/sukaan}"
API_ENV="$SUKAAN_ETC/api.env"
WEB_ENV="$SUKAAN_ETC/web.env"
CURRENT="$SUKAAN_HOME/current"
PREVIOUS="$SUKAAN_HOME/previous"
SERVICES="sukaan-api sukaan-web"

say() { echo "==> $*"; }
stop() { echo "STOPPED: $*" >&2; exit 1; }

[ "$(id -u)" != 0 ] || stop "run this as the user that owns $SUKAAN_HOME, not as root"
for file in "$API_ENV" "$WEB_ENV"; do
  [ -r "$file" ] || stop "$file is missing or cannot be read (see deploy/README.md)"
  case "$(stat -c %a "$file")" in *00) ;; *) stop "$file holds secrets and others can read it: chmod 600 $file" ;; esac
done

# One setting of a settings file, read the way the services read it. Only used for ports and for "is it set".
setting() { env -i "$(command -v node)" --env-file="$1" -p "process.env['$2'] ?? ''"; }

# A command of a release's API, with the API's settings.
api() { local release="$1"; shift; (cd "$release/apps/api" && node --env-file="$API_ENV" "$@"); }

cd "$SUKAAN_HOME" # pnpm reads the folder it is started in, which may be one this user cannot open

point() { ln -sfn "$2" "$1.new" && mv -T "$1.new" "$1"; }

answers() { curl --silent --fail --max-time 10 --output /dev/null "$1"; }

# Restarts both services and waits until both answer. The API only listens once it has opened its database.
restart_and_check() {
  local api_port web_port i
  api_port="$(setting "$API_ENV" PORT)"
  web_port="$(setting "$WEB_ENV" PORT)"
  say "restarting"
  # shellcheck disable=SC2086
  sudo systemctl restart $SERVICES
  for i in $(seq 1 60); do
    if answers "http://127.0.0.1:$api_port/health" && answers "http://127.0.0.1:$web_port/auth/sign-in"; then
      # shellcheck disable=SC2086
      systemctl is-active --quiet $SERVICES && { say "both services answer"; return 0; }
    fi
    sleep 1
  done
  echo "A service does not answer. Its log: journalctl -u sukaan-api -u sukaan-web -n 100" >&2
  return 1
}
