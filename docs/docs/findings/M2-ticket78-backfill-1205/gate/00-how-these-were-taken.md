# The coverage figures, and how the refs were set aside

`coverage-across-refs.mjs` walks **both** `refs/heads` **and** `refs/remotes/origin`, so deleting a
local branch does nothing while it is pushed. Two workers walked into that twice in one day: the
figure came out right and the method was wrong, which is worse. So **both** figures below were
taken in a **throwaway single-branch clone**, which is the only arrangement where "main alone"
means main alone:

```
git -c core.longpaths=true clone --single-branch --branch main --no-tags \
    C:/dev/darify-platform C:/dev/t78-gate
cd C:/dev/t78-gate && git for-each-ref --format='%(refname)' refs/heads refs/remotes/origin
  refs/heads/main
  refs/remotes/origin/HEAD
  refs/remotes/origin/main            <- three refs, all of them main
node scripts/coverage-across-refs.mjs            exit 0   -> 01-coverage-main-alone.txt
```

Then **this branch and nothing else** was fetched into that same clone, **and checked out** — the
gate reads `scripts/held-routes.json` and `scripts/owner-ruled-differences.json` from the WORKING
TREE, not per ref, so measuring a hold release means checking the branch out and not merely
fetching it (measured: fetched-but-not-checked-out still reported `4 of 4 listed` and COVERED 448):

```
git fetch C:/dev/darify-platform fix/78-normalise-optional-fields:refs/heads/fix/78-normalise-optional-fields
git checkout fix/78-normalise-optional-fields
node scripts/coverage-across-refs.mjs            exit 0   -> 02-coverage-with-ticket-78.txt
```

| | main alone (`f60fd473`) | with this branch (`77857e13`) |
|---|---|---|
| DISTINCT routes in any committed report | 452 | 452 |
| **ANSWERING IDENTICALLY** | 443 | **444** |
| agreed only on a 5xx (excluded) | 2 | 2 |
| **owner-ruled counted** | **9** of 9 | **8** of 9 |
| **held on fix tickets (excluded)** | **4** of 4 | **3** of 3 |
| **COVERED** | **448** | **449** |

**The delta is +1, and every part of it is attributed.**

- **+1 held released.** `/api/v1/admin/reports/occupancy-vacancy` comes out of
  `scripts/held-routes.json`: ticket 77 / cause F11 is fixed, and the occupancy routes agree
  **49 of 49** on both engines (`../affected-lane/arm-d-backfill-and-fix/`).
- **+1 identical, −1 owner-ruled, net 0.**
  `/api/v1/admin/reports/communication/sms-by-building` stops needing its issue-#32 ruling: it
  answered **500 on MongoDB against 200 on PostgreSQL** and now answers **200 on both**, so it
  counts as ANSWERING IDENTICALLY instead of as owner-ruled. The ruling itself is **not** retired
  in this change — only the owner retires one — but the gate counts a ruling only where the route
  is not already serving, so the number moves whether or not the entry does.

**The remaining 3 are the suppliers trio, all ticket 64**, and a sibling worker is on them.

`node scripts/check-route-claims-have-reports.mjs` → **exit 0**, verdict `pass`,
36 of 36 claims backed, 710 documents scanned (`03-claims-gate.txt`).
