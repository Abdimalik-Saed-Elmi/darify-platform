# To the owner — 17 November 2026, after the 01:20 note

All seven answers taken. **The push works.** And one correction to something I told you four hours
ago, which should come before anything else.

---

## 0. I was wrong: the gate hid no crashes

I told you the write gate had "hidden two crashes" and you ruled them ahead of the queue. **Neither
was a crash in the product.** Both were the test harness, and they were two different faults.

**`POST /tenants`.** Captured by giving the probe a logger instead of a silenced one:

```
TypeError: db.$runCommandRaw is not a function
  at setTenantPersonId (src/areas/pm/person-links.ts:42)
```

`setTenantPersonId` uses a raw command **deliberately** — "so the link does not bump
`Tenant.updatedAt` (it is not a business change)" — and the real client has `$runCommandRaw`.
FakePrisma did not. Implemented, and it now **throws by name** for any command it has not been taught:
a fake answering `{ ok: 1 }` to a command it did not run is the same family as a gate that passes over
nothing.

**`POST /financial/invoices/auto-generate`.** My thin probe answered 201, so I reproduced it under the
characterisation's own seed with pm granted rather than report a diagnosis I had not reproduced:

```
TypeError: Cannot read properties of undefined (reading 'getTime')
  at dayIndex → rentPeriodsClash → findCoveringInvoice → findExistingInvoiceForPeriod
```

The seeded invoice carries `rentAmount: 500` and **no `periodStartDate` or `periodEndDate`** — two
fields the schema declares `DateTime`, required and not nullable. **Real Mongo would refuse that row.**
So it is an impossible-data artefact, and the characterisation has been pinning it as the expected
answer.

**But the diagnosis found one real thing, and it is fixed**, because it only makes the request answer
properly, which is your own criterion. `tenantCreateSchema` had **every field optional**, so an empty
body parsed and the system answered **`201 "Tenant created successfully"`** for a tenant with no name,
no contact, no ID and no user — a record nobody can identify or find again. It was invisible precisely
*because* the route also crashed in the harness, so the 201 was never seen. The bar is now the lowest
one that means anything: one of six identifying things, so a tenant taken at a desk with only a phone
still passes.

---

## 1. The push: done, and the number was not six

Your noreply address, and the protection left alone. **Thirteen docs commits and eleven API commits**,
not six — the count grew while I worked. Verified three ways before pushing: every rewritten commit
carries only the noreply address, `origin/main` and `origin/phase-0/boundaries` are **still
ancestors** so nothing pushed was touched, and the docs tip tree is byte-identical.

**The docs are pushed.** `bf9f38b..1276e33`. Everything from tonight has reached you.

The web branch I did **not** rewrite: it has never been pushed at all, so "unpushed" does not pick out
tonight's commits there — it would mean rewriting the whole spike history, which is not what you
asked. Its config carries the new address for everything from here.

---

## 2. Every numeric money input now has a minimum — and one was a share of other people's money

227 numeric fields in the schemas. **215 already carried a lower bound; 12 did not; five of those were
money.** The system was in better shape than the `extra_buildings` defect suggested.

**The one that mattered is `basisPoints` — a unit's Participation Quota in the association's money,
10000 = 100% — and it is the exact shape of the defect you ruled on: `.int()` present, so it looked
guarded, and no `min`.**

**And the sum check does not catch it, which is the whole point.** The service checks that quotas sum
to 10000. **−2000 and 12000 sum to 10000.** So a negative quota passed every check there was, giving
one owner a *negative* share — credited by every levy the association ever raised, with another unit
paying for them. Two doors to it, the association create and the building attachment; both bounded.

The other four: `defaultMonthlyRent` on a building, which seeds a lease's rent; and
`minAmount`/`maxAmount` on a commission band, where `rate` beside them already had `.positive()` — the
same asymmetry that hid `extra_buildings`. (That file is dead code, referenced only by
`known-unmapped.ts`.)

Re-audited after: **220 bounded, 7 unbounded, none of them money.** The seven are `floorNumber`,
`sortOrder` and template vars, listed for you rather than changed.

---

## 3. Outstanding: both your conditions answered

**`usageCost` IS stored per bill** (`UtilityBill.usageCost Float`), so your fix works exactly as you
wrote it: `Σ usageCost over unpaid periods`, less what has been paid. No "latest" to define, and no
tenant's bill changes by a character. It is in the money lane behind the charge path, with a reviewer.

**And there is no uniqueness constraint at all** — the model's indexes are company, customer, parent,
tenant, status and bill number. Nothing on unit and period. So two bills for one unit and one period
are possible today, as you suspected.

**Measuring one, as you asked.** It cannot be a plain `@@unique`: `unitId`, `billingPeriodStart` and
`billingPeriodEnd` are all **nullable**, and Mongo treats repeated nulls as duplicates. It has to be a
**partial** unique index, which Prisma cannot declare — and **the precedent is already in the
codebase**: `ONE_ACTIVE_MANDATE_INDEX` in `src/areas/pm/mandate/mandate-index.ts` does exactly this,
created raw by an up script and dropped by a down script, under ADR-001's raw-index provision and
ADR-049 D2.

So: **3–5 hours**, following that pattern, including the planted failure (insert the duplicate, assert
the write is refused). **With one condition before any of it: the existing data must be counted
first.** Creating a unique index fails if duplicates already exist, and mongod is down, so I could not
count them. That count is the first step, not the index.

---

## 4. The web guard has a reader, and declares its own change

Wired. Its exit code now decides the static gate — before tonight nothing in either repository called
it. And `guardChange` in `allowlist.json` is the declaration: the protected harness files may change
when that block changes in the same diff and carries a real reason. Clearing it, shortening it, or
leaving the last change's text in place all fail. The register's bargain, as you said.

Five cases, and **two of them changed because your ruling changed the right answer** — the case that
asserted the guard *refuses* its own modification now asserts it *accepts a declared* one. Inverted
rather than deleted, because what it guarded is still needed.

Two faults in my own proof, both found by running it rather than reading it: it built its throwaway
worktree from HEAD, so it tested the **committed** guard and not the working copy I had just changed;
and an earlier case was a grep over the source that stayed green with the refusal removed.

---

## 5. "Save & send" never sent, so the words came off

Verified first: `BillAutoDeliver` delivers only when the URL carries `?deliver=1`, and **that component
is the only file in the web app that mentions the flag.** Nothing sets it — not the edit form, not the
create flow. The machinery is unreachable and every "Save & send" in that portal saved and stopped.

The words came off rather than the behaviour going in, because making it true means sending real
messages to a tenant and I cannot watch that happen tonight — no channel configured, database down. It
is the Delete button again. Sending still works on the bill's own page. The component is kept with a
comment saying what it would take to earn the words back.

---

## 6. The glossary: thirteen down to six

Narrowed by what the Admin guide's own **screen text** says, not by what I think an admin meets:

**Keep (6):** Statement · Payment method · Cancel (an invoice) · Reverse (an entry) · Deactivate (an
account) · **Journal line**.

Journal line is on the list because the Chart of Accounts screen does use it — in Somali, at the two
lines you ruled stay as *sadar*. A reader needs the bridge from that word to the English one.

**Drop (7):** Receipt · Arrears · Levy · Occupancy · Reconciliation · Discount · Correction. None
appears on any of the Admin guide's ten screens; Levy and Reconciliation are the association's.

**Over to you for the Somali, as you asked.** And *Maamulaha Adeegga* is recorded as approved.

---

## 7. Record payment is in the money lane, high

As you ruled. `markUtilityBillPaid` writes exactly `{ status: PAID, paidAt: new Date() }` — no amount,
no method, no account, no entry, no partial payment. It is queued above minor units, because a system
that says money arrived when nothing was recorded is worse than one that refuses honestly.

---

## 8. Where things stand

| | |
|---|---|
| Charge path | three verdicts, every gate PASSED, decision `ALLOW`. Re-landing on the rewritten commits |
| Record payment that records nothing | money lane, **high** |
| Minor units · deposits out of income · the fourteen posting sites · Outstanding | behind it, in that order |
| The nine unproved gates | **6 closed** (rows 4, 6, 23, 25, 26, 27), 3 left |
| Guides | admin and manager build; the utility guide waits on 11 captures |

**2,629 passed, 175 skipped, none failing**; four tsc projects clean; the static gate PASS with six
proofs and the web guard inside it.

---

### What I need from you

1. **FakePrisma accepts rows the schema forbids** — that is what made the second "crash" possible.
   Enforcing required scalars on every seed fails **779 tests across 258 suites**, over 600 of them a
   Company seeded without a phone, email, city or timezone. The check is in place behind
   `FAKE_PRISMA_REQUIRE_SCALARS=1` and off by default. Worth the 779, or leave it opt-in?
2. **The guard-change declaration is per *branch*, not per commit.** Once a branch declares one, later
   `allow` additions on that branch ride on it. Tightening means telling a routine entry apart from a
   change to the protected rules — a decision about how much ceremony an allowlist entry deserves.
3. **The duplicate count for the Outstanding constraint needs a live database.** Shall I seed one and
   count, or wait for a real one?
4. **The six glossary terms** are above, for your Somali.
