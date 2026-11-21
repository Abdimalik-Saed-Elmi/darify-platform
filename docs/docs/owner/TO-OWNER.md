# To the owner

21 November 2026, third run. Six sections. **Your three items are committed and the gate is green on
the branch that holds them. Nothing landed, and this time the reason is arithmetic you should see.**

---

## 1. Where we are

**API, `spike/b19-int` @ `fd21032` — pushed to origin for the first time.** Sixteen commits of work
that until today existed on one machine only. It is **16 commits ahead of
`origin/phase-0/boundaries` @ `f596ce6`**, which is a direct ancestor, so it would fast-forward.

**`spike/b23-excel` @ `ae2ad5a`**, pushed, 15 ahead of the same target — the gate and item Z.

**Web, `spike/b21-ui` @ `fc0d215`**, 87 ahead of `phase-0/screens`, and its worktree has **13
uncommitted entries** which are B's and R's web halves (section 4, decision 2).

**The gate on `spike/b19-int`, the tree that holds B, R and O/P:**

| part | result |
|---|---|
| `tsc --noEmit` | **0** |
| sharded whole suite | **`pass: true`** — 308/308 files, 3262 tests, 5 shards, all exit 0 **and** `success: true` |
| business-day, both zones | **0** — 7 files, 81 tests |
| the gate's both-ways proof | **3 of 3 plants caught**, U's signature included |
| 99 sheet-engine plants | **cannot run** — the sheet engine does not exist on this branch |

**What the green does not cover, and I will not let it pass as if it did:** `TIER2_INDEX_TEST_URL` is
unset and that worktree has no `.env`, so **all 30 `*.mongo.test.ts` files skip** — four of them files
in these very commits, including the suites written to prove B's redaction and R's single-writer
behaviour against a real mongod.

**The demo: not measured this run.**

---

## 2. What is next

| # | what | cost |
|---|---|---|
| 1 | **LAND B, R, O/P** — decision 1. The work is committed and clear; what is left is which commits may enter the target. | **one push, or hand-resolved conflicts** |
| 2 | **Commit the web halves** — decision 2. B's answer 2 and R's web screens are uncommitted. | **not measured** |
| 3 | **W's guard change** — your word was given at 06:30, still unbuilt. No longer a blocker for O/P (section 5). | **not measured** |
| 4 | **V and X** — the committed work has already partly built both; whether it matches your rulings as given is unchecked. | **not measured** |
| 5 | **S**, small, its own run. Then the money lane opens with **D**, and not before. | **not measured** |
| 6 | **J** — register the durable loop, stop it once with the off switch, show you the line. | **not measured** |

---

## 3. Landed

**Nothing landed on `phase-0/boundaries`. It is untouched at `f596ce6`.**

On your word — *"commit it in three commits and run the gate there"* — the work is committed on
`spike/b19-int`. **It is five commits, not three, because the tree held four items' work plus a
formatter run:**

| commit | item | files | diff |
|---|---|---|---|
| `9549a89` | **none** — `prisma format` churn | 1 | 154 +, 148 − |
| `4087f9d` | **B**, the reservation link | 11 | 849 +, 20 − |
| `8190022` | **R**, the building's owner | 33 | 2161 +, 82 − |
| `84ccf20` | **O/P**, the theme's API half | 7 | 546 +, 314 − |
| `19124bb` | **C's leftover** | 4 | 184 +, 56 − |

Your three are the three middle commits, in your order. **C was the fourth item in there:** the schema
comment on `tookRemainder` still carried the wording your 20:15 ruling overturned, left stale by C's
own commit `dd207bb`. It got its own commit because the only alternative was to mislabel it. The
formatter churn — 148 lines realigned across models no item here touches — is committed alone for the
same reason; `git diff -w` over it leaves exactly six blank lines, which is how I checked rather than
claimed it.

**The split is proved.** Two files carried hunks from more than one item (`schema.prisma` held B, R and
C at once; the route fixture held R and O/P). Every cumulative state was rebuilt from a fixed base and
the last required to equal the working file **byte for byte**; then all 52 files in the result were
checked identical to what I found, the commits checked to touch exactly those 52, and the worktree
checked clean. Method and the two traps:
`docs/findings/splitting-four-items-out-of-one-dirty-worktree.md`.

`fd21032` is my `ae2ad5a` cherry-picked — the branch carried **no gate at all**, its `npm test` still
the plain `vitest run` that item U made unanswerable.

---

## 4. Decisions waiting

**1. WHICH COMMITS MAY ENTER `phase-0/boundaries`. This is the whole of what is left.** The branch is
**16 commits** ahead of the target and only **three** are the items you ordered. The other thirteen are
`fd21032` (the gate), `19124bb` (C's leftover), `9549a89` (the formatter), and **ten commits that
predate this order entirely** — the env guard, item **C**, item **H**, the mask and its count, the
import cycle, the golden master, the page clock, the quota tool stage one, the named-link reservation,
and the schema for B and C. "Land B, R and O/P in that order" cannot be done by pushing this branch.

- **(a) RECOMMENDED: fast-forward the whole branch, on your word that those other thirteen may land.**
  **Cost: one push, seconds.** It is the only option that lands a coherent schema. **Why it needs your
  word: it lands items C and H, which you did not name here**, and I cannot judge their landing
  conditions — C's ruling and H's were separate decisions with separate conditions.
- **(b) Cherry-pick only B, R and O/P into the target.** **Cost: hand-resolved conflicts, not
  measured, and I do not recommend it.** Their schema hunks sit on top of the formatter commit and
  beside C's and H's fields; the three alone would give the target a schema missing what its own
  earlier items put there. A landing that typechecks on the spike and not in the target is worse than
  waiting.
- **(c) Land nothing until you have read the five commits.** **No cost.** Slowest, safest.
- **If left undecided:** the money lane stays shut and **D never starts**, which is your own sequence.

**2. THE WEB HALVES ARE UNCOMMITTED TOO — the same condition, on the other repository.** 13 entries in
`C:/dev/sukaan-wt/b13-land-web` on `spike/b21-ui`: **B's answer 2 is there, in your exact words** —
*"This is an offer, not a reservation; the unit may be taken until your deposit is recorded"* in
`app/reservation-link/[token]/page.tsx` — and so is **R's web half** (`BuildingOwnerField.tsx`,
`building-owner-types.ts`, `lib/building-owner.test.ts`, two new-building screens, `PersonSelect`, the
building form wizard). I touched none of it. **Your answer on decision 1 named the API worktree; I did
not extend it to this one on my own.**

- **(a) RECOMMENDED: the same treatment — commit it per item, then run the web guard.** **Cost: the
  split is not measured; the web guard run is not measured.**
- **(b)** You, or whoever was in that worktree, commits it. **No cost to me.**
- **If left undecided:** **B is half-landed by definition.** Answer 2 is the part a prospect actually
  reads, and it exists nowhere committed.

**3. Should the gate run against a real mongod before anything lands?** All 30 mongo suites skipped,
four of them in these commits. **(a) RECOMMENDED: one gate run with `TIER2_INDEX_TEST_URL` set, one
mongod, before the landing. Cost: not measured — and your own one-mongod-per-agent finding says it
must be one mongod to that run alone.** **If left undecided:** B's redaction and R's single-writer
behaviour land proved only by their non-mongo tests.

**4. When the invitation e-mail cannot be sent, may a company administrator be handed the link?**
Unchanged. While the link comes back in the response — and it does, because platform e-mail is
unconfigured — an administrator reaches an owner's login in two calls. **(b) RECOMMENDED, but only
together with configuring platform e-mail: estimated half a day, not measured.**

**5. How far does "an administrator does not type an owner's password" reach?** Not to **creation**
(four screens, "at birth, never after") and not to **HRM**, verified bounded to logins it created
itself. Both are working screens, so I have touched neither. **Cost: not measured.**

**6. The rent-ledger import** (asked 19 November, five runs without moving). Leave it, remove it, or
keep it as pre-fill only? **Cost: not measured.**

**7. The web half of item Z, tickets 01–04** (five runs without moving). There is no screen for any of
01 to 04; tickets 01 and 03 do say "from the Buildings screen", so it is unmet rather than descoped by
me.

**L, the FIXED management fee** — deferred by you; you rule before K reaches the lane. Blocks nothing
today.

---

## 5. Found, not fixed

- **`git status` is not an authority on whether a file matches HEAD.** O/P's fixture hunk swaps
  `#000000` for `#2563eb` — **the same length** — so the file's size never moved and a fast write left
  the mtime inside the tick git's index had already recorded. `git add` staged nothing and `git status`
  reported a clean tree **while the bytes differed from HEAD**, and `git update-index --really-refresh`
  did not fix it. This is the **fifth member of the family you named**: a tool answering from a cache
  instead of from the content.
- **My first split was silently wrong, and only the verification caught it.** Hunks were numbered
  against `HEAD`, so the first commit shifted every later number and **B's commit swallowed R's and
  C's schema changes**. The tree was right and the worktree clean, so nothing looked wrong — only the
  attribution, which was the entire job. Reset and redone against a fixed base.
- **"Reviewed twice" is still not shown.** The queue says R was reviewed twice. An uncommitted diff
  could not show that and a committed one cannot either. I have not re-reviewed it, and the gate that
  cleared it is mine and still reviewed by nobody.
- **W is no longer a blocker for O/P, and I had that wrong this morning.** O/P deletes
  `ThemeColors.Controller.ts`, and I reported that W would plausibly have to go first. It does not:
  the file was **dead** — nothing imported it, which I checked — and `company-theme-audit.test.ts` now
  asserts it does not exist, so it cannot come back quietly. W's ruling concerns the guard refusing an
  **agent's** deletion of a pinned file, and this deletion was already in the tree when I found it. W
  stays authorised and unbuilt.
- **U's cause is contained, not removed.** `detached-promises.test.ts` still re-scans every source file
  ten times; it now does so alone, costing 44.7 s of the run's 329.
- **An owner's e-mail address is still writable by an administrator**, and the invitation route mails
  the link to whatever address is on the row. Same family as decision 4.
- **The local `phase-0/boundaries` is 245 commits behind `origin/`** and its worktree is dirty. It is
  what made me report "259" for days. Not reset: resetting a branch somebody may be mid-way through is
  not a tidy-up.

---

## 6. What only the owner can supply

- **Whether items C and H may land.** Decision 1 turns on it, and no agent can read their conditions
  out of a commit message.
- **Whose work the web worktree's 13 entries are, and whether they were finished.** Decision 2.
- **A mongod for the gate**, if B's and R's mongo suites are to run before anything lands.
- **Platform e-mail (Resend, and the CREDENTIALS template).** Decides decision 4.
- **The five still-live runbook steps** on the leaked database credentials in the predecessor
  repository's history (ADR-047(a), ADR-049 U13).
- **Whether the demo should be running**, and on what.
