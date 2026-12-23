# Installing on a new server

From an empty Ubuntu server to the first Company, one command at a time. The system starts empty and uses PostgreSQL
only: no MongoDB, and nothing is imported. CI does these steps on an empty machine at every change
(`deploy/prove-fresh-install.sh`).

How to read it: a block like this is typed in the server's window, one line at a time, with Enter after each.

    echo hello

**See** says what should appear. **If not** says what to do. A command that prints nothing has worked. Words in
CAPITALS are yours to replace. Never type a password into a command itself: every command here asks for it or reads it
from a file, because the window remembers what was typed.

## Decide and buy first

| What | Why | If you leave it out |
| --- | --- | --- |
| A server: Ubuntu 24.04, 4 GB of memory or more, 40 GB of disk | Runs everything | |
| A domain with two addresses, such as `app.YOURDOMAIN` and `api.YOURDOMAIN` | The web app and the API | |
| A file storage account of the S3 type | Uploaded files and logos | Uploads fail |
| A second machine you reach by SSH, not at the same provider | The copy of the backups | They are lost with the server |
| An account at a service that watches for a call that does not come (healthchecks.io is one) | It e-mails you when a night has no backup | Nobody is told |
| An e-mail account at Resend | Invitations, invoices, codes at sign-in | No e-mail goes out |
| Codes by e-mail at sign-in: yes or no | [Codes at sign-in](#codes-at-sign-in) | Password only |
| The prices of the three plans | The starting data brings its own: check them in step 10 | |

At the domain's provider make two records of type `A`, `app` and `api`, both with the server's number (its IP address).
Do it first: it can take an hour before the world knows them.

## The install

### 1. Sign in and update

On your own computer open a terminal (Windows: PowerShell). Use the user name and address your provider gave you.

    ssh USER@SERVER-ADDRESS

**See** a line that ends in `$` or `#`. **If not:** the provider's page has a "console" that opens the same window.

    sudo apt update
    sudo apt upgrade --yes
    lsb_release -d

**See** `Ubuntu 24.04`. If it says a restart is needed: `sudo reboot`, wait a minute, sign in again.

### 2. The firewall

Only sign-in and the web are open. The database and the two programs are not reachable from outside.

    sudo ufw allow OpenSSH
    sudo ufw allow 80/tcp
    sudo ufw allow 443/tcp
    sudo ufw enable
    sudo ufw status

It warns about SSH: answer `y`. **See** `Status: active` and only `OpenSSH`, `80/tcp` and `443/tcp`. If your provider has
a firewall page of its own, open the same three there (22, 80, 443) and nothing else.

### 3. The programs

    sudo apt install --yes git curl tar postgresql-16 caddy
    curl -fsSL https://deb.nodesource.com/setup_22.x -o node-setup.sh
    sudo bash node-setup.sh
    sudo apt install --yes nodejs
    sudo npm install --global pnpm@9.15.4
    node --version
    pnpm --version
    psql --version

**See** `v22.`, `9.15.4` and `16.` in the last three answers. **If not:** run the line of that program again and read its
last lines; "Unable to locate package" means the first line of step 1 was not run.

### 4. The program itself, and the user it runs as

`REPOSITORY-ADDRESS` is under the green "Code" button of the repository's page. Root fetches the program; its commands
run as the user `sukaan`, who can read them and not change them.

    sudo git clone REPOSITORY-ADDRESS /opt/sukaan-source
    sudo useradd --system --create-home --shell /usr/sbin/nologin sukaan
    sudo install -d -o sukaan -g sukaan -m 750 /opt/sukaan
    sudo install -d -o root -g sukaan -m 750 /etc/sukaan
    sudo visudo --check --file=/opt/sukaan-source/deploy/sudoers
    sudo install -m 440 /opt/sukaan-source/deploy/sudoers /etc/sudoers.d/sukaan

**See** `parsed OK` after the line before the last. **If not:** do not type the last line; ask whoever keeps the program.
That file lets the user `sukaan` stop, start and restart its own two services, and nothing more.

### 5. The database

On another machine? Do [that part](#the-database-on-another-machine) instead.

    openssl rand -hex 24

**See** a long line: the database's password. Keep it in your password manager. The next command asks for it twice and
shows nothing while you paste.

    sudo -u postgres createuser --createdb --pwprompt sukaan
    sudo -u postgres createdb --owner=sukaan --encoding=UTF8 --template=template0 sukaan
    sudo ss -ltn

**See** `127.0.0.1:5432` in the last answer, and nowhere `0.0.0.0:5432`: the database answers this machine only.

### 6. The settings

    sudo install -m 640 -o root -g sukaan /opt/sukaan-source/deploy/api.env.example /etc/sukaan/api.env
    sudo install -m 640 -o root -g sukaan /opt/sukaan-source/deploy/web.env.example /etc/sukaan/web.env

Three secrets are needed. Make each with `openssl rand -hex 32`, a different one each time, and keep all three in your
password manager. Then open the first file:

    sudo nano /etc/sukaan/api.env

Type behind the `=`, without spaces. Ctrl+O and Enter saves, Ctrl+X closes.

    DATABASE_URL_POSTGRES=postgresql://sukaan:DATABASE-PASSWORD@127.0.0.1:5432/sukaan
    JWT_SECRET_KEY=SECRET-1
    SMS_CREDENTIALS_KEY=SECRET-2
    FRONTEND_URL=https://app.YOURDOMAIN
    API_PUBLIC_URL=https://api.YOURDOMAIN

If you have file storage, fill in the five lines that start with `DO_SPACES_` from its page. Leave the rest. Then
`sudo nano /etc/sukaan/web.env`:

    AUTH_SECRET=SECRET-3
    NEXT_PUBLIC_API_URL=https://api.YOURDOMAIN
    NEXT_PUBLIC_APP_URL=https://app.YOURDOMAIN

[Settings](#settings) says what each line is for.

### 7. The services

    sudo cp /opt/sukaan-source/deploy/systemd/* /etc/systemd/system/
    sudo systemctl daemon-reload
    sudo systemctl enable sukaan-api sukaan-web

**See** two lines with `Created symlink`. They do not run yet.

### 8. The first version

It builds, checks the settings, makes the tables, starts both services and checks that they answer: 5 to 15 minutes.

    sudo -u sukaan /opt/sukaan-source/deploy/release.sh origin/main

**See** `==> done: ... is running`, and under it what is still to do. **If not:** the last lines say why, with the name
of the setting and never its value. Mend that and run the same command again. "Killed" means too little memory: take a
larger server.

### 9. The web addresses and HTTPS

    sudo cp /opt/sukaan-source/deploy/Caddyfile.example /etc/caddy/Caddyfile
    sudo nano /etc/caddy/Caddyfile
    sudo systemctl restart caddy

In the file put your two addresses in place of `app.example.com` and `api.example.com`. Caddy fetches the certificates
and renews them by itself. Wait a minute and open `https://app.YOURDOMAIN` in a browser.

**See** the sign-in page with a padlock, and `"status":"OK"` at `https://api.YOURDOMAIN/health`. **If not:**
`sudo journalctl -u caddy -n 30`. "NXDOMAIN": the `A` records are not there yet. "timeout": port 80 or 443 is closed, in
step 2 or at your provider.

Last, from your own computer, not from the server, look at every port as the world sees it. Install `nmap` there
(nmap.org; on Ubuntu `sudo apt install nmap`), then:

    nmap -Pn -p- SERVER-ADDRESS

It takes a few minutes. **See** `open` on exactly three lines: `22/tcp`, `80/tcp` and `443/tcp`. Any other `open` line
means the firewall of step 2 is off, or your provider's firewall lets more in: close it there.

### 10. The plans and the first administrator

    sudo -u sukaan /opt/sukaan-source/deploy/run.sh dist/prisma/starting-data.js
    sudo -u sukaan /opt/sukaan-source/deploy/run.sh dist/prisma/create-platform-admin.js

The second asks for an e-mail, a name and, twice, a password that is not shown: 10 characters or more, with a capital, a
small letter, a number and a special character. **See** `Created the platform administrator`. There is no ready-made
login. Sign in at `https://app.YOURDOMAIN` with it, and check the prices on the Plans screen.

### 11. E-mail

In the app: Settings, Integrations, "Email (Resend)". Put in the key from Resend and an address of your own domain, save,
and send the test message there. It needs `SMS_CREDENTIALS_KEY` from step 6. Each Company enters its own account in its
own settings.

### 12. Backups, the copy and the watcher

Do [Backups](#backups) now, before anybody enters real work.

### 13. The first Company

1. In the app: Companies, New Company. Fill in the four steps. Its administrator gets an invitation by e-mail. When no
   e-mail could be sent, the screen shows a link: give it to that person. It is shown once.
2. Switch Property Management on for it. Until then it can look, but not save tenants, leases or rent. The e-mail is the
   Company's own, not its administrator's.

       sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/property-management.js COMPANY-EMAIL

   **See** `Property Management is on for` and its name. Association Management and Real Estate are switched on the
   Modules screen, and stay closed while `ENABLED_MODULES` is empty.
3. The Company's administrator signs in, opens Accounting, System Start, chooses the day the books start, and presses
   "Save start date". **Do it before the first invoice:** the books record nothing until then.

## Backups

Every night at 02:15, by the server's own clock, `sukaan-backup.timer` makes a backup in `/opt/sukaan/backups/nightly`.
A night the server was off is made up for when it starts.

**Which old ones are removed:** those older than 30 days, but never one of the newest 7, and only after a new backup was
finished. So while backups fail, nothing is removed. The backups made just before an update are kept apart, in
`/opt/sukaan/backups/before-update`, by the same rule.

### Being told when a night has no backup

A server cannot say that it is dead, so something outside watches. Make an account at a service that expects a call and
e-mails you when it does not come. Make one check there: every 1 day, with 3 hours of grace. Copy its address, then in
`sudo nano /etc/sukaan/api.env`:

    BACKUP_PING_URL=THE-ADDRESS-OF-THE-CHECK

The call is made last, so a failed backup, a failed copy, a stopped timer and a dead server all end in that e-mail. The
call carries nothing about you.

### A copy on another machine

The other machine needs SSH and a user of its own for the backups, here `keeper`. The server's key there can only add
backups: it cannot run a command, read, delete or write over anything. On the server:

    sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/backup.js --key-line

**See** one long line that starts with `restrict,command=` and ends with `sukaan backups`. Copy all of it, as one line.
On the other machine (Ubuntu), make the user and open its file of keys:

    sudo adduser --disabled-password --gecos "" keeper
    sudo -u keeper mkdir -m 700 /home/keeper/.ssh
    sudo -u keeper nano /home/keeper/.ssh/authorized_keys

Paste the line there, save and close. Back on the server, answer `yes` once:

    sudo -u sukaan ssh keeper@OTHER-MACHINE list

**See** no question for a password and no error: the list of backups there, empty the first time. Then in
`sudo nano /etc/sukaan/api.env`:

    BACKUP_COPY_TO=keeper@OTHER-MACHINE

Each night adds what is not there yet, into `/home/keeper/sukaan-backups`, and checks that what is there is still the
same as here. No backup there is ever deleted or written over, so clean that machine yourself, as an administrator of it.

The folder takes up to 50 GB and 10000 files. Past either, the new backup is still made on this server, but its copy is
refused and the night is not reported, so the watching service e-mails you. Remove old backups there, or change the
numbers behind `gb=` and `files=` at the start of the line in `authorized_keys`.

**If a night says that names "hold something else":** look at those files on the other machine as its administrator, and
move them away. The next night copies the backup. When an update changed the line, a night says to put it there again:
replace the old one with what `--key-line` prints.

### Switch it on and try it

    sudo systemctl enable --now sukaan-backup.timer
    sudo systemctl start sukaan-backup
    sudo journalctl -u sukaan-backup -n 20
    systemctl list-timers sukaan-backup.timer

The second line waits until the backup is done. **See** `Backup written`, `Copied to BACKUP_COPY_TO`, `Reported to
BACKUP_PING_URL`, the next night in the last answer, and the check green on the watching service's page. **If not:** the
`STOPPED:` line says why. Then let the watching service send you a test e-mail.

### What is not in the backup

- **Uploaded files.** They are in your file storage, never on the server. Switch on "versioning" there, so a deleted file
  can be brought back, and once a month copy everything to the other machine, with the provider's program or with
  `rclone`: `rclone copy STORAGE:BUCKET sukaan-files`.
- **The two settings files.** Keep what is in `/etc/sukaan/api.env` and `web.env` in your password manager. Without
  `SMS_CREDENTIALS_KEY` every saved e-mail, SMS and mobile money password must be entered again, and every
  authenticator app set up again.
- **The WhatsApp sign-in.** Connect it again by its code.

### Testing a backup

Do this every month. It restores into a scratch database, compares the row count of every table and the total of every
number column (all money included), says whether the ledger is balanced, and drops the scratch database.

    sudo ls /opt/sukaan/backups/nightly
    sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/backup.js --test /opt/sukaan/backups/nightly/FILE.dump

**See** `Restore checked` and `debits equal credits`. **If not:** the `STOPPED:` line says why.

A line `LEFT OVER:` means the check is done, but the scratch database could not be dropped, usually because someone
was still connected to it. It is as large as your database, so drop it with the command printed under that line.

### When the server is lost

Do steps 1 to 9 on a new one, with the saved settings. Put a backup's `.dump` and `.json` in `/opt/sukaan/backups`, then:

    sudo chown -R sukaan: /opt/sukaan/backups
    sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/backup.js --restore /opt/sukaan/backups/FILE.dump --into sukaan_restored

Put `sukaan_restored` at the end of `DATABASE_URL_POSTGRES` and run the command of step 8 again.

## The authenticator app

Administrators (platform administrators, and each Company's administrators) sign in with their password and the
6-digit code of an authenticator app on their phone; any authenticator app works. Nothing needs setting up on the
server for it: the app's key is kept hidden with `SMS_CREDENTIALS_KEY` (step 6), so that setting must be there, and
changing it means every app is set up again.

- **The first sign-in** of an administrator shows a QR code. Scan it with the app, type the code it shows, and keep the
  ten recovery codes that appear: each signs in once if the phone is lost. An administrator cannot switch the app off.
- **Anybody else** (managers, owners, tenants) may turn the app on, and off again, in their settings.
- **A wrong code** counts as a wrong password: after five, the login is locked for 15 minutes.
- **After `SMS_CREDENTIALS_KEY` is changed** no app set up before can be checked. An administrator who signs in with
  the right password is signed out everywhere and shown a new QR code, as at a first sign-in. Anybody else who chose the
  app is told to ask an administrator, who resets it on the Users screen. Each such sign-in raises an alarm on the
  platform's alarm list (`APP_SECRET_UNREADABLE`) and a line `[APP_SECRET_UNREADABLE]` in `journalctl -u sukaan-api`.
  Ask every administrator to sign in soon after the change, so that each sets up their own app first.
  If the key was changed by mistake, put the old one back **before** any administrator signs in: an app and recovery
  codes taken out this way do not come back with the old key.

## Codes at sign-in

Two choices are the owner's: whether a code is asked at sign-in, and of whom; and how it is sent. Administrators are
never sent a code: they use the authenticator app.

`LOGIN_ENV` in `api.env`: empty asks only people who switched it on for themselves; `test` also other platform logins;
`production` everybody. The code comes by e-mail, or by WhatsApp when the Company has that connected and the person has a
phone number.

A code is asked only of a person it can be sent to; the others sign in with their password. The server names them when
it starts, and `release.sh` at its end. Who sends the code:

- **To platform logins** (and to an administrator changing their password): the Resend account of step 11, or a mailbox of your own. For the mailbox, make one new
  secret and put it in both files. In `api.env`: `EMAIL_SEND=http://127.0.0.1:3000` and `NOTIFICATION_API_KEY=THE-SECRET`.
  In `web.env`: the same `NOTIFICATION_API_KEY`, `SMTP_HOST`, `SMTP_PORT` (587 or 465), `EMAIL_USER` and `EMAIL_PASS`.
  Mail checks the mail server's certificate. If that server's certificate is signed by an authority of its own, not a
  public one, put that authority's file in `/etc/sukaan` and its name in `SMTP_CA_FILE`.
- **To a Company's people:** only that Company's own Resend or WhatsApp. Until it has one, they are not asked.

First set up the e-mail. Then, staying signed in, set `LOGIN_ENV` and:

    sudo systemctl restart sukaan-api sukaan-web
    sudo journalctl -u sukaan-api -n 50 | grep "SIGN-IN CODES"

**See** nothing from the second line; a line there says who is not asked, and why. Now sign in from a private browser
window. If no code arrives, use the way back below.

### The way back in

- **The code does not arrive.** In `sudo nano /etc/sukaan/api.env` make it `LOGIN_ENV=`, then
  `sudo systemctl restart sukaan-api sukaan-web`. Sign in, mend the e-mail, and switch it on again.
- **One person switched it on for themselves and cannot receive it.** Their administrator switches it off on the Users
  screen. For a platform administrator, on the server:

      sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/way-back-in.js --code-off THEIR-EMAIL

- **A login is locked after five wrong passwords.** It opens by itself 15 minutes after the fifth. An administrator
  unlocks it at once on the Users screen; for the only platform administrator, on the server:

      sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/way-back-in.js --unlock THEIR-EMAIL

- **An administrator's phone is lost.** Sign in with one of the recovery codes. With none left, another administrator
  of the same Company resets the app on the Users screen (platform staff, for a platform login), and a new app is set
  up at the next sign-in; the reset signs that login out everywhere. A manager cannot reset it. For the only platform
  administrator, on the server:

      sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/way-back-in.js --reset-app THEIR-EMAIL

- **The only platform administrator's password is lost.** Make a new one, with another e-mail, and then close the old
  login. The last platform administrator is never closed, so the order matters:

      sudo -u sukaan /opt/sukaan-source/deploy/run.sh dist/prisma/create-platform-admin.js --another
      sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/way-back-in.js --close THEIR-EMAIL

**See** `Written to the audit log.`: each of these is recorded there, as made from the server. "No login has the e-mail"
means what it says: check the spelling.

## An update

    sudo git -C /opt/sukaan-source pull --ff-only
    sudo -u sukaan /opt/sukaan-source/deploy/release.sh origin/main

The running version is untouched while the new one is built. If the database has to change, both services stop, a backup
is made, the tables are changed, and the new version starts. The database step applies only what is missing, stops and
undoes the file at the first error, and refuses a database with tables it did not make.

When an update changed `deploy/systemd` or `deploy/sudoers`, do step 7, or the `sudoers` line of step 4, again.

Changed a setting? Restart: `sudo systemctl restart sukaan-api sukaan-web`. A setting whose name starts with
`NEXT_PUBLIC_` is written into the web app when it is built: release the same version again, with the second line of an
update. It builds a new folder while the running version goes on running.

Each version is a folder of about 3 GB in `/opt/sukaan/releases`. Delete old ones by hand, but never the two that
`sudo ls -l /opt/sukaan` shows behind `current` and `previous`.

### An update that stopped half way

`release.sh` says which of these it is.

- **"The database was not changed":** the version before runs again. Mend what it says and release again when it suits you.
- **"The database is part of the way":** one change is in, a later one failed and was undone. The version before does not
  know that database, so it does not start, not even after a reboot. Nothing is lost. When a mended version is there, run
  the two lines of an update again. Cannot wait? Restore the backup it names, as in step 2 of [Going back](#going-back),
  put the new database's name in `DATABASE_URL_POSTGRES`, and `sudo systemctl start sukaan-api sukaan-web`.

## Going back

    sudo -u sukaan /opt/sukaan-source/deploy/rollback.sh

This starts the version before. If the last update changed the database, it refuses and names the backup made just before
the change. Then going back **loses what was entered since that backup**:

1. `sudo systemctl stop sukaan-api sukaan-web`
2. Restore the backup into a new database. It is compared with the original, and the old database is left as it is.

       sudo -u sukaan /opt/sukaan-source/deploy/run.sh scripts/install/backup.js --restore FILE.dump --into sukaan_before

3. Put the new database's name in `DATABASE_URL_POSTGRES`, and run `rollback.sh` again.

## The database on another machine

On **that** machine (Ubuntu 24.04), with this server's address as that machine sees it, best over a private network:

    sudo apt install --yes postgresql-16
    sudo -u postgres createuser --createdb --pwprompt sukaan
    sudo -u postgres createdb --owner=sukaan --encoding=UTF8 --template=template0 sukaan
    sudo -u postgres psql -c "ALTER SYSTEM SET listen_addresses = '*'"
    echo "hostssl all sukaan THIS-SERVER-ADDRESS/32 scram-sha-256" | sudo tee -a /etc/postgresql/16/main/pg_hba.conf
    sudo -u postgres psql -tAc "SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL"

The line with `tee -a` adds one line at the end of the file and shows it; typed twice, it adds the same rule again, which does no harm. **See**
`0` after the last line. **If not:** a word in CAPITALS was left in: `sudo nano /etc/postgresql/16/main/pg_hba.conf`,
mend the last line, and ask again. Then the database's own certificate, for its address, and the firewall:

    cd /etc/postgresql/16/main
    sudo openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=DATABASE-ADDRESS" -addext "subjectAltName=IP:DATABASE-ADDRESS" -keyout sukaan-server.key -out sukaan-server.crt
    sudo chown postgres: sukaan-server.key sukaan-server.crt
    sudo chmod 600 sukaan-server.key
    sudo -u postgres psql -c "ALTER SYSTEM SET ssl_cert_file = '/etc/postgresql/16/main/sukaan-server.crt'" -c "ALTER SYSTEM SET ssl_key_file = '/etc/postgresql/16/main/sukaan-server.key'"
    sudo systemctl restart postgresql
    sudo cat sukaan-server.crt
    sudo ufw allow OpenSSH
    sudo ufw allow from THIS-SERVER-ADDRESS to any port 5432 proto tcp
    sudo ufw enable

`DATABASE-ADDRESS` is that machine's address as this server reaches it; when it has a name, use
`subjectAltName=DNS:THE-NAME` and the name below. Copy what `sudo cat` showed, from `-----BEGIN` to `CERTIFICATE-----`.
On **this** server:

    sudo nano /etc/sukaan/database.crt
    sudo chown root:sukaan /etc/sukaan/database.crt
    sudo chmod 640 /etc/sukaan/database.crt

Paste it into the first, and save. Only this server can reach the database, only encrypted, and only after it has
checked that certificate. In `api.env`:

    DATABASE_URL_POSTGRES=postgresql://sukaan:DATABASE-PASSWORD@DATABASE-ADDRESS:5432/sukaan?sslmode=require&sslcert=/etc/sukaan/database.crt&sslaccept=strict

An address on another machine without the last three settings is refused. In step 3 install `postgresql-client-16` in
place of `postgresql-16`. A provider's managed database works too, if it
is version 16, lets this user create databases, and lets only this server in: its page offers the certificate of its
authority, which goes in `/etc/sukaan/database.crt` in the same way.

## Settings

A missing or wrong setting stops the release or the API, with the setting's name and never its value.

| `api.env` | What it is for |
| --- | --- |
| `NODE_ENV` | Needed. `production` |
| `SUKAAN_DB` | Needed. `postgres`. In production the API refuses to start on anything else |
| `PORT` | Needed. The API's port, 4000 |
| `DATABASE_URL_POSTGRES` | Needed. The database's address: `postgresql://user:password@host:5432/name` |
| `JWT_SECRET_KEY` | Needed. Secret that signs logins, 32 characters or more. Changing it signs everybody out |
| `FRONTEND_URL` | Needed. The web app's address; used in links and to allow the browser |
| `API_PUBLIC_URL` | The API's address; needed for mobile money and SMS reports, which call it |
| `SMS_CREDENTIALS_KEY` | Secret that hides the e-mail, SMS, WhatsApp and mobile money passwords saved in the app, and the keys of [authenticator apps](#the-authenticator-app). Keep a copy: without it they must all be entered again, and every app set up again |
| `DO_SPACES_ENDPOINT`, `_REGION`, `_BUCKET`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY` | Where uploaded files are kept (S3-type storage). Without them uploads fail |
| `BACKUP_PING_URL`, `BACKUP_COPY_TO` | [Backups](#backups): who is told when one is missing, and where the copy goes (`user@machine`) |
| `LOGIN_ENV`, `EMAIL_SEND`, `NOTIFICATION_API_KEY` | [Codes at sign-in](#codes-at-sign-in) |
| `REDIS_URL` | Counts sign-in attempts in Redis. Without it they are counted in memory, which is enough for one server |
| `ADMIN_URL`, `CORS_ORIGIN` | Other web addresses that may use the API |
| `ENABLED_MODULES` | Modules open on this server: `assoc`, `sales`. Empty keeps both closed |
| `GEMINI_API_KEY` | The assistant. Without it the assistant does not answer |
| `SMTP_CA_FILE` | Mail checks the mail server's certificate. Only for a Company's mail server whose certificate an authority of its own signed: that authority's file |

| `web.env` | What it is for |
| --- | --- |
| `PORT` | Needed. The web app's port, 3000 |
| `AUTH_SECRET` | Needed. Secret that protects the browser session |
| `NEXT_PUBLIC_API_URL` | Needed. The API's address, as the browser reaches it |
| `NEXT_PUBLIC_APP_URL` | The web app's own address, for links in documents |
| `NOTIFICATION_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `EMAIL_USER`, `EMAIL_PASS` | The mailbox that sends [codes at sign-in](#codes-at-sign-in) |
| `SMTP_CA_FILE` | Mail checks the mail server's certificate. Only for a mailbox whose certificate an authority of its own signed: that authority's file |
| `NEXT_PUBLIC_MAP_TILE_URL` | Another map provider |

E-mail, SMS, WhatsApp and mobile money accounts are entered in the app's settings screens, not here. WhatsApp messages
also need the system libraries of Chrome on the server; everything else works without them.

Monthly jobs such as automatic invoices are not started by the API; invoices are made from the Invoices screen.
