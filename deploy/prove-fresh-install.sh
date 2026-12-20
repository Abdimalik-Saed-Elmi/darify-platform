#!/usr/bin/env bash
# CI's proof of deploy/README.md: an empty Linux machine with PostgreSQL and no MongoDB, taken through the install, a
# first day's work over HTTP, a backup and its restore, an update that changes the database, and going back.
#
# It creates a system user, services and databases, so it only runs on a throwaway GitHub machine.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "only for CI's throwaway machine" >&2; exit 1; }

say() { echo; echo "##### $* (at ${SECONDS}s)"; }
fail() { echo "::error::$*"; exit 1; }
random() { node -p "require('crypto').randomBytes(24).toString('hex')"; }
# Every command of the guide runs as the service's own user, with nothing of CI's environment.
as() { sudo -u sukaan env -i HOME=/home/sukaan PATH=/usr/local/bin:/usr/bin:/bin "$@"; }
api() { as sh -c 'cd /opt/sukaan/current/apps/api && exec node --env-file=/etc/sukaan/api.env "$@"' sh "$@"; }
release() { as /opt/sukaan/source/deploy/release.sh "$1"; }
# Runs a command that must fail, and must say why in words that hold none of the secrets.
refused() {
  local words="$1" out; shift
  if out="$("$@" 2>&1)"; then echo "$out"; fail "this should have been refused: $*"; fi
  echo "$out" | tail -5
  grep -q "$words" <<<"$out" || fail "refused, but without saying: $words"
  no_secret <<<"$out"
}
no_secret() {
  local text secret
  text="$(cat)"
  for secret in "$db_password" "$jwt" "$auth" "$admin_password"; do
    if grep -qF "$secret" <<<"$text"; then fail "a secret was printed"; fi
  done
}

say "the machine: PostgreSQL 16, no MongoDB"
sudo systemctl start postgresql
sudo -u postgres psql -tAc 'SHOW server_version' | grep -q '^16\.' || fail "not PostgreSQL 16"
if (exec 3<>/dev/tcp/127.0.0.1/27017) 2>/dev/null; then fail "something answers on MongoDB's port"; fi

say "the guide's steps 1 to 4: user, programs, database, settings, services"
db_password="$(random)"; jwt="$(random)"; auth="$(random)"
admin_email="first.admin@example.test"; admin_password="Aa1!$(random)"
sudo ln -sf "$(command -v node)" /usr/local/bin/node
sudo env PATH="$PATH" npm install --global --silent --prefix /usr/local pnpm@9.15.4
sudo useradd --create-home --shell /bin/bash sukaan
sudo install -d -o sukaan -g sukaan -m 750 /opt/sukaan /etc/sukaan
echo 'sukaan ALL=(root) NOPASSWD: /usr/bin/systemctl' | sudo tee /etc/sudoers.d/sukaan >/dev/null
sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "CREATE ROLE sukaan LOGIN CREATEDB PASSWORD '$db_password'"
sudo -u postgres createdb --owner=sukaan --encoding=UTF8 --template=template0 sukaan
git branch -f release-under-test HEAD
sudo git clone --quiet --bare . /opt/origin.git
sudo chown -R sukaan: /opt/origin.git
as git clone --quiet /opt/origin.git /opt/sukaan/source
fill() { # <example> <target> NAME=value...
  local text pair; text="$(cat "$1")"; local target="$2"; shift 2
  for pair in "$@"; do text="$(sed "s|^${pair%%=*}=.*|$pair|" <<<"$text")"; done
  sudo -u sukaan sh -c "umask 077; cat > $target" <<<"$text"
}
database_at() { echo "postgresql://sukaan:$1@127.0.0.1:5432/$2"; }
settings() { # <database address>
  fill deploy/api.env.example /etc/sukaan/api.env "DATABASE_URL_POSTGRES=$1" "JWT_SECRET_KEY=$jwt" "FRONTEND_URL=http://127.0.0.1:3000"
}
settings "$(database_at "wrong-$db_password" sukaan)"
fill deploy/web.env.example /etc/sukaan/web.env "AUTH_SECRET=$auth" "NEXT_PUBLIC_API_URL=http://127.0.0.1:4000" "NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000"
sudo cp deploy/systemd/*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --quiet sukaan-api sukaan-web

say "the first release; a wrong database password stops it before anything runs"
refused "refused the user name or the password" release origin/release-under-test
as test ! -e /opt/sukaan/current || fail "it switched although the database refused"
settings "$(database_at "$db_password" sukaan)"
release origin/release-under-test
first="$(as readlink -f /opt/sukaan/current)"
release origin/release-under-test # the same version again: nothing changes
as test ! -e /opt/sukaan/previous || fail "a version before appeared from nowhere"
api scripts/install/migrate.js | grep -q "nothing to apply" || fail "the database step is not safe to run again"
api scripts/postgres-boot/apply-raw-ddl.js --collation-only >/dev/null

say "starting data, and the first administrator typed at a keyboard"
api dist/prisma/starting-data.js
python3 - "$admin_email" "$admin_password" <<'PY'
import os, pty, sys
email, password = sys.argv[1:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp("sudo", ["sudo", "-u", "sukaan", "sh", "-c",
        "cd /opt/sukaan/current/apps/api && exec node --env-file=/etc/sukaan/api.env dist/prisma/create-platform-admin.js"])
seen = ""
def until(text):
    global seen
    part = ""
    while text not in part:
        part += os.read(fd, 1024).decode(errors="replace")
    seen += part
for prompt, answer in [("E-mail: ", email), ("): ", ""), ("(not shown): ", password), ("again: ", password)]:
    until(prompt)
    os.write(fd, (answer + "\r").encode())
until("Created the platform administrator")
assert os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]) == 0
assert password not in seen, "the password was shown"
PY
refused "already exists" as sh -c 'cd /opt/sukaan/current/apps/api && PLATFORM_ADMIN_EMAIL=b@example.test PLATFORM_ADMIN_PASSWORD="$1" exec node --env-file=/etc/sukaan/api.env dist/prisma/create-platform-admin.js' sh "$admin_password"

say "the first day, over HTTP"
as sh -c 'cd /opt/sukaan/current/apps/api && PLATFORM_ADMIN_EMAIL="$1" PLATFORM_ADMIN_PASSWORD="$2" exec node --env-file=/etc/sukaan/api.env scripts/install/journey.mjs http://127.0.0.1:4000' sh "$admin_email" "$admin_password"

say "signing in through the web app"
jar="$(mktemp)"
web_sign_in() {
  local csrf
  rm -f "$jar"
  csrf="$(curl -sf -c "$jar" http://127.0.0.1:3000/api/auth/csrf | node -p 'JSON.parse(require("fs").readFileSync(0)).csrfToken')"
  curl -s -o /dev/null -b "$jar" -c "$jar" --data-urlencode "csrfToken=$csrf" --data-urlencode "email=$admin_email" \
    --data-urlencode "password=$admin_password" http://127.0.0.1:3000/api/auth/callback/credentials
  curl -sf -b "$jar" http://127.0.0.1:3000/api/auth/session | grep -q '"role":"GLOBAL_ADMIN"' || fail "the web app did not sign the administrator in"
}
web_sign_in

say "a backup, its restore test, and a restore test that must fail"
api scripts/install/backup.js --to /opt/sukaan/backups
dump="$(as sh -c 'ls /opt/sukaan/backups/*.dump')"
api scripts/install/backup.js --test "$dump"
as cp "$dump" /opt/sukaan/backups/changed.dump
as sh -c 'sed "s/\"450.5\"/\"450.51\"/" "$1" > /opt/sukaan/backups/changed.json' sh "${dump%.dump}.json"
refused "the totals differ" api scripts/install/backup.js --test /opt/sukaan/backups/changed.dump
as sh -c 'rm /opt/sukaan/backups/*'

say "an update that changes the database: backup first, data kept"
as sh -c 'cd /opt/sukaan/source && git checkout --quiet -b next origin/release-under-test &&
  echo "CREATE TABLE \"release_test\" (\"id\" text PRIMARY KEY);" > apps/api/prisma/migrations-postgres/"$(printf %04d $(( $(ls apps/api/prisma/migrations-postgres | wc -l) + 1 )))"_release_test.sql &&
  git add -A && git -c user.name=ci -c user.email=ci@example.test commit --quiet -m "a later migration" && git push --quiet origin next'
release origin/next
[ "$(as readlink -f /opt/sukaan/previous)" = "$first" ] || fail "the version before was not kept"
dump="$(as sh -c 'ls /opt/sukaan/backups/*.dump')" || fail "no backup was made before the database changed"
web_sign_in

say "going back: refused on the changed database, then done the guide's way with the backup"
refused "newest backup is $dump" as /opt/sukaan/source/deploy/rollback.sh
api scripts/install/backup.js --restore "$dump" --into sukaan_before
settings "$(database_at "$db_password" sukaan_before)"
as /opt/sukaan/source/deploy/rollback.sh
[ "$(as readlink -f /opt/sukaan/current)" = "$first" ] || fail "the version before is not running"
web_sign_in
api -e 'const { connect, databaseUrl } = require("./scripts/install/postgres"); const db = connect(databaseUrl());
  Promise.all([db.company.count(), db.financialPayment.count()]).then((n) => { db.$disconnect(); if (String(n) !== "1,1") throw new Error("rows lost: " + n); })'

say "the services' logs hold no secret, and no service stopped by itself"
sudo journalctl -u sukaan-api -u sukaan-web --no-pager | no_secret
for s in sukaan-api sukaan-web; do
  [ "$(systemctl show -p NRestarts --value $s)" = 0 ] || fail "$s stopped by itself"
done
say "PASS"
