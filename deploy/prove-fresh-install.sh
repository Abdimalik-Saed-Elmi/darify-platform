#!/usr/bin/env bash
# CI's proof of deploy/README.md: an empty Linux machine with PostgreSQL and no MongoDB, taken through the install, a
# first day's work over HTTP and HTTPS, codes at sign-in, the nightly backup with its copy and its watcher, what the
# service's user may not do, an update that changes the database, one that stops half way, and going back.
#
# It creates system users, services and databases, so it only runs on a throwaway GitHub machine. Nothing leaves it: the
# other machine, the watching service and the mail server are played on this one (deploy/prove-listeners.py).
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "only for CI's throwaway machine" >&2; exit 1; }

say() { echo; echo "##### $* (at ${SECONDS}s)"; }
fail() { echo "::error::$*"; exit 1; }
random() { node -p "require('crypto').randomBytes(24).toString('hex')"; }
# Every command of the guide runs as the service's own user, with nothing of CI's environment.
as() { sudo -u sukaan env -i HOME=/home/sukaan PATH=/usr/local/bin:/usr/bin:/bin "$@"; }
api() { as sh -c 'cd /opt/sukaan/current/apps/api && exec node --env-file=/etc/sukaan/api.env "$@"' sh "$@"; }
release() { as /opt/sukaan-source/deploy/release.sh "$1"; }
# A command of the guide that the administrator types, through deploy/run.sh.
run() { as /opt/sukaan-source/deploy/run.sh "$@"; }
# Runs a command that must fail, and must say why in words that hold none of the secrets.
refused() {
  local words="$1" out; shift
  if out="$("$@" 2>&1)"; then echo "$out"; fail "this should have been refused: $*"; fi
  tail -8 <<<"$out"
  grep -q -- "$words" <<<"$out" || fail "refused, but without saying: $words"
  no_secret <<<"$out"
}
no_secret() {
  local text secret
  text="$(cat)"
  for secret in "$db_password" "$jwt" "$auth" "$admin_password" "$credentials_key" "$mail_key" "$mail_password"; do
    if grep -qF "$secret" <<<"$text"; then fail "a secret was printed"; fi
  done
}

say "the machine: PostgreSQL 16, no MongoDB"
sudo systemctl start postgresql
sudo -u postgres psql -tAc 'SHOW server_version' | grep -q '^16\.' || fail "not PostgreSQL 16"
if (exec 3<>/dev/tcp/127.0.0.1/27017) 2>/dev/null; then fail "something answers on MongoDB's port"; fi

say "the guide's steps: programs, user, database, settings, services, web server"
# GitHub's machine lets everybody write in these folders and in what is made in them; a new Ubuntu server does not.
sudo setfacl --remove-all --remove-default /opt /home /usr/local/bin
sudo chmod 755 /opt /home /usr/local/bin
(sudo apt-get update && sudo apt-get install --yes caddy) >/tmp/caddy.log 2>&1 & caddy_installed=$!
db_password="$(random)"; jwt="$(random)"; auth="$(random)"; credentials_key="$(random)"; mail_key="$(random)"; mail_password="$(random)"
admin_email="first.admin@example.test"; admin_password="Aa1!$(random)"
sudo ln -sf "$(command -v node)" /usr/local/bin/node
sudo env PATH="$PATH" npm install --global --silent --prefix /usr/local pnpm@9.15.4
branch=release-under-test
git branch -f $branch HEAD
sudo git clone --quiet --bare . /opt/origin.git
sudo git clone --quiet --branch $branch /opt/origin.git /opt/sukaan-source
sudo useradd --system --create-home --shell /usr/sbin/nologin sukaan
sudo install -d -o sukaan -g sukaan -m 750 /opt/sukaan
sudo install -d -o root -g sukaan -m 750 /etc/sukaan
sudo install -m 640 -o root -g sukaan /opt/sukaan-source/deploy/api.env.example /etc/sukaan/api.env
sudo install -m 640 -o root -g sukaan /opt/sukaan-source/deploy/web.env.example /etc/sukaan/web.env
sudo visudo --check --file=/opt/sukaan-source/deploy/sudoers || fail "the sudo rule is not valid"
sudo install -m 440 /opt/sukaan-source/deploy/sudoers /etc/sudoers.d/sukaan
sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "CREATE ROLE sukaan LOGIN CREATEDB PASSWORD '$db_password'"
sudo -u postgres createdb --owner=sukaan --encoding=UTF8 --template=template0 sukaan
# "The database on another machine": the same server, reached at the machine's own address, encrypted only.
own_address="$(hostname -I | cut -d' ' -f1)"
sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "ALTER SYSTEM SET listen_addresses = '*'"
echo "hostssl all sukaan $own_address/32 scram-sha-256" | sudo tee -a /etc/postgresql/16/main/pg_hba.conf >/dev/null
sudo systemctl restart postgresql

fill() { # <target> NAME=value...
  local text pair target="$1"; shift
  text="$(sudo cat "$target")"
  for pair in "$@"; do
    grep -q "^${pair%%=*}=" <<<"$text" || fail "${pair%%=*} is not in the example settings"
    text="$(sed "s|^${pair%%=*}=.*|$pair|" <<<"$text")"
  done
  sudo tee "$target" >/dev/null <<<"$text" # its owner and its rights stay
}
api_settings() { fill /etc/sukaan/api.env "$@"; }
database_at() { echo "DATABASE_URL_POSTGRES=postgresql://sukaan:$1@${3:-127.0.0.1}:5432/$2"; }
api_settings "$(database_at "wrong-$db_password" sukaan)" "JWT_SECRET_KEY=$jwt" FRONTEND_URL=http://127.0.0.1:3000 "SMS_CREDENTIALS_KEY=$credentials_key"
fill /etc/sukaan/web.env "AUTH_SECRET=$auth" NEXT_PUBLIC_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000
sudo cp /opt/sukaan-source/deploy/systemd/* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --quiet sukaan-api sukaan-web
both_answer() {
  for _ in $(seq 1 60); do
    if curl -sf -o /dev/null http://127.0.0.1:4000/health && curl -sf -o /dev/null http://127.0.0.1:3000/auth/sign-in; then return; fi
    sleep 1
  done
  fail "the services do not answer"
}
restart() { sudo systemctl restart sukaan-api sukaan-web; both_answer; }

say "the first release; a wrong database password stops it before anything runs"
sudo chmod o+w /opt/sukaan-source/deploy/common.sh
refused "can be changed by the user" release origin/$branch
sudo chmod o-w /opt/sukaan-source/deploy/common.sh
refused "refused the user name or the password" release origin/$branch
as test ! -e /opt/sukaan/current || fail "it switched although the database refused"
api_settings "$(database_at "$db_password" sukaan)"
said="$(release origin/$branch | tee /dev/stderr)"
for todo in BACKUP_PING_URL BACKUP_COPY_TO sukaan-backup.timer; do
  grep -q "  - .*$todo" <<<"$said" || fail "the install did not say that $todo is still to do"
done
first="$(as readlink -f /opt/sukaan/current)"
release origin/$branch # the same version again: nothing changes
as test ! -e /opt/sukaan/previous || fail "a version before appeared from nowhere"
run scripts/install/migrate.js | grep -q "nothing to apply" || fail "the database step is not safe to run again"
api scripts/postgres-boot/apply-raw-ddl.js --collation-only >/dev/null

say "starting data, and the first administrator typed at a keyboard"
refused "The starting data is not complete" as env "$(database_at "wrong-$db_password" sukaan)" /opt/sukaan-source/deploy/run.sh dist/prisma/starting-data.js
run dist/prisma/starting-data.js
python3 - "$admin_email" "$admin_password" <<'PY'
import os, pty, sys
email, password = sys.argv[1:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp("sudo", ["sudo", "-u", "sukaan", "/opt/sukaan-source/deploy/run.sh", "dist/prisma/create-platform-admin.js"])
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
# A password written into the command is refused where there is a keyboard, because the shell keeps it.
import subprocess
leader, terminal = pty.openpty()
typed = subprocess.run(["sudo", "-u", "sukaan", "env", "PLATFORM_ADMIN_EMAIL=b@example.test", "PLATFORM_ADMIN_PASSWORD=" + password,
    "/opt/sukaan-source/deploy/run.sh", "dist/prisma/create-platform-admin.js"], stdin=terminal, capture_output=True, text=True)
assert typed.returncode == 1 and "Do not write the password in a command" in typed.stderr, typed.stderr
PY
admin_from_settings() { as env "PLATFORM_ADMIN_EMAIL=$1" "PLATFORM_ADMIN_PASSWORD=$admin_password" /opt/sukaan-source/deploy/run.sh dist/prisma/create-platform-admin.js </dev/null; }
refused "already exists" admin_from_settings b@example.test

say "the first day, over HTTP"
as sh -c 'cd /opt/sukaan/current/apps/api && PLATFORM_ADMIN_EMAIL="$1" PLATFORM_ADMIN_PASSWORD="$2" exec node --env-file=/etc/sukaan/api.env scripts/install/journey.mjs http://127.0.0.1:4000' sh "$admin_email" "$admin_password"

say "Property Management from the server: refused for a Company that is not there, and nothing to do twice"
refused "No Company has the e-mail" run scripts/install/property-management.js nobody@example.test
run scripts/install/property-management.js office@example.test | grep -q "is on for Example Homes already" || fail "it did not see that Property Management is on"
sudo -u postgres psql -v ON_ERROR_STOP=1 -qd sukaan -c "UPDATE platform_entitlements SET status = 'suspended' WHERE capability = 'pm'"
run scripts/install/property-management.js Office@Example.Test
[ "$(sudo -u postgres psql -tAd sukaan -c "SELECT status FROM platform_entitlements WHERE capability = 'pm'")" = active ] || fail "Property Management was not switched on"

say "signing in through the web app, and through the web server in front with HTTPS"
jar="$(mktemp)"
web_sign_in() {
  local csrf web="${1:-http://127.0.0.1:3000}"
  rm -f "$jar"
  csrf="$(curl -ksf -c "$jar" "$web/api/auth/csrf" | node -p 'JSON.parse(require("fs").readFileSync(0)).csrfToken')"
  curl -ks -o /dev/null -b "$jar" -c "$jar" --data-urlencode "csrfToken=$csrf" --data-urlencode "email=$admin_email" \
    --data-urlencode "password=$admin_password" "$web/api/auth/callback/credentials"
  curl -ksf -b "$jar" "$web/api/auth/session" | grep -q '"role":"GLOBAL_ADMIN"' || fail "the web app did not sign the administrator in"
}
web_sign_in
wait $caddy_installed || { cat /tmp/caddy.log; fail "the web server could not be installed"; }
echo "127.0.0.1 app.example.test api.example.test" | sudo tee -a /etc/hosts >/dev/null
# Only the certificate differs from a real server: this machine signs its own.
{ echo '{ local_certs }' | tr ' ' '\n'; sed 's/example\.com/example.test/' deploy/Caddyfile.example; } | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl restart caddy
for _ in $(seq 1 20); do curl -ksf -o /dev/null https://api.example.test/health && break; sleep 1; done
web_sign_in https://app.example.test
curl -s -o /dev/null -w '%{redirect_url}' http://app.example.test/ | grep -q '^https://app.example.test/' || fail "HTTP is not sent on to HTTPS"
upgrade="$(curl -ksi --http1.1 --max-time 3 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: c3VrYWFuLXdlYnNvY2tldA==' 'https://api.example.test/socket.io/?EIO=4&transport=websocket' 2>/dev/null | tr -d '\0' | head -1 || true)"
grep -q ' 101 ' <<<"$upgrade" || fail "a WebSocket does not pass the web server: $upgrade"
sudo systemctl stop caddy

say "codes at sign-in: said when they cannot be sent, sent and needed when they can, and the way back in"
work="$(mktemp -d)"; chmod 755 "$work"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=mail -keyout "$work/key.pem" -out "$work/crt.pem" 2>/dev/null
cat "$work/key.pem" "$work/crt.pem" > "$work/cert.pem"
sudo python3 deploy/prove-listeners.py "$work" & listeners=$!
trap 'sudo kill $listeners 2>/dev/null || true' EXIT
sign_in() { curl -s -H 'content-type: application/json' -d "{\"email\":\"$admin_email\",\"password\":\"$admin_password\"}" http://127.0.0.1:4000/api/v1/auth/login; }
verify() { curl -s -H 'content-type: application/json' -d "{\"email\":\"$admin_email\",\"otp\":\"$1\"}" http://127.0.0.1:4000/api/v1/auth/verify-otp; }
signed_in() { grep -q '"token":"' || fail "$1"; }
api_settings LOGIN_ENV=production
said="$(release origin/$branch)"
grep -q "  - LOGIN_ENV asks platform administrators .* no e-mail account" <<<"$said" || fail "the install did not say that codes cannot be sent"
grep -q "  - LOGIN_ENV asks everybody .* 1 of 1 Companies" <<<"$said" || fail "the install did not say that the Company cannot send codes"
grep -q "SIGN-IN CODES.*no e-mail account" <<<"$(sudo journalctl -u sukaan-api --no-pager)" || fail "the server did not say at its start that codes cannot be sent"
sign_in | signed_in "a server that cannot send a code locked its administrator out"
api_settings EMAIL_SEND=http://127.0.0.1:3000 "NOTIFICATION_API_KEY=$mail_key"
fill /etc/sukaan/web.env "NOTIFICATION_API_KEY=$mail_key" SMTP_HOST=127.0.0.1 SMTP_PORT=465 EMAIL_USER=office@example.test "EMAIL_PASS=$mail_password"
restart
asked="$(sign_in)"
if grep -q '"token":"' <<<"$asked" || ! grep -q '"otpSent":true' <<<"$asked"; then fail "the server signed in without asking for the code, or did not send it"; fi
code="$(grep -oE '[0-9]{6}$' "$work/subject")" || fail "no code arrived at the mail server"
wrong="$(printf %06d $(((10#$code + 1) % 1000000)))"
if verify "$wrong" | grep -q '"token":"'; then fail "a wrong code signed in"; fi
verify "$code" | signed_in "the right code did not sign in"
api_settings LOGIN_ENV=
restart
sign_in | signed_in "the way back in did not work"
sudo -u postgres psql -v ON_ERROR_STOP=1 -qd sukaan -c "UPDATE \"user\" SET two_factor_enabled = true WHERE email = '$admin_email'"
sign_in | grep -q '"otpSent":true' || fail "a person's own code was not asked for"
sudo -u postgres psql -v ON_ERROR_STOP=1 -qd sukaan -c "UPDATE \"user\" SET two_factor_enabled = false WHERE email = '$admin_email'"
sign_in | signed_in "the way back in for one person did not work"

say "the nightly backup, started by its own timer: old ones removed, copied to another machine, reported"
sudo useradd --create-home keeper
sudo systemctl start ssh
sudo -u sukaan ssh-keygen -q -t ed25519 -N "" -f /home/sukaan/.ssh/id_ed25519
sudo install -d -o keeper -g keeper -m 700 /home/keeper/.ssh
sudo cat /home/sukaan/.ssh/id_ed25519.pub | sudo -u keeper tee /home/keeper/.ssh/authorized_keys >/dev/null
ssh-keyscan 127.0.0.1 2>/dev/null | sudo -u sukaan tee /home/sukaan/.ssh/known_hosts >/dev/null
api_settings BACKUP_COPY_TO=keeper@127.0.0.1:sukaan-backups BACKUP_PING_URL=http://127.0.0.1:9100/nightly
nightly=/opt/sukaan/backups/nightly
as sh -c "mkdir -p $nightly; for d in 01 02 03 04 05 06 07 08 09 10; do touch $nightly/sukaan-202001\${d}T021500Z.dump $nightly/sukaan-202001\${d}T021500Z.json; done"
listing() { sudo ls "$nightly"; }
pings() { if [ -e "$work/pings" ]; then wc -l < "$work/pings"; else echo 0; fi; }
sudo systemctl enable --now --quiet sukaan-backup.timer
[ -n "$(systemctl show -p NextElapseUSecRealtime --value sukaan-backup.timer)" ] || fail "the timer does not say when it runs next"
sudo mkdir -p /run/systemd/system/sukaan-backup.timer.d
printf '[Timer]\nOnActiveSec=1s\nAccuracySec=1s\n' | sudo tee /run/systemd/system/sukaan-backup.timer.d/now.conf >/dev/null
sudo systemctl daemon-reload
sudo systemctl restart sukaan-backup.timer
for _ in $(seq 1 60); do [ "$(pings)" = 0 ] || break; sleep 1; done
[ "$(pings)" = 1 ] || { sudo journalctl -u sukaan-backup --no-pager; fail "the nightly backup did not report itself"; }
sudo rm -r /run/systemd/system/sukaan-backup.timer.d
sudo systemctl daemon-reload
dump="$nightly/$(listing | grep -v '^sukaan-2020' | grep '\.dump$')"
[ "$(listing | grep -c '\.dump$')" = 7 ] && [ "$(listing | grep -c '\.json$')" = 7 ] || fail "not the newest 7 are left: $(listing)"
listing | grep -q 20200110T && ! listing | grep -q 20200104T || fail "the wrong old backups were removed: $(listing)"
for file in "$dump" "${dump%.dump}.json"; do
  sudo cmp "$file" "/home/keeper/sukaan-backups/$(basename "$file")" || fail "the copy on the other machine is not the backup"
done

say "a night that fails is not reported, and removes nothing"
before="$(listing)"
api_settings "$(database_at "wrong-$db_password" sukaan)"
if sudo systemctl start sukaan-backup; then fail "a backup without its database did not fail"; fi
[ "$(listing)" = "$before" ] || fail "a failed backup changed the folder"
api_settings "$(database_at "$db_password" sukaan)" BACKUP_COPY_TO=nobody-here@127.0.0.1:sukaan-backups
if sudo systemctl start sukaan-backup; then fail "a copy that cannot be made did not fail"; fi
[ "$(pings)" = 1 ] || fail "a failed night was reported as a good one"
api_settings BACKUP_COPY_TO=keeper@127.0.0.1:sukaan-backups

say "the restore test, one that must fail, and both with the database at another address"
run scripts/install/backup.js --test "$dump"
as cp "$dump" /opt/sukaan/backups/changed.dump
as sh -c 'sed "s/\"450.5\"/\"450.51\"/" "$1" > /opt/sukaan/backups/changed.json' sh "${dump%.dump}.json"
refused "the totals differ" run scripts/install/backup.js --test /opt/sukaan/backups/changed.dump
as sh -c 'rm /opt/sukaan/backups/changed.*'
elsewhere="$(database_at "$db_password" sukaan "$own_address")"
as env "$elsewhere?sslmode=require" /opt/sukaan-source/deploy/run.sh scripts/install/backup.js --test "$dump"
refused "STOPPED" as env "$elsewhere?sslmode=disable" /opt/sukaan-source/deploy/run.sh scripts/install/migrate.js --status

say "what the service's user may not do, tried"
for command in "stop ssh" "restart ssh" "stop sukaan-api" "restart sukaan-api sukaan-web ssh" "start sukaan-api sukaan-web --root=/tmp" \
  daemon-reload "link /tmp/mine.service" "edit sukaan-api" "enable sukaan-api" "set-property sukaan-api User=root"; do
  # shellcheck disable=SC2086
  if as sudo -n /usr/bin/systemctl $command </dev/null 2>/dev/null; then fail "the service's user may: systemctl $command"; fi
done
for command in /bin/sh /usr/bin/id /usr/bin/node /opt/sukaan-source/deploy/release.sh; do
  if as sudo -n "$command" -c true </dev/null 2>/dev/null; then fail "the service's user may run $command as root"; fi
done
if as sudo -n -u postgres /usr/bin/id 2>/dev/null; then fail "the service's user may become the database's"; fi
as sudo -n /usr/bin/systemctl restart sukaan-api sukaan-web || fail "the service's user may not restart its own services"
both_answer
for file in /etc/systemd/system/sukaan-api.service /etc/systemd/system/sukaan-backup.service /etc/sudoers.d/sukaan /etc/sukaan/api.env \
  /opt/sukaan-source/deploy/release.sh /opt/sukaan-source/deploy/common.sh /opt/sukaan-source/.git/config /etc/crontab; do
  if as sh -c 'echo "# mine" >> "$1"' sh "$file" 2>/dev/null; then fail "the service's user wrote in $file"; fi
  if as mv "$file" "$file.mine" 2>/dev/null; then fail "the service's user moved $file"; fi
  if as ln -sfn /tmp "$(dirname "$file")/mine" 2>/dev/null; then fail "the service's user wrote beside $file"; fi
done
if as mv /opt/sukaan-source /opt/mine 2>/dev/null; then fail "the service's user moved the program root fetched"; fi
theirs="$(as find /etc /opt/sukaan-source /usr/lib/systemd /run/systemd/system /var/spool/cron /usr/bin /usr/sbin /usr/local/sbin \( -writable -o -user sukaan \) ! -type l -print 2>/dev/null || true)"
[ -z "$theirs" ] || fail "the service's user can change: $theirs"
for unit in /etc/systemd/system/sukaan-*.service; do
  grep -q '^User=sukaan$' "$unit" || fail "$unit does not run as the service's user"
done

say "an update with two changes to the database, the second one broken"
sudo git clone --quiet --branch $branch /opt/origin.git /opt/next
migrations=apps/api/prisma/migrations-postgres
number="$(sudo ls /opt/next/$migrations | grep -c '\.sql$')"
good="$(printf %04d $((number + 1)))_release_test.sql"; broken="$(printf %04d $((number + 2)))_release_test_two.sql"
sudo tee /opt/next/$migrations/"$good" >/dev/null <<<'CREATE TABLE "release_test" ("id" text PRIMARY KEY);'
sudo tee /opt/next/$migrations/"$broken" >/dev/null <<<'CREATE TABLE "release_test_two" ("id" text PRIMARY KEY); SELECT 1 / 0;'
sudo git -C /opt/next add -A
sudo git -C /opt/next -c user.name=ci -c user.email=ci@example.test commit --quiet -m "two later migrations"
sudo git -C /opt/next push --quiet origin $branch
next="/opt/sukaan/releases/$(sudo git -C /opt/next rev-parse HEAD)"
sudo git -C /opt/sukaan-source pull --ff-only --quiet
update_backups() { sudo find /opt/sukaan/backups/before-update -name '*.dump'; }

as touch /opt/sukaan/backups/before-update # a file where the folder should be, so the backup cannot be made
refused "the version before is started again" release origin/$branch
both_answer
as rm /opt/sukaan/backups/before-update

# The link to the running version is broken: the database still holds everything, so it is still backed up first.
as ln -sfn /opt/sukaan/releases/gone /opt/sukaan/current
refused "$broken failed and was undone" release origin/$branch
dump="$(update_backups)"
[ -n "$dump" ] || fail "with a broken link the database was changed without a backup"
as ln -sfn "$first" /opt/sukaan/current

say "half way: the version before does not start on it, not even by hand, and a second try makes no second backup"
sudo systemctl start sukaan-api sukaan-web || true
said_newer() { grep -q "newer than this release" <<<"$(sudo journalctl -u sukaan-api --no-pager -n 50)"; }
for _ in $(seq 1 30); do said_newer && break; sleep 1; done
said_newer || fail "the version before did not say why it does not start"
if curl -sf -o /dev/null http://127.0.0.1:4000/health; then fail "the version before runs on the half changed database"; fi
refused "go back with the backup $dump" release origin/$branch
[ "$(update_backups)" = "$dump" ] || fail "the half changed database was backed up too"
if [ "$(systemctl is-active sukaan-api)" = active ]; then fail "the services were not left stopped"; fi
sudo systemctl reset-failed sukaan-api # these starts failed on purpose; the count at the end is of the others

say "mended, the same command finishes it"
as sh -c 'echo "CREATE TABLE \"release_test_two\" (\"id\" text PRIMARY KEY);" > "$1"' sh "$next/$migrations/$broken"
release origin/$branch
[ "$(as readlink -f /opt/sukaan/current)" = "$next" ] || fail "the new version is not the one that runs"
[ "$(as readlink -f /opt/sukaan/previous)" = "$first" ] || fail "the version before was not kept"
web_sign_in

say "going back: refused on the changed database, then done the guide's way with the backup"
refused "just before the change is $dump" as /opt/sukaan-source/deploy/rollback.sh
run scripts/install/backup.js --restore "$dump" --into sukaan_before
api_settings "$(database_at "$db_password" sukaan_before)"
as /opt/sukaan-source/deploy/rollback.sh
[ "$(as readlink -f /opt/sukaan/current)" = "$first" ] || fail "the version before is not running"
web_sign_in
api -e 'const { connect, databaseUrl } = require("./scripts/install/postgres"); const db = connect(databaseUrl());
  Promise.all([db.company.count(), db.financialPayment.count()]).then((n) => { db.$disconnect(); if (String(n) !== "1,1") throw new Error("rows lost: " + n); })'

say "the only administrator's password is lost: the guide's way back in"
sudo -u postgres psql -v ON_ERROR_STOP=1 -qd sukaan_before -c "UPDATE \"user\" SET is_deleted = true, is_active = false WHERE email = '$admin_email'"
admin_email=second.admin@example.test
admin_from_settings "$admin_email"
web_sign_in

say "the services' logs hold no secret, and no service stopped by itself"
sudo journalctl -u sukaan-api -u sukaan-web -u sukaan-backup --no-pager | no_secret
for s in sukaan-api sukaan-web; do
  [ "$(systemctl show -p NRestarts --value $s)" = 0 ] || fail "$s stopped by itself"
done
say "PASS"
