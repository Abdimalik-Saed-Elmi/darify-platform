# A required reason on cancelling an invoice: the cost, measured

Your 01:00 note, item 3: *"Both require a reason… Measure it first and tell me the cost; it looks
like one field and one validation, but it is a money path and I am not guessing on your behalf."*

**Measured, not built.**

## It is less than you think, because half of it is already there

`cancelInvoice` **already accepts a reason** and already carries it into the books: it passes
`req.body.reason` to `syncInvoiceBooks`, which hands it to `reverseJournalEntry`, where it is stored
on the reversing entry. What is missing is not the plumbing — it is that

1. the reason is **optional**, and falls back to the words `"Invoice cancelled"`, and
2. **no screen asks for one**, so in practice every cancellation ever made carries that fallback.

So this is not "add a reason". It is **"stop accepting a cancellation without one"**.

## The change, part by part

| # | Where | What | Time |
|---|---|---|---|
| 1 | `InvoiceController.cancelInvoice` | Refuse an empty reason with `400` and the same sentence the payment path already uses — *"Give a reason for cancelling this invoice"* — before anything is written | **20 min** |
| 2 | `InvoiceDetailView.tsx` | The cancel confirmation dialog already exists; it gains a required reason field and sends it | **45 min** |
| 3 | Tests | Two: a cancel with no reason is refused and **nothing is written**; a cancel with one puts those words on the reversing entry | **30 min** |
| 4 | The gate | tsc, the suite, live Mongo, the golden master | **35 min, measured** |

**About two hours and ten minutes**, end to end, one commit.

## The two things that make it a money path, and they are both small

- **A call that used to succeed will now be refused.** The response shape does not change (ADR-018
  is about shape, and this is a 400 the path already returns for other refusals), but the behaviour
  does. **The web is the only caller**, and it will send the reason, so nothing outside breaks.
- **It is forward-only.** Every cancellation already made keeps the words `"Invoice cancelled"` on
  its reversal. Nothing is migrated, nothing is rewritten, and no figure moves — the reversal itself
  is unchanged.

## What I would do, and am not doing without your word

Build it as above, and **keep the wording identical to the payment path's** so the two neighbouring
screens read the same. The only thing I would add beyond your note: the dialog should say, in one
line, that the invoice **stays on the record** — a person who reads "cancel" and expects the row to
disappear is the person who writes a bad reason.
