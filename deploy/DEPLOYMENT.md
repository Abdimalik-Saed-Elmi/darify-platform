# Deploying with Docker

One page for the deployment team: build, start, migrate, first administrator, back up, restore, roll back. The stack
is PostgreSQL 16, the API (NestJS, port 4000) and the website (Next.js, port 3000), in `docker-compose.yml`. CI proves
these steps on a clean machine at every change (`deploy/docker/prove-compose.sh`). The older guide without Docker,
`deploy/README.md`, still holds for everything done inside the app and for the meaning of each setting.

Every command is typed in the repository's root, on a machine with Docker Engine 24 or newer and its compose plugin.

## What you supply

| What | Why |
| --- | --- |
| A server: 4 GB of memory or more, 40 GB of disk | Runs the three containers. Building the website needs the memory |
| A domain with two addresses, such as `app.YOURDOMAIN` and `api.YOURDOMAIN` | The website and the API |
| Both addresses pointing at the server in the DNS, and ports 80 and 443 open | The service `proxy` gets the HTTPS certificates by itself. Ports 3000 and 4000 are published to the machine itself only |
| S3-type file storage | Uploaded files and logos. Without it uploads fail |
| An e-mail account at Resend | Invitations, invoices, codes at sign-in. It is entered in the app |
| A second machine reached by SSH, and a watcher such as healthchecks.io | The copy of the backups, and an e-mail when a night has none |

## Settings

Three files, each copied from its example and filled in. The examples say what every line is for and which are needed.
None of the three is committed; they hold secrets, so `chmod 600` them.

    cp deploy/docker/compose.env.example .env
    cp deploy/docker/api.env.example deploy/docker/api.env
    cp deploy/docker/web.env.example deploy/docker/web.env

Needed at the least: `POSTGRES_PASSWORD` and `NEXT_PUBLIC_API_URL` in `.env`; `JWT_SECRET_KEY`, `FRONTEND_URL` and
`SMS_CREDENTIALS_KEY` in `api.env`; `AUTH_SECRET` in `web.env`. Make each secret with `openssl rand -hex 32`, a different
one each time. Without `SMS_CREDENTIALS_KEY` nobody can sign in: it keeps the authenticator apps. Keep a copy of the three
files in your password manager; the backup does not hold them.

## Build and start

    deploy/docker/deploy.sh
    docker compose ps

The first install and every update are this one command. It checks the three settings files first and refuses, naming
the setting, when one is empty, too short, the same as another, readable by others, or not https:// on a server
(`deploy/docker/deploy.sh --check` runs the check alone). Then it builds, backs up, migrates, starts and waits until
all is healthy.

**See** `db`, `api` and `web` as `healthy`. `http://127.0.0.1:4000/health/ready` answers `"database":"up"` and
`http://127.0.0.1:3000/auth/sign-in` shows the sign-in page. **If not:** `docker compose logs api` names the setting
that is missing or wrong, never its value.

The website's build takes 10 to 20 minutes. `NEXT_PUBLIC_API_URL` is built into the pages: after changing it, build
again.

## HTTPS

On a server, put these in `.env` with your own addresses, then `docker compose up -d`:

    COMPOSE_PROFILES=https
    WEB_ADDRESS=app.YOURDOMAIN
    API_ADDRESS=api.YOURDOMAIN

**See** `https://api.YOURDOMAIN/health` answer `"status":"OK"`. **If not:** `docker compose logs proxy` names the address
whose certificate could not be fetched; usually its DNS does not point here yet, or port 80 is closed. Open only 22, 80
and 443 in the firewall. Docker opens the ports it publishes past `ufw`, so publish nothing else. With a reverse proxy
of your own, leave the three lines out and point it at ports 3000 and 4000.

## Migrate

`docker compose up` runs the database step by itself, as the service `migrate`, before the API starts: it applies the
files of `apps/api/prisma/migrations-postgres` that are missing, each whole or not at all, and nothing twice. The API
refuses to start on a database that is behind or ahead of its own version. To look without changing anything:

    docker compose run --rm tools node scripts/install/migrate.js --status

## The first administrator

    docker compose exec api node dist/prisma/starting-data.js
    docker compose exec api node dist/prisma/create-platform-admin.js

The first writes the plans. The second asks for an e-mail, a name and, twice, a password that is not shown. There is
no ready-made login. The administrator then sets up an authenticator app at the first sign-in. The first Company,
e-mail and the plans' prices follow in the app: `deploy/README.md`, steps 10 to 13, with `docker compose exec api node`
in place of `deploy/run.sh`.

## The scheduled jobs

Automatic Invoices, reminders and expiry run every hour, but only with `AUTOMATION_ENABLED=true` in `api.env`. They are off
until you set it, so on the day the Companies start working here, set it and run `docker compose up -d`.
`docker compose logs api | grep Automation` then says `Automation scheduler registered`. Run them in one API container
only: two would create each Invoice twice.

## Update

    deploy/docker/deploy.sh VERSION

VERSION is a tag, a commit or a branch, such as `origin/main`. The command moves the checkout to it and builds images
named after the time and the commit, such as `darify-api:20261228-0930-1a2b3c4d`; the five newest stay on the machine for
going back. When the new version changes the database, the website and the API stop first, so the backup in
`/backups/before-update` holds everything up to the change. Without a database change nothing stops. If the backup
fails, the running version is started again and nothing changes.

## Back up

    deploy/docker/deploy.sh --backup

Run it every night from the server's own scheduler, for example with `crontab -e` as the user that deploys:

    15 2 * * * cd /srv/darify && deploy/docker/deploy.sh --backup >>/var/log/darify-backup.log 2>&1

It writes a dump and its totals to `/backups/nightly` in the volume `backups`, removes old ones (30 days, never the
newest 7), copies the new one to `BACKUP_COPY_TO` and calls `BACKUP_PING_URL`. The volume is on the same server, so set
both: `deploy/README.md`, "Backups", says how, and `--key-line` prints the line for the other machine. That machine's key
may only add backups: someone who takes over this server cannot delete or change the copies there. `BACKUP_PING_URL`
is a watching service outside (such as healthchecks.io) that warns you by e-mail or Telegram when a night's call does
not come, whatever the cause. Uploaded files are in your file storage, not in the backup.

## Restore

    docker compose run --rm tools ls /backups/nightly
    deploy/docker/deploy.sh --restore /backups/nightly/FILE.dump

A restore never writes over a database. The backup is loaded into a new database while everything runs, and every row
count and total is compared with the backup. Only then do the website and the API stop for a few seconds: the database
in use is renamed `darify_before_<time>` and kept, the restored one takes its name, and everything starts again. Each
restore is written to `/backups/restores.log`.

To go back to the database from before, stop the website and the API and swap the names again:

    docker compose stop web api
    docker compose exec db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -U darify -d postgres'
      ALTER DATABASE darify RENAME TO darify_unwanted;
      ALTER DATABASE darify_before_TIME RENAME TO darify;
    docker compose up -d

A database kept from before takes disk space: drop it with `DROP DATABASE darify_before_TIME;` once you are sure.
Practise a restore every three months, and note it in `deploy/restore-log.md`.

## Roll back

    deploy/docker/deploy.sh --releases
    deploy/docker/deploy.sh --rollback 20261227-1500-9f8e7d6c

Nothing is built: the version before starts again in about a minute. Then `git checkout` its commit, so the next update
builds from what runs. If the update changed the database, the command refuses and names the backup made just before
it. Going back then **loses what was entered since that backup**: give the backup too, and it takes the database's
place while the version before starts on it. The database of the update is kept, as with a restore. When the
version before runs on the database as it is, the backup is not used and nothing is lost.

    deploy/docker/deploy.sh --rollback 20261227-1500-9f8e7d6c /backups/before-update/FILE.dump

## Good to know

- `/health` says the API answers; `/health/ready` says it also reaches its database, and answers 503 when it does not.
  Point a watching service such as UptimeRobot at `https://api.YOURDOMAIN/health/ready`.
- A stop or an update lets the requests in flight finish, up to 20 seconds, before the API ends.

- The database has no network address: the API reaches it on its socket, through the volume `db-socket`. A database
  on another machine goes in `DATABASE_URL_POSTGRES` with its certificate checked (`deploy/docker/compose.env.example`).
- The volumes `db-data`, `backups`, `backup-key`, `whatsapp-sessions` and `proxy-data` (the certificates) must survive.
  `docker compose down --volumes` deletes them, and with them all the data.
- Each container keeps at most 200 MB of log. The base images are fixed by digest; Dependabot proposes the new ones each
  week, and an update needs a new build.
- Both programs run as the user `node`, not root, and cannot change their own files.
- Both images carry Chromium, for WhatsApp Web messages and two PDF pages. `WITH_CHROMIUM=0` leaves it out.
