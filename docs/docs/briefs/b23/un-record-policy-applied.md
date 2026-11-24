# The un-record policy, applied to all 119

> "Rather than rule a list, here is the rule. **Apply it to all 119 and bring me only the rows that do
> not fit.**"
>
> — the owner, 17 November 2026, 15:10

**119 rows judged. 61 fit. 58 break at least one rule. None undecided.**

Three readers, one per area, each given the six rules verbatim and the inventory
(`track-b-un-record-list.md`), each required to open the file where the row's note was not enough.
Every load-bearing claim below I verified myself afterwards.

| Area | rows | fit | break |
|---|---|---|---|
| Money | 26 | 14 | 12 |
| Property management | 18 | 6 | 12 |
| Association | 14 | 12 | 2 |
| Real estate | 10 | 6 | 4 |
| Platform | 17 | 8 | 9 |
| People | 4 | 2 | 2 |
| Stock, shop and HR | 24 | 9 | 15 |
| System | 6 | 6 | 0 |

**The association is the model.** 12 of 14 fit, and its levy payment is rule 3 done exactly: a typed
reason required, the payment stays listed as cancelled, allocations kept, a counter cash entry, a
reversed journal entry, and a re-opening record written beside it. Where the rest of the system needs
work, this is what it should look like.

---

## By rule, worst first

### Rule 4 — a statement is never rewritten (5 rows, and **one writer causes four of them**)

`recalculateOwnerRunningBalances` is reached from a single pattern: set the lines `isDeleted: true`,
then recompute every later running balance. **That is your rule 4 word for word**, and I read it to be
sure:

```ts
await tx.ownerLedgerTransaction.updateMany({
  where: { id: { in: entries.map((e) => e.id) } },
  data: { isDeleted: true, updatedAt: new Date() },
});
for (const ownerId of ownerIds) await recalculateOwnerRunningBalances(tx, companyId, ownerId);
```

A rent payment cancelled, a payment split corrected, an expense edited and an owner invoice payment
cancelled all run through it. **Fix the one writer — post a counter-line instead — and four rows fix
themselves.** That is the cheapest row on this page by a distance.

### Rule 5 — a figure others are computed from (10 rows)

Your own example, **a unit's fee terms**, is there. So are: a tenancy's rent and deposit; who owns a
unit; an allowance, a deduction and a salary structure (**which already has `effectiveFrom` and
`effectiveTo` in the schema and does not use them**); an association's `periodApportionment`, which is
what every levy run weights owners by; a company's currency, which a company admin can overwrite in
place while the time zone is locked from the first posting; and **which plan version a company is
on** — overwritten in place, so what the company was paying is kept nowhere.

### Rule 1 — hiding (30 rows)

The largest group, and mostly the same shape: a soft delete with no check that anything depended on the
row. The three worst are not the ordinary ones:

- **The audit log can be hidden, one line at a time, with no reason and no audit of the hide.** It is
  also where four rule-5 rows keep their only history. If an audit line counts as "keeping the old
  value", this route is load-bearing and should simply go.
- **A cash or bank account** is hidden with no balance check — it can leave the list while the ledger
  still carries its money.
- **A shop sale** judged to have "touched nothing" is hidden without the void and without a reason.

### Rule 6 — deletion only where nothing depended (14 rows)

A cancelled **expense** is hard-deleted with its reason, leaving the reversed journal pair pointing at
nothing. A **company** is hard-deleted behind a guard that counts six tables, while 61 models carry a
`companyId`. A **feature definition** is removed from every plan with a `deleteMany`.

### Rule 2 — a typed reason (55 rows)

The commonest break, in two kinds. **Fixed words standing in for a reason** — *"Transfer deleted"*,
*"Payment split corrected"*, *"Opening balance changed"*, *"WaafiPay refund"*, *"Salary advance
cancelled"*, *"Stock Batch cost set"* — each is your "no reason" row with extra steps. And **no reason
asked at all** on roughly forty removals and corrections.

### Rule 3 — money reversed, both stay (2 rows)

Only two, which is the good news: the expense hard-delete, and a **PAID utility bill that can be
cancelled with nothing said about the money** (the edit path refuses a paid bill; cancel does not).

---

## The rows the policy does not decide — what you asked for

**1. Is a guarded soft delete "hiding" or "deletion"?** Rule 1 abolishes hiding; rule 6 permits
deletion where nothing depended. Almost every surviving "delete" is `isDeleted: true`. Read as rule 6,
six rows are fine; read rule 1 literally, they must become hard deletes or be retired by date. **This
one decision moves the most rows.**

**2. The policy says how to undo, never that an undo must exist.** Thirteen rows break nothing because
nothing can be done to them: an owner top-up typed against the wrong owner, a levy run, a paid payroll
line, a deposit settlement, a title link. They fit by absence. **Association money is the sharpest
case**: it is held to rule 3 strictly, rule 3 says "reversed with a counter entry", and a levy run has
no reversal at all.

**3. Rule 2 against configuration.** A company's name, a PDF footer, an SMS credential and a template
body are all "corrections". Demanding a sentence for each is probably not what you mean — but currency
and invoice day live in the same handlers and are clearly on the other side of the line. **Where is it?**

**4. Is "ended by date" a removal?** Rule 2 says every removal takes a reason. Rule 5 holds up
effective-dating *"the way a role attachment already is"* as the pattern — and that pattern takes no
reason today. Eight rows end a record visibly with no sentence.

**5. Does an audit line count as keeping the old value?** Four rule-5 rows satisfy "the old value is
kept" only through the audit log. If yes, rule 1 on the audit log becomes the fix everything else rests
on. If no, those rows need effective-dating.

**6. Platform money and platform records.** A subscription payment is money in no company's books, so
rule 3's "counter entry" has nothing to post into. Switching a company off hides no record but removes
a tenant's access to all of them — **not a hide, not a deletion, not a reversal: no rule names it.**

**7. A stored copy on the later record.** A shop sale stores its own price, so changing a product's
price breaks nothing. Does a stored copy downstream satisfy rule 5 generally? If so, several rule-5
rows fall away.

## Two things found in passing, outside the 119

Both read, not reproduced, and both worth a look:

- **A subscription payment can be marked paid twice.** The handler has no status guard and ignores the
  company in the URL; marking the same payment paid again appears to append a second membership period.
- **The platform company edit computes `isActive` as false whenever the body omits it**, and `isActive`
  is in the written keys — so an edit that does not send it appears to deactivate the company.

## Where I would start

Your build order stands, and the audit sharpens one thing: **item 2, owner statement lines, is one
writer and fixes four rows.** I would do it first for that reason, then items 1, 3, 4 and 5 as you
listed them. The questions above do not block any of the five.
