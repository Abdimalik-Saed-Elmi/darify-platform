#!/usr/bin/env bash
# CI check of deploy/docker/deploy.sh: filled-in settings pass its check, and each unsafe one is refused. From the
# repository's root, on a machine with Docker. It refuses to run where settings already exist, so it never touches an
# install, and removes what it made.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/../.."
files=(.env deploy/docker/api.env deploy/docker/web.env)
for file in "${files[@]}"; do [ ! -e "$file" ] || { echo "$file exists: this check runs only where nothing is installed" >&2; exit 1; }; done
trap 'rm -f "${files[@]}"' EXIT
random() { openssl rand -hex "$1"; }

good() {
  (umask 077
   sed -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(random 24)|" -e "s|^NEXT_PUBLIC_API_URL=.*|NEXT_PUBLIC_API_URL=https://api.example.com|" \
       -e "s|^NEXT_PUBLIC_APP_URL=.*|NEXT_PUBLIC_APP_URL=https://app.example.com|" deploy/docker/compose.env.example >.env
   printf 'COMPOSE_PROFILES=https\nWEB_ADDRESS=app.example.com\nAPI_ADDRESS=api.example.com\n' >>.env
   sed -e "s|^JWT_SECRET_KEY=.*|JWT_SECRET_KEY=$(random 32)|" -e "s|^FRONTEND_URL=.*|FRONTEND_URL=https://app.example.com|" \
       -e "s|^SMS_CREDENTIALS_KEY=.*|SMS_CREDENTIALS_KEY=$(random 32)|" \
       -e "s|^AUTOMATION_ENABLED=.*|AUTOMATION_ENABLED=true|" deploy/docker/api.env.example >deploy/docker/api.env
   sed -e "s|^AUTH_SECRET=.*|AUTH_SECRET=$(random 32)|" deploy/docker/web.env.example >deploy/docker/web.env)
}
change() { sed -i "$2" "$1"; }

good
deploy/docker/deploy.sh --check >/dev/null
echo "ok    filled-in settings pass"

refused() { # <what> <words the refusal must hold> [command...]
  local what="$1" words="$2" out; shift 2
  if out="$("${@:-deploy/docker/deploy.sh}" --check 2>&1)"; then echo "FAIL  $what: not refused"; exit 1; fi
  grep -qF -- "$words" <<<"$out" || { echo "FAIL  $what: $out"; exit 1; }
  echo "ok    refuses $what"
  good
}

change deploy/docker/api.env 's|^JWT_SECRET_KEY=.*|JWT_SECRET_KEY=|';                 refused "an empty needed secret" "JWT_SECRET_KEY is empty"
change deploy/docker/api.env 's|^SMS_CREDENTIALS_KEY=.*|SMS_CREDENTIALS_KEY=|';       refused "no key for the authenticator apps" "SMS_CREDENTIALS_KEY is empty"
change deploy/docker/api.env 's|^JWT_SECRET_KEY=.*|JWT_SECRET_KEY=short|';            refused "a short secret" "JWT_SECRET_KEY is shorter than 32"
key="$(grep ^AUTH_SECRET= deploy/docker/web.env | cut -d= -f2)"
change deploy/docker/api.env "s|^JWT_SECRET_KEY=.*|JWT_SECRET_KEY=$key|";             refused "two secrets the same" "are the same"
change .env 's|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=a/b@c|';                       refused "a database password that breaks its address" "letters and digits only"
change deploy/docker/api.env 's|^FRONTEND_URL=.*|FRONTEND_URL=http://app.example.com|'; refused "a plain-http address with HTTPS on" "must be an https://"
change .env 's|^NEXT_PUBLIC_API_URL=.*|NEXT_PUBLIC_API_URL=http://localhost:4000|'
deploy/docker/deploy.sh --check >/dev/null || { echo "FAIL  a trial's http://localhost address was refused"; exit 1; }
echo "ok    accepts a trial's http://localhost address"
good
change .env 's|^WEB_ADDRESS=.*|WEB_ADDRESS=|';                                        refused "HTTPS without its address" "WEB_ADDRESS is empty"
chmod 644 deploy/docker/web.env;                                                       refused "a settings file others can read" "chmod 600"
echo 'API_IMAGE=darify-api:mine' >>.env;                                               refused "image names in .env" "names the images itself"
rm deploy/docker/web.env;                                                              refused "a missing settings file" "web.env is missing"
refused "a setting also set in this shell" "also set in this shell" env POSTGRES_PASSWORD=other deploy/docker/deploy.sh
out="$(deploy/docker/deploy.sh --rollback 2>&1 || true)"; grep -qF "say which version" <<<"$out" || { echo "FAIL  --rollback without a version: $out"; exit 1; }
echo "ok    --rollback asks which version"
out="$(deploy/docker/deploy.sh --restore nightly.dump 2>&1 || true)"; grep -qF "say which backup" <<<"$out" || { echo "FAIL  --restore without a path in the backups volume: $out"; exit 1; }
echo "ok    --restore asks for a backup in the backups volume"
echo 'DATABASE_URL_POSTGRES=postgresql://darify:x@db.example.com/darify' >>.env
if out="$(deploy/docker/deploy.sh --restore /backups/nightly/x.dump 2>&1)"; then echo "FAIL  --restore went on with a database on another machine"; exit 1; fi
grep -qF "swaps this machine's only" <<<"$out" || { echo "FAIL  --restore with a database on another machine: $out"; exit 1; }
echo "ok    --restore refuses a database on another machine"
good
