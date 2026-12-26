#!/usr/bin/env bash
# From a clean checkout to a signed-in administrator, with docker compose only. CI runs it at every change
# (.github/workflows/docker.yml); it also runs on any machine with Docker and Node 22, from the repository's root:
#
#   bash deploy/docker/prove-compose.sh            builds both images first
#   bash deploy/docker/prove-compose.sh --no-build uses the images that are there
#
# It makes its own throwaway settings and refuses to run where settings already exist, so it never touches a real
# install. It leaves the stack running; "docker compose down --volumes" removes it and its data.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/../.."

say() { echo; echo "##### $* (at ${SECONDS}s)"; }
fail() { echo "::error::$*"; docker compose ps --all || true; docker compose logs --tail 60 || true; exit 1; }
random() { openssl rand -hex "$1"; }
get() { curl --silent --fail --max-time 10 --noproxy '*' "$@"; }
# Whether the text read holds the words. It reads to the end: "grep -q" (and grep into /dev/null) stops at the first match,
# and the command writing into it then fails on a closed pipe, which pipefail turns into a failed check (a docker compose
# run did, in CI). Counting needs every line.
has() { grep -c "$@" >/dev/null; }

for file in .env deploy/docker/api.env deploy/docker/web.env; do
  [ ! -e "$file" ] || { echo "$file exists: this proof only runs where nothing is installed" >&2; exit 1; }
done

say "throwaway settings, from the three examples"
fill() { # <example> <target> NAME=value...
  local text pair example="$1" target="$2"; shift 2
  text="$(cat "$example")"
  for pair in "$@"; do
    grep -q "^${pair%%=*}=" <<<"$text" || fail "${pair%%=*} is not in $example"
    text="$(sed "s|^${pair%%=*}=.*|${pair}|" <<<"$text")"
  done
  (umask 077; cat >"$target" <<<"$text")
}
admin_email="first.admin@example.test"; admin_password="Aa1!$(random 12)"
fill deploy/docker/compose.env.example .env "POSTGRES_PASSWORD=$(random 24)" \
  NEXT_PUBLIC_API_URL=http://localhost:4000 NEXT_PUBLIC_APP_URL=http://localhost:3000
# The proxy too. For a .localhost address it signs its own certificate; other ports, because 443 can be taken here.
cat >>.env <<'EOF'
COMPOSE_PROFILES=https
WEB_ADDRESS=app.localhost
API_ADDRESS=api.localhost
HTTP_PORT=8080
HTTPS_PORT=8443
EOF
fill deploy/docker/api.env.example deploy/docker/api.env "JWT_SECRET_KEY=$(random 32)" "SMS_CREDENTIALS_KEY=$(random 32)" \
  FRONTEND_URL=http://localhost:3000
fill deploy/docker/web.env.example deploy/docker/web.env "AUTH_SECRET=$(random 32)"

if [ "${1:-}" != --no-build ]; then
  say "building both images"
  # CI type-checks the same commit in its own job, so the website's build leaves that pass out here.
  SKIP_TS_BUILD_CHECK=1 docker compose build
fi

say "docker compose up: the database, the database step, the API, the website"
docker compose up --detach --no-build --wait --wait-timeout 300 || fail "the stack did not come up healthy"
docker compose logs migrate | has "Up to date" || fail "the database step did not say the database is up to date"
get http://127.0.0.1:4000/health | has '"status":"OK"' || fail "the API's /health does not answer OK"
get http://127.0.0.1:4000/health/ready | has '"database":"up"' || fail "the API's /health/ready does not see its database"
get --output /dev/null http://127.0.0.1:3000/auth/sign-in || fail "the website's sign-in page does not answer"

say "HTTPS: both addresses answer through the proxy, with its own certificate checked"
authority="$(mktemp)"
docker compose exec -T proxy cat /data/caddy/pki/authorities/local/root.crt >"$authority" || fail "the proxy has no certificate"
through() { get --cacert "$authority" --resolve "$1:8443:127.0.0.1" "https://$1:8443$2" "${@:3}"; }
through api.localhost /health | has '"status":"OK"' || fail "the API does not answer over HTTPS"
through app.localhost /auth/sign-in --output /dev/null || fail "the website does not answer over HTTPS"
through app.localhost /auth/sign-in --head | has -i '^strict-transport-security:' || fail "the website is sent without HSTS"
[ "$(curl --silent --noproxy '*' --output /dev/null --write-out '%{http_code}' -H 'Host: app.localhost' http://127.0.0.1:8080/)" = 308 ] ||
  fail "plain http is not sent on to https"

say "the website's own server reaches the API's public address through the proxy, and is believed about whose sign-in it is"
docker compose exec -T web sh -c 'cat >/tmp/proxy-authority.crt' <"$authority" || fail "the proxy's certificate could not be given to the website"
docker compose exec -T -e NODE_EXTRA_CA_CERTS=/tmp/proxy-authority.crt web node -e \
  "fetch('https://api.localhost/health', { headers: { 'X-Visitor-Address': '203.0.113.7' } }).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" ||
  fail "the website's own server does not reach https://api.localhost through the proxy"
! docker compose logs api | has "was not believed" || fail "the API did not believe the visitor's address the website passed on"

say "nothing runs as root, and the database has no network address"
for service in api web; do
  [ "$(docker compose exec -T "$service" id -u)" != 0 ] || fail "$service runs as root"
done
[ "$(docker compose exec -T db ls /sys/class/net | tr -d '[:space:]')" = lo ] || fail "the database has a network address"

say "the website's own server reaches the API at the browser's address"
docker compose exec -T web node -e "fetch('http://localhost:4000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" ||
  fail "the website cannot reach the API"

say "the plans and the first administrator"
docker compose exec -T api node dist/prisma/starting-data.js >/dev/null || fail "the starting data was not written"
docker compose exec -T -e PLATFORM_ADMIN_EMAIL="$admin_email" -e PLATFORM_ADMIN_PASSWORD="$admin_password" api \
  node dist/prisma/create-platform-admin.js | has "Created the platform administrator" || fail "the first administrator was not created"

say "signing in: password, then the code of an authenticator app"
secret="$(APP_PASSWORD="$admin_password" node deploy/prove-app-code.mjs enrol http://127.0.0.1:4000 "$admin_email")" ||
  fail "the authenticator app could not be set up"
last="$(docker compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -U darify -d darify -tAc "SELECT coalesce(app_last_step, 0) FROM \"user\" WHERE email = '"'$admin_email'"'"')"
code="$(APP_SECRET="$secret" node deploy/prove-app-code.mjs code "$last")"
answer="$(curl --silent --max-time 20 --noproxy '*' -H 'content-type: application/json' \
  -d "{\"email\":\"$admin_email\",\"password\":\"$admin_password\",\"appCode\":\"$code\"}" http://127.0.0.1:4000/api/v1/auth/login)"
grep -q '"success":true' <<<"$answer" && grep -q '"token"' <<<"$answer" || fail "the administrator was not signed in"

say "a backup, restored to a scratch database and compared"
tools() { docker compose run --rm -T tools "$@"; }
tools node scripts/install/backup.js --to /backups >/dev/null || fail "the backup failed"
dump="$(tools sh -c 'ls /backups/*.dump | tail -1')"
tools node scripts/install/backup.js --test "$dump" | has "Restore checked" || fail "the backup did not restore the same"

say "a stop is clean: the API finishes and ends by itself, it is not killed"
api_container="$(docker compose ps -q api)"
docker compose stop web api
[ "$(docker inspect --format '{{.State.ExitCode}}' "$api_container")" = 0 ] || fail "the API did not end cleanly when stopped"
docker compose logs api | has "Database disconnected" || fail "the API did not disconnect its database when stopped"

say "a restart keeps the data, and the database step applies nothing twice"
docker compose down
docker compose up --detach --no-build --wait --wait-timeout 300 || fail "the stack did not come back"
docker compose logs migrate | has "nothing to apply" || fail "the database step applied something on a database that was up to date"
get http://127.0.0.1:4000/health >/dev/null || fail "the API did not come back"

say "the deploy command: its check, an update with a backup first, and going back, the data kept"
# The images were built without the type check above; the same setting lets the deploy reuse them.
[ "${1:-}" = --no-build ] || export SKIP_TS_BUILD_CHECK=1
deploy/docker/deploy.sh || fail "deploy/docker/deploy.sh did not deploy"
release="$(deploy/docker/deploy.sh --releases | head -1)"
[ -n "$release" ] || fail "the deploy kept no version to go back to"
tools sh -c 'ls /backups/before-update/*.dump' >/dev/null || fail "the deploy made no backup first"
deploy/docker/deploy.sh --rollback "$release" || fail "going back to $release failed"
[ "$(docker image inspect --format '{{.Id}}' darify-api:local)" = "$(docker image inspect --format '{{.Id}}' "darify-api:$release")" ] ||
  fail "darify-api:local does not follow the running version"
docker compose exec -T api node -e "fetch('http://127.0.0.1:4000/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" ||
  fail "the API is not ready after going back"
[ "$(docker compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -U darify -d darify -tAc "SELECT count(*) FROM \"user\" WHERE email = '"'$admin_email'"'"')" = 1 ] ||
  fail "the administrator is gone after the deploy and going back"

say "an update while the database is stopped: it is started first, and the backup is made before the update"
backups_before="$(tools sh -c 'ls /backups/before-update/*.dump | wc -l')"
docker compose stop db
deploy/docker/deploy.sh || fail "deploy/docker/deploy.sh did not deploy while the database was stopped"
[ "$(tools sh -c 'ls /backups/before-update/*.dump | wc -l')" -gt "$backups_before" ] ||
  fail "the update made no backup first while the database was stopped"

say "the nightly backup, then a restore that takes the database's place and keeps the one before"
deploy/docker/deploy.sh --backup || fail "deploy/docker/deploy.sh --backup failed"
nightly="$(tools sh -c 'ls -1t /backups/nightly/*.dump | head -1')"
[ -n "$nightly" ] || fail "the nightly backup wrote no dump"
deploy/docker/deploy.sh --restore "$nightly" || fail "deploy/docker/deploy.sh --restore failed"
sql() { docker compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -U darify -d postgres -tAc "$0"' "$1"; }
[ "$(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'darify_before_%'")" = 1 ] || fail "the database from before the restore was not kept"
[ "$(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'darify_restored_%'")" = 0 ] || fail "the restored database did not take the name darify"
tools sh -c 'cat /backups/restores.log' | has "restored $nightly" || fail "the restore was not written to /backups/restores.log"
docker compose exec -T api node -e "fetch('http://127.0.0.1:4000/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" ||
  fail "the API is not ready after the restore"
[ "$(docker compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -U darify -d darify -tAc "SELECT count(*) FROM \"user\" WHERE email = '"'$admin_email'"'"')" = 1 ] ||
  fail "the administrator is not in the restored database"

say "going back after an update that changed the database: the backup from before the update takes the database's place"
dbq() { docker compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -U darify -d darify -tAc "$0"' "$1"; }
tools node scripts/install/backup.js --before-update /backups/before-update >/dev/null || fail "the backup before the update failed"
taken="$(tools sh -c 'ls -1t /backups/before-update/*.dump | head -1')"
# The next version: the running images with one more database change, under the next free number.
docker build --quiet --tag darify-api:proof-next - >/dev/null <<DOCKERFILE || fail "the next version's image was not built"
FROM darify-api:$release
USER root
RUN next="\$(printf '%04d' "\$((\$(ls prisma/migrations-postgres/*.sql | wc -l) + 1))")" && \\
    echo "CREATE TABLE proof_rollback (id int);" >"prisma/migrations-postgres/\${next}_proof_rollback.sql"
USER node
DOCKERFILE
docker tag "darify-web:$release" darify-web:proof-next
API_IMAGE=darify-api:proof-next WEB_IMAGE=darify-web:proof-next docker compose up --detach --no-build --wait --wait-timeout 300 ||
  fail "the next version did not start"
[ "$(dbq "SELECT count(*) FROM pg_tables WHERE tablename = 'proof_rollback'")" = 1 ] || fail "the next version's database change was not made"
! deploy/docker/deploy.sh --rollback "$release" >/dev/null 2>&1 || fail "going back without the backup was not refused after a database change"
kept="$(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'darify_before_%'")"
deploy/docker/deploy.sh --rollback "$release" "$taken" || fail "going back to $release with $taken failed"
[ "$(dbq "SELECT count(*) FROM pg_tables WHERE tablename = 'proof_rollback'")" = 0 ] || fail "the database is not the one from before the update"
[ "$(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'darify_before_%'")" -gt "$kept" ] || fail "the database of the update was not kept"
[ "$(docker image inspect --format '{{.Id}}' darify-api:local)" = "$(docker image inspect --format '{{.Id}}' "darify-api:$release")" ] ||
  fail "darify-api:local does not follow the version gone back to"
docker compose exec -T api node -e "fetch('http://127.0.0.1:4000/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" ||
  fail "the API is not ready after going back"
[ "$(dbq "SELECT count(*) FROM \"user\" WHERE email = '$admin_email'")" = 1 ] || fail "the administrator is gone after going back"
kept="$(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'darify_before_%'")"
deploy/docker/deploy.sh --rollback "$release" "$taken" || fail "going back to the version running, with a backup, failed"
[ "$(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'darify_before_%'")" = "$kept" ] ||
  fail "a backup was put in place although the version runs on the database as it is"

say "done: built, started, migrated, signed in, backed up, restarted, deployed, gone back and restored"
