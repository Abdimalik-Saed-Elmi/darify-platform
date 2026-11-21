# To the owner

21 November 2026, second run. Six sections. **U is clean and the gate is green. Nothing landed, and
the reason is not the gate.**

---

## 1. Where we are

**API: `spike/b23-excel` @ `ae2ad5a`**, pushed. **15 commits ahead of `origin/phase-0/boundaries` @
`f596ce6`**, which is a direct ancestor, so it would fast-forward.

> **A correction to my own reporting.** This file has said for days "259 commits ahead of
> `phase-0/boundaries` @ `fcf7f55`". That was measured against the **stale local ref**, which sits 245
> commits behind `origin/`. The real distance is **15**. I overstated the unlanded work about
> seventeen times, in my own words, for days. The web figure had the same fault: **87**, not 115.

**Web: `spike/b21-ui` @ `fc0d215`**, 87 ahead of `phase-0/screens` — and its worktree has
**uncommitted work in it** (section 4).

**The gate, on the `spike/b23-excel` tree, all four parts:** tsc **0**; business-day **0** in both
zones; **99 of 99 plants** caught with every file restored byte-identical; and the sharded suite
**green in both channels — 314/314 files, 3297 tests, exit 0, JSON agrees**. That last line has not
been true since 19 November.

**The demo: not measured this run.** I have not started it and will not say it is up.

---

## 2. What is next

| # | what | cost |
|---|---|---|
| 1 | ~~Explain U~~ **DONE.** Mechanism proved, instance attributed, your two rulings built. | done |
| 2 | ~~Run the full gate~~ **DONE AND GREEN** (above). | measured: 50 minutes |
| 3 | **Land B, R, O/P's API half** — **STOPPED, the condition is false.** Section 4. | **not measured** |
| 4 | **W's guard change** — your word was given at 06:30, so it is work, not a question. It may also be a prerequisite: O/P's half **deletes** a file, and W is exactly the guard that cannot be told about a deletion. | **not measured** |
| 5 | **V and X** — and see section 4: the uncommitted work has **already partly built both**. | **not measured** |
| 6 | **S**, small, its own run. Then the money lane opens with **D**, and not before. | **not measured** |
| 7 | **J** — register the durable loop, then stop it once with the off switch and show you the line. | **not measured** |

---

## 3. Landed

**Nothing landed on `phase-0/boundaries`. It is untouched at `f596ce6`.**

On the spike, pushed to `spike/b23-excel`:

- **`ae2ad5a` — the sharded whole-suite gate**, on your two rulings. `scripts/suite-shards.js` runs
  the shards one at a time, each with **both** reporters, and applies your two-way rule **per shard**.
  Nothing patched; no verdict relaxed. `scripts/prove-suite-shards.js` is committed beside it and
  proves it both ways — three plants, all caught, every victim restored byte-identically, including
  **an unhandled rejection caught by the exit code alone**, which is U's own signature.
- **`bbb6ca2` — your question-5 ruling** (an administrator does not type an owner's password), from
  the earlier run.

**What "give detached-promises its own shard" bought, measured:** isolated, that file's assertion time
falls from **108.1s to 41s**. The contention was inflating it 2.6 times, so it was both the cause and
a victim of the starvation. The sharded run costs **310.6s** against the old 248.5s — 62 seconds more
wall clock for a verdict that is now true.

---

## 4. Decisions waiting

**1. B, R and O/P's API half are UNCOMMITTED work on another branch, and the gate never saw them.**
All three exist — and none is committed. They are **39 files modified (1,841 insertions, 620
deletions) and 13 new files**, sitting as working-tree changes in `C:/dev/sukaan-wt/b15-int` on
`spike/b19-int`, modified 18 and 19 November. The green gate ran on `spike/b23-excel`, which contains
**none** of it. **A gate clears the tree it ran on.** Full account:
`docs/findings/B-R-and-OP-are-uncommitted-and-the-gate-never-saw-them.md`. The files identify
themselves — `building-owner.ts` cites your ruling of 18 November 21:10 section 5, and
`log-redaction.ts` cites your 20:15 section 2.1, *"nobody needs to read a one-time URL back out of a
log"*.

- **(a) RECOMMENDED: I commit it where it stands, in three commits, one per item, then run the full
  gate on `spike/b19-int`, then land in your order.** **Cost: the gate run is measured at about 50
  minutes; splitting ~2,500 lines into three honest commits is not measured.** **Why it needs your
  word and not just mine: the work is not mine.** The commits would carry your name, I did not write
  the code, and I cannot tell from the tree whether it was finished or abandoned mid-thought. The
  queue says R was "reviewed twice", which I cannot verify from an uncommitted diff.
- **(b)** You, or whoever was in that worktree, commits it and I take it from there. **No cost to
  me.** Safest, slowest.
- **(c)** Treat it as lost and rebuild from the rulings. **Cost: days, not measured.** I do not
  recommend it — the work looks complete and cites your rulings correctly.
- **If left undecided:** **nothing lands, so the money lane never opens and D never starts.** That is
  your own sequence, and it is now blocked on this one answer rather than on the gate.

**Two things to weigh inside (a), because neither is mine to settle:**

- **O/P's half DELETES `ThemeColors.Controller.ts`.** By **W's own ruling** the diff guard cannot be
  told about a deletion, and the fix is the declared `deleted` list. So this landing plausibly needs
  **W built first**. W is authorised and unbuilt.
- **It has already partly built V and X**, which the queue still lists as "next":
  `pdf-settings-colour-boundary.test.ts` is V's boundary refusal, and the deleted controller is X's
  "two doors to a colour nobody measured". **Whether it matches your rulings as given has not been
  checked** — the rulings came on 19 November; the code was written on the 18th and 19th.

**2. When the invitation e-mail cannot be sent, may a company administrator be handed the link?**
Unchanged, and still the question that decides whether yesterday's narrowing means anything. While
the link comes back in the response — and it does, because platform e-mail is unconfigured — an
administrator reaches an owner's login in two calls without touching the PUT at all. **(b)
RECOMMENDED, but only together with configuring platform e-mail: estimated half a day, not measured.**
**If left undecided:** the narrowing is real but walkable, and I will keep saying so rather than
reporting the hole as closed.

**3. How far does "an administrator does not type an owner's password" reach?** Not to **creation**
(four screens still let an administrator type a new owner's password — "at birth, never after") and
not to **HRM** (`PUT /admin/hrm/staff/:employeeId`, verified bounded to logins it created itself).
Both are working screens, so I have touched neither. **Cost: not measured.** **If left undecided:**
nothing breaks; the rule is narrower than its name, and that is now written down.

**4. The rent-ledger import** (asked 19 November, four runs without moving). Money arrives by
spreadsheet: `ImportRentLedgerButton` pre-fills the bulk-record-payment screen and a human presses
Record. Leave it, remove it, or keep it as pre-fill only? **Cost: not measured.**

**5. The web half of item Z, tickets 01–04** (four runs without moving). There is no screen for any of
01 to 04; tickets 01 and 03 do say "from the Buildings screen", so it is unmet rather than descoped by
me. **Cost: not measured.**

**L, the FIXED management fee** — deferred by you at 06:30. The page is written
(`docs/questions/b23/THE-FIXED-FEE-THREE-ANSWERS.md`); you rule before K reaches the lane. Blocks
nothing today.

---

## 5. Found, not fixed

- **The gate that will authorise your landings was written by me and reviewed by nobody.** Severity:
  it decides whether B, R and O/P may land. The three plants are mechanical evidence, not a second
  pair of eyes. In anyone's path: yes, the moment decision 1 is answered.
- **The local `phase-0/boundaries` is 245 commits behind `origin/` and its worktree is dirty** — forty
  uncommitted and staged entries in `C:/dev/sukaan-wt/b11-s4`. Severity: it is what made me report
  "259" for days. I did not reset it, because resetting a branch somebody may be mid-way through is
  not a tidy-up.
- **The two new gate scripts are not typechecked.** `tsconfig.json` includes `src/**/*` only and there
  is no `allowJs`, so `scripts/*.js` is checked by `node --check` and its own proof, nothing more.
  **This is the fourth member of the family** — a gate that cannot answer — with S(a), S(b) and the
  untypechecked test files. By your instruction I name the family, not the instance.
- **U's cause is contained, not removed.** `detached-promises.test.ts` still re-scans all 705 source
  files ten times; it now does so alone, costing the gate 44 seconds of its 310. Making the file
  itself cheap is a real improvement, and nobody has asked for it.
- **An owner's e-mail address is still writable by an administrator**, and the invitation route mails
  the link to whatever address is on the row. Same family as decision 2.
- **The company users screen still shows a password box on an owner's row.** Cosmetic today — it gets
  a clear 403 naming the invitation — but it is an unfinished screen. Web worktree.

---

## 6. What only the owner can supply

- **Whose work the uncommitted changes are, and whether they were finished.** Only you know who was in
  `b15-int` and `b13-land-web` on 18–19 November. No agent can read intent out of a dirty worktree,
  and decision 1 turns on it.
- **Platform e-mail (Resend, and the CREDENTIALS template).** Decides decision 2. Until it exists,
  every invitation hands its link to the caller.
- **The five still-live runbook steps** on the leaked database credentials in the predecessor
  repository's history (ADR-047(a), ADR-049 U13).
- **Whether the demo should be running**, and on what.
