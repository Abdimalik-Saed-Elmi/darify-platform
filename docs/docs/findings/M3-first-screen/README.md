# M3 - the first screen on the new stack

The **facilities** screen of the web app, running in a browser against the new stack: the
NestJS gateway in front of the legacy Express app, **both on PostgreSQL**. Creating facilities
(one, or several at once) is answered by **NestJS**; everything else on the page (sign-in, the
dashboard, the list) is answered by the legacy app reading the same PostgreSQL database.

The screenshots in this folder were taken by `apps/web/harness/m3-first-screen.mjs` at commit
3498ef66 on 7 Dec 2026, against a database freshly built by `pnpm dev:newstack --reseed`:
`report.json` (verdict **PASS**, exit 0; 53 API calls from the browser, none 4xx or 5xx) and
`api-log.txt` (the API's own line per request, saying which stack answered it - the two creates
say `-> 201 (NestJS)`). The three new rows were then read back from `p202_m3`'s `facility` table
with `psql`. A second run on a restarted stack (same database) also passed.

| Screenshot | What it shows |
| --- | --- |
| `01-sign-in.png` | the sign-in page |
| `02-signed-in.png` | signed in, the admin dashboard |
| `03-facilities-list.png` | the facilities list (empty: the fixture company has none) |
| `04-created-one.png`, `05-one-listed.png` | one facility created, then found in the list |
| `06-created-two.png`, `07-all-three-listed.png` | two created in one save, then all three in the list |

## Run it yourself (Windows)

You need: **Docker Desktop** running (it holds the `sukaan-pg` PostgreSQL container) and, for the
first run only, the test fixture MongoDB on `localhost:27017` (it is only read) and Git for Windows
(its Git Bash runs the seed). Nothing here touches production.

In PowerShell:

```powershell
cd C:\dev\darify-platform        # or wherever the repository is checked out
git pull
pnpm install
pnpm dev:newstack
```

The first run builds the scratch database `p202_m3` from the fixture (about four minutes); later
runs start in under a minute. When the window shows `listening on http://localhost:4000` and
`Ready`, open:

- **URL:** http://localhost:3000/auth/sign-in
- **Email:** `ahmed@gmail.com`
- **Password:** `Newstack-M3-preview`

Then go to http://localhost:3000/dashboard/admin/facilities, press **New facilities**, type a name, and
**Save facilities**. Fill two rows to create two at once. The window running `pnpm dev:newstack`
prints a line for every request; the saves read `-> 201 (NestJS)`.

**Ctrl+C** in that window stops both servers. Other commands:

```powershell
pnpm dev:newstack --reseed    # throw the scratch database away and rebuild it from the fixture
pnpm dev:newstack --stop      # stop servers a previous run left behind (by their recorded PIDs)
```

To re-take the screenshots, with `pnpm dev:newstack` running, in a second window:

```powershell
cd apps\web
node harness\m3-first-screen.mjs --out ..\..\docs\docs\findings\M3-first-screen
```

## What the command does

`pnpm dev:newstack` (`scripts/dev-newstack.mjs`):

1. starts the `sukaan-pg` container if it is stopped;
2. if `p202_m3` does not exist, seeds it with `apps/api/scripts/p4/seed-newstack.sh`, which runs the
   write comparator's own lane steps (a scratch mongod on port 27815, the facilities model set copied
   from the fixture, the PostgreSQL baseline and raw DDL, the fixture loaded) and stops the scratch
   mongod;
3. starts the API on port 4000 (`apps/api/scripts/p4/serve-newstack.ts`: `createLegacyExpressApp()`
   behind `createGateway()`, as `src/index.ts` and the comparator arms serve it), which refuses to
   serve anything but a local `p202_*` PostgreSQL database and refuses outbound calls (SMS, email,
   file storage);
4. starts the web app on port 3000 with `NEXT_PUBLIC_API_URL=http://localhost:4000`.

**No change to the web app was needed**: it already calls the paths NestJS now serves, and the
NestJS answers are the ones the write comparator proved identical to Express's (PRs #132, #133).

## Done the minimum, and said so

- **The login password.** The fixture is anonymised, so no password in it is known, and the
  comparator never logs in (it mints tokens). The seed sets the password of one user - the
  comparator's admin actor `ahmed@gmail.com` - to `Newstack-M3-preview` and turns off that user's
  two-factor flag, **in the scratch database only**. `LOGIN_ENV=development` skips the emailed code,
  as it does in development today.
- **The data is the facilities model set** (company, users, buildings, staff, facilities, audit log
  and the subscription rows): enough for sign-in, the dashboard and this screen. Other screens open
  but are empty (no units, tenants or money are loaded).

## Not working yet / known

- Only the **admin** facilities screen was driven. The manager's facilities screen uses the same two
  NestJS routes but has no seeded manager login.
- The rate limiter is production's: 100 API requests per 15 minutes from one address. Clicking
  around for a long time ends in "Too many requests" (a second proof run straight after the first
  hit it: 429); Ctrl+C and `pnpm dev:newstack` again resets it.
- The dashboard shows a Next.js dev "1 Issue" badge: a hydration mismatch the dev server logs on the
  dashboard (server and browser render different text). The web app is unchanged by this work; it is
  a development-mode notice, not a failed request.
- `next dev` writes an untracked `apps/web/AGENTS.md`; delete it, do not commit it.
