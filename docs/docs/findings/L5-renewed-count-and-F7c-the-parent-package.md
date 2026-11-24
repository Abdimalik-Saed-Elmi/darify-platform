# L5: the RENEWED count, measured — and F7c: what actually captures 13 worktrees

**24 November 2026.** Two measurements the run brief asked for before anything was changed.

---

## L5 — "how many RENEWED leases exist today?"

**None, and the reason matters more than the number: there is no `Lease` collection on this machine
at all.**

The ruling was *"Measure first, once… if zero, the defects are still real and still fixed — but we
will know rather than hope."* So, measured rather than assumed:

- The `Lease` model carries **no `@@map`**, so Prisma's collection name is `Lease`. Checked in the
  schema at `origin/phase-0/boundaries` `324c21cc` — a count against the wrong collection name
  would also have returned zero, which is why this was established first.
- A `mongod` **8.2.5** is running locally (PID 5104). Its databases: `acttwolabs_database`,
  `admin`, `asasgroup_database`, `asasgroup_release_test_pre`, `config`, `erp_asasgroup`,
  `kajiado`, `kajiadoo`, `local`, `markaz-sunnah`, `property_management_database`, `satta_dev`.
- **No database on it has a collection named `Lease`**, nor any collection matching `/lease/i`.
- `property_management_database` holds `Ownership, Company, User, CompanySettings, Building,
  Customer, CreditTransaction, ExpenseCategory, PropertyUnit, Floor, CustomerCredit,
  MaintenanceRequest, Expense, Notification, Document, AuditLog`. **That is the predecessor's
  schema, not Sukaan's** — Sukaan has `Unit`, `Person`, `Tenant`, `Lease`; this has `PropertyUnit`,
  `Customer`, `Floor`. It belongs to `aksitsinc/server-skyproperty`.
- `Backend/` has **no `.env`**, so no `DATABASE_URL` is configured.

**So the honest answer is not "zero RENEWED leases". It is "there are no leases, because there is
no Sukaan data" — ADR-049 confirmed from the data side rather than from the record.** The count
against real rows reactivates at **T-IMPORT**, with the other dormant surveys (ADR-055).

**L5's purpose is served:** the defects L4 names are real in the code and are fixed on their merits,
and nobody is now hoping about the row count.

---

## F7c — the parent `package.json`, and what it really captures

The ruling: *"Fix `C:\dev\sukaan-wt\package.json` — it declares both at `^6.12.0` and two worktrees
walk up into it."* Three corrections, each measured.

### 1. It is not the `package.json` that captures. It is the `node_modules`

Node resolves a bare import by walking **`node_modules` directories** upward; it does not consult
an ancestor's `package.json` at all. `C:/dev/sukaan-wt/` has **both**, and it is the
`node_modules` that decides. Proven from a worktree with none of its own:

```
$ cd C:/dev/sukaan-wt/b16-aa && node -e "require.resolve('@prisma/client/package.json')"
  resolved: C:\dev\sukaan-wt\node_modules\@prisma\client\package.json
  version : 6.12.0
```

**Editing or pinning that `package.json` would change nothing** for any worktree already installed
against it. Deleting `C:/dev/sukaan-wt/node_modules` is the only change that stops the capture.

### 2. Thirteen worktrees, not two

Measured — every worktree under `C:/dev/sukaan-wt/` with no `node_modules` of its own:
`b13-p21-review`, `b13-rev7a-api`, `b15-m14`, `b15-person-api`, `b15-person-demo`, `b16-aa`,
`b16-names`, `b16-pa`, `b16-persondel`, `b16-s`, `b16-sa`, `b20-ledger`, `b20-mandate`.

### 3. The skew it imposes is a seven-minor gap, and the project has the same gap internally

| | declares | resolves to |
|---|---|---|
| `Backend/package.json` → `prisma` (dev) | `^6.12.0` | **6.12.0** |
| `Backend/package.json` → `@prisma/client` | `^6.19.0` | **6.19.2** |
| `C:/dev/sukaan-wt/package.json` → both | `^6.12.0` | **6.12.0** installed |

So a gate run in one of those 13 worktrees runs against client **6.12.0**; the same gate run in a
worktree with its own install runs against **6.19.2**. *A gate must not answer differently on two
machines with the same code* — here it is two directories, with the same code.

And the project itself ships a **CLI at 6.12.0 generating for a client at 6.19.2**, which is the
skew item I (`origin/spike/b24-prisma-align` `be97211`, "CLI and client both 6.19.2") exists to
align and whose gate failed.

### 4. `giget` is not here

The brief asked to *"name the 22 new dev packages and check whether any runs at install — `giget`
fetches."* `C:/dev/sukaan-wt/node_modules` has **three** top-level entries: `@prisma`, `jiti`,
`prisma`. **No `giget`.** The install-time scripts present are the three standard Prisma ones —
`prisma` (`preinstall`), `@prisma/client` (`postinstall`), `@prisma/engines` (`postinstall`) — which
do fetch engine binaries. The 22 packages and `giget` are somewhere else; nothing in this parent
matches that description.

### Why nothing was changed

The fix is to delete `C:/dev/sukaan-wt/node_modules` so that resolution fails loudly instead of
silently answering with a stale client — which is this project's own rule. Its blast radius is
**13 worktrees** that would then run nothing until each installed, and the brief's stop condition
names *"something that cannot be undone"*. Re-installing 13 trees is undoable but costly, and
pinning the `package.json` instead would be a second declaration of version truth — the "two
hand-written lists that must agree with no link between them" defect, in a new place.

**Left for the owner**, with the recommendation: delete the parent's `node_modules` **and** its
`package.json`, and let each of the 13 fail until installed. A worktree that cannot resolve its own
Prisma client should say so.

---

# N4 / T3 — the parent's contents, on the record, before it was deleted

The owner's condition: *"copy that `package.json`'s contents into the finding before deleting it,
so what was there is on the record."* Recorded 24 November 2026, with hashes, so that what was
removed can be reconstructed exactly.

## `C:\dev\sukaan-wt\package.json` — verbatim, 112 bytes

sha256 `4c777c8b6e6d1f16a08bcfc41e2074f93e76892a2aa2b9f0baa2e415e1676abb`

```json
{
  "devDependencies": {
    "prisma": "^6.12.0"
  },
  "dependencies": {
    "@prisma/client": "^6.12.0"
  }
}
```

## `C:\dev\sukaan-wt\package-lock.json` — 4,689 bytes, `lockfileVersion` 3

sha256 `0bf4c7ac293c5bbcf4caa3267c95ed58b91b3f8929e4e43552a36ba6f97b03f5`. Ten entries, every one
pinned by the lock to **6.12.0**:

```
@prisma/client           6.12.0
@prisma/config           6.12.0
@prisma/debug            6.12.0
@prisma/engines          6.12.0
@prisma/engines-version  6.12.0-15.8047c96bbd92db98a2abc7c9323ce77c02c89dbc
@prisma/fetch-engine     6.12.0
@prisma/get-platform     6.12.0
jiti                     2.4.2
prisma                   6.12.0
```

## `C:\dev\sukaan-wt\node_modules` — **228 MB**

Four top-level entries: `prisma` 6.12.0, `@prisma/client` 6.12.0, `@prisma/engines` 6.12.0,
`jiti` 2.4.2. **This is the directory that captured the 13 worktrees** — not the `package.json`
above, which Node never read.

Reconstructing it, if that is ever wanted, is `npm install` in that directory with the
`package.json` above. Nothing in it was unique: it is an ordinary install of two published
packages at a floating range.

## Deleted, and proven on the side of the claim

All three removed: `node_modules` (228 MB), `package.json`, and `package-lock.json`. The lockfile
went with them because a lockfile for a deleted `package.json` is debris that invites an `npm ci`
in that directory, which would recreate the capture exactly.

**The claim is "the capture is gone", so the plant is a resolution attempt from a worktree that was
captured** — not a check that the files are absent, which would prove only that `Remove-Item` works.

| | |
|---|---|
| `b16-aa` (was resolving 6.12.0 through the parent) | **`MODULE_NOT_FOUND`** — fails loudly, which is the correct behaviour |
| `b25-lease` (has its own install) | **6.19.2**, from its own `node_modules`, unaffected |
| worktrees with no resolvable client now | **13** — exactly the set measured before the delete |

Those 13 run nothing until each installs, and that is the point: a worktree that has not installed
should say so rather than quietly resolve somebody else's Prisma. **No gate can now answer
differently in two directories because of this parent.**
