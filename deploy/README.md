# Installing on a new server

For an empty Linux server. The system starts empty and uses PostgreSQL only: no MongoDB, and nothing is imported.
CI runs these steps on an empty machine at every change (`deploy/prove-fresh-install.sh`).

## What is needed

- Linux with systemd, `sudo`, `git`, `curl` and `tar`.
- Node 22 and pnpm 9, installed for every user (`/usr/local/bin` or `/usr/bin`).
- PostgreSQL 16 with its client programs and contrib modules (Debian and Ubuntu: `postgresql-16`). It may be on another machine.
- At least 4 GB of memory while a new version is built, and about 3 GB of disk for each version kept.
- Two web addresses with HTTPS, one for the web app and one for the API, and a web server (nginx, Caddy) in front that
  sends the first to port 3000 and the second to port 4000, with the headers `X-Forwarded-For` and
  `X-Forwarded-Proto`. Let the API's address pass WebSocket connections and uploads of 50 MB.
- A firewall that leaves only SSH and the web server open. Ports 3000, 4000 and 5432 must not be reachable from outside.
- WhatsApp Web messages also need the system libraries of Chrome. Everything else works without them.

## The first install

1. **A user and its folders.** The services and every command below run as this user, never as root.

       sudo useradd --create-home --shell /bin/bash sukaan
       sudo install -d -o sukaan -g sukaan -m 750 /opt/sukaan /etc/sukaan

   The release command restarts the services, so the user needs `sudo` for `systemctl`. In `sudo visudo -f /etc/sudoers.d/sukaan`:

       sukaan ALL=(root) NOPASSWD: /usr/bin/systemctl

   Then, as `sukaan`: `git clone <address of this repository> /opt/sukaan/source`

2. **An empty database**, owned by its own user. `CREATEDB` is for the restore test. `createuser` asks for a password;
   choose one without `@ : / # ? %`, or write those encoded in the address.

       sudo -u postgres createuser --createdb --pwprompt sukaan
       sudo -u postgres createdb --owner=sukaan --encoding=UTF8 --template=template0 sukaan

3. **The settings.** Copy `deploy/api.env.example` to `/etc/sukaan/api.env` and `deploy/web.env.example` to
   `/etc/sukaan/web.env`, fill them in (see [Settings](#settings)), and `chmod 600` both.

4. **The services.**

       sudo cp /opt/sukaan/source/deploy/systemd/*.service /etc/systemd/system/
       sudo systemctl daemon-reload
       sudo systemctl enable sukaan-api sukaan-web

5. **The first version**, as `sukaan`. It builds, checks the settings, makes the tables, starts both services and checks
   that they answer. If it stops, it says why; mend that and run it again.

       /opt/sukaan/source/deploy/release.sh origin/main

6. **The plans, and the first platform administrator**, once. The second command asks for an e-mail and a password (8
   characters or more, with a capital, a small letter, a number and a special character). There is no ready-made login.

       cd /opt/sukaan/current/apps/api
       node --env-file=/etc/sukaan/api.env dist/prisma/starting-data.js
       node --env-file=/etc/sukaan/api.env dist/prisma/create-platform-admin.js

   Without a keyboard it reads `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD`. Do not keep those in a file.

7. **Check it.** Sign in on the web app. Register a Company, then switch Property Management on for it: until then it can
   look but not save tenants, leases or rent. Sign in as the Company's administrator and set the start date in the
   accounting settings before the first invoice: the ledger takes nothing until then. Associations and sales stay closed while `ENABLED_MODULES` is empty.

8. **Backups**, every night, with `crontab -e` as `sukaan`:

       15 2 * * * cd /opt/sukaan/current/apps/api && node --env-file=/etc/sukaan/api.env scripts/install/backup.js --to /opt/sukaan/backups

   A backup on the same server is lost with the server: copy both files of each to another place. Old ones are not
   deleted for you. Uploaded files are not in the database and not in the backup.

## An update

    /opt/sukaan/source/deploy/release.sh origin/main

The running version is untouched while the new one is built. If the database has to change, both services stop, a backup
is made, the tables are changed, and the new version starts. The database step applies only what is missing, stops and
undoes the file at the first error, and refuses a database with tables it did not make.

Changed a setting? Restart: `sudo systemctl restart sukaan-api sukaan-web`. A setting whose name starts with
`NEXT_PUBLIC_` is written into the web app when it is built: remove `/opt/sukaan/current/.built` and release the same
version again. The site is down while it builds.

Each version is a folder in `/opt/sukaan/releases`. Delete old ones by hand, but never the two that `current` and `previous` point to.

## Going back

    /opt/sukaan/source/deploy/rollback.sh

This starts the version before. If the last update changed the database, it refuses and names the backup made just before
the change. Then going back **loses what was entered since that backup**:

1. `sudo systemctl stop sukaan-api sukaan-web`
2. Restore the backup into a new database. It is compared with the original, and the old database is left as it is.

       cd /opt/sukaan/current/apps/api
       node --env-file=/etc/sukaan/api.env scripts/install/backup.js --restore <file.dump> --into sukaan_before

3. Put the new database's name in `DATABASE_URL_POSTGRES`, and run `rollback.sh` again.

## Testing a backup

Do this every month. It restores into a scratch database, compares the row count of every table and the total of every
number column (all money included), says whether the ledger is balanced, and drops the scratch database.

    node --env-file=/etc/sukaan/api.env scripts/install/backup.js --test <file.dump>

## Settings

A missing or wrong setting stops the release or the API, with the setting's name and never its value. Make each secret
with `openssl rand -hex 32`, a different one each time.

| `api.env` | What it is for |
| --- | --- |
| `NODE_ENV` | Needed. `production` |
| `SUKAAN_DB` | Needed. `postgres` |
| `PORT` | Needed. The API's port, 4000 |
| `DATABASE_URL_POSTGRES` | Needed. The database's address: `postgresql://user:password@host:5432/name` |
| `JWT_SECRET_KEY` | Needed. Secret that signs logins, 32 characters or more. Changing it signs everybody out |
| `FRONTEND_URL` | Needed. The web app's address; used in links and to allow the browser |
| `API_PUBLIC_URL` | The API's address; needed for mobile money and SMS reports, which call it |
| `SMS_CREDENTIALS_KEY` | Secret that hides the SMS, WhatsApp and mobile money passwords Companies save. Keep a copy: without it they must all be entered again |
| `DO_SPACES_ENDPOINT`, `_REGION`, `_BUCKET`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY` | Where uploaded files are kept (S3-type storage). Without them uploads fail |
| `REDIS_URL` | Counts sign-in attempts in Redis. Without it they are counted in memory, which is enough for one server |
| `ADMIN_URL`, `CORS_ORIGIN` | Other web addresses that may use the API |
| `LOGIN_ENV` | `production` asks everybody for a code at sign-in; `test` only platform administrators; empty only those who switched it on |
| `ENABLED_MODULES` | Modules open on this server: `assoc`, `sales`. Empty keeps both closed |
| `GEMINI_API_KEY` | The assistant. Without it the assistant does not answer |

| `web.env` | What it is for |
| --- | --- |
| `PORT` | Needed. The web app's port, 3000 |
| `AUTH_SECRET` | Needed. Secret that protects the browser session |
| `NEXT_PUBLIC_API_URL` | Needed. The API's address, as the browser reaches it |
| `NEXT_PUBLIC_APP_URL` | The web app's own address, for links in documents |
| `NEXT_PUBLIC_MAP_TILE_URL` | Another map provider |

E-mail, SMS, WhatsApp and mobile money accounts are entered in the app's settings screens, not here.

Monthly jobs such as automatic invoices are not started by the API; invoices are made from the Invoices screen.
