# Track 6: the association's two big gaps, measured

16 November 2026. Measured, not built: no source file was changed, no server was started, the demo was not run.
Everything below was read in the code unless it says "estimated, not counted".

- API: `/c/dev/sukaan-wt/b15-int`, branch `spike/b19-int`, tip `8cc4784` (the walk read `91b1d9f`; the association files it cites read the same today). Eight files are modified there by another change in flight. One of them, `src/services/books/levy-posting-plans.ts`, is a file this measure leans on; the change swaps the minor-to-major conversion for `fromMinor` and nothing else.
- Web: `/c/dev/sukaan-wt/b13-land-web`, tip `7087237` (the walk read `10114de`).
- Specification: 1.2.9, 3.1.2, 3.7.1, 3.7.5a, 3.8.1 to 3.8.5, 7.2.4; ADR-045 and its Brief 9 amendment.

## The two totals

| | The walk | Measured | Floor if he wants half |
|---|---|---|---|
| **B1. Non-levy money** | 32 to 40 h | **48 h** (44 to 54) | 31 h. Half (24 h) cannot be reached without cutting a control. |
| **B2. Bringing in an existing association** | 16 to 24 h | **38 h** (34 to 42), on top of B1 | 13 h: the opening bank only, no opening arrears. |
| Together | 48 to 64 h | **86 h** (78 to 96) | 44 h |

**I do not agree with the walk's figures. Both are low, B2 by the most.** The walk's descriptions of what is missing are right. Where it is short:

1. **B1**: the walk priced "a document, a posting and a screen". It did not price the reconciliation, which fails with certainty at the first expense unless two of its ties are rewritten (the last section), nor the live-Mongo suite, nor the association statement.
2. **B2**: the walk says it "shares its document with B1". That is true of the opening bank and only of that. The opening arrears per owner cannot share it: an owner's arrears must be Levy rows, because a payment is applied to Levies and to nothing else (`LevyAllocation.levyId`), and a Levy must stand on a levy run that has a budget. That second half is most of the 38 hours.
3. **One disagreement with the walk on where B2 lives.** It points at `ensureAssociationBank` ("must start at exactly 0") as the obstacle. That guard is right and should not be touched: it keeps Company money out of the association's Book. The account still starts at 0; the opening money arrives afterwards, as the association's own document. Nothing in B2 relaxes the guard.

**The one thing I could not name** is in B1, section 2: money that moves between the association and the Company. The management fee the Company charges the association, and the reimbursement of anything the Company paid on its behalf, are probably the association's most regular expenses, and neither is in the 48 hours. ADR-045's amendment forbids them until control 2 exists, and control 2 needs an "approved fee line, reimbursement or resolution" that no record in the system holds.

Hours are for one engineer, with tests. A ledger review round is priced separately in each table, because every money path in this area has come back from review with findings.

---

## B1. Money that is not a levy

### 1. What exists that it can stand on

| Existing piece | Reused as it is | Must change | Why |
|---|---|---|---|
| The association's Book, `bookRef`, `fundRef` (`association-accounts.ts`) | Yes | | Both new documents post inside the same four accounts. |
| The Fund account (LIABILITY) | Yes | | It is the other side of both new entries. No new Ledger Account is needed (see section 2). |
| The association's Cash & Bank account and `ensureAssociationBank` | Yes | | Same account, same "an association banks into an account of its own". |
| `postJournalEntry` / `reverseJournalEntry` with the mixed-Book and per-Fund refusals | Yes | | `writeEntry` already refuses two Books and a line with no Fund. |
| `postCashAndBank` | | **Yes** | `ASSOCIATION_CASH_REFERENCES` allows `LEVY_PAYMENT` and `LEVY_PAYMENT_CANCEL` only; anything else is refused with "…is an association's account; it takes only that association's levy payments". Four references must be added to `CASH_AND_BANK_REFERENCE` and to this list, and the sentence reworded. |
| `nextDocumentNumber` (per association, per year) | Yes | | New kinds beside `ASSOC_LEVY` and `ASSOC_RECEIPT`. |
| `assertBooksOpenFor`, `assertInAssociationScope`, `recordNotInScope` | Yes | | |
| `withCashAndBankTransaction` (write-conflict retry) | Yes | | An expense racing a cancellation for the same money needs it. |
| `raisePostingFailure` | Yes | | |
| The levy payment service (`levy-payments.service.ts`, 512 lines) | The shape only | | Record, cancel with a reason, list. It is the pattern, not shared code: it is welded to Levies and allocations. |
| Levy, LevyRun, budget, arrears, owner statement | No | | Non-levy money touches no owner's balance. The owner register (`owner-balances.ts`) stays as it is. |
| The reconciliation (`reconciliation-rules.ts`, `reconciliation.service.ts`) | Nine of twelve checks | **Three** | Last section. |
| The association statement (`association-statement.service.ts`) | | Yes | It shows budgeted, levied, shortfall and received. It needs "other money in" and "paid out" or it tells the committee half the story. |
| The Company's Expense, Supplier Bill and Transfer documents | **No** | | They post to the Company's Book and its expense accounts. An association expense is not a Company expense; the pickers already hide association accounts from them (ADR-045 amendment). |
| Manual Journal | **No** | | `accounting.service.ts` line 774 reads the Company's Book only, on purpose (control 1). |

**New**: one document model (an association money document with a direction, in or out; or two models), its two posting plans, its service, controller and routes, four Cash & Bank references, three changed reconciliation checks with two new stored terms, two statement lines, and the screens in section 4.

### 2. The money rules

The Fund is a liability held for the owners, and the specification fixes the Book at four accounts (3.1.2). So both entries go straight to the Fund. No income account and no expense account appears, for the same reason a levy posts none (ADR-046).

| Document | Debit | Credit | Fund | Cash & Bank | Resembles |
|---|---|---|---|---|---|
| **Other receipt** (bank interest, a supplier's refund, a gift, money in from outside) | the association's bank | the Fund | up | CREDIT, new reference `ASSOC_RECEIPT` | `planLevyPaymentJournal`'s bank leg with `planLevyJournal`'s Fund leg |
| **Expense from the fund** (guard, electricity, lift repair, bank charges) | the Fund | the association's bank | down | DEBIT, new reference `ASSOC_EXPENSE`, with `requireFunds` | the mirror of the above; nothing in the association's Book debits the Fund today, so there is no plan to copy, only one to mirror |
| **Cancellation of either** | the reversal, through `reverseJournalEntry` | | back | the opposite movement, `ASSOC_RECEIPT_CANCEL` / `ASSOC_EXPENSE_CANCEL` | `cancelLevyPayment` |

Every line carries `associationFundRef`. Every amount is integer minor units, compared exactly. The entry is dated the document's date; a cancellation is dated the moment of cancelling, as the levy payment's is.

The category of an expense (guard, electricity, repair) lives on the document, not in the chart. That keeps the four accounts and the identity. It is a choice, and it is his: the other choice, an expense account per category inside the association's Book, breaks "four accounts", breaks the reconciliation's statement that THREE_WAY follows from the other three checks, and adds about 6 hours (estimated, not counted).

**What I can name but the specification does not settle** (1.2.9 lists "a refund" and "a transfer in" without saying whose):

- A refund *received* from a supplier is an other receipt, above.
- A refund *paid to an owner* of money held as Owner Credit would be Dr Owner Credit / Cr bank. Nothing can create owner credit today (the walk's Q10), so there is nothing to refund. Not in the hours.
- A transfer in from *outside* (a developer's contribution, a donor) is an other receipt, above.
- A transfer between *two accounts of the same association* would be Dr bank B / Cr bank A with no Fund movement. An association has one `moneyAccountId`. Not in the hours.

**What I cannot name.** Money between the association and the Company: the management fee the Company charges, a reimbursement to the Company for something it paid on the association's behalf, or a transfer in from the Company. I can name the association's half (a fee: Dr Fund / Cr the association's bank). I cannot name the entry as a whole, for three reasons read in ADR-045 and its amendment:

1. It is two entries in two Books that must succeed or fail together, and the amendment says such a movement "must not be worked around with two unrelated entries".
2. Control 2 says the movement is matched, inside the transaction, to "an approved fee line, an approved reimbursement or a resolution", and the match is recorded on the posting. No record holds a fee line, an approval or a resolution: the budget is one total with no lines and no approver (the walk's V16), and governance is not built (1.2.8).
3. I cannot say what the Company's side credits. A fee is Company income; a reimbursement clears something the Company paid, and which account that is depends on how the Company recorded paying it.

Until he rules, the expense document must refuse a payee that is the Company itself (section 3), and a live association can pay everyone except its own manager.

**A second question for him, smaller.** ADR-045's control 2 as written covers "every posting that moves association money"; the specification's 3.8.1 says "a movement out of the Association". Read strictly, a payment to the guard is also a movement out and would also need an approval to match. I have measured the expense with an attributed record and a reason, and **without** an approval object. If he reads control 2 strictly, the approval record is extra work that cannot be measured until he says what approves an expense.

### 3. What it must refuse

| Refused | With the sentence |
|---|---|
| A caller who is not an admin of a writable Company, or the module switched off | The admin router and `requireModule("assoc")` already answer; nothing new. |
| A document of another association or Company | `recordNotInScope()`, as levy payments. |
| An amount that is not a whole number of minor units above zero | "The amount must be a whole number of minor units, more than zero" (the levy payment's own sentence). |
| An association with no bank account | "This association has no Cash & Bank Account to pay from" / "…to receive money". |
| Any account but the association's own | "Association money moves only through the association's own Cash & Bank Account". |
| A date before the Books Start Date | `assertBooksOpenFor`'s sentence, unchanged. |
| A date in the future | "The date cannot be in the future". Levy payments do not refuse this today (the walk's Q9); these two should from the first day. |
| No description of what the money is | "Say what this money is for (at least 10 characters)". Ten, to match the budget cancellation, the exclusion and the mismatch resolution. |
| An expense with no payee named | "Name who was paid". |
| An expense larger than the bank holds | `postCashAndBank`'s own "Insufficient balance in <account>", by passing `requireFunds: true`. |
| A payee or payer that is the Company itself (`isCompanySelf`) | "Money cannot move between an association and the company yet; this needs an approved fee line, reimbursement or resolution". The guard for the thing I could not name. |
| Cancelling with no reason | "Give a reason for cancelling this" (at least 10 characters). |
| Cancelling twice | "This is already cancelled", 409, by the same conditional `updateMany` the levy payment uses. |
| Cancelling a receipt whose money has since been spent | "Insufficient balance in <account>". The bank may not go below zero by a cancellation any more than by an expense. Whether the levy payment's cancellation asks this today: estimated, not counted. |
| Editing or deleting either document | No route exists. A correction is a cancellation and a new document. |

There is no "period already taken" refusal to write: these documents claim no period, and there is no period close (3.8.5). When a close exists it must refuse both documents in a closed period; that is not in the hours.

### 4. The screens, counted

**Four new, two changed, one sidebar entry.**

| # | Screen | New or changed |
|---|---|---|
| 1 | Money in and out: one list per association, both directions, cancelled rows kept and marked | new |
| 2 | Record other receipt: amount, date, what it is, from whom, notes | new |
| 3 | Record expense: amount, date, category, payee, what it is, notes; shows what the bank holds | new |
| 4 | The document's own page, with Cancel and its reason, who recorded and who cancelled | new |
| 5 | Reconciliation (`LevyReconciliationPanel.tsx`): the Fund's caption "What the levies have charged, in the books" is no longer true; two new terms; two check labels | changed |
| 6 | Association Statement (`AssociationStatementView.tsx`): other money in, paid out | changed |
| | Sidebar: one item beside Payments | changed |

Screens 2 and 3 can be one form with a switch. A printable voucher is priced separately below.

### 5. The tests

Unit, on the in-memory harness the association suites already use:
- the two posting plans (balanced, Fund on every line, zero refused), in the style of `association-book-guards.test.ts`;
- the service: every refusal in section 3, one test each (15);
- `postCashAndBank`: the four new references pass into an association's account, every Company reference is still refused. The existing test "once it is the association's, Company money cannot be put into it: not a receipt, an expense or a transfer, and not an Opening Balance" must keep passing as it stands;
- `reconciliation-rules.test.ts`: the two rewritten ties, with and without the new terms;
- `reconciliation.b9.test.ts`: the existing case "a journal Dr bank 500.00 / Cr fund 500.00 in the association's Book: MISMATCH on FUND_LEVIED and BANK_RECEIVED" must **still** be a mismatch. That entry is exactly what an other receipt posts. With the document it matches; without the document it must not. This is the test that proves the new arm did not open a hole;
- the association statement's totals with both documents;
- the controller's API test, beside `association-api.test.ts`.

Live Mongo (`TIER2_INDEX_TEST_URL`, a real replica set, as `assoc-statements-fund.mongo.test.ts` and `levy-payments.mongo.test.ts`):
1. a levy run, a payment, an interest receipt, an expense, then a cancelled expense: the reconciliation is MATCHED at each step, and the Company's Book totals are unchanged (the existing "leaves the Company's Book exactly as it was" assertion, repeated);
2. two expenses racing for the last 100.00: exactly one commits (the pattern of "two concurrent payments for the last 100.00");
3. an expense racing the cancellation of the receipt that funded it: the bank never goes below zero;
4. an entry mixing the association's Fund with a Company account is still refused.

### 6. Hours

| Piece | Hours | Reasoning |
|---|---|---|
| Schema: the document, its indexes, two columns on `AssocReconciliation` | 1.5 | Additive; no change to existing rows. |
| Two posting plans, pure, with tests | 2 | About 40 lines each beside the levy plans. |
| Cash & Bank: four references, the allowlist, the reworded refusal, its tests | 1.5 | One list, but it is the lock on the association's account. |
| Service: record both, cancel, list, read; numbering; every refusal | 6 | The levy payment service is 512 lines; this is about half, with no allocations. |
| Service tests | 5 | Fifteen refusals and the happy paths. |
| Controller, routes, API test | 3 | `levy-payment.controller.ts` is 160 lines. |
| Reconciliation: sides, rules, stored terms, the as-at dating of a cancellation, tests | 5 | The dating must follow `paymentCountsAt` exactly or a March run fails because of a June cancellation. |
| Association statement: two lines, its own reconciling assertion, tests | 2 | It throws when its totals do not reconcile; the new lines must not disturb that. |
| Live-Mongo suite, four cases | 4 | The existing fund suite is 402 lines of setup to borrow from. |
| Single-writer and architecture tests | 1 | The new model needs its one-writer scan. |
| Printable voucher (PDF) for either document | 2 | `levy-printables.ts` is the pattern. |
| **API** | **33** | |
| Web: types and API hooks | 1.5 | estimated, not counted |
| Web: list | 3 | estimated, not counted |
| Web: the two record forms | 4 | estimated, not counted |
| Web: document page and cancel | 3 | estimated, not counted |
| Web: reconciliation panel | 1.5 | estimated, not counted |
| Web: statement lines, sidebar | 1.5 | estimated, not counted |
| **Web** | **14.5** | |
| **B1** | **48** | 47.5 by the table |
| A ledger review round and its fixes | 4 to 6 more | Not in the 48. |

**If he wanted half.** Half is 24 and cannot be had honestly. The floor is **31 hours**, 17 cut:
- the voucher (2); the statement lines on both sides (3); the document page, with Cancel moved to the list row (2); the second form, as one dialog on the list with a switch (3); a free-text payee in place of a Person, in the service and its tests (2.5); the controller's read of one document (0.5); one live-Mongo case (1); the list reduced to a plain table (3);
- **not cut**: the reconciliation change (5), the Cash & Bank allowlist (1.5), three of the four live-Mongo cases, the refusals. Cut any of these and the first expense turns every reconciliation red, or the association's account takes money nothing checks.

What he loses at 31: the committee's statement still shows levy money only, nothing prints, and there is no page per document.

---

## B2. An association that already exists

### 1. What an opening balance must do that `opening-balances.service.ts` does not

**An association's fund and bank cannot use the Company's opening-balances path. None of the three opening paths in the books can take it, and each refuses for a reason that is correct.**

| Path | Why it cannot serve |
|---|---|
| `opening-balances.service.ts` (`gatherOpeningLines`, `confirmOpeningBalances`) | It reads Cash & Bank accounts `where … COMPANY_BOOK`, so an association's bank is never offered a line. Its balancing line is `accountKey: "OPENING_BALANCES"`, the Company's equity account: beside an association's bank that is two Books, and `writeEntry` refuses ("A Journal Entry cannot post to two Books"). Its lines carry no `fundRef`, and an association entry without one is refused ("An association entry carries a Fund on every line"). Its source is `OPENING_BALANCES` with id = the Company's id: once per Company, not once per association. It is dated the Company's Books Start Date; an association joins on its own day. Its lines come from PM, HR and stock subledgers; none is the association's. |
| `postOpeningBalance` (the Cash & Bank account's own Opening Balance) | Refuses any account with a `bookRef`, by design (brief 16 P3-B): the Opening Balance is "the Company's own opening money". And the reconciliation counts an `OPENING_BALANCE` row of any amount but 0 as foreign cash. |
| `account-opening.service.ts` (one Ledger Account's opening) | Refuses a Cash & Bank Ledger Account, and posts the other side to `OPENING_BALANCES` in the Company's Book, so the Fund would again be two Books. |

So the association's opening must do four things none of them does:

1. **Post inside the association's Book alone, with its Fund on every line.**
2. **Balance against the Fund, not against equity.** The association's Book has no equity account (3.1.2). What an association holds when it arrives *is* its fund.
3. **Move the Cash & Bank record with the journal**, under a reference of the association's own, so the CASH tie holds and the row is not foreign.
4. **Carry the owners' arrears as documents, one per owner per unit.** The Company's path posts a receivable as one figure drawn from Invoices that already exist. Here nothing exists yet, and the reconciliation's RECEIVABLE check ties the books' Levies Receivable to the owners' register, which is built from Levy rows only (`owner-balances.ts`). A receivable posted as a bare figure fails RECEIVABLE on the first run, and no owner could ever pay it off, because a payment is applied to Levies.

What it can stand on:
- **The opening bank is B1's other receipt** with a kind of its own: same entry, same cash movement, same reconciliation term. This is the part the walk meant by "shares its document".
- **The opening arrears are Levies**, posted through the existing `planLevyJournal` (Dr Levies Receivable / Cr Fund), numbered from the existing `ASSOC_LEVY` counter, on an opening levy run. Then payments, oldest-due-first, ageing, the owner statement, the levy register, reminders and the RECEIVABLE, RUN_TOTAL and LEVY_NUMBERS checks all work on them as they do on any levy.
- The shape of `planOpeningBalances` (typed amounts, one confirmation, re-opened only with a reason) is the pattern for the screen and the "once".

What stands in the way of the opening run, read in `levy-run.service.ts` and the schema:
- `LevyRun.budgetId` is required, and a run is planned from a budget's total by quota. An opening run has typed amounts and no budget.
- `@@unique([associationId, periodStart])` and the overlap check (line 648): an opening run dated the first of a month would take that month from the first real run.
- The next run takes its residual-cent tie-break from the run before it (line 683); an opening run must not be that run.
- `association-statement.service.ts` reports every run as budgeted against levied and throws if they do not reconcile; an opening run has no budget to report.
- Ageing reads `Levy.dueDate`. An opening levy needs its true, old due date while counting in the books from the take-on day. Whether anything assumes the due date is on or after the period start: estimated, not counted.

### 2. The money rules

Taken on as at a day T, on or after the Company's Books Start Date (3.7.5a: the association's Book uses the Company's date).

| Document | Debit | Credit | Fund | Resembles |
|---|---|---|---|---|
| **Opening bank** (what the association's account held on T) | the association's bank | the Fund | up by the bank | B1's other receipt; in the Company's world, `planOpeningBalances` with the Fund in equity's place |
| **Opening levy**, one per owner per unit still owing on T | Levies Receivable | the Fund | up by the arrears | `planLevyJournal`, unchanged |
| Cash & Bank | CREDIT on the association's account, new reference `ASSOC_OPENING` | | | not `OPENING_BALANCE`, which stays the Company's and stays foreign |

After both, the Book reads: bank B, receivable A, Fund B + A. The identity holds: bank = fund − arrears + owner credit, B = (B + A) − A + 0.

The Fund is never typed. It is what the bank and the arrears make it. If the association's old treasurer has a fund figure that differs, the difference is something the old books held that these do not (a debt to a supplier, a deposit), and the screen should show the computed fund so the difference is seen before confirming.

**Opening owner credit** (an owner who had paid ahead) would be Dr bank / Cr Owner Credit for that part. I have left it out and made it a refusal: the reconciliation ties Owner Credit to payments not applied to a levy, so it would need an opening *payment* document per owner, about 5 more hours (estimated, not counted), for a balance the system cannot otherwise create (the walk's Q10).

**Debts the association owed on T** (an unpaid guard) have no account in a four-account Book. They are paid as ordinary expenses after T. I can name no opening entry for them without a fifth account.

### 3. What it must refuse

| Refused | With the sentence |
|---|---|
| A second opening for the same association | "This association's opening balances are already recorded. Re-open them first to change them." (the Company path's own words) |
| An opening after the association has any levy run, payment or non-levy document | "Opening balances are recorded before anything else; this association already has levies or payments". Err toward refusing (3.7.1): an opening slipped in behind real documents rewrites every balance after it. |
| A take-on day before the Books Start Date, or no Books Start Date | `assertBooksOpenFor`'s sentence; "Set the Books Start Date before the opening balances". |
| A take-on day in the future | "The take-on date cannot be in the future". |
| A bank amount with no bank account on the association | "This association has no Cash & Bank Account to hold its opening balance". |
| A negative bank amount, or an amount not in whole minor units | "The opening bank balance cannot be negative". An overdrawn association has no entry I can name in four accounts. |
| An arrears line for a unit not in the association on T | "Unit … is not in the association on the take-on date". |
| An arrears line for a person not of this Company, or the Company itself | `recordNotInScope()`; "The company itself owes no levy". The owner need **not** be a current owner: a former owner's old arrears are exactly what is being brought in. |
| Two arrears lines for the same owner, unit and due date | "… is listed twice". |
| An arrears line with a due date after T | "Opening arrears were due before the take-on date; issue a levy for anything later". |
| An arrears line of zero | Dropped, not refused. |
| An opening owner credit | "An owner's advance payment cannot be brought in yet". |
| Re-opening without a reason | "Give a reason for re-opening the opening balances" (at least 10 characters). |
| Re-opening after any payment has been applied to an opening levy, or any later document exists | "The opening balances can no longer be re-opened: payments have been applied to them. Cancel those first." A levy run cannot be taken back at all today (the walk's Q1); the opening run would be the first that can, and only while untouched. |
| The Opening Balance button on the Cash & Bank screen, for an association's account | Already refused today. It must stay refused; the opening comes through the association, never through that screen. |

### 4. The screens, counted

**One new, three changed.**

| # | Screen | New or changed |
|---|---|---|
| 1 | Opening balances, per association: the take-on date, the bank amount, a table of owner, unit, amount and due date, the computed fund, one confirmation; afterwards read-only with Re-open and its reason | new |
| 2 | The association's page: a line saying whether opening balances are recorded, and the way in | changed |
| 3 | Association Statement: the opening run shown as "Brought in on <date>", not as a budget | changed |
| 4 | Levy register and levy notice: an opening levy labelled as brought in, with no period | changed |

A file import of the arrears table (forty units, perhaps a hundred lines) is not counted. Typed by hand it is slow but possible.

### 5. The tests

Unit:
- the opening run: lines to Levies, numbering from the counter, the Fund on every line, every refusal in section 3 (15);
- the next real levy run after an opening: its period is free, and its residual tie-break ignores the opening run;
- `reconciliation-rules` and `reconciliation.b9`: RUN_TOTAL passes for an opening run with no budget and still fails for "a levy that no run issued" (the existing NEW-1 case must stay red); FUND_LEVIED with the opening term;
- the association statement does not throw on, and does not count as budgeted, an opening run;
- ageing of an opening levy by its old due date; the owner statement's first line;
- `association-book-guards.test.ts` unchanged: "an Opening Balance of one cent is Company money" stays true.

Live Mongo:
1. an association taken on with 12,000.00 in the bank and three owners behind; then a real levy run; then a payment that clears an opening levy first because it is the oldest due; the reconciliation MATCHED after each; the Company's Book untouched;
2. two confirmations of the same opening at once: exactly one commits;
3. a re-open, then a second opening with different figures: MATCHED, and the reversed entries are kept.

### 6. Hours

Assuming B1 is built first. Built alone, add about 8 (the Cash & Bank references and the reconciliation's new term, which B1 otherwise brings).

| Piece | Hours | Reasoning |
|---|---|---|
| Opening bank: B1's receipt with its own kind, once per association, its refusals | 3 | A kind and a guard on a document that exists. |
| Its tests | 2 | |
| Opening levy run: the schema change (a run with no budget), typed lines to Levies, numbering, posting, the period key that does not take a real month, the tie-break skip | 8 | The levy run service is 824 lines and assumes a budget throughout. This is the hazard. |
| Its tests | 5 | |
| The association statement, levy register and notice made to read an opening run | 2 | The statement throws when it cannot reconcile a run to a budget. |
| Reconciliation: RUN_TOTAL for a run with no budget, the opening term, tests | 2 | |
| One service that confirms bank and arrears in one transaction, and re-opens with a reason | 3 | Half an opening is worse than none. |
| Controller, routes, API test | 2 | |
| Live-Mongo suite, three cases | 3 | |
| **API** | **30** | |
| Web: the opening screen | 6 | estimated, not counted |
| Web: the three changed screens | 2 | estimated, not counted |
| **Web** | **8** | |
| **B2** | **38** | |
| A ledger review round and its fixes | 4 to 6 more | Not in the 38. |

**If he wanted half: 13 hours, the opening bank only.**
- Built: the bank's opening and its tests (5), the reconciliation term's test (1), the controller (1.5), two live-Mongo cases (2), a small screen with a date and one amount (3.5).
- Cut: the whole opening levy run. No owner's old arrears are brought in.
- What the client then does: collects old arrears outside the system and records each sum, as it arrives, as an other receipt ("arrears from before <date>"). The bank and the fund are right from the first day. What is lost is the list of who is behind from before, their ageing, their reminders and their statements, until those owners fall behind on a levy issued here.

That is a fair half for a first client whose old arrears are small, and a poor one for a building where the arrears are the reason they are hiring a manager.

---

## What the walk may have missed: does the reconciliation still hold?

**The comparison he asked about holds as written. Three other arms do not, and two of them fail with certainty.**

The reconciliation has twelve checks. Read against the two new entries (Dr bank / Cr Fund, and Dr Fund / Cr bank):

| Check | With non-levy money | Why |
|---|---|---|
| **CASH** (the books' bank against the Cash & Bank record) | **Holds, unchanged** | Both sides move by the same amount, written from the same input in one transaction. This is the comparison of the books against the Cash & Bank record, and it needs no new arm. |
| THREE_WAY (bank = fund − arrears + owner credit) | Holds, unchanged | Bank and Fund move together. True only because the entries go straight to the Fund; with expense accounts in the Book it would break. |
| RECEIVABLE, OWNER_CREDIT, OVER_APPLIED, RUN_TOTAL, LEVY_NUMBERS | Hold, unchanged | No owner, levy or run is touched. |
| BOOK_BALANCE, NOT_INTEGER | Hold, unchanged | |
| **FOREIGN_CASH** | **Fails** | Its list is the two levy references. Every non-levy movement is foreign by definition. The list needs the four new references (five with B2's). |
| **FUND_LEVIED** (fund = levies issued) | **Fails at the first receipt or expense** | The fund is no longer only what was levied. It must become: fund = levies issued + other receipts − expenses. |
| **BANK_RECEIVED** (bank = levy payments received) | **Fails at the first receipt or expense** | It must become: bank = levy payments + other receipts − expenses. |

So: **no new check, but a new arm in two of the old ones.** Two new terms, read from the new documents and never from the journal ("other receipts" and "expenses", each as at the period end, a cancelled document ceasing to count at its cancellation exactly as a cancelled payment does), stored on the reconciliation row and printed. This is what 7.2.4 means by "its own posting and reconciliation term". The walk's B1 names `FOREIGN_CASH` only.

Two things to hold on to when it is built:

1. **The two ties must stay ties to documents.** The existing test "a journal Dr bank 500.00 / Cr fund 500.00 … MISMATCH on FUND_LEVIED and BANK_RECEIVED" posts exactly what an other receipt will post. It must stay red when no document stands behind the entry. If the new terms were read from the journal or from the Cash & Bank rows, both ties would pass for any entry at all, and the reconciliation would have lost its only comparison of the fund and the bank with something the journal did not write.
2. **FOREIGN_CASH alone proves little once the list is longer.** It checks a row's reference type, not that a document exists. That gap is closed today, and stays closed, only through CASH and BANK_RECEIVED together: the cash record equals the books' bank, and the books' bank equals the documents. So BANK_RECEIVED's new arm is the one that does the work, and it is why the reconciliation change cannot be among the cuts.

The limit the rules file already states stays true and gets wider: an expense keyed as 20,000 for 2,000 writes the document, the cash and the journal from one input, and all three agree. With levy money, the owner who paid notices. With an expense, nobody inside the system does. Only a bank statement from outside catches it, and there is no import (3.8.6). A live association spending money makes that limit matter more than it did.

On the screen, the Fund's caption ("What the levies have charged, in the books") becomes untrue the day B1 ships, and the screen names only four terms. Counted in B1's screens.

---

## Not done

Nothing was run: no test, no server, no demo. Every hour is a judgment from the size of the neighbouring code; every web hour is estimated, not counted. Three readings stopped short of the outcome and are marked where they stand: whether anything assumes a levy's due date is on or after its period start; whether the levy payment's cancellation refuses to take the bank below zero; and what control 2 demands of a payment to a third party, which is a ruling and not a reading.

---

Measured by Claude (a Claude Code agent), on the model Fable 5.2 (`claude-fable-5-2`).
