#!/usr/bin/env bash
# CI's proof of deploy/README.md: an empty Linux machine with PostgreSQL and no MongoDB, taken through the install, a
# first day's work over HTTP and HTTPS, codes at sign-in by a mail server whose certificate is checked, the nightly
# backup with its copy and its watcher, what the copy's key and the service's user may not do (each check also shown
# to fail where the right is granted), a database reached with its certificate checked, an update that changes the
# database, one whose status fails, one that stops half way, going back, and the ways back in with their audit record.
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
  for secret in "$db_password" "$jwt" "$auth" "$admin_password" "$credentials_key" "$mail_key" "$mail_password" "${admin_secret:-}"; do
    if [ -n "$secret" ] && grep -qF "$secret" <<<"$text"; then fail "a secret was printed"; fi
  done
}
# The administrator's authenticator app: its key (base32) once it is set up, and the code it shows for a step after the
# last one the server accepted (a code works once). app_db is the database the API runs on.
admin_secret=""; app_db=sukaan
app_code() {
  local last
  last="$(sudo -u postgres psql -tAd "$app_db" -c "SELECT coalesce(app_last_step, 0) FROM \"user\" WHERE email = '$admin_email'")"
  APP_SECRET="$admin_secret" node deploy/prove-app-code.mjs code "$last"
}
# An administrator with no app: the first sign-in sets one up (deploy/prove-app-code.mjs plays the phone).
set_up_app() { admin_secret="$(APP_PASSWORD="$admin_password" node deploy/prove-app-code.mjs enrol http://127.0.0.1:4000 "$admin_email")" || fail "the authenticator app of $admin_email could not be set up"; }

say "the machine: PostgreSQL 16, no MongoDB"
sudo systemctl start postgresql
sudo -u postgres psql -tAc 'SHOW server_version' | grep -q '^16\.' || fail "not PostgreSQL 16"
if (exec 3<>/dev/tcp/127.0.0.1/27017) 2>/dev/null; then fail "something answers on MongoDB's port"; fi

say "the guide's steps: programs, user, database, settings, services, web server"
# GitHub's machine lets everybody write in these folders and in what is made in them; a new Ubuntu server does not.
sudo setfacl --remove-all --remove-default /opt /home /usr/local/bin
sudo chmod 755 /opt /home /usr/local/bin
# Its own tools under /usr/local (vcpkg and others) are writable by everybody too; a new server has none of them.
sudo setfacl -R --remove-all --remove-default /usr/local
sudo find /usr/local -perm -o+w ! -type l -exec chmod o-w {} +
(sudo apt-get update && sudo apt-get install --yes caddy) >/tmp/caddy.log 2>&1 & caddy_installed=$!
db_password="$(random)"; jwt="$(random)"; auth="$(random)"; credentials_key="$(random)"; mail_key="$(random)"; mail_password="$(random)"
admin_email="first.admin@example.test"; admin_password="Aa1!$(random)"
sudo ln -sf "$(command -v node)" /usr/local/bin/node
sudo env PATH="$PATH" npm install --global --silent --prefix /usr pnpm@9.15.4 # where the guide's npm puts it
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
[ "$(sudo -u postgres psql -tAc 'SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL')" = 0 ] || fail "the guide's pg_hba line is not valid"
# Its own certificate for its address, as the guide makes it, and the copy that the API's server checks it with.
pg_conf=/etc/postgresql/16/main
sudo openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$own_address" -addext "subjectAltName=IP:$own_address" \
  -keyout $pg_conf/sukaan-server.key -out $pg_conf/sukaan-server.crt 2>/dev/null
sudo chown postgres: $pg_conf/sukaan-server.key $pg_conf/sukaan-server.crt
sudo chmod 600 $pg_conf/sukaan-server.key
sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "ALTER SYSTEM SET ssl_cert_file = '$pg_conf/sukaan-server.crt'" -c "ALTER SYSTEM SET ssl_key_file = '$pg_conf/sukaan-server.key'"
sudo systemctl restart postgresql

fill() { # <target> NAME=value...
  local text pair target="$1"; shift
  text="$(sudo cat "$target")"
  for pair in "$@"; do
    grep -q "^${pair%%=*}=" <<<"$text" || fail "${pair%%=*} is not in the example settings"
    text="$(sed "s|^${pair%%=*}=.*|${pair//&/\\&}|" <<<"$text")" # & means "what matched" to sed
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
as rm "$first/.built"
refused "is the running version and has lost its mark" release origin/$branch
as test -e "$first/apps/api/dist" || fail "the running version's folder was touched"
curl -sf -o /dev/null http://127.0.0.1:4000/health || fail "the running version stopped"
as touch "$first/.built"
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
admin_from_settings() { as env "PLATFORM_ADMIN_EMAIL=$1" "PLATFORM_ADMIN_PASSWORD=$admin_password" /opt/sukaan-source/deploy/run.sh dist/prisma/create-platform-admin.js "${@:2}" </dev/null; }
refused "already exists" admin_from_settings b@example.test

say "the first day, over HTTP: each administrator's first sign-in sets up an authenticator app"
app_folder="$(mktemp -d)"; sudo chown sukaan "$app_folder"
as sh -c 'cd /opt/sukaan/current/apps/api && PLATFORM_ADMIN_EMAIL="$1" PLATFORM_ADMIN_PASSWORD="$2" APP_SECRET_FILE="$3" exec node --env-file=/etc/sukaan/api.env scripts/install/journey.mjs http://127.0.0.1:4000' sh "$admin_email" "$admin_password" "$app_folder/key"
[ "$(sudo stat -c %a "$app_folder/key")" = 600 ] || fail "the app's key was written where others can read it"
admin_secret="$(sudo cat "$app_folder/key")"; sudo rm -r "$app_folder"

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
    --data-urlencode "password=$admin_password" --data-urlencode "appCode=$(app_code)" "$web/api/auth/callback/credentials"
  curl -ksf -b "$jar" "$web/api/auth/session" | grep -q '"role":"GLOBAL_ADMIN"' || fail "the web app did not sign the administrator in"
}
web_sign_in
wait $caddy_installed || { cat /tmp/caddy.log; fail "the web server could not be installed"; }
echo "127.0.0.1 app.example.test api.example.test" | sudo tee -a /etc/hosts >/dev/null
# Two things differ from a real server: this machine signs its own certificate, and Caddy takes only 127.0.0.1. Some of
# GitHub's machines run a program of their own on 127.0.0.2:443, and Caddy on every address then cannot start.
{ printf '%s\n' '{' 'local_certs' 'default_bind 127.0.0.1' '}'; sed 's/example\.com/example.test/' deploy/Caddyfile.example; } | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl restart caddy || { sudo journalctl --unit caddy --no-pager --lines 40; sudo ss -ltnp '( sport = :80 or sport = :443 or sport = :2019 )'; fail "the web server did not start"; }
for _ in $(seq 1 20); do curl -ksf -o /dev/null https://api.example.test/health && break; sleep 1; done
web_sign_in https://app.example.test
curl -s -o /dev/null -w '%{redirect_url}' http://app.example.test/ | grep -q '^https://app.example.test/' || fail "HTTP is not sent on to HTTPS"
upgrade="$(curl -ksi --http1.1 --max-time 3 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: c3VrYWFuLXdlYnNvY2tldA==' 'https://api.example.test/socket.io/?EIO=4&transport=websocket' 2>/dev/null | tr -d '\0' | head -1 || true)"
grep -q ' 101 ' <<<"$upgrade" || fail "a WebSocket does not pass the web server: $upgrade"
sudo systemctl stop caddy

say "codes sent by e-mail: said when they cannot be sent, sent and needed when they can; never asked of an administrator, who uses the app; the ways back in"
work="$(mktemp -d)"; chmod 755 "$work"
# The stand-in mail server's certificate is signed by an authority of its own, as a company's own mail server may be.
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Own mail authority" -keyout "$work/ca.key" -out "$work/ca.crt" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj /CN=127.0.0.1 -keyout "$work/key.pem" -out "$work/mail.csr" 2>/dev/null
openssl x509 -req -in "$work/mail.csr" -CA "$work/ca.crt" -CAkey "$work/ca.key" -CAcreateserial -days 2 \
  -extfile <(echo subjectAltName=IP:127.0.0.1) -out "$work/crt.pem" 2>/dev/null
cat "$work/key.pem" "$work/crt.pem" > "$work/cert.pem"
sudo python3 deploy/prove-listeners.py "$work" & listeners=$!
trap 'sudo kill $listeners 2>/dev/null || true' EXIT
login() { curl -s -H 'content-type: application/json' -d "{\"email\":\"$admin_email\",\"password\":\"$admin_password\"$1}" http://127.0.0.1:4000/api/v1/auth/login; }
sign_in() { login ",\"appCode\":\"$(app_code)\""; }
signed_in() { grep -q '"token":"' || fail "$1"; }
token_of() { node -p 'JSON.parse(require("fs").readFileSync(0)).data.token'; }
ask_code() { curl -s -X POST -H "authorization: Bearer $1" http://127.0.0.1:4000/api/v1/settings/password/request-otp; }
new_password() { curl -s -H "authorization: Bearer $1" -H 'content-type: application/json' -d "{\"otp\":\"$2\",\"newPassword\":\"$3\",\"confirmPassword\":\"$3\"}" http://127.0.0.1:4000/api/v1/settings/password/confirm; }
api_settings LOGIN_ENV=production
said="$(release origin/$branch)"
grep -q "  - LOGIN_ENV asks platform logins .* no e-mail account" <<<"$said" || fail "the install did not say that codes cannot be sent"
grep -q "  - LOGIN_ENV asks everybody .* 1 of 1 Companies" <<<"$said" || fail "the install did not say that the Company cannot send codes"
grep -q "SIGN-IN CODES.*no e-mail account" <<<"$(sudo journalctl -u sukaan-api --no-pager)" || fail "the server did not say at its start that codes cannot be sent"
# The administrator signs in with the app's code, so a server that cannot send e-mail does not keep it out.
sign_in | signed_in "a server that cannot send a code locked its administrator out"
api_settings EMAIL_SEND=http://127.0.0.1:3000 "NOTIFICATION_API_KEY=$mail_key"
fill /etc/sukaan/web.env "NOTIFICATION_API_KEY=$mail_key" SMTP_HOST=127.0.0.1 SMTP_PORT=465 EMAIL_USER=office@example.test "EMAIL_PASS=$mail_password"
restart
# Mail checks the mail server's certificate: one that no authority it knows has signed gets nothing.
ask_code "$(sign_in | token_of)" >/dev/null
refused_mail() { sudo journalctl -u sukaan-web --no-pager -o cat | grep -A4 "OTP email send failed" | grep -qi "certificate"; }
for _ in $(seq 1 15); do refused_mail && break; sleep 1; done
refused_mail || fail "the web app did not refuse the mail server's certificate"
[ ! -e "$work/subject" ] || fail "a code went to a mail server whose certificate was not checked"
sudo install -m 640 -o root -g sukaan "$work/ca.crt" /etc/sukaan/mail-ca.crt
fill /etc/sukaan/web.env SMTP_CA_FILE=/etc/sukaan/mail-ca.crt
restart
# LOGIN_ENV asks for e-mailed codes, mail works, and still the administrator is asked for the app's code, sent nothing.
asked="$(login "")"
if grep -q '"token":"' <<<"$asked" || ! grep -q '"appCodeRequired":true' <<<"$asked"; then fail "the server signed an administrator in without the app's code"; fi
[ ! -e "$work/subject" ] || fail "an administrator was sent a code at sign-in"
# A code by e-mail is sent, and needed, to change the password.
token="$(sign_in | token_of)"
ask_code "$token" | grep -q '"otpSent":true' || fail "the code to change the password was not sent"
code="$(grep -oE '[0-9]{6}$' "$work/subject")" || fail "no code arrived at the mail server"
wrong="$(printf %06d $(((10#$code + 1) % 1000000)))"
changed="${admin_password}-2"
if new_password "$token" "$wrong" "$changed" | grep -q '"success":true'; then fail "a wrong code changed the password"; fi
new_password "$token" "$code" "$changed" | grep -q '"success":true' || fail "the right code did not change the password"
admin_password="$changed"
api_settings LOGIN_ENV=
restart
sign_in | signed_in "the way back in did not work"
# The person's own setting of e-mailed codes does not apply to an administrator either.
sudo -u postgres psql -v ON_ERROR_STOP=1 -qd sukaan -c "UPDATE \"user\" SET two_factor_enabled = true WHERE email = '$admin_email'"
sign_in | signed_in "an administrator was asked for an e-mailed code instead of the app's"
audit_rows() { sudo -u postgres psql -tAd "$1" -c "SELECT count(*) FROM audit_log WHERE description = '$2' AND user_role = 'SERVER'"; }
run scripts/install/way-back-in.js --code-off "$admin_email" | grep -q "Written to the audit log" || fail "the way back in did not say it was recorded"
[ "$(audit_rows sukaan "Disabled 2FA for $admin_email, from the server")" = 1 ] || fail "the way back in left no audit record"
run scripts/install/way-back-in.js --code-off "$admin_email" | grep -q "already" || fail "the way back in is not safe to run twice"
[ "$(audit_rows sukaan "Disabled 2FA for $admin_email, from the server")" = 1 ] || fail "a way back in that changed nothing was recorded"
sign_in | signed_in "the way back in for one person did not work"
# The last platform administrator's phone is lost: the app is taken off from the server, and set up again at sign-in.
run scripts/install/way-back-in.js --reset-app "$admin_email" | grep -q "Written to the audit log" || fail "the app's reset did not say it was recorded"
[ "$(audit_rows sukaan "Reset the authenticator app of $admin_email, from the server")" = 1 ] || fail "the app's reset left no audit record"
if sign_in | grep -q '"token":"'; then fail "the code of an app that was reset still signs in"; fi
login "" | grep -q '"appEnrolmentRequired":true' || fail "after the reset the administrator was not asked to set up a new app"
run scripts/install/way-back-in.js --reset-app "$admin_email" | grep -q "already" || fail "the app's reset is not safe to run twice"
[ "$(audit_rows sukaan "Reset the authenticator app of $admin_email, from the server")" = 1 ] || fail "an app's reset that changed nothing was recorded"
set_up_app
sign_in | signed_in "the new app did not sign in"

say "the nightly backup, started by its own timer: old ones removed, copied to another machine, reported"
sudo adduser --quiet --disabled-password --gecos "" keeper
sudo systemctl start ssh
key_line="$(run scripts/install/backup.js --key-line)"
grep -q '^restrict,command="' <<<"$key_line" || fail "the key line does not restrict the key"
sudo -u keeper sh -c 'mkdir -p -m 700 ~/.ssh && cat >> ~/.ssh/authorized_keys' <<<"$key_line"
sudo -u sukaan install -d -m 700 /home/sukaan/.ssh
ssh-keyscan 127.0.0.1 2>/dev/null | sudo -u sukaan tee /home/sukaan/.ssh/known_hosts >/dev/null
[ -z "$(as ssh -o BatchMode=yes keeper@127.0.0.1 list)" ] || fail "the other machine's folder is not empty to start with"
api_settings BACKUP_COPY_TO=keeper@127.0.0.1 BACKUP_PING_URL=http://127.0.0.1:9100/nightly
nightly=/opt/sukaan/backups/nightly
as sh -c "mkdir -p $nightly; for d in 01 02 03 04 05 06 07 08 09 10; do touch $nightly/sukaan-202001\${d}T021500Z.dump $nightly/sukaan-202001\${d}T021500Z.json; done"
listing() { sudo ls "$nightly"; }
# A backup is named by its second, and backup.js refuses a name that is taken. A step that makes a backup right after
# another one waits here first, until the clock shows a later second than when the earlier one was named.
next_second() { local now; now="$(date -u +%s)"; while [ "$(date -u +%s)" = "$now" ]; do sleep 0.05; done; }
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

say "the copy's key may only add backups: tried with it, and with a key that may do everything"
# Each way of running a command, deleting or writing over a backup on the other machine. key_tries prints one line for
# each that worked. Against a throwaway user whose key is not restricted every one must work, so each check is shown
# able to fail; with the service's own key, none.
kept="$(basename "$dump")"
other_file="$work/other.dump"; echo "not the backup" > "$other_file"; chmod 644 "$other_file"
key_tries() { # <who: sukaan or open> <user on the other machine>
  local to="$2@127.0.0.1" home="/home/$2" there="sukaan-backups/$kept" opts="-o BatchMode=yes -o ConnectTimeout=10"
  local go=(as) empty="$work/empty"
  [ "$1" = sukaan ] || { go=(); opts="$opts -i $work/open_key -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR"; }
  mkdir -p "$empty"; chmod 755 "$empty"
  intact() { sudo cmp -s "$dump" "$home/$there"; }
  reset() { sudo install -o "$2" -m 600 "$dump" "$home/$there"; }
  try_it() { "${go[@]}" "$@" </dev/null >/dev/null 2>&1 || true; }
  # shellcheck disable=SC2086
  {
    [ "$1" = sukaan ] || reset x "$2"
    grep -q "uid=" <<<"$("${go[@]}" ssh $opts "$to" id 2>/dev/null </dev/null)" && echo "may: run a command"
    grep -q "uid=" <<<"$(echo id | "${go[@]}" ssh $opts -T "$to" 2>/dev/null)" && echo "may: open a shell"
    try_it ssh $opts "$to" rm -f "$there"; intact || { echo "may: delete by a command"; [ "$1" = sukaan ] || reset x "$2"; }
    "${go[@]}" ssh $opts "$to" "cat > $there" <"$other_file" >/dev/null 2>&1 || true
    intact || { echo "may: write over by a command"; [ "$1" = sukaan ] || reset x "$2"; }
    try_it rsync -r --delete -e "ssh $opts" "$empty/" "$to:sukaan-backups/"; intact || { echo "may: delete with rsync"; [ "$1" = sukaan ] || reset x "$2"; }
    try_it rsync -e "ssh $opts" "$other_file" "$to:$there"; intact || { echo "may: write over with rsync"; [ "$1" = sukaan ] || reset x "$2"; }
    try_it sh -c "echo 'rm $there' | sftp $opts -b - $to"; intact || { echo "may: delete with sftp"; [ "$1" = sukaan ] || reset x "$2"; }
    try_it scp $opts "$other_file" "$to:$there"; intact || { echo "may: write over with scp"; [ "$1" = sukaan ] || reset x "$2"; }
  }
}
key_tries_count=8
sudo adduser --quiet --disabled-password --gecos "" open-keeper
ssh-keygen -q -t ed25519 -N "" -f "$work/open_key"
sudo -u open-keeper sh -c 'mkdir -p -m 700 ~/.ssh ~/sukaan-backups && cat >> ~/.ssh/authorized_keys' <"$work/open_key.pub"
open_said="$(key_tries open open-keeper)"
echo "$open_said"
[ "$(grep -c '^may: ' <<<"$open_said")" = $key_tries_count ] || fail "a check of the copy's key cannot fail: $open_said"
sukaan_said="$(key_tries sukaan keeper)"
[ -z "$sukaan_said" ] || fail "the copy's key $sukaan_said"
for file in "$dump" "${dump%.dump}.json"; do
  sudo cmp "$file" "/home/keeper/sukaan-backups/$(basename "$file")" || fail "a backup on the other machine was changed"
done
# Its own way in adds, and refuses a name that is taken, one that leads elsewhere, and a file that did not arrive whole.
put() { as ssh -o BatchMode=yes keeper@127.0.0.1 put "$1" "$2" <"$3" >/dev/null 2>&1; }
other_sha="$(sha256sum <"$other_file" | cut -c1-64)"
if put "$kept" "$other_sha" "$other_file"; then fail "the copy's key wrote over a backup"; fi
for name in ../sukaan-20200101T000000Z.dump .ssh/authorized_keys authorized_keys; do
  if put "$name" "$other_sha" "$other_file"; then fail "the copy's key wrote $name"; fi
done
if put sukaan-20990101T000000Z.dump "$(printf %064d 0)" "$other_file"; then fail "a file that did not arrive whole was kept"; fi
put sukaan-20990101T000000Z.dump "$other_sha" "$other_file" || fail "the copy's key cannot add a backup"
sudo cmp "$other_file" /home/keeper/sukaan-backups/sukaan-20990101T000000Z.dump || fail "what was added is not what was sent"
[ "$(sudo ls -A /home/keeper/sukaan-backups | grep -c '^\.')" = 0 ] || fail "a file that did not arrive is left behind"
sudo rm /home/keeper/sukaan-backups/sukaan-20990101T000000Z.dump
sudo find /home/keeper -newer "$other_file" ! -path '/home/keeper/sukaan-backups*' | grep -v '^/home/keeper$' | grep . && fail "the copy's key changed something outside its folder"

say "a night that fails is not reported, and removes nothing"
before="$(listing)"
api_settings "$(database_at "wrong-$db_password" sukaan)"
next_second
if sudo systemctl start sukaan-backup; then fail "a backup without its database did not fail"; fi
[ "$(listing)" = "$before" ] || fail "a failed backup changed the folder"
api_settings "$(database_at "$db_password" sukaan)" BACKUP_COPY_TO=nobody-here@127.0.0.1
next_second
if sudo systemctl start sukaan-backup; then fail "a copy that cannot be made did not fail"; fi
[ "$(pings)" = 1 ] || fail "a failed night was reported as a good one"
api_settings BACKUP_COPY_TO=keeper@127.0.0.1

say "the other machine: a taken name is compared, what a cut-off copy left goes, and the folder has a limit"
there=/home/keeper/sukaan-backups
night() { next_second; run scripts/install/backup.js --nightly "$nightly" </dev/null; } # its exit code is the verdict
exit_of() { local code=0; "$@" || code=$?; echo "$code"; }
copies() { sudo find "$there" -maxdepth 1 -type f ! -name '.*' -exec sha256sum {} + | sort -k 2; }
is_copied() { sudo cmp "$nightly/$1" "$there/$1"; }
# A night's names, taken over there before that night by something else. The night says so, still copies the rest,
# and is not reported; the names as they are here are what the next night sends once the others are moved away.
planted=sukaan-20980101T000000Z
put $planted.dump "$other_sha" "$other_file" || fail "the name could not be taken"
as cp "$dump" "$nightly/$planted.dump"
as cp "${dump%.dump}.json" "$nightly/$planted.json"
refused "$planted.dump" night
[ "$(pings)" = 1 ] || fail "a night whose copy is something else was reported as a good one"
sudo cmp "$other_file" "$there/$planted.dump" || fail "a file on the other machine was written over"
for name in $(listing); do
  [ "$name" = $planted.dump ] || is_copied "$name" || fail "$name was not copied because another name was taken"
done
sudo rm "$there/$planted.dump"
night
[ "$(pings)" = 2 ] || fail "the next night was not reported"
is_copied $planted.dump || fail "the next night did not copy the backup"
as rm "$nightly/$planted.dump" "$nightly/$planted.json"
# What a copy that was cut off left there goes with the next one; every finished backup stays as it is.
copied="$(copies)"
sudo -u keeper sh -c "echo half > $there/.arriving.cutoff"
put sukaan-20980102T000000Z.dump "$other_sha" "$other_file" || fail "the copy's key cannot add a backup"
sudo test ! -e "$there/.arriving.cutoff" || fail "what a cut-off copy left is still there"
sudo rm "$there/sukaan-20980102T000000Z.dump"
[ "$(copies)" = "$copied" ] || fail "a finished backup was changed with what a cut-off copy left"
# Two at once: the second waits for the first, and does not take its unfinished file for a left one.
put_slowly() { (sleep 4; cat "$other_file") | as ssh -o BatchMode=yes keeper@127.0.0.1 put "$1" "$other_sha" >/dev/null 2>&1; }
put_slowly sukaan-20980103T000000Z.dump & slow=$!
sleep 2
put sukaan-20980104T000000Z.dump "$other_sha" "$other_file" || fail "a copy that had to wait was not kept"
wait $slow || fail "a copy was disturbed by the next one"
sudo rm "$there/sukaan-20980103T000000Z.dump" "$there/sukaan-20980104T000000Z.dump"
# The limits in the key's line: past either a copy is refused (exit 4), nothing there changes, and the night is not
# reported although the backup is made. Raised again, the same copy goes.
limits() { sudo sed -i -E "s/gb=[0-9]+ files=[0-9]+;/gb=$1 files=$2;/" /home/keeper/.ssh/authorized_keys; }
[ "$(sudo grep -c 'command="gb=50 files=10000;' /home/keeper/.ssh/authorized_keys)" = 1 ] || fail "the key's line does not start with its limits"
[ "$(copies)" = "$copied" ] || fail "the folder is not as it was before the limits"
limits 50 "$(wc -l <<<"$copied")"
[ "$(exit_of put sukaan-20980105T000000Z.dump "$other_sha" "$other_file")" = 4 ] || fail "the limit on the number of files does not hold"
made="$(listing | grep -c .)"
if night; then fail "a night whose copy was refused did not fail"; fi
[ "$(pings)" = 2 ] || fail "a night whose copy was refused was reported as a good one"
[ "$(listing | grep -c .)" -ge "$made" ] || fail "a night whose copy was refused left fewer backups here"
limits 1 10000
sudo -u keeper fallocate -l 1000M "$there/filler"
head -c 40000000 /dev/urandom > "$work/large"; chmod 644 "$work/large"
large_sha="$(sha256sum <"$work/large" | cut -c1-64)"
[ "$(exit_of put sukaan-20980105T000000Z.dump "$large_sha" "$work/large")" = 4 ] || fail "the limit on the size does not hold"
sudo rm "$there/filler"
[ "$(copies)" = "$copied" ] || fail "a refused copy changed the folder"
[ "$(sudo ls -A "$there" | grep -c '^\.')" = 0 ] || fail "a refused copy is left behind"
put sukaan-20980105T000000Z.dump "$large_sha" "$work/large" || fail "a copy within the limit was refused"
sudo rm "$there/sukaan-20980105T000000Z.dump"
limits 50 10000
night
[ "$(pings)" = 3 ] || fail "the night after the limit was raised was not reported"
for name in $(listing); do is_copied "$name" || fail "$name is not on the other machine"; done

say "the restore test, one that must fail, and both with the database at another address"
# Autovacuum visits every database each second and takes up any table with a changed row, so a freshly restored
# database often has a worker in it when the test drops it. A real server does the same, only less often.
sudo -u postgres psql -v ON_ERROR_STOP=1 -q -c "ALTER SYSTEM SET autovacuum_naptime = '1s'" \
  -c "ALTER SYSTEM SET autovacuum_vacuum_threshold = 1" -c "ALTER SYSTEM SET autovacuum_analyze_threshold = 1" \
  -c "ALTER SYSTEM SET autovacuum_vacuum_insert_threshold = 1" -c "ALTER SYSTEM SET autovacuum_vacuum_scale_factor = 0" \
  -c "ALTER SYSTEM SET autovacuum_analyze_scale_factor = 0" -c "ALTER SYSTEM SET autovacuum_vacuum_insert_scale_factor = 0" \
  -c "ALTER SYSTEM SET autovacuum_vacuum_cost_delay = 0" -c "SELECT pg_reload_conf()" >/dev/null
scratch="'sukaan\_restore\_test\_%'"
scratch_left() { sudo -u postgres psql -tAc "SELECT count(*) FROM pg_database WHERE datname LIKE $scratch"; }
for _ in $(seq 1 30); do run scripts/install/backup.js --test "$dump"; done
[ "$(scratch_left)" = 0 ] || fail "a restore test left its scratch database"
# A backup with a table of a million rows: autovacuum is still at work in the restored database when the test drops it.
sudo -u postgres createdb --owner=sukaan --encoding=UTF8 --template=template0 sukaan_bulk
sudo -u postgres psql -v ON_ERROR_STOP=1 -qd sukaan_bulk -c "CREATE TABLE bulk AS SELECT g AS id, g::numeric AS amount FROM generate_series(1, 1000000) g" \
  -c "ALTER TABLE bulk OWNER TO sukaan"
bulk() { as env "$(database_at "$db_password" sukaan_bulk)" /opt/sukaan-source/deploy/run.sh scripts/install/backup.js "$@"; }
bulk --to /opt/sukaan/backups/bulk
for _ in $(seq 1 10); do bulk --test "$(sudo sh -c 'ls /opt/sukaan/backups/bulk/*.dump')"; done
[ "$(sudo -u postgres psql -tAc "SELECT count(*) FROM pg_database WHERE datname LIKE 'sukaan\_bulk\_restore\_test\_%'")" = 0 ] || fail "a restore test of the large backup left its scratch database"
sudo -u postgres dropdb sukaan_bulk
as rm -r /opt/sukaan/backups/bulk
as cp "$dump" /opt/sukaan/backups/changed.dump
as sh -c 'sed "s/\"450.5\"/\"450.51\"/" "$1" > /opt/sukaan/backups/changed.json' sh "${dump%.dump}.json"
refused "the totals differ" run scripts/install/backup.js --test /opt/sukaan/backups/changed.dump
[ "$(scratch_left)" = 0 ] || fail "a failed restore test left its scratch database"
# Another user connected to the scratch database, from the moment it appears, keeps it from being dropped. The test
# still gives its own verdict as its exit code, a failed comparison its own message, and the line that drops what is
# left, which is then run.
held_test() { # <file.dump>: what it printed, and its exit code last
  local out code=0 holder
  (while :; do
    name="$(sudo -u postgres psql -tAc "SELECT datname FROM pg_database WHERE datname LIKE $scratch")"
    if [ -n "$name" ]; then exec sudo -u postgres psql -qd "$name" -c "SELECT pg_sleep(120)"; fi
    sleep 0.05
  done) >/dev/null 2>&1 & holder=$!
  out="$(run scripts/install/backup.js --test "$1" 2>&1)" || code=$?
  sudo -u postgres psql -qtAc "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname LIKE $scratch AND usename = 'postgres'" >/dev/null
  kill $holder 2>/dev/null || true
  wait $holder || true
  echo "$out"; echo "$code"
}
drop_left() { # <what held_test printed>
  local line
  line="$(grep -oE '^  sudo -u postgres dropdb [a-z0-9_]+$' <<<"$1")" || fail "no line to drop the database that is left: $1"
  [ "$(scratch_left)" = 1 ] || fail "a held scratch database was dropped, or more than one is left"
  $line
  [ "$(scratch_left)" = 0 ] || fail "the line given did not drop the database that is left"
}
said="$(held_test /opt/sukaan/backups/changed.dump)"; echo "$said"
[ "$(tail -1 <<<"$said")" = 1 ] || fail "a failed restore test whose database is left did not fail"
grep -q "the totals differ" <<<"$said" || fail "a failed restore test whose database is left lost its own message"
drop_left "$said"
said="$(held_test "$dump")"; echo "$said"
[ "$(tail -1 <<<"$said")" = 0 ] || fail "a good restore test whose database is left did not pass"
drop_left "$said"
as sh -c 'rm /opt/sukaan/backups/changed.*'
elsewhere="$(database_at "$db_password" sukaan "$own_address")"
sudo install -m 640 -o root -g sukaan /etc/postgresql/16/main/sukaan-server.crt /etc/sukaan/database.crt
checked="sslmode=require&sslcert=/etc/sukaan/database.crt&sslaccept=strict"
as env "$elsewhere?$checked" /opt/sukaan-source/deploy/run.sh scripts/install/backup.js --test "$dump"
[ "$(scratch_left)" = 0 ] || fail "a restore test at another address left its scratch database"
for setting in naptime vacuum_threshold analyze_threshold vacuum_insert_threshold vacuum_scale_factor analyze_scale_factor \
  vacuum_insert_scale_factor vacuum_cost_delay; do
  sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "ALTER SYSTEM RESET autovacuum_$setting"
done
sudo -u postgres psql -v ON_ERROR_STOP=1 -qc "SELECT pg_reload_conf()" >/dev/null
# The API itself, on the same address: it answers only once it has opened its database.
api_settings "$elsewhere?$checked"
restart
api_settings "$(database_at "$db_password" sukaan)"
restart
for unchecked in sslmode=require sslmode=disable "sslmode=require&sslcert=/etc/sukaan/database.crt"; do
  refused "points at another machine" as env "$elsewhere?$unchecked" /opt/sukaan-source/deploy/run.sh scripts/install/migrate.js --status
done
# A certificate the named file did not sign is refused, by the API's client and by pg_dump's.
sudo install -m 640 -o root -g sukaan "$work/ca.crt" /etc/sukaan/not-the-database.crt
wrong="sslmode=require&sslcert=/etc/sukaan/not-the-database.crt&sslaccept=strict"
refused "STOPPED" as env "$elsewhere?$wrong" /opt/sukaan-source/deploy/run.sh scripts/install/migrate.js --status
# One question to each client, answered by its exit code: pg_dump's (libpq, with the settings the backup gives it) and
# the API's own (Prisma). 0 is in; 2 and 7 are refused.
by_libpq='const { libpqEnv, databaseUrl } = require("./scripts/install/postgres");
  process.exit(require("child_process").spawnSync("psql", ["-XtAc", "SELECT 1"], { env: libpqEnv(databaseUrl()), stdio: "inherit" }).status);'
by_prisma='const db = require("./scripts/install/postgres").connect(new URL(process.env.DATABASE_URL_POSTGRES));
  db.$connect().then(() => process.exit(0), () => process.exit(7));'
asks() { exit_of as env "$2" /opt/sukaan-source/deploy/run.sh -e "$1" | tail -1; } # its last line is the exit code
[ "$(asks "$by_libpq" "$elsewhere?$checked")" = 0 ] || fail "libpq refused the database's own certificate"
[ "$(asks "$by_libpq" "$elsewhere?$wrong")" = 2 ] || fail "libpq took a certificate the file did not sign"
[ "$(asks "$by_prisma" "$elsewhere?$checked")" = 0 ] || fail "the API's client refused the database's own certificate"
[ "$(asks "$by_prisma" "$elsewhere?$wrong")" = 7 ] || fail "the API's client took a certificate the file did not sign"
# The right certificate, reached by a name it does not carry. Unchecked, the same name does lead to the database, so
# only the name in the certificate is refused.
echo "$own_address other-name.example.test" | sudo tee -a /etc/hosts >/dev/null
other_name="$(database_at "$db_password" sukaan other-name.example.test)"
[ "$(asks "$by_prisma" "$other_name?${checked/strict/accept_invalid_certs}")" = 0 ] || fail "the other name does not lead to the database"
[ "$(asks "$by_prisma" "$other_name?$checked")" = 7 ] || fail "the API's client took a certificate for another name"
[ "$(asks "$by_libpq" "$other_name?$checked")" = 2 ] || fail "libpq took a certificate for another name"
# ?host= names the machine that is really reached, whatever stands before it.
refused "points at another machine" as env "$(database_at "$db_password" sukaan)?host=$own_address" /opt/sukaan-source/deploy/run.sh scripts/install/migrate.js --status

say "what the service's user may not do, tried: first by a throwaway user who may, then by the service's user"
# deploy/prove-rights.sh prints a line "may: ..." for each right it finds and "checked: N" last. Every check must find
# its right where it is granted, or it is a check that cannot fail.
rights=/opt/sukaan-source/deploy/prove-rights.sh
must_find_all() { # <part> <what it printed>
  local n
  n="$(sed -n 's/^checked: //p' <<<"$2")"
  [ -n "$n" ] && [ "$n" -gt 0 ] || fail "the $1 checks did not finish: $2"
  [ "$(grep -c '^may: ' <<<"$2")" = "$n" ] || { echo "$2"; fail "a $1 check found nothing where the right is granted"; }
  echo "where granted, all $n $1 checks found their right"
}
sudo useradd --create-home granted
echo "granted ALL=(ALL:ALL) NOPASSWD: ALL" | sudo tee /etc/sudoers.d/granted >/dev/null
sudo chmod 440 /etc/sudoers.d/granted
must_find_all sudo "$(sudo -u granted env -i HOME=/home/granted PATH=/usr/local/bin:/usr/bin:/bin bash $rights sudo)"
sudo rm /etc/sudoers.d/granted
# The files part: the throwaway user is given each right by an ACL, which is taken away again in the same root shell,
# with nothing in between that reads the sudo rules.
granted_files="$(sudo bash -s "$rights" <<'ROOT'
set -euo pipefail
places=(/etc/systemd/system /etc/systemd/system/sukaan-api.service /etc/systemd/system/sukaan-backup.service
  /etc/sudoers.d /etc/sudoers.d/sukaan /etc/sukaan /etc/sukaan/api.env /opt /opt/sukaan-source /opt/sukaan-source/deploy
  /opt/sukaan-source/deploy/release.sh /opt/sukaan-source/deploy/common.sh /opt/sukaan-source/.git /opt/sukaan-source/.git/config
  /etc /etc/crontab /usr/lib/systemd /run/systemd/system /var/spool/cron /usr/bin /usr/sbin /usr/local /usr/lib/node_modules)
for place in "${places[@]}"; do [ -e "$place" ] || { echo "missing: $place"; exit 0; }; done
for place in "${places[@]}"; do setfacl -m u:granted:rwx "$place"; done
runuser -u granted -- env -i HOME=/home/granted PATH=/usr/local/bin:/usr/bin:/bin bash "$1" files || true
for place in "${places[@]}"; do setfacl -x u:granted "$place"; done
ROOT
)"
must_find_all files "$granted_files"
for part in sudo files; do
  said="$(as bash $rights $part)"
  grep -q '^checked: ' <<<"$said" || fail "the $part checks did not finish: $said"
  ! grep '^may: ' <<<"$said" || fail "the service's user has a right it must not have"
done
# The same question that found nothing above answers yes for what the rule allows, so its "no" was an answer.
as sudo -n -l /usr/bin/systemctl restart sukaan-api sukaan-web >/dev/null || fail "sudo -l does not answer for the service's user"
as sudo -n /usr/bin/systemctl restart sukaan-api sukaan-web || fail "the service's user may not restart its own services"
both_answer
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
next="/opt/sukaan/releases/$(sudo git -C /opt/next rev-parse HEAD)-${first##*-}" # the same NEXT_PUBLIC_ settings
sudo git -C /opt/sukaan-source pull --ff-only --quiet
update_backups() { sudo find /opt/sukaan/backups/before-update -name '*.dump'; }

as touch /opt/sukaan/backups/before-update # a file where the folder should be, so the backup cannot be made
refused "the version before is started again" release origin/$branch
both_answer
as rm /opt/sukaan/backups/before-update

say "the version before fails once to read the database: the update stops before anything changes"
# An older update's backup is there, so only the answer "half way" (exit 3) could skip a new one. Any other failure stops.
as mkdir /opt/sukaan/backups/before-update
as touch /opt/sukaan/backups/before-update/sukaan-20200101T000000Z.dump
status="$first/apps/api/scripts/install/migrate.js"
as cp "$status" /opt/sukaan/migrate.js.real
as sh -c 'printf "%s\n" "require(\"fs\").copyFileSync(\"/opt/sukaan/migrate.js.real\", __filename); process.exit(1);" > "$1"' sh "$status"
refused "could not read the database (exit 1), so this command changed nothing" release origin/$branch
as cmp -s /opt/sukaan/migrate.js.real "$status" || fail "the status did not fail only once"
as rm /opt/sukaan/migrate.js.real
[ "$(update_backups)" = /opt/sukaan/backups/before-update/sukaan-20200101T000000Z.dump ] || fail "a backup was made although the update stopped"
[ "$(sudo -u postgres psql -tAd sukaan -c "SELECT to_regclass('public.release_test') IS NULL")" = t ] || fail "the database was changed"
systemctl is-active --quiet sukaan-api sukaan-web || fail "the services were stopped"
both_answer
as rm -r /opt/sukaan/backups/before-update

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
app_db=sukaan_before
as /opt/sukaan-source/deploy/rollback.sh
[ "$(as readlink -f /opt/sukaan/current)" = "$first" ] || fail "the version before is not running"
web_sign_in
api -e 'const { connect, databaseUrl } = require("./scripts/install/postgres"); const db = connect(databaseUrl());
  Promise.all([db.company.count(), db.financialPayment.count()]).then((n) => { db.$disconnect(); if (String(n) !== "1,1") throw new Error("rows lost: " + n); })'

say "the only administrator's password is lost: the guide's way back in"
refused "is the last platform administrator" run scripts/install/way-back-in.js --close "$admin_email"
[ "$(audit_rows sukaan_before "Closed the login $admin_email, from the server")" = 0 ] || fail "a login that stayed open was recorded as closed"
web_sign_in
lost_email="$admin_email"
admin_email=second.admin@example.test
refused "already exists" admin_from_settings "$admin_email"
admin_from_settings "$admin_email" --another
set_up_app
run scripts/install/way-back-in.js --close "$lost_email"
[ "$(audit_rows sukaan_before "Closed the login $lost_email, from the server")" = 1 ] || fail "closing the login left no audit record"
refused "No login has the e-mail" run scripts/install/way-back-in.js --close nobody@example.test
refused "is the last platform administrator" run scripts/install/way-back-in.js --close "$admin_email"
web_sign_in

say "the services' logs hold no secret, and no service stopped by itself"
sudo journalctl -u sukaan-api -u sukaan-web -u sukaan-backup --no-pager | no_secret
for s in sukaan-api sukaan-web; do
  [ "$(systemctl show -p NRestarts --value $s)" = 0 ] || fail "$s stopped by itself"
done
say "PASS"
