# Brief 13 — the screens

**Date:** 2026-11-10
**One file, brief and handover together. Follows Brief 12.**

---

## The law of this brief

This is the owner's **first requirement**, from the day this work began, applied to the screens
instead of the data:

> The existing structure is the law. Only ideas are added, not restructuring. Saving, displaying,
> updating and deleting all follow the structure that is there. **The UI must present data the way
> the system presents it today, or very close to it.**

Association Management and Real Estate were built API-first and have **no screens**. This run
builds them. And every one of those screens is built **from the screens that already exist**, not
designed fresh.

Four things follow from that, and they are not negotiable:

**1. Every new screen has an existing analogue. Find it, read it, follow it.** A levy run is a rent
run with a different basis. An owner's levy statement is an owner's rent statement with different
lines. Title documents are the documents list. A listing is a unit. A deal pipeline is the nearest
thing the system already has to a status progression. **Someone who knows the rent screen must
recognise the levy screen without being taught.**

**2. No new design language.** The same components, the same table conventions, the same filter and
pagination behaviour, the same button placement, the same empty states, the same error wording,
the same date and money formatting. If a new screen needs something the design has never had, that
is a question, not an invention.

**3. The API is the given, not the negotiable.** Screens render what the endpoints already return.
A screen that needs data the API does not provide raises a question — it does **not** get a new
endpoint invented for it, and it does **not** reshape an existing response. ADR-018 still holds:
response shapes are frozen.

**4. Property Management must not move.** Its 430 routes answer byte-identically today with and
without entitlement rows, and that stays true. **A shared component may only be extended in ways
that leave every existing usage identical**, and any change to one is proven against every consumer
before it lands. If a new screen's needs would change a shared component's behaviour, the new
screen adapts — not the component.

---

## Handover prompt — paste this

You are taking the screens run on the Sukaan Property Management platform. Read
`docs/briefs/BRIEF-13.md` in full, then `docs/spec/SUKAAN-SPECIFICATION.md`, then the screen
inventory from Brief 12's section D.

**Models.** Opus: the architecture reviewer and the review of section 1's catalogue. Fable: the
shared-component work and anything that touches a PM file. Sonnet: the screen building, which is
most of this run. Haiku: inventories, counts, route listings, progress bookkeeping. **At most three
Fable agents at once.** Most of this work is Sonnet work; use it.

**Shape.** One orchestrator. **Section 1 runs first and alone** — it produces the pattern catalogue
every other section builds from, and it is independently reviewed before any screen is written.
Then the screen sections in parallel. Own branch and worktree per section; one integration pass.

**The law above is the brief.** Quote it to every section agent in its instructions. A section that
invented a pattern instead of following one has failed, however good the screen looks, and will be
sent back.

**Questions.** Two safe options and one is smaller → take the smaller, one line in
`RUN-DECISIONS.md`. Escalate to `PHASE-0-questions-round-9.md` only for: a screen that needs data
no endpoint returns; a shared component that cannot be extended without changing an existing usage;
a flow the existing design has no analogue for; or anything touching money a user would notice.

**Prohibitions.** Nothing deployed, nothing to `main`, no force-push, no branch deletions, local
databases only, every commit in the owner's name, no secrets. **No PM screen file is edited** except
through section 1's shared-component rules. Commit early and push.

---

## 1 — The pattern catalogue. Everything waits on this

Survey every existing screen in `sukaan-web` and write `docs/ui/PATTERN-CATALOGUE.md`. Not a style
guide written from taste — **a record of what is actually there**, with file references.

For each pattern: what it is, which files implement it, which screens use it, and the rule for
reusing it.

- **Page shells** — list page, detail page, form page, dashboard. Headers, breadcrumbs, action
  placement.
- **Tables** — columns, sorting, pagination, row actions, empty state, loading state.
- **Filters and search** — where they sit, how they persist, how they clear.
- **Forms** — field layout, validation display, save and cancel, confirmation on destructive
  actions.
- **Money and dates** — exact formatting, currency placement, how a negative shows, how a period
  is labelled.
- **Status and badges** — the colour and wording conventions for every state the system already
  shows.
- **Documents** — upload, list, preview, download.
- **Refusals** — how a 409 or a permission refusal is shown today, word for word.
- **Locked modules** — how ADR-008's "shown locked" renders now.

Then the mapping table that the other sections work from:

| New screen | Existing analogue | Files to follow |
|---|---|---|

**Independently reviewed before any screen section starts.** Brief 9's contract review found 24
errors before anyone branched; the same discipline applies here, because a wrong catalogue
multiplies by nine.

---

## Association Management

### 2 — The association and its owners

The associations list and detail, following the buildings list and detail. The owners register with
participation quotas, following the tenants register. Quotas display in percent, stored in basis
points — show them the way the system shows other shares today.

The unit roster inside an association, showing each flat, its owner and its quota, summing visibly
to 100%.

### 3 — Budget and the levy run

The budget screen, and the levy run, following the rent invoice run exactly — same confirmation
shape, same preview-before-commit, same result summary.

**Two things must be visible rather than buried:** the largest-remainder residual and who carried
it this period, and an excluded unit's shortfall with its reason and who recorded it. Both are
decisions the owner's committee will be asked about.

The levy notice print, following the rent invoice print, naming its association on every page.

### 4 — Payments, arrears, statements, reconciliation

Levy payments and receipts, following rent payments and receipts. Arrears ageing, following the
existing ageing view.

The owner statement, following the owner statement that exists.

**The reconciliation shows all four terms** — bank, fund, arrears, owner credit — and not just a
pass or a fail. When it fails at month end, someone has to see which term moved without reading
code.

**A levy reopened by a cancellation is marked as reopened, with its date**, so nobody "fixes" a
true statement by hand.

---

## Real Estate

### 5 — Listings

The listings list and detail, following the units list and detail. A unit that is both rented and
listed shows both roles without either screen knowing about the other module.

### 6 — The deal pipeline

Offer → reservation → closing, as an explicit progression with every transition dated and
attributed. Deposits, with the correction flow — including the acknowledged shortfall, which must
read as the deliberate exception it is, not as an ordinary edit.

Forfeiture and fall-through, each refusing where the rules say they refuse, in the refusal wording
the catalogue records.

### 7 — Title evidence and double-sale holds

The chain: prior owners in sequence, witnesses with their documents, approvals, tax receipts,
coordinates. Evidence upload follows the documents pattern, through the **private, signed-URL**
path — never the public one.

**The completeness score**, shown so a buyer can see at a glance what is missing, not only a number.

**The double-sale hold screen.** A hold must state plainly what it matched and why. Clearing is
refused to anyone who touched the deal, and that refusal must *explain itself* rather than appear
as a dead button. Upholding blocks the deal for good, and the screen should make that weight
obvious.

**The coordinate entry must send its precision** — a reading typed to four decimals that arrives as
three is silently discarded, and a discarded reading is a missed match.

### 8 — The handover, and the unit across all three lines

The handover action at closing, and the unit detail page that shows a unit's whole life — rented,
owned in an association, sold — from one identity, with each role effective-dated and none deleted.

**This page is the proof of the whole architecture.** It should read as one history, not three
tabs.

---

## 9 — Switches and locked states

The platform screen where modules are switched on per company. The company screen where an admin
grants modules to its own users. Neither lets a company admin grant what the company has not been
sold.

Then the thing to get right everywhere: **a module that is off is shown locked; its data is not
reachable at all.** Walk every screen, report and export with each module off and confirm it — the
specification calls these the surfaces teams forget.

---

## 10 — The demo through the screens

Re-run Brief 12's demo **through the user interface** rather than the API: the association's month,
the sale end to end, and the refused double sale, all by clicking.

Then rewrite `docs/DEMO.md` as what it should now be: **what to click, in order, to see each of the
three businesses work.** With the demo logins, and an honest line for anything still API-only.

---

## What must exist at the end

The pattern catalogue, reviewed. The association's month and the real estate sale, both clickable
end to end. The unit page that shows all three lines. The switch screens and the locked-state
sweep. The demo walkthrough by clicking, and the owner's page rewritten around it.

**And one number stated plainly: how many new components were created versus reused.** If the new
screens introduced a large number of new components, the catalogue was not followed, and I would
rather hear that from you than see it in the interface.
