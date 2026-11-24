# "Record payment" that records nothing — measured

> "**'Record payment' that records nothing goes into the money lane, high.** Worse than the dead
> Delete button: that one refused honestly. This one **tells a service provider that money was
> received** and writes a status and a timestamp — no amount, no method, no account, no entry. **A
> system that says money arrived when nothing was recorded is lying to the person who trusts it
> most.**"
>
> — the owner, 17 November 2026, 01:20

The charge path landed at 02:21, so the money lane is open and this is next. Measured before built,
because it is above a day and his standing rule is to stop and say so.

---

## What it does today

`markUtilityBillPaid` (`src/controller/utility/UtilityBillController.ts:666`) writes exactly:

```ts
data: { status: UtilityBillStatus.PAID, paidAt: new Date() }
```

A status and a timestamp. No amount, no method, no account, no reference, no partial payment, and no
way to undo it — there is no route in that group that un-pays a bill.

## Three things that shape the fix, all verified

1. **There is no model to record a payment into.** `UtilityBillPayment` does not exist.
2. **But the right shape already exists one model over.** `BulkUtilityBillPayment` — the company
   paying *its* provider — carries `amount`, `paidAt`, `reference`, `notes`,
   `cashAndBankTransactionId`, `recordedById` and `cancelledById`. The mirror for the provider's bill
   to a tenant is simply missing.
3. **The provider has no books, and utility bills post nothing.** A `UtilityCompany` has no accounts
   and no book — only a `parentCompanyId` — and nothing under `src/services/books/` or
   `src/services/utility/` posts a journal entry for a utility bill. **So this is a record, not a
   posting**, which makes it smaller than it looks and keeps it out of the ledger invariants.

### And a finding in its own right

**`UtilityBill` is not in the money-writer register.** A utility bill charges a tenant real money and
nothing pins who may create one — **the utility area's money is in exactly the position the
association's money was in this morning**, one area over. Whatever is decided below, the register
should gain `UtilityBill` and whatever payment model follows it.

---

## Two versions, with numbers

### (a) Record the amount on the bill — **4 hours**, range 3–6

`paidAmount`, `paidMethod` and `paidReference` on `UtilityBill`, written by the same route, with the
dialog asking for them.

- stops the lie: the system records what it says it received;
- no payment history, **no partial payments**, no cancel path;
- one schema change, one controller, one dialog; the golden master gains three fields on one model.

### (b) The payment model, patterned on `BulkUtilityBillPayment` — **17 hours**, range 14–21

| | hours |
|---|---|
| the `UtilityBillPayment` model, its area-register entry and the architecture test | 2 |
| the controller: write the payment, sum it, set `PAID` only when the sum reaches the total, refuse an over-payment | 3 |
| the cancel path, which `BulkUtilityBillPayment` has and nothing here does | 1 |
| **the money-writer register for the utility area** — `UtilityBill` and the new model, every site with a basis | 2 |
| planted failures: no amount refused; a partial payment leaves the bill unpaid; an over-payment refused; **a new writer outside the single writer fails the build** | 3 |
| the web: the dialog gains an amount, a method and a reference; the bill page shows what was paid and when | 3 |
| the golden master: a new model and a changed one | 1 |
| ledger review, by someone who did not write it | 2 |

Estimated, not counted, and above a day — so it stops here for his word.

---

## The recommendation

**(a) tonight, (b) when partial payments are asked for.**

The lie is the urgent part, and (a) ends it for four hours: the system stops claiming a payment it
cannot describe. What (a) does not give is a *history* — and the moment a provider takes half the
money, or takes it twice, or needs to undo it, (a) has nowhere to put that and (b) is the only answer.

Two things I would not cut from either:

- **the register entry for `UtilityBill`.** It is two hours inside (b) and it is the half-hour of (a),
  and it closes the same hole tonight's association work closed. A money model nothing pins is how
  the eleventh writer arrives.
- **refusing an over-payment.** Without a sum there is nothing to compare against, so (a) must at
  least refuse an amount greater than `totalAmount`, or it records a number it knows is wrong.

**One thing (a) must not do:** mark the bill `PAID` when the amount recorded is less than the total.
If the dialog takes an amount, the status has to follow the amount — otherwise (a) has replaced a
silent lie with a documented one.
