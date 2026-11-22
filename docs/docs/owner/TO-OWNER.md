# To the owner

22 November 2026, fifth run. Six sections. **Both halves of B and R are now committed. The API landed
this morning at `fd21032`; the web half went in this evening on your word — three commits, the guard
green. Two things are still not proved, and the web branch exists only on this machine.**

---

## 1. Where we are

**API: `origin/phase-0/boundaries` @ `fd21032`.** Fast-forwarded from `f596ce6` on your word — 16
commits, 88 files, 10,015 insertions, 630 deletions, no force, no merge. Verified by asking the remote
with `git ls-remote`, not by trusting a local ref.

**Web: `spike/b21-ui` @ `94cbed3`**, 90 commits ahead of `origin/phase-0/screens` @ `980bfa1`. The 13
uncommitted entries are gone: **three commits, split by item.** By this project's own rule web work
lands by staying on its work branch — the screens ref is the guard's fixed point and is never pushed
to — so **this is the landing, and B is no longer half-landed.**

**But `spike/b21-ui` has no upstream and is not on `origin` at all.** 90 commits of web work, including
tonight's three, exist on this machine and nowhere else. The API side is pushed; this is not. I did not
create a remote branch on my own judgement (decision 3).

| gate | result |
|---|---|
| web diff guard, baseline `origin/phase-0/screens` | **`diff-guard: OK`**, exit 0 |
| colour-layer self-test | **30/30**, 547 token references, 0 refused |
| web suite | **125/125 tests, 46/46 suites — `success: true` *and* exit 0** |
| `lib/building-owner.test.ts`, new | **7/7, and proved both ways** — 2 plants caught, file restored to blob `c8b21ca` |
| `npx tsc --noEmit` | **exits 2 — and not because of this work.** 0 errors in source; every error is in a generated file (section 5) |
| API gate, on the tree now at `fd21032` | unchanged from this morning: tsc 0, suite `pass: true` 308/308 files, 3262 tests |

**The two holes in the API's green are exactly where they were. Neither is closed by tonight:**

- **All 30 `*.mongo.test.ts` files still skip.** `TIER2_INDEX_TEST_URL` is not set. Four are files in
  those commits, including the suites written to prove **B's redaction** and **R's single-writer
  behaviour** against a real mongod (decision 2).
- **"Reviewed twice" is still shown by nothing.** The queue says R was reviewed twice. An uncommitted
  diff could not show it, a committed one cannot, and landing it has not either.

**`spike/b23-excel` @ `ae2ad5a` (item Z) is still out of fast-forward** — 16 ahead, 16 behind. `git
cherry` calls one of its commits already applied and the other fifteen genuinely new. Not rebased: it
is pushed (decision 1).

---

## 2. What is next

| # | what | cost |
|---|---|---|
| 1 | **Rebase `spike/b23-excel`** onto the new target so item Z can land — decision 1. | **not measured**; `schema.prisma` touched on both sides |
| 2 | **A gate run against a real mongod** — decision 2. | **one line and one gate run** — a mongod is already up here |
| 3 | **Push `spike/b21-ui` to `origin`** so the web work exists in more than one place — decision 3. | **one push**, ~90 commits, a new remote branch |
| 4 | **W's guard change** — your word was given 19 Nov 06:30, still unbuilt. Not a blocker now. | **not measured** |
| 5 | **V and X** — the landed work already partly built both; whether it matches your rulings is unchecked. | **not measured** |
| 6 | **S**, small, its own run. **Then the money lane opens with D** — the condition you set is met. | **not measured** |
| 7 | **J** — register the durable loop, stop it once with the off switch, show you the line. | **not measured** |

---

## 3. Landed

**API — `f596ce6..fd21032` on `origin/phase-0/boundaries`**, 16 commits. Your three items plus
thirteen; the table is unchanged from this morning's page. **Items C and H landed on your word, not on
a verdict of their own** — you named the branch, not those items, and the costs were in yesterday's
decision 1.

**Web — three commits on `spike/b21-ui`, tonight, author-only and zero attribution lines:**

| commit | item | files | diff |
|---|---|---|---|
| `1e388c7` | **R's web half** | 8 | 506 +, 8 − |
| `16388bb` | **B's web half** | 1 | 6 +, 5 − |
| `94cbed3` | **mine**, deliberately separate | 2 | 6 +, 3 − |

**R's web half.** The owner field, required, searched across the whole company, with "This company
owns it" as one click. `OWNER_ON_FORM` is the one map that decides whether the field is **rendered**,
whether a save is **refused** without it and whether the attach body **carries** it — those three were
separate once and two of them disagreed. The association is false in that map for a reason that is a
fact about the API rather than a preference: its attach schema is `.strict()`, so a key its service
cannot yet write would turn an attach that works today into a 400. **Two of the three doors are
built** — `/associations/new-building` and `/real-estate/new-building`, each inside a folder whose
layout already carries `ModuleGuard`, so off means gone for a typed URL too. **This closes the plan's
first fault:** a company that bought Association Management alone could previously register a building
only by walking through a product it had not bought.

**B's web half.** Your answer 2, word for word, in the paragraph the previous author had marked *"LEFT
EMPTY ON PURPOSE (18 November 2026)"* pending your ruling, in the exact spot that comment named. One
sentence and no second one.

**The split needed no hunk surgery, and I checked rather than assumed.** B and R are file-disjoint
here, unlike the API side where two files carried hunks from more than one item — so whole files were
staged and the error that bit the API split could not occur. A manifest of all 13 entries' blob hashes
was taken before the first commit and compared with `HEAD` after the last: **eleven match byte for
byte, and the two that differ are exactly the two files `94cbed3` touches.** At `1e388c7` both still
carried their inherited blobs. **The inherited work is in the history unaltered; my own change is
isolated and attributable.**

---

## 4. Decisions waiting

**1. `spike/b23-excel` no longer fast-forwards — may I rebase it?** Unchanged. Item Z's fifteen commits
are on it and the landing put the target 16 commits in front of its merge-base. **(a) RECOMMENDED:
rebase onto `fd21032`, then run its gate.** `git cherry` says only the gate commit duplicates. **Cost:
not measured — `prisma/schema.prisma` is edited on both sides, so expect conflicts I would resolve by
hand.** **Why it needs your word:** that branch is **pushed**, so a rebase rewrites a shared ref and
anyone tracking it gets a forced update. **(b)** Merge the target into it — no rewrite, costs a merge
commit and the same conflicts. **(c)** Leave it; Z lands later and pays more. **If left undecided:
item Z cannot land at all.**

**2. Should a gate run against a real mongod now?** Unchanged, and tonight did not touch it: the web
suite has no mongo half. All 30 mongo suites skip; four are files in the landed commits. **(a)
RECOMMENDED: one gate run with `TIER2_INDEX_TEST_URL` set and one mongod to that run alone** — your own
one-mongod-per-agent finding requires the exclusivity. **Cost: one line and one gate run.** A mongod is
already listening on `127.0.0.1:27017`, replica set `rs0`, primary, which is what those suites need.
**If left undecided:** B's redaction and R's single-writer behaviour stay proved by their non-mongo
tests only, which is a weaker claim than the queue implies.

**3. May `spike/b21-ui` be pushed to `origin`?** New, and it is the one thing tonight's work does not
settle. Ninety commits of web work — every screen on this branch, plus B's and R's halves — exist on
**this machine only**. There is no `origin/spike/b21-ui`. **(a) RECOMMENDED: push it as a new remote
branch.** **Cost: one push.** It is not a landing and it touches no shared ref: `origin/phase-0/screens`
stays exactly where it is, so the guard's fixed point is untouched. **Why it needs your word at all:**
it creates a branch on the remote that was not there before, and publishing is yours to authorise, not
mine to assume. **(b)** Leave it local. **If left undecided:** a disk failure costs ninety commits, and
nobody but this machine can see R's or B's web half.

**4. When the invitation e-mail cannot be sent, may a company administrator be handed the link?**
Unchanged, and a question about **landed** code. While the link comes back in the response — and it
does, because platform e-mail is unconfigured — an administrator reaches an owner's login in two calls.
**(b) RECOMMENDED, but only together with configuring platform e-mail: estimated half a day, not
measured.**

**5. How far does "an administrator does not type an owner's password" reach?** Not to **creation**
(four screens, "at birth, never after") and not to **HRM**, verified bounded to logins it created
itself. Both are working screens, so I have touched neither. **Cost: not measured.**

**6. The rent-ledger import** (asked 19 November, seven runs without moving). Leave it, remove it, or
keep it as pre-fill only? **Cost: not measured.**

**7. The web half of item Z, tickets 01–04** (seven runs without moving). There is no screen for any of
01 to 04; tickets 01 and 03 do say "from the Buildings screen", so it is unmet rather than descoped by
me. **Still behind decision 1.**

**L, the FIXED management fee** — deferred by you; you rule before K reaches the lane. Blocks nothing
today.

---

## 5. Found, not fixed

- **The web typecheck gate cannot answer, and its own allowlist says the hole is closed.** `npx tsc
  --noEmit` exits **2** on a clean tree. Next 16.2.1 regenerates the gitignored `next-env.d.ts`
  containing `import "./.next/dev/types/routes.d.ts";`, and that generated file uses syntax tsc 5.9.3
  cannot parse. The declared remedy in `harness/allowlist.json` is `tsconfig.json`'s
  `exclude: [".next"]`, reasoned *"any dev server could break the gate"* — but **`exclude` only filters
  `include` globs and cannot keep out a file that is imported.** `tsc --explainFiles` says it plainly:
  *"Imported via "./.next/dev/types/routes.d.ts" from file 'next-env.d.ts'"*. **0 errors in source, and
  the filtering that establishes that is mine, not the gate's.** The entry asserting otherwise is the
  dangerous part. Not fixed: the remedy touches a file the guard holds under a declared reason that
  would have to change with it.
- **Four of the "13 uncommitted entries" were never changes.** `PersonSelect.tsx`,
  `businesses-parts.tsx`, `businesses-types.ts` and `buildings/new/page.tsx` are **byte-identical to
  `HEAD`** — `git hash-object` on each returns the `HEAD` blob exactly. They were line-ending noise held
  open by stale stat info, and **this page has been counting them as work for days.** The real figure
  was **9 files, not 13**. Same family as the entry below, from the other direction: there `git status`
  said clean while the bytes differed; here it says modified while they do not.
- **`git status` is not an authority on whether a file matches `HEAD`.** O/P's fixture hunk swapped
  `#000000` for `#2563eb` — the same length — so the size never moved and a fast write left the mtime
  inside the tick git's index had recorded. `git add` staged nothing and `git status` reported clean
  **while the bytes differed from `HEAD`**.
- **Two comments described a third door that does not exist.** Both named `?for=pm|assoc|sales` as an
  entry point. Nothing reads a query parameter — `buildings/new/page.tsx` renders the wizard with no
  door. Corrected in `94cbed3`, as its own commit after the two item commits, so the inherited work is
  in the history as written. **Building the third door was not asked for and I did not build it.**
- **The gate that authorised the API landing is mine and reviewed by nobody.** It decided whether
  10,015 insertions could enter the branch. Three mechanical plants are evidence; they are not a second
  pair of eyes. Unchanged, and the landing made it matter more rather than less.
- **The local `phase-0/boundaries` is 261 commits behind `origin/`**, with a dirty worktree in
  `C:/dev/sukaan-wt/b11-s4`. Not reset: resetting a branch somebody may be mid-way through is not a
  tidy-up.
- **U's cause is contained, not removed.** `detached-promises.test.ts` still re-scans every source file
  ten times; it now does so alone, costing 44.7 s of the run's 329.
- **An owner's e-mail address is still writable by an administrator**, and the invitation route mails
  the link to whatever address is on the row. Same family as decision 4. Landed.
- **Something holds port 8080 and does not answer HTTP.** Six seconds, no response. Not killed, not
  called the demo.

---

## 6. What only the owner can supply

- **Whether `spike/b23-excel` may be rewritten.** Decision 1. It is pushed; I will not force a shared
  ref on my own judgement.
- **A mongod**, if B's and R's mongo suites are to be proved rather than skipped. Decision 2.
- **Whether the web branch may be published to `origin`.** Decision 3. Ninety commits are on one disk.
- **The word that opens the money lane with D.** The condition you set for it is met.
- **Platform e-mail (Resend, and the CREDENTIALS template).** Decides decision 4.
- **The five still-live runbook steps** on the leaked database credentials in the predecessor
  repository's history (ADR-047(a), ADR-049 U13).
- **Whether the demo should be running**, and on what.
