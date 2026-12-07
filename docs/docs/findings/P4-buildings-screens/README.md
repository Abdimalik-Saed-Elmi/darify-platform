# P4 - the buildings and unit types screens on the new stack

The **buildings** and **unit types** screens of the web app, running in a browser against the new stack, the way
M3 showed the facilities screen (`../M3-first-screen/`): the NestJS gateway in front of the legacy Express app,
**both on PostgreSQL**. Every write these screens send is answered by **NestJS**:

| What the screen does | Request | Answered by |
| --- | --- | --- |
| Edit a building (edit form, **Save Building**) | `PUT /api/v1/admin/buildings/:id` | NestJS (#147) |
| Upload its cover picture (same save) | `POST /api/v1/admin/buildings/upload/:id/image` | NestJS (#148) |
| Deactivate it (branch screen, row menu, **Deactivate**) | `PATCH /api/v1/admin/branches/:id/toggle-status` | NestJS (#140) |
| Delete a building (buildings list, **Delete building**) | `DELETE /api/v1/admin/buildings/:id` | NestJS (#144) |
| Create a unit type (**New unit type**, **Create unit types**) | `POST /api/v1/admin/unit-types/bulk` | NestJS (#145) |
| Edit it (**Edit unit type**, **Save**) | `PUT /api/v1/admin/unit-types/:id` | NestJS (#145) |
| Delete it (**Delete unit type**, **Delete**) | `DELETE /api/v1/admin/unit-types/:id` | NestJS (#145) |

The unit types list itself (`GET /unit-types`) is NestJS too; sign-in, the dashboard, the buildings list, the edit
form's reads and the branch list are the legacy app reading the same PostgreSQL database.

The screenshots in this folder were taken by `apps/web/harness/m4-buildings-screens.mjs` on 7 Dec 2026, from this
PR's tree (main 088fcd5d plus this PR), against the scratch database `p202_p4b` freshly built by
`pnpm dev:newstack --reseed` (`NEWSTACK_PG_DB=p202_p4b`):

- `report.json` - verdict **PASS**, exit 0; 56 API calls from the browser, none 4xx or 5xx; the seven writes above
  each with its status (200, 200, 200, 200, 201, 200, 200) and the ids it worked on.
- `api-log.txt` - the API's own line per request, saying which stack answered it: the seven writes read
  `-> 200 (NestJS)` / `-> 201 (NestJS)`; the sign-in reads `(legacy)`.
- `psql-readback.txt` - the changed rows read back from `p202_p4b` with `psql` straight after the run: the edited
  building renamed, `is_active = f`, and its `image_url` the data URL of the uploaded PNG **byte for byte** (no
  object store is configured, so the picture is stored inline); the deleted building `is_deleted = t`; the unit
  type renamed, `rooms = 3`, `is_deleted = t`; and the six audit rows the writes left (the cover upload writes none).

A second run on a restarted stack (same database, no reseed) also passed: it edited the next fixture building and
deleted the second spare one, all seven writes `(NestJS)`.

| Screenshot | What it shows |
| --- | --- |
| `01-sign-in.png`, `02-signed-in.png` | sign-in, then the admin dashboard |
| `03-buildings-list.png` | the buildings list (seven: four from the fixture, three spare ones from the seed) |
| `04-edit-form.png`, `05-edit-saved.png` | the edit form of a fixture building: new name, cover chosen; then saved |
| `06-edited-listed.png` | the new name in the list, with the new cover as its picture |
| `07-branch-menu.png`, `08-deactivated.png` | the branch screen's row menu; **Deactivate**, and its toast |
| `09-inactive-listed.png` | the building listed **Inactive** on the buildings screen |
| `10-delete-confirm.png`, `11-deleted.png`, `12-buildings-after.png` | delete a spare building: confirm, toast, the list without it |
| `13-unit-types.png` | the unit types list |
| `14-unit-type-new.png`, `15-unit-type-created.png` | the New unit types dialog; the new type in the list |
| `16-unit-type-edit.png`, `17-unit-type-edited.png` | the Edit unit type dialog (renamed, 3 rooms); saved and listed |
| `18-unit-type-deleted.png` | deleted, gone from the list |

## Run it yourself (Windows)

As M3: Docker Desktop running (the `sukaan-pg` container), and for the first run only the fixture MongoDB on
`localhost:27017` (only read) and Git for Windows. Nothing here touches production.

```powershell
cd C:\dev\darify-platform
git pull
pnpm install
pnpm dev:newstack --reseed     # --reseed once, so the database has the three spare buildings (see below)
```

Open http://localhost:3000/auth/sign-in, sign in as `ahmed@gmail.com` / `Newstack-M3-preview`, then:

- **Buildings:** http://localhost:3000/dashboard/admin/buildings - the orange pencil opens the edit form (change the
  name, **Choose image**, **Save Building**); the red bin deletes (only an empty building can go: try a spare one).
- **Status:** http://localhost:3000/dashboard/admin/branch - the `...` menu on a row, **Deactivate** / **Activate**.
- **Unit types:** http://localhost:3000/dashboard/admin/unit-types - **New unit type**, then the pencil and the bin
  on its row.

The window running `pnpm dev:newstack` prints a line per request; every save above reads `(NestJS)`.

To re-take the screenshots, with `pnpm dev:newstack` freshly started, in a second window:

```powershell
cd apps\web
node harness\m4-buildings-screens.mjs --out ..\..\docs\docs\findings\P4-buildings-screens
```

Exit code 0 is PASS, 1 a step failed (`failed-step.png` beside the others shows the screen at that moment), 2 the
stack was not answering. Each run deletes one spare building, so three runs per seed; then `--reseed`.

## What this PR changed, and why

- **The harness** (`apps/web/harness/m4-buildings-screens.mjs`), in M3's style. It picks its buildings from the
  list's own answer: a building with units to edit (one the fixture brought), an empty one to delete.
- **Three empty buildings in the seed** (`apps/api/scripts/p4/seed-newstack.sh`, a block at its end). A building
  can only be deleted when no units, staff or maintenance requests are on it, and every fixture building has
  units. **Creating a building through the screen waits on #109** (`POST /api/v1/admin/buildings` answers 500 on
  PostgreSQL today), so the seed adds `Spare building 1..3` to the login's company, with fixed ids, in the scratch
  database only. They have no location or floor count, so the edit form's own validation will not save them
  as they are: the harness edits a fixture building.
- **The API log's `(NestJS)` label** (`apps/api/scripts/p4/serve-newstack.ts`). It compared the request path with
  each NestJS route path as a string, so every route with a parameter (`/buildings/:buildingId`) was labelled
  `(legacy)` although NestJS answered it. A parameter now matches one path segment. Only the log line changed,
  never a response. Checked both ways on the same four requests: `PUT /buildings/<id>` old `legacy`, new `NestJS`;
  `GET /buildings/<id>` (not ported) `legacy` both; `GET /unit-types?...` and `POST /unit-types/bulk` `NestJS` both.
- **No change to the web app was needed.** Every screen worked against the new stack as it is; no endpoint
  answered a shape the screen did not expect (no port bug found).

## Not working yet / known

- **Creating a building** - waits on #109 (above): `POST /api/v1/admin/buildings` answers 500 on PostgreSQL today. Not driven here.
- **The status toggle lives on the branch screen.** The buildings screen has no toggle button of its own (its
  edit form's **Active** switch is sent with the PUT). The branch screen's **Deactivate** is the web app's only
  caller of `toggle-status`, through the `/branches` alias that NestJS serves for the same building.
- **The rate limiter** is production's: 100 API requests per 15 minutes from one address. One harness run uses
  about 56 from the browser. Run it on a freshly started stack (Ctrl+C, `pnpm dev:newstack`); a run straight
  after another one, or after clicking around, ends in "Too many requests" (429). The unit types screen's search
  box asks the API once per keystroke, so the harness finds its new row without it (the list shows 50 a page).
- Only the **admin** screens were driven; the manager's routes are the same NestJS handlers on `/manager/...`,
  with no seeded manager login.
- Units (#108) are being ported separately; the unit counts on these screens are the legacy reads.
- As M3: the dashboard's Next.js dev "1 Issue" badge (a hydration notice), and `next dev` writes an untracked
  `apps/web/AGENTS.md` - delete it, do not commit it.
