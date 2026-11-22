# To the owner

22 November 2026, fourth run. Six sections. **The whole branch landed. `phase-0/boundaries` is at
`fd21032` and carries B, R and O/P. Two things the landing does not cover are named below, and one
other branch was knocked out of fast-forward by it.**

---

## 1. Where we are

**`origin/phase-0/boundaries` @ `fd21032`.** Fast-forwarded from `f596ce6` on your word — **16
commits, 88 files, 10,015 insertions, 630 deletions**, no force, no merge commit. Verified afterwards
by asking the remote with `git ls-remote`, not by trusting a local ref.

**The gate's green applies to the target unchanged, and was not re-run to say so.** The target's tree
and the gated tree are the same object, `871be50e`. Re-running would have tested identical bytes
twice. This is the one case where *not* re-running is the stronger claim.

| part | result on that tree |
|---|---|
| `tsc --noEmit` | **0** |
| sharded whole suite | **`pass: true`** — 308/308 files, 3262 tests, 5 shards, all exit 0 **and** `success: true` |
| business-day, both zones | **0** — 7 files, 81 tests |
| the gate's both-ways proof | **3 of 3 plants caught**, U's signature included |
| 99 sheet-engine plants | **cannot run** — the sheet engine is on `spike/b23-excel`, not here |

**Two holes in that green, and I will not let either pass as covered:**

- **All 30 `*.mongo.test.ts` files skip.** `TIER2_INDEX_TEST_URL` is not set. Four of them are
  files in these commits, including the suites written to prove **B's redaction** and **R's
  single-writer behaviour** against a real mongod. Those two behaviours are now **landed, proved by
  their non-mongo tests only** (decision 2).
- **"Reviewed twice" is shown by nothing.** The queue says R was reviewed twice. An uncommitted diff
  could not show it, a committed one could not, and landing it has not either.

**`spike/b23-excel` @ `ae2ad5a` (item Z) was knocked out of fast-forward by this landing** — **16
ahead, 16 behind**, because the gate reached the target as a cherry-pick with a different SHA. Measured
by patch-id, `git cherry` calls exactly **one** of its commits already applied (the gate) and the other
**fifteen** genuinely new, so a rebase should drop the duplicate and keep Z's work. I did not rebase
it: that branch is pushed and rebasing a shared ref is not a tidy-up (decision 1).

**Web, `spike/b21-ui` @ `fc0d215`**, 87 ahead of `phase-0/screens`, with **13 uncommitted entries** —
B's answer 2 and R's web half. Untouched (decision 3).

**The demo is not up.** Something holds port 8080 and **does not answer HTTP** — six seconds, no
response. I did not kill it; I am not calling it the demo either.

---

## 2. What is next

| # | what | cost |
|---|---|---|
| 1 | **Rebase `spike/b23-excel`** onto the new target so item Z can land — decision 1. | **not measured**; `schema.prisma` is touched on both sides |
| 2 | **A gate run against a real mongod** — decision 2. The two behaviours it would prove are already landed. | **not measured** |
| 3 | **Commit the web halves** — decision 3. **B is half-landed until this happens:** answer 2 is the line a prospect reads. | **not measured** |
| 4 | **W's guard change** — your word was given 19 Nov 06:30, still unbuilt. Not a blocker for anything now. | **not measured** |
| 5 | **V and X** — the landed work has already partly built both; whether it matches your rulings as given is unchecked. | **not measured** |
| 6 | **S**, small, its own run. **Then the money lane opens with D** — the condition you set for it is now met. | **not measured** |
| 7 | **J** — register the durable loop, stop it once with the off switch, show you the line. | **not measured** |

---

## 3. Landed

**`f596ce6..fd21032` on `origin/phase-0/boundaries`.** Your three items, in your order, plus thirteen:

| commit | item | files | diff |
|---|---|---|---|
| `4087f9d` | **B**, the reservation link | 11 | 849 +, 20 − |
| `8190022` | **R**, the building's owner | 33 | 2161 +, 82 − |
| `84ccf20` | **O/P**, the theme's API half | 7 | 546 +, 314 − |
| `19124bb` | **C's leftover** | 4 | 184 +, 56 − |
| `9549a89` | **none** — `prisma format` churn | 1 | 154 +, 148 − |
| `fd21032` | the sharded whole-suite gate (my `ae2ad5a`, cherry-picked) | — | — |
| ten more | predating this order — the env guard, **item C**, **item H**, the mask and its count, the import cycle, the golden master, the page clock, the quota tool stage one, the named-link reservation, the schema for B and C | — | — |

**Items C and H landed on your word, not on a verdict of their own.** You named the branch, not those
items, and I could not read their landing conditions out of a commit message. The costs were in
yesterday's decision 1 and you chose them — so this is recorded as your decision, not my assumption.

Before the push: a fresh fetch, the target confirmed a **direct ancestor**, a clean worktree, and all
sixteen messages checked to carry **your name alone, zero attribution lines**. The split that produced
the middle three was proved rather than asserted — two files carried hunks from more than one item,
every cumulative state was rebuilt from a fixed base and the last required to equal the working file
byte for byte. Method and the two traps that would have produced a wrong result looking right:
`docs/findings/splitting-four-items-out-of-one-dirty-worktree.md`.

---

## 4. Decisions waiting

**1. `spike/b23-excel` no longer fast-forwards — may I rebase it?** Item Z's fifteen commits are on it
and this landing put the target 16 commits in front of its merge-base. **(a) RECOMMENDED: rebase it
onto `fd21032`, then run its gate.** `git cherry` says only the gate commit duplicates, so the fifteen
should replay. **Cost: not measured — `prisma/schema.prisma` is edited on both sides, so expect
conflicts I would resolve by hand.** **Why it needs your word:** that branch is **pushed**, so a
rebase rewrites a shared ref and anyone tracking it gets a forced update. **(b)** Merge the target into
it instead — no rewrite, keeps every SHA, costs a merge commit and a conflict resolution anyway. **(c)**
Leave it; Z lands later and pays more. **If left undecided:** **item Z cannot land at all.**

**2. Should a gate run against a real mongod now?** This was yesterday's decision 3 and the landing
went ahead without it, so the question has changed shape: it is no longer "before landing" but
**"what is already on the branch unproved"**. All 30 mongo suites skip; four are files in these
commits. **(a) RECOMMENDED: one gate run with `TIER2_INDEX_TEST_URL` set and one mongod to that run
alone** — your own one-mongod-per-agent finding requires the exclusivity. **Cost: cheaper than I said.
A mongod is already running on this machine** — `127.0.0.1:27017`, replica set `rs0`, primary, which
is what those suites need; `b15-int` has a `.env` and the one line missing from it is
`TIER2_INDEX_TEST_URL`. So the cost is one line and one gate run, not a setup.
**If left undecided:** B's redaction and R's single-writer behaviour stay landed on their non-mongo
tests, which is a weaker claim than the queue currently implies.

**3. The web halves are still uncommitted — the same treatment, on the other repository?** 13 entries
in `C:/dev/sukaan-wt/b13-land-web` on `spike/b21-ui`: **B's answer 2 in your exact words** — *"This is
an offer, not a reservation; the unit may be taken until your deposit is recorded"* in
`app/reservation-link/[token]/page.tsx` — and **R's web half** (`BuildingOwnerField.tsx`,
`building-owner-types.ts`, `lib/building-owner.test.ts`, two new-building screens, `PersonSelect`, the
building form wizard). I have touched none of it. **Your word yesterday named the API worktree and
your word today named the API branch; I did not extend either to this repository.**

- **(a) RECOMMENDED: commit it per item, then run the web guard.** **Cost: the split is not measured;
  the web guard run is not measured.**
- **(b)** You, or whoever was in that worktree, commits it. **No cost to me.**
- **If left undecided:** **B is half-landed by definition.** The API half is on the branch; the
  sentence a prospect actually reads exists nowhere committed.

**4. When the invitation e-mail cannot be sent, may a company administrator be handed the link?**
Unchanged, and it is now a question about **landed** code. While the link comes back in the response —
and it does, because platform e-mail is unconfigured — an administrator reaches an owner's login in
two calls. **(b) RECOMMENDED, but only together with configuring platform e-mail: estimated half a
day, not measured.**

**5. How far does "an administrator does not type an owner's password" reach?** Not to **creation**
(four screens, "at birth, never after") and not to **HRM**, verified bounded to logins it created
itself. Both are working screens, so I have touched neither. **Cost: not measured.**

**6. The rent-ledger import** (asked 19 November, six runs without moving). Leave it, remove it, or
keep it as pre-fill only? **Cost: not measured.**

**7. The web half of item Z, tickets 01–04** (six runs without moving). There is no screen for any of
01 to 04; tickets 01 and 03 do say "from the Buildings screen", so it is unmet rather than descoped by
me. **Now also behind decision 1.**

**L, the FIXED management fee** — deferred by you; you rule before K reaches the lane. Blocks nothing
today.

---

## 5. Found, not fixed

- **The money lane's condition is met, and I have not opened it.** Your sequence was "land what the
  gate clears, then D". It is landed. I stopped here because D is the biggest re-key in the queue and
  it is a money change, which is on your still-ask-me list. **It is waiting on one word, not on work.**
- **The gate that authorised this landing is mine and reviewed by nobody.** It decided whether 10,015
  insertions could enter the branch. Three mechanical plants are evidence; they are not a second pair
  of eyes. This is the same line as yesterday, and the landing made it matter more rather than less.
- **`git status` is not an authority on whether a file matches HEAD.** O/P's fixture hunk swaps
  `#000000` for `#2563eb` — **the same length** — so the size never moved and a fast write left the
  mtime inside the tick git's index had recorded. `git add` staged nothing and `git status` reported a
  clean tree **while the bytes differed from HEAD**; `git update-index --really-refresh` did not fix
  it. **Fifth member of the family you named**: a tool answering from a cache instead of the content.
- **My first split was silently wrong and only the verification caught it.** Hunks numbered against
  `HEAD`, so the first commit shifted every later number and **B's commit swallowed R's and C's schema
  changes**. The tree was right and the worktree clean, so nothing looked wrong — only the
  attribution, which was the entire job.
- **The local `phase-0/boundaries` is now 261 commits behind `origin/`**, up from 245, with a dirty
  worktree in `C:/dev/sukaan-wt/b11-s4`. The landing made it worse. Not reset: resetting a branch
  somebody may be mid-way through is not a tidy-up.
- **U's cause is contained, not removed.** `detached-promises.test.ts` still re-scans every source file
  ten times; it now does so alone, costing 44.7 s of the run's 329.
- **An owner's e-mail address is still writable by an administrator**, and the invitation route mails
  the link to whatever address is on the row. Same family as decision 4. **Landed, as of today.**
- **Something holds port 8080 and does not answer HTTP.** Six seconds, no response. Not killed, not
  called the demo.

---

## 6. What only the owner can supply

- **Whether `spike/b23-excel` may be rewritten.** Decision 1. It is pushed; I will not force a shared
  ref on my own judgement.
- **A mongod**, if B's and R's mongo suites are to be proved rather than skipped. Decision 2.
- **Whose work the web worktree's 13 entries are, and whether they were finished.** Decision 3.
- **The word that opens the money lane with D.** The condition you set for it is met.
- **Platform e-mail (Resend, and the CREDENTIALS template).** Decides decision 4.
- **The five still-live runbook steps** on the leaked database credentials in the predecessor
  repository's history (ADR-047(a), ADR-049 U13).
- **Whether the demo should be running**, and on what.
