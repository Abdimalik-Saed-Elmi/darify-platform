# Brief 8 — build the two missing lines

**Date:** 2026-11-07
**Budget:** five hours, unattended, heavy parallelism.
**This file is both the brief and the handover.** Paste the next section as the opening message.

**It supersedes Brief 7.** Brief 7's A, B and D are carried into this file as assignments A, J and
I. Brief 7's C — the Phase 0 step sequence beyond step 7 — is **deliberately deferred to Brief 9**,
so that it does not compete for attention with the two new modules. It is not lost.

---

## Handover prompt — paste this

You are taking a five-hour unattended run on the Sukaan Property Management platform, with a wide
fan-out. Read `docs/briefs/BRIEF-8.md` in full, then
`docs/questions/PHASE-0-answers-round-5.md`, then `docs/plans/THREE-LINE-COMPLETION-PATH.md`.

**Models.** Every agent in this run is on **Opus or Fable**. No other model anywhere, for any
purpose, including small checks, counts and file reads. If an agent cannot be started on one of
those, do not start it.

**Shape of the run.** One orchestrator. **Ten section agents working in parallel**, plus two
reviewers who review work they did not produce — the ledger agent for anything touching money or
counts, and an architecture agent for the area rules. Each section is sized to be a substantial
piece of work, not a chore: a section that finishes in twenty minutes has misread its scope.

**The structure is the law, and on this run that has a specific meaning.** Property Management is
built. Association and Real Estate must **inherit** it, not re-implement it. Before writing
anything, every section finds what already exists for its job — the invoice run, the receipt
counter, the owner statement, the arrears ageing, the SMS sender, the document store, the PDF
templates, the payment splitter, the books posting service — and extends or parameterises it.

**Every section reports what it reused.** A section that wrote new machinery where PM's equivalent
exists has failed, however well the new machinery works, and will be sent back. Name the files you
reused and the ones you extended, in your section's report.

**Branching, so ten agents do not collide.** Every section takes its own spike branch from one
common base, in its own worktree. No section merges another's branch. The orchestrator does a single
integration pass at the end, onto `spike/three-lines-integration`, and reports what conflicted. No
section waits on another's branch — where a section needs something another is building, it defines
the interface it expects, writes against it, and says so.

**Prohibitions.** Nothing deployed. Nothing merged to `main`. No force-push, no branch deletions. No
database but local harness ones; nothing reads or writes production. Every commit in the owner's
name only. No secrets in any file, fixtures included. Report a refused destructive operation rather
than working around it.

**The standing rule on questions, which is new and which I expect to cut round 6 to a third of round
5's size.** When the choice is between two safe options and one is smaller, take the smaller, record
it in one line in `docs/decisions/RUN-DECISIONS.md`, and carry on. It does **not** go in the
questions file. Escalate to `PHASE-0-questions-round-6.md` only when money is involved, the client's
real data is involved, it is irreversible, it contradicts an accepted ADR, or the two options differ
in behaviour a user would notice. If you are unsure, it qualifies — but the test is meant to exclude
most things.

**No idle minutes.** All ten sections may start at once. An agent that finishes takes the next
unclaimed work. Append to `docs/briefs/BRIEF-8-progress.md` as each section closes, with the clock
time. When blocked, record a default and move on.

One honest limit to keep in view: everything built tonight lands on spike branches. None of it
reaches production until the deploy path works and the gate opens. That does not slow tonight's
work — it is why the runbook stays the owner's first priority tomorrow.

---

## What is already built, and must be reused

Read this before scoping any section. These exist, they are proven, and they are the reason the two
new lines are weeks rather than quarters of work:

`core.unit`, `Property`, `Address`, `Person`, `Ownership` with `ownerShare`, `UnitEvent` · the
books posting service and the ledger · the billing and invoice machinery · the payment, receipt,
counter and split services · owner statements · arrears ageing · the SMS sender and templates ·
document storage on Spaces · the PDF templates · auth, roles, the four permission layers,
entitlements and per-company module switches · the golden-master harness and the architecture test.

The role-object pattern is the hinge: one `core.unit`, with per-module role tables keyed on
`unit_id`. `unit_id` never changes. Modules attach and detach roles. Roles are effective-dated and
never deleted.

---

## A — close round 5's build consequences

The four changed defaults and the three loose ends. Full reasoning is in the round 5 answers; this
is the work.

Map `src/controller/admin/branch/**` to platform in `code-area-map.ts`, recording what it surfaces
as a snapshot of crossings newly brought under the check, each with a one-line basis — and stop and
report the number if it looks like erosion rather than measurement. Build the read-only pre-release
survey for R5-A2-2. Split the split-problem report into `RENT_OVER_WITHIN_TOTAL` (act now, must be
able to reach empty) and `OVER_TOTAL` (expected, acknowledged section, awaiting the row 11 fix).
Settle R5-P-6 against the harness mongod and file the result either as a live defect or as a
recaptured snapshot. Write `RELEASE_WINDOW_START` into plan §7.1. Move the Vercel check into the
runbook's pre-flight, before step 0. Promote the demo-login count to the top of night 2. Amend
ADR-019 and ADR-041 for the port **without claiming it is the only platform → core edge** — say it
is the only one permitted by rule and the only one the check can see, that 8 are frozen and may only
shrink, and that `include` reads are not followed and 3 known platform → core reads pass that way.
Delete `src/utils/pdfGenerator.ts`. Record the Inter font finding as a Phase 1 item.

---

# Association Management — the monthly cycle

The slice is one complete monthly cycle and nothing more. **Deferred, and not to be built tonight:**
governance (meetings, resolutions, votes, proxies, quorum), reserve and sinking-fund modelling, and
fund accounting beyond one fund per association.

## B — the role table and the owners register

`assoc.assoc_unit` attaching to `core.unit`, effective-dated, attachable and detachable without the
unit's identity changing. The association itself as a record — a building whose floors or flats
belong to different owners. Owners are `Person`s reached through `Ownership`; do not invent a second
owner table.

**Participation quotas in basis points** (10000 = 100%), summing exactly, effective-dated. This is
the "Owner's Share" decision from round 4 and the same representation — read ADR-004 first, including
the thirds note. Quotas must sum to exactly 10000 for every association, enforced in the service
that writes them, and a quota change is a new effective-dated row rather than an edit.

**The hard part:** a unit whose ownership changes mid-period, and what that does to a quota that must
still sum exactly. Follow the `period_apportionment` field on the Mandate (`whole_period` /
`pro_rata`) that round 2 required for exactly this reason.

**Done when:** an association with its units, owners and quotas can be created, read, amended and
listed through the API, quotas provably sum to 10000, and the architecture test passes with `assoc`
in the register reading only core and platform.

## C — the budget and the levy run

A periodic budget for an association, and a levy run that turns it into a charge per owner.

**Reuse the invoice run.** PM already generates recurring charges, numbers them, posts them and
produces documents. A levy is that machinery with a different basis: apportioned by participation
quota instead of a lease's rent.

**The hard part, and it must be exact: largest-remainder apportionment.** The owners' charges must
sum to the budget to the cent. Dividing by quota produces fractions; naive rounding loses or invents
money, and over twelve periods and forty owners that becomes a visible discrepancy the client will
find. Allocate the remainder by largest fractional part, and record which owner took each residual
cent so the same owner does not carry it every period by accident.

**Done when:** a budget apportions across owners summing exactly to the budget, in a unit test with
awkward numbers (a budget not divisible by the owner count, quotas with repeating decimals, three
equal owners), the run is idempotent for a period, and the ledger agent has confirmed every posting
balances.

## D — collections and arrears

Payments against levies, and the chase when they do not arrive.

**Reuse everything.** The payment service, the receipt counter and its floor, the split service with
C5's no-exemption rule, the arrears ageing, the SMS sender and its templates. A levy payment is a
payment; the only new thing is what it is applied to.

**The hard part:** a part payment across several periods' levies, and the order of application.
Decide it explicitly — oldest first is the usual rule — record it as a decision, and make it visible
on the owner's statement rather than implicit in the code.

**Done when:** a levy can be part-paid, over-paid and corrected, each producing the same receipt,
posting and alarm behaviour as a rent payment, with the overpay rules of C5 and M1 applying
unchanged. The ledger agent reviews every money path.

## E — owner statements and the fund ledger

A statement per owner per period, and the association's money held as a fund.

**Reuse the owner statement.** PM produces one for property owners; an association owner's statement
is the same document with levies, payments and arrears in place of rent and management charges.

**The fund** is one ledger dimension on the association's book — one fund in this slice. Then the
control that matters more than any of the reports: **the three-way reconciliation.** Per
association, per period, the bank balance equals the sum of fund balances equals the sum of owner
balances and liabilities. This is control 4 of the four that ADR-001 requires, and it is the one
that catches what the other three miss.

**Done when:** statements render as PDFs through the existing templates, the three-way
reconciliation runs per association per period and alarms on any mismatch, and a deliberately
injected one-cent error is caught by it.

---

# Real Estate — one sale, end to end

**Deferred, and not to be built tonight:** the three separate P&L shapes (brokerage, trading,
off-plan development), Murabaha instalment modelling, and off-plan development accounting.

## F — the role table and the listing

`sales.inventory_item` attaching to `core.unit`, effective-dated, attach and detach without the
unit's identity changing. A listing with its asking price, availability and state.

**The hard part:** a unit that is currently rented and also for sale. Both roles are attached at
once, and that is correct and must work — the tenant keeps their lease, the buyer buys subject to
it. Neither module may read the other, so whatever the listing needs to know about occupancy comes
through `core` or through platform, never through `pm`.

**Done when:** a unit can hold `pm.rental_unit` and `sales.inventory_item` simultaneously, the
architecture test passes with `sales` in the register, and the test proves `sales` cannot read `pm`
and `pm` cannot read `sales`.

## G — offer, reservation, closing

The deal pipeline as an explicit state machine: listed → offer → reservation with a deposit →
closing → closed. Every transition dated, attributed and recorded as an event; no transition
inferred from another record's state.

**Reuse** the payment service for the deposit and the document store for the signed papers.

**The hard part:** a deposit that must be returned when a deal falls through, and the accounting for
one that is forfeited. A deposit is a **liability** while it is held — it is not income, and it must
never be posted as income, in the same way an owner's rent is never income. Forfeiture is the only
event that moves it, and it moves it explicitly.

**Done when:** a sale runs end to end in a test, a withdrawn offer returns the deposit, a forfeited
deposit posts correctly, and every posting balances under ledger review.

## H — the title evidence chain and double-sale detection

**This is the section that matters most in this run.** Nothing else in this platform is unavailable
elsewhere in the world; this is.

Somalia has no functioning land registry, so title cannot be looked up — it has to be **evidenced**.
Build the chain: prior owners in sequence, witnesses with their identity documents, elders' and
municipal approvals, tax receipts, coordinates, and the documents behind each link, stored through
the existing document service. Then a **completeness score** over the chain, so a buyer can see at a
glance how well-evidenced a title is and what is missing.

**Then the feature this market actually needs: double-sale detection.** Before a sale closes, the
system checks whether the same unit — or the same coordinates, or an overlapping evidence chain — is
already being sold or has already been sold to someone else, and refuses to close while it is
unresolved. Think about near-misses as well as exact ones: the same plot described two ways, a chain
that shares a prior owner and a date, coordinates within a few metres.

**The hard part is what to do on a hit.** It must block, it must say what it matched, and it must
produce a record a human can take to the parties. It must not silently warn. Err toward refusing:
a false block costs a phone call, a missed double sale costs a house and a lawsuit.

**Done when:** a second sale of the same unit is refused with a record naming the first, a
near-miss on coordinates is caught, the completeness score is computed and exposed, and the whole
thing is covered by tests including the awkward cases.

## I — the handover: cross-module unit transfer

The point of the shared core, demonstrated: a sale closes, and the unit moves to Property Management
or to an association.

`sales.inventory_item` detaches. `pm.rental_unit` or `assoc.assoc_unit` attaches. `unit_id` never
changes. No role is deleted — each is effective-dated, so the unit's whole history across all three
lines remains readable afterwards.

**The hard part:** a unit that is sold while tenanted. The lease survives the sale, the new owner
inherits it, and the ownership change must flow to the owner statements and the management mandate
without the tenant noticing anything. Reuse the `Ownership` and `UnitEvent` machinery from steps 6
and 7; this is what they were built for.

**Done when:** a unit can be transferred from sales to PM and from sales to assoc, its full role
history is readable after both, an existing lease survives, and the architecture test still passes.

---

## J — the kernel split design, and the status page

Two pieces of work for whichever agents free up first.

**The kernel split design**, carried from Brief 7 B. `platform` holds two unrelated things — *who
manages* (Company, User, subscriptions, entitlements) and *the machinery every area uses* (the Prisma
client, the logger, the error types, company context, the audit writer, the storage client). The
machinery has no business meaning and every area needs it, core included; that is why core depended
on platform and why "platform reads nothing" had to be invented. Design the revision —
`kernel → nothing`, `core → kernel`, `platform → kernel + core`, `modules → kernel + core +
platform` — with the exact file list, what happens to `Ownership.owner` and `Document.uploadedBy`
(ADR-026 and step 6 are already moving these toward Person — say whether that is the same move), the
6 `companyId` fields as opaque ids, **both failure modes re-proved**, the held rewrite reused
unchanged, and the engineer-days. Design and proof only; the build waits for the boundaries branch.

**The status page**, carried from Brief 7 D, and the thing the owner would most like to open. A
script that **reads the repository and generates** `docs/status/index.html` — generated, never
hand-written, so it cannot rot into a lie. No server, no dependencies beyond what is in the repo.
One command regenerates it. On one screen: every Phase 0 step with its golden-master result; every
Tier 1 and Tier 2 item with its branch, ledger verdict and release state; every open question across
rounds 1 to 6 with who owes the answer; the items waiting on him in runbook order; and **what is
deployed versus what is built, with the date the two last agreed.** Plain, not decorated. It must
make a problem visible without being looked for — deploys have been failing since 6 October, and the
page should say so in a way he cannot miss at five in the morning.

---

## What must exist at the end

Ten section branches, each with its reuse report. `spike/three-lines-integration` with the
orchestrator's integration result and whatever conflicted. `BRIEF-8-progress.md` written as the work
happened. `RUN-DECISIONS.md`, which I expect to be long. `PHASE-0-questions-round-6.md`, which I
expect to be short — if it is sixty entries again, the standing rule was not applied, and that is
itself the thing to report. `docs/status/index.html` and its generator. The kernel split design with
its estimate. Everything pushed.

**And the number I will look at first: how much of each new module is reused rather than written.**
If the two new lines came out as large as Property Management, something was rebuilt that did not
need rebuilding, and I would rather hear that from you than find it.

If something here is wrong once you are in the code, say so and say why. My Q4-14 premise was wrong
and your evidence corrected it; the owner corrected me this morning on when these modules can start
being built. Three corrections in five rounds, each one an improvement. Do not soften a finding to
match what you were told to expect.
