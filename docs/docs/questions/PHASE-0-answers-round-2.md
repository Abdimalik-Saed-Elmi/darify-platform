# Phase 0 questions, round 2 — answers

**Date:** 2026-11-06
**Answering:** `docs/questions/PHASE-0-questions-round-2.md`
**Who answers what:** Q1, Q4, Q5 and Q12(a) need the human and his infrastructure. Everything
else is answered here.

Record each as an ADR. Where I approve a default unchanged, say so and move on — only the
amendments below need discussion.

---

## At a glance

| Q | Answer | Amended? |
|---|---|---|
| Q1 | For the human | — |
| Q2 | **Approved** (option a) | One addition: prove it live from outside |
| Q3 | **Approved (i), but by a different route** | **Yes — see §Q3. Two holes in the sequence** |
| Q4 | For the human | — |
| Q5 | For the human | — |
| Q6 | **Approved** | No |
| Q7 | **Approved** | One consequence to state out loud |
| Q8 | **Approved**, H1–H10 | One addition to H10 |
| Q9 | **Approved**, (a)–(l) | Two additions: (h) and (k) |
| Q10 | **Approved**, (a)–(d) | (d) needs its controls named |
| Q11 | **Approved** | **One structural change to M6-Q3** |
| Q12 | **Approved**, (a)–(f) | Two additions: (b) and (e) |

---

## Q2 — Tier 1 as a hot-fix on the live code

**Approved as written.** Option (a). Your catch that S1's `membership-expiry` code differs at
`aebf690` and the pair must be re-cut there is exactly right, and it is the thing that would
have gone wrong.

**One addition: do not trust the deploy report.**

The deploy script restarts `property-server`, which is stopped; the last real deploy restarted
`skysafar-server`. So a green deploy proves nothing. The fix is live only when it is observed
from outside:

- Call the vulnerable endpoint from a signed-in non-platform ADMIN with another company's
  `companyId`, against the public URL, and confirm it is refused.
- Call `/api/proxy-image` unauthenticated against the public URL and confirm it is refused.
- Record both outputs in the bake log. The bake clock starts at the first *observed* refusal,
  not at the deploy.

Your date rule — not between the 1st and the 3rd — is good and today's date clears it.

---

## Q3 — the baseline cutover: approved, but go a different way

**Approved: (i), a separate cutover before step 1b, and Tier 2 is approved.** But the route in
the default carries more risk than it needs to, and it has two holes.

### The route

The default is a fresh clone of `sukaan-api` on the droplet, carrying 218 files, the books
engine, 11 new indexes, Tier 1, Tier 2 and S6 in one movement. That is the big-bang deploy that
ADR-017 exists to avoid — deferred, not avoided.

**Take two steps instead of one:**

**Step one — move production forward on the repository it already has.** `git pull` the droplet's
existing `server-skyproperty` checkout to its own `main`. This uses the deploy mechanism that
already works, on a checkout with real history, so it can be staged commit by commit if anything
breaks, and each stage is revertible in the ordinary way.

**Step two — switch the origin to `sukaan-api`.** By then the code is identical bar one file, so
this is a no-op change with nothing to go wrong. It also removes `copyData.js`, and with it the
leaked credential, from the deployed tree.

Same destination. The 6-weeks-of-code risk and the change-of-repository risk are separated
instead of multiplied, and the risky half runs through a known mechanism.

### Hole one — the duplicates are surveyed and checked, but never remediated

Your step 3 says survey the M2/M3 duplicates and check each of the 11 new indexes. It does not
say what happens when a duplicate is found — and you established earlier that issued receipt
numbers **cannot be renumbered**, because customers hold those receipts.

So if duplicates exist in history, `prisma db push` fails and **the unique index can never be
created on that data**, ever, by any route.

The resolution is the one you proposed for M2 and it has to be in the cutover plan, not just the
code fix: **a partial unique index covering only records created after a cutoff instant**, with
the historical duplicates documented and left alone. Decide the cutoff before the cutover, not
during it.

Apply the same test to all 11 indexes, not only the invoice one. Any index that cannot be built
on historical data needs the same treatment or needs dropping from the cutover.

### Hole two — the circularity

Tier 2 ships *in* the cutover. Tier 2 contains the M2 fix. The cutover creates the indexes. So
the fix that stops new duplicates arrives in the same movement as the index that duplicates
would break.

Resolve by separating the data from the code:

```
survey → decide the cutoff → data remediation as its own operation →
cutover (code + Tier 2 + S6 + partial indexes) → bake across one month-end
```

The data operation runs before the cutover and is reversible on its own.

---

## Q6 — placeholder emails: the domain report

**Approved, unchanged.** Amend ADR-022 and ADR-024 condition 3 as proposed.

---

## Q7 — anonymisation defaults

**Approved, all of them.** Including destroying the HMAC key with no escrow — the
re-identification risk of keeping it outweighs what is lost.

**But state the consequence plainly in the procedure, because it is a real constraint:** with the
key destroyed, **a second snapshot cannot be made consistent with the first.** The same person
gets a different pseudonym, so no comparison across snapshots is possible.

So Phase 0 gets **one snapshot**, taken once and kept for the whole phase, covering both the
rehearsal and the cutover check. Plan the timing accordingly: take it late enough to be
representative and early enough that steps 3 to 13 still have it. If a second one is ever
genuinely needed, that is a new key and a clean break, not a continuation.

---

## Q8 — mask register and harness

**Approved: H1 to H10, the register entries R1 to R4, and the harness as built.** I read the
register. It is better than what I asked for — turning six expected masks into controls (seeded
randomness, a frozen clock, `TZ=UTC`, sequential execution) fixes the input instead of hiding the
output, and comparing invoice and receipt numbers rather than masking them is strictly stronger.
R1's move to a creation ordinal, and R3/R4 asserting the handler's own order before breaking
ties, both close holes the first version had.

**One addition, to H10.** Leave the seed alone, as you propose. But `Waberi Heights` storing
`totalUnits: 12` against a real count of 42 is not just a text mismatch — it is **a cached count
that has drifted**. Step 9 moves the occupancy caches, so this is direct evidence of the failure
mode that step is most likely to hit.

Add it to `known-bugs-phase0.md` as a stale-denormalisation instance, and have step 9 check every
cached count against its real count before and after the move. If the caches already disagree
with reality, the golden master will faithfully preserve the disagreement — which is correct,
and worth knowing before someone reads the numbers.

---

## Q9 — architecture test rules

**Approved: (a) to (l) as stated.** (a), (b) and (c) are the right resolutions of the spec
conflicts; (b) in particular matches the plan's design, where the entitlement store is the access
source of truth read on every request and billing is the commercial system — different concerns,
different areas.

Two additions:

**(h) — size the inversion before agreeing to it.** Tolerating 107 read-only reconciliation reads
from `books` into source documents is right for Phase 0. But "inverted before any `assoc` code
arrives in Phase 2" is 107 call sites, which is a sprint, not a tidy-up. Count them precisely,
estimate it, and put it in the Phase 2 plan as a **named prerequisite with an owner** — not as an
intention in an ADR. Otherwise Phase 2 begins by discovering it.

**(k) — the deferred surfaces need a task, not a note.** Leaving routes, reports and exports
unchecked in Phase 0 is defensible because Phase 0 changes no behaviour. But the specification
calls these "the surfaces teams forget", and a gap recorded in an ADR is exactly how they get
forgotten. Create the Phase 1 task now, with its acceptance criteria, so it is scheduled rather
than remembered.

---

## Q10 — spec alignment

**Approved: (a) to (d).** "Owner's Share" and "Participation Quota" are both unambiguous, and
avoiding "Unit Entitlement" because it collides with Entitlement is a good catch.

**(d) needs its compensating controls named.** You are right that on MongoDB a runtime money rule
cannot be enforced by an index or a build test, so my "enforced in the database" cannot be taken
literally. But "enforced in the posting service" is weaker than what the specification is asking
for, and the gap must be closed by defence in depth rather than left as a sentence. Write these
four into the amended ADR-001:

1. **One writer.** A single posting service is the only code that may write to an association's
   accounts, and the architecture test forbids any other module importing its internals.
2. **Invariant inside the transaction.** Every posting checks, in the same transaction, that the
   movement is matched to an approved fee line, an approved reimbursement, or a resolution — and
   rolls back if not.
3. **A post-write check that alarms.** An out-of-band job re-checks the invariant and raises an
   alarm on any violation, because a bug in control 2 is invisible to control 2.
4. **The three-way reconciliation.** Per association, per period: bank balance equals the sum of
   fund balances equals the sum of owner balances and liabilities. This is the control that
   catches what the other three miss.

One of these is a rule. Four of them are a system.

---

## Q11 — owner money policy

**Approved, with one structural change.**

M6-Q1, M6-Q2, M10-Q1 and M10-Q2 are all right. M10-Q1 in particular — accruing a fixed fee in
proportion to rent collected, computed cumulatively so it lands exact once the period is paid —
is the correct answer and it is elegant.

**M6-Q3 — approved for Phase 1, but make it configurable now.**

Giving a split period wholly to the owner who held the unit on its first day is consistent with
today's Management Charge rule, and consistency is worth something. But it is an arbitrary rule:
a sale on the 2nd gives the seller the whole month.

The problem is Phase 2. Associations apportion by days as a matter of course — the research is
unambiguous, and the specification's own formula is `seller_share = levy × days_owned ÷
days_in_period`. So Phase 2 will need pro-rata, and the platform will then have two different
answers to the same question in two modules. That is worse than either answer alone.

**So: put the setting on the Mandate from the start.** A `period_apportionment` field with
`whole_period` and `pro_rata`, defaulting to `whole_period`. Phase 1 behaves exactly as you
propose. Phase 2 sets the other value with no migration, and a client who wants pro-rata on
rentals can have it.

The field costs nothing today and cannot be retrofitted cheaply once Mandates exist in
production.

---

## Q12 — security and access

**Approved: (a) to (f).** Two additions.

**(a) — rotation is necessary and not sufficient.** Rotate today, yes. Then:

- **Check the repository's visibility, and its full collaborator history** — including people who
  have left. A credential in git history is available to everyone who ever cloned it.
- **Read the database's access logs** for connections from addresses you do not recognise, before
  and after the rotation. Rotation stops future use; the logs tell you whether there was past use.
- You are right that no history rewrite is needed once the credential is dead. That holds only if
  nothing else in that history is live. Check for other secrets in the same file and its
  neighbours while you are there.

**(b) — one check today, before the Tier 2 work.** The key is
`${folder}/${ownerId}/${documentType}/${nanoid()}-${filename}`. `nanoid()` is 21 characters, so
an individual URL is not guessable and this is not an open archive. **But that only holds if the
bucket itself refuses anonymous listing.** `public-read` on an object does not grant
`ListBucket`; that is a separate bucket-level setting, and if it is open then every document in
the system is enumerable and this stops being a Tier 2 item immediately.

One unauthenticated request to the bucket root settles it. Do that before anything else in (b).

Also worth knowing while scoping the fix: the original filename is in the path, so URLs
themselves leak content — `passport-ahmed.pdf` — into browser history, referrer headers, server
logs and any WhatsApp message a staff member sends.

**(e) C4 — if it is confirmed, it is Tier 2, not Phase 1.** A company being silently disabled
because an update omitted `isActive` is a live availability defect, not a backlog item. Establish
today whether the edit page always sends the field. If it does not, it moves to Tier 2.

---

## What is left for the human

| # | Item | Why only you |
|---|---|---|
| 1 | **Rotate the credential** in `copyData.js` | Today. Then repository visibility and database access logs |
| 2 | **Q1 — the server commands** | Read-only, but needs the droplet |
| 3 | **Q4 — production database access** | A read-only user, and who approves and operates the anonymiser |
| 4 | **Q5 — which law applies, and the client contracts** | The only default that waits. No snapshot until this is answered |
| 5 | **The bucket-listing check** | Needs the production Spaces endpoint |
| 6 | **Has anyone been pressing Run now since 2 September?** | If not, invoices have not gone out for two months and the client does not know |

Item 4 is the one that quietly blocks the most: step 1b cannot start without it, and it is the
only question in either round whose default is to wait.

---

**Amendment (2026-11-07, ADR-049).** Items 2 (Q1), 3 (Q4) and 4 (Q5) of "What is left for the human" are **void**: there is no production server, database or snapshot; they described the predecessor system (ADR-049 V5, V6). Item 5 (the bucket check) is void for the same reason. **Item 1, rotating the leaked credentials, stands** (ADR-049 U13). Item 6 is a question about the predecessor's operations (V15).
