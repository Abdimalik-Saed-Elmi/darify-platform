# Brief 6

**Date:** 2026-11-06
**Reads first:** `docs/questions/PHASE-0-answers-round-4.md`, then ADR-048.
**Standing rules unchanged:** the existing structure is law; one orchestrator with subagents, all
on Opus or Fable; nothing deployed, nothing merged to `main`, no force-push, no database but local
harness ones; every commit in his name only; a round 5 questions file at the end with a default
for every question.

Four assignments. A is the gate — B, C and D may run alongside it, but nothing in them ships
before A closes.

---

## A — close round 4

**Q4-4 is a contradicted default, so ADR-048 condition 4 applies: the M1 piece is redone, not
patched.** Re-cut it.

- A mismatched-amount refusal on the signed webhook moves the transaction to a **terminal**
  state, `AMOUNT_REFUSED`. It does not return to PENDING or PROCESSING.
- The legacy callback refuses terminal states — the same rule RC2 already applies to CANCELLED and
  FAILED, extended to one more state. No new mechanism.
- The refusal leaves the permanent record RC2 already writes.
- Re-run the golden master. The only delta may be refusal rows. If anything else moves, stop and
  report it rather than explaining it.

**Condition 5 is its own Tier 2 defect, not a loose end.** Split corrections still let a payment
take rent more than once when an invoice has one gateway payment. That is money counted twice, in
the release whose purpose is to stop money being counted twice. Fix it on its own branch, with a
test that fails before and passes after, and send it through the ledger agent like any other Tier 2
delta.

Then the three smaller items: the reconcile-alarm unit test, M3's two extra characters on the
printed PDF verified rather than assumed, and the **Q4-3 sanity bound** — the cutover survey flags
any Company floor that exceeds that Company's receipt count by more than a stated factor, and a
flagged floor blocks the release until it is explained. Printing is not checking.

Confirm Q4-5 and Q4-6 are done as defaulted.

Amendments to write: **ADR-029** (the shared-address clause has nothing to apply to — say so, do
not leave it dangling), **ADR-032** (step 7's event set is the minimum for today's API, not a
history model), **ADR-004** (thirds cannot be held in basis points; the resolution when joint
ownership arrives is largest-remainder with the residual basis point on a designated owner
recorded on the ownership), **ADR-012** (`LEASE_RENEWED`), and the round 4 answers recorded against
ADR-048.

The ledger agent reviews every new delta. Nothing grades its own work.

---

## B — the Q4-14 measurement

**Pre-register the threshold before you count.** Write down, in the round 5 file, the number of
declared Company relations and traversing call sites above which the port wins and below which the
layering flips — and write it *before* taking the count. A threshold chosen after the number is
known is not a threshold, it is a justification.

Then count three things:

1. Core models that declare a `Company` relation.
2. Query sites that traverse it.
3. Anything **outside** the API repo that depends on those relations being declared — Prisma
   includes in the web app especially. This is the one most likely to be missed and the one that
   turns a small number into a large one.

Report the count as a finding before building either branch.

- **Below the threshold:** flip the layering. `core` depends on nothing; `platform` depends on
  `core`; the architecture test's rule becomes *core reads nothing*. Amend ADR-019 and ADR-041,
  revise the area register, re-prove both failure modes. Q4-14 then has no answer because it has
  no question.
- **Above it:** one named port, and the architecture test must assert it is the **only**
  platform-to-core edge and fail on a second. Plus a Phase 1 task to revisit the layering with the
  count in hand.

Either way, say which branch the number selected and what the number was.

---

## C — one shim, then replay

Fold step 5's frozen list into the Prisma global `omit` and delete `src/lib/frozen-responses.ts`.
One shim, named, as ADR-018 asks.

Then replay steps 3 to 7 onto `phase-0/boundaries` in order. Architecture test on each step,
golden master identical on each step. A step that fails stops the replay; it does not get a
workaround.

**Step 5 is incomplete and must stop being vague about it.** About 36 files still read the old
Tenant fields. Either finish it, or produce the list — file by file, with what each one reads and
an estimate — so that "incomplete" becomes a number instead of an adjective.

---

## D — the operations runbook

This is the piece that matters most, because Phase 0 can be flawless and still ship into nothing.
Six weeks of failed deploys, a hand-built frontend and a leaked credential all point at the same
gap: the operational side has had no owner, and the man who has to be that owner runs the whole
group alone.

So: **one document, `docs/ops/DROPLET-RUNBOOK.md`, that turns every item waiting on him into a
single session of copy-paste.** Everything currently scattered across rounds 1 to 4 and four other
documents, gathered, ordered by dependency, and made executable by a tired person at a terminal.

For each item: the exact command, the expected output, what a bad output looks like, the abort
condition, and what to record afterwards. Mark each one **read-only** or **changes something**, and
give it a time estimate. Nothing in it may require a judgement he cannot make at eleven at night
with no one to ask.

The items:

1. **Rotate the MongoDB credential** in `copyData.js`. Then repository visibility, the full
   collaborator history including people who have left, the database access logs before and after
   the rotation, and a sweep for other secrets in the same tree. Rotation stops future use; only
   the logs say whether there was past use.
2. **The S1–S7 read-only probes** from round 2 Q1.
3. **The bucket anonymous-listing check.** One unauthenticated request to the bucket root settles
   whether every document in the system is enumerable.
4. **The scheduler question.** Has anyone pressed Run now since 2 September — and if not, whether
   invoices have silently not gone out for two months. Give him the exact query that answers it,
   not an instruction to go and find out.
5. **The manual S2 ship**, in both frontend checkouts, with the `GET /api/proxy-image` probe run on
   all three paths — through Cloudflare, `property.elitews.so`, and the origin IP — before and
   after, so the result is observed rather than reported.
6. **The Tier 1 hot-fix**, with the live refusal observation that starts the bake clock. The deploy
   script restarts a process that is stopped, so a green deploy proves nothing.
7. **The three undetermined facts:** which pm2 process serves which host, who runs the builds, and
   which commit the API is on.

Also in D, because it is small and overdue: **count the books→source-document reconciliation reads
precisely** (Q9(h) estimated 107), estimate the inversion, and write it into the Phase 2 plan as a
named prerequisite with an owner and acceptance criteria. An intention recorded in an ADR is how
Phase 2 begins by discovering a sprint it did not plan for.

---

## What I want back

The round 5 questions file, every question with a default, in the established shape. Plus three
numbers stated plainly rather than described: the Q4-14 count against its pre-registered
threshold, the step 5 remainder, and the books inversion estimate.

If something in here turns out to be wrong once you are in the code, say so and say why — the last
four rounds have been better for it twice, and I would rather be corrected than agreed with.
