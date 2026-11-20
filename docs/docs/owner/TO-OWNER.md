# To the owner

Written 21 November 2026, in the six sections `PROTOCOL.md` asks for. The two that were missing -
"Where we are" and "What is next" - are the first two. The 20 and 21 November cycles are in
`TO-OWNER-ARCHIVE.md`; nothing was deleted.

---

## 1. Where we are

The API carries item Z's import/export engine (buildings, units, unit types, tenants, owners and
unit owners) and, as of today, your ruling that an administrator does not type an owner's password.
**API: `spike/b23-excel` @ `0586dfa`**, 259 commits ahead of `phase-0/boundaries` @ `fcf7f55`.
**Web: `spike/b21-ui` @ `fc0d215`**, 115 ahead of `phase-0/screens` @ `27f8984`; M, N and Q landed at
`8260df5` and O/P's web half at `46600fe`.
**The demo: not measured this run** - I have not started it or checked it, and I am not going to say
it is up because it was yesterday.

---

## 2. What is next

Your order from 06:30, unchanged, with U first.

| # | what | cost |
|---|---|---|
| 1 | **Explain U** - the exit 1 with a green reporter - testing your hypothesis: **one mongod per agent**. This is the same disagreement item Z has reported as its own open question since 20 November, so it is one item and not two. | **not measured** |
| 2 | **Run the full gate on the API stack.** | **measured: about 45 minutes** (99 plants with a green baseline per file, then the suite) |
| 3 | **Land B, R, and O/P's API half, in that order.** B does not land until U is clean. | **not measured** |
| 4 | **W's guard change** - your word was given at 06:30, so it is work now, not a question. Its own change, reviewed by someone who did not write it. | **not measured** |
| 5 | **Then S**, small, its own run. Its rule is adopted as written: a gate must not answer differently on two machines with the same code. | **not measured** |

**Then the money lane opens with D**, and not before - your hold, your words, and they stand.

**On this list for three runs without moving:** the web half of item Z (tickets 01-04 have no screen
at all) and the rent-ledger import. Both are in section 4.

---

## 3. Landed

- **Item Z, tickets 01-07a, and 06 complete** - `spike/b23-excel` @ `0586dfa`. One engine, one column
  declaration per entity; template, export and validator generated from it; dry run first; rejected
  rows come back as an Excel with a Reason column. No money through Excel.
- **Today: your question-5 ruling.** `PUT /api/v1/admin/users/:userId` refuses a password for a
  property owner (403, naming the invitation). 14 cases; this screen had **no test at all** before.
  Commit pending the gate run below.
- **Web: M, N, Q** (`8260df5`) and **O/P's web half** (`46600fe`) on `spike/b21-ui` @ `fc0d215`.
- **Housekeeping today, on your four points:** `QUEUE.md` brought up to date from FROM-OWNER 06:30
  and trimmed to 20KB; this file rebuilt in the six sections; `scripts/status/generate.mjs` now reads
  `FROM-OWNER.md`; the stale status PDF marked superseded beside itself.
- **The gate, as of the last complete run:** tsc clean; business-day clean in both zones; 90 of 90
  plants caught with every file restored byte-identical; suite 1131/1131 files, 0 failures, **exit 1**
  - which under your two-way rule is **not a pass**. That is U, and it is item 1 above.

---

## 4. Decisions waiting

**6. When the invitation e-mail cannot be sent, may a company administrator be handed the link?**
This is the one that decides whether your ruling today means anything. While the link comes back in
the response - and it does, because platform e-mail is unconfigured - an administrator reaches an
owner's login in two calls without touching the PUT at all: invite, read the link, set the password.
The audit row does say the link was handed over, so it is recorded, not silent.

> **This is the rule I removed yesterday, and I removed it *because* an administrator could set an
> owner's password anyway. Your ruling is what makes that reason false.** PROTOCOL calls that a
> decision waiting and not a footnote, which is why it is here and not in a comment.

- **(b), RECOMMENDED, but only together with configuring platform e-mail.** Withhold the link from
  your administrators; platform staff keep it. The narrowing then binds. **Cost: estimated half a
  day, not measured.** **What it costs you if the e-mail stays unconfigured: nobody at your office
  can let an imported owner in at all** - they would ask platform staff for every owner, which is the
  exact problem the route I built yesterday removed.
- **(c)** Hand it over but tell the owner. **Estimated about a day, not measured.** Needs the same
  e-mail that is not configured, so today it would be silent too. Informs rather than prevents.
- **(a)** Leave it. No cost. Your administrators keep a two-call path to any owner's login, recorded.
- **If left undecided:** today's narrowing is real but walkable, and I will keep saying so rather than
  reporting the hole as closed.

**7. How far does "an administrator does not type an owner's password" reach?** It does not reach
**creation** - four screens still let an administrator type a new owner's password, so today's rule
is "at birth, never after" - or **HRM**, where `PUT /admin/hrm/staff/:employeeId` sets an existing
login's password and can give it the owner role. Verified bounded: HRM reaches only logins it created
itself, never an owner from the owners sheet or the owners screen. **Both are working screens, so I
have touched neither. Cost of narrowing either: not measured.** **If left undecided:** nothing
breaks; the rule is simply narrower than its name suggests, and that is now written down.

**2. The rent-ledger import** (asked 19 November, has not moved in three runs). Money arrives by
spreadsheet today: `ImportRentLedgerButton` reads a sheet and pre-fills the bulk-record-payment
screen, and a human still presses Record. Leave it, remove it, or keep it as pre-fill only?
**Cost: not measured.** **If left undecided:** it stays as it is, which is the only option that is
not a change.

**3. The web half of item Z, tickets 01-04** (has not moved in three runs). There is no screen for
any of 01 to 04 - everything is reachable only by the API - and tickets 01 and 03 do say "from the
Buildings screen", so this is genuinely unmet rather than descoped by me. Its own ticket, or part of
04? **Cost: not measured.**

**L, the FIXED management fee** - deferred by you at 06:30, named here so it does not wait silently.
The page is written (`docs/questions/b23/THE-FIXED-FEE-THREE-ANSWERS.md`); you rule after reading it,
before K reaches the lane. Blocks nothing today.

---

## 5. Found, not fixed

- **U: the suite's exit code disagrees with its own reporter.** Severity: **blocking** - it is in the
  path of every landing, by your own rule. In anyone's path today: yes, item 1 above.
- **An owner's e-mail address is still writable by an administrator**, and the invitation route mails
  the link to whatever address is on the row. Severity: the same family as question 6, and the same
  four-step walk-around. In anyone's path: only if someone wants it.
- **The company users screen still shows a password box on an owner's row.** Severity: cosmetic
  today - it gets a clear 403 naming the invitation - but it is an unfinished screen. Web worktree.
- **No test file in this project is typechecked.** `tsconfig.json` excludes every `.test.ts` under
  `src`. Found when I claimed twice that tsc would catch a fixture naming a role that does not exist,
  checked, and it did not. **This is the third member of a family now** - a gate that cannot answer -
  with S(a) and S(b), so by your own instruction I am naming the family rather than listing instances.
  A repo-wide sweep for fictional roles across all test files is gate tooling, so it is yours.

---

## 6. What only the owner can supply

- **Platform e-mail (Resend, and the CREDENTIALS template).** This is the fact that decides question
  6, and no agent can configure it. Until it exists, every invitation hands its link to the caller.
- **The five still-live runbook steps** on the leaked database credentials in the predecessor
  repository's history (ADR-047(a), ADR-049 U13). The status page lists them in order; a new
  repository does not un-leak them.
- **Whether the demo should be running**, and on what. I have not started it and will not assume.
