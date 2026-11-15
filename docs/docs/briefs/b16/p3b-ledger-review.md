# P3-B ledger review: an association's own Cash & Bank account

Reviewer: independent ledger review, read-only on code. Branch `spike/b16-p3b` @ 71b3579 (one commit on
fac1d3e), worktree `C:\dev\sukaan-wt\b16-aa`. Reviewed by reading `git diff fac1d3e..71b3579` and the code it
touches or relies on (`cash-and-bank-posting.service.ts`, `AccountController.ts`, `accounting.service.ts`
Manual Journals, `opening-balances.service.ts`, `books-catch-up.service.ts`, `ensureChartOfAccounts`,
`levy-payments.service.ts`, `test-support/fake-prisma.ts`). Nothing was run: there are no node_modules, so like
the builder I have seen no test fail or pass.

## Answers to the six questions

**1. Can Company money and association money end up in one Cash & Bank account or one Ledger Account?**
I found no path for that. Here is what I traced:

- *At the moment of giving.* `ensureAssociationBank` (`src/services/books/association-accounts.ts:139-154`)
  now always runs the money check for an account that is not yet in this Book, whether or not a Ledger Account
  exists. It refuses on any Journal Line, a stored balance that is not 0, or any Cash & Bank line other than
  the empty opening line. Before this change the check was skipped when no Ledger Account existed (T1) and the
  balance was never read (T2), so the change tightens the rule as well as loosening it.
- *Between giving and the first levy.* That gap is closed for every account given through the service: the
  account's `bookRef` is set in the PATCH or create transaction, and `postCashAndBank`
  (`cash-and-bank-posting.service.ts:100`) and now `postOpeningBalance` (`:159`) refuse it from then on. One
  gap is left for association rows set *before* this fix (F4).
- *After it, by every writer.* Only two functions write `Account.balance` or `AccountTransaction`, and both now
  refuse an account with a `bookRef` unless the movement is a levy. Manual Journals take Company-Book Ledger
  Accounts only (`accounting.service.ts:773`), and they also go through `postCashAndBank`. The Opening Balances
  list, the catch-up and the chart seed all filter `COMPANY_BOOK`. The books' "two Books" refusal is a second
  line of defence.
- *Concurrency.* It is safe on MongoDB. The take always writes the Account document
  (`association-accounts.ts:162`, executed whenever the check ran), and every Cash & Bank writer increments
  the same document. So a PATCH racing a rent receipt, or two PATCHes racing each other, end in a write
  conflict. If the PATCH commits first, the receipt is retried, sees `bookRef`, and is refused. If the receipt
  commits first, the PATCH aborts. I spot-checked the callers, and all 39 run inside a transaction. The one
  that looked doubtful, `waafi-invoice-payment.service.ts:1187`, passes its transaction client. The losing
  PATCH gets a 500 (F5).
- *`isEmptyOpeningLine`.* It is right in substance:
  - **Currency:** none of this applies. `Account` has no currency field, and ADR-010 allows one currency per Company.
  - **Reversed pair netting to 0:** refused, because each line is non-zero.
  - **A zero line with any other reference:** refused.
  - **A stored balance of 0 with movements behind it:** refused.
  - **One flaw:** the docstring says "exactly 0", but the code accepts anything that rounds to 0 cents (F6).

**2. Same transaction; refusals before any write?** It is the same transaction: both controller paths use
`prisma.$transaction` (`AssociationController.ts:63, 94`), and the building tick passes no `moneyAccountId`.
The refusals do **not** come before every write. `association.update` (`association.service.ts:188`) and the
three Book Ledger Accounts created by `ensureAssociationAccounts` are written before the bank check. The result
is still correct, because the transaction rolls those writes back, and the tests check that the rollback
happens (name change undone, association not created). See F7.

**3. Does the FOREIGN_CASH change hide a real mismatch?** No. The rows it now excuses contribute 0 cents to the
`CASH` sum under the same `toCents` rounding, so `CASH` is unchanged and the excuse covers nothing that moves
money. The only refinement is the sub-cent tolerance (F6). One gap already existed before this change: the
reconciliation never ties `Account.balance` to the sum of its `AccountTransaction`s (F8).

**4. Company with no associations / golden master.** I found no output that can move. `postOpeningBalance`
selects two more fields and throws only when `bookRef` is set, which no Company account has. The demo seed
calls it only on fresh accounts. `isEmptyOpeningLine` and `takeBankIntoBook` run only on association paths.
The account-creation controller and its response are untouched. Only a Company with an association sees a
difference: a given account leaves `GET /admin/financial/accounts` when it is given, not at the first levy
posting.

**5. Tests.** They are real fail-then-pass tests of the rule, not restatements of the code:

- The accounts are opened with the real `postOpeningBalance` and `postCashAndBankOpening`.
- The end-to-end test goes through the real levy payment and the real reconciliation.
- Refusals are checked by exact message and by a state that was rolled back.
- The pure `isEmptyOpeningLine` table is the only part that restates the implementation, and it is harmless.

Five cases have no test (F9).

**6. Ranking of the builder's open items.**

| Item | Rank |
| --- | --- |
| N1, delete | Must be fixed before this lands (F1). |
| N1, deactivate and rename | Can be listed (F2). |
| N2, inactive account accepted | Can be listed (F3). |
| N3, concurrent PATCH gives a 500 | Can be listed (F5). |
| N4, money cannot leave | Can be listed. It is a design gap that needs ADR-045's control-2 posting (F10). |

## Findings

### F1. High. An association's account holding levy money can be soft-deleted, which blocks every correction and strands the money

**Where.** `src/controller/admin/financial/AccountController.ts:259-286` (`deleteAccount`). The only gate is
Module write access (`cashAndBankAccountVisible`, `:268`). There is no `bookRef` or balance check.

**Scenario.**
1. The account "Daryeel OA bank" is opened at 0 and given to the association.
2. A levy payment of 200.00 is recorded into it, and it turns out to be a mistake.
3. An administrator calls `DELETE /admin/financial/accounts/:id`, and the account becomes `isDeleted: true`.

**What then breaks.**
- The cancellation of the 200.00 posts to `payment.accountId` through `postCashAndBank`, which filters
  `isDeleted: false` (`cash-and-bank-posting.service.ts:86-95`). It answers "Cash & Bank Account not found",
  so the correction cannot be made, and "corrections are reversals" fails.
- Every later levy run or payment fails in `ensureAssociationBank` ("not found", `association-accounts.ts:121`).
- The 200.00 of association money sits on a deleted record. There is no restore endpoint.

**Why this blocks the change.** The defect predates P3-B, but before P3-B no screen-made account could become
an association's, so nobody could reach it. P3-B makes it reachable. The contract (`p3b-contract.md` section 1)
also tells the web to read this account through `GET /admin/financial/accounts/:accountId`. That makes it
likely the web opens the existing account-detail page, which has Delete on it.

**Smallest fix.** In `deleteAccount`, select `bookRef` on `existing`. If it is set, answer 400 with "…is an
association's account; it cannot be deleted". This is about 4 lines plus one test.

### F2. Low. An association's account can be deactivated or renamed through the Cash & Bank endpoints

**Where.** `AccountController.ts:138-192` (`updateAccount`). `accountDetailsSchema` allows `isActive`, `name`,
`type` and the rest.

**Scenario.** The account is deactivated. Levy payments then refuse with "not found or inactive"
(`levy-payments.service.ts:266`, `requireActive`). Cancellations still post, because they do not ask for
`requireActive`. The change can be undone with `isActive: true`, and no money moves.

**Fix.** List it. Optionally refuse `isActive: false` and `type` changes when `bookRef` is set. This sits in
the same function as F1.

### F3. Low. An inactive account (or one of a legacy type such as INCOME) can be given through the API

**Where.** `association-accounts.ts:117-120` does not read `isActive`. The picker lists only active accounts.

**Scenario.** A PATCH gives an inactive empty account, so the first levy payment refuses. No money is mixed.

**Fix.** List it. If it is fixed, check `isActive` in `takeBankIntoBook` (`association.service.ts:118`), not in
`ensureAssociationBank`. Every levy posting re-runs `ensureAssociationBank`, so a check there would also block
cancellations on an account deactivated later.

### F4. Low. Association rows whose `moneyAccountId` was stored unchecked before this fix keep the old gap

**Where.** `association.service.ts:189`. The take runs only when a PATCH names `moneyAccountId`.

**Scenario.** The tester's association already holds an account id that has not been taken. Until its next
levy posting, that account is still in the Company's Book. A rent receipt of 750.00 can go into it, and from
then on every levy posting refuses: the association is stuck. No money is mixed, because the take still refuses
the account.

**Fix.** List it (spike or demo data). Or, in `amendAssociationDetails`, take the stored account on any
amendment. Or run a one-off pass that calls `associationAccounts` for every association whose `moneyAccountId`
is set.

### F5. Low. Two requests at once are safe, but one of them gets a 500

**Where.** `AssociationController.ts:94`: a plain `prisma.$transaction` with no retry.

**Scenario.** Two administrators give the same empty account to two associations at the same instant. The
Account document conflicts, so one transaction aborts with P2034 and that user sees "Failed to amend
association". The same happens when the PATCH races a rent receipt that commits first.

A test of this needs a Mongo suite: FakePrisma's write conflict is store-wide (`fake-prisma.ts:362`), so a test
there would prove nothing about per-document behaviour.

**Fix.** List it. Optionally map P2034 to a 409 "try again", or run the PATCH through the retrying runner
(`withCashAndBankTransaction`), as the payment paths do. Add a comment at `association-accounts.ts:162` saying
that the unconditional Account write is what serialises the take against every Cash & Bank writer. It must not
become conditional on anything else.

### F6. Low. `isEmptyOpeningLine` is "rounds to 0 cents", not "exactly 0"

**Where.** `src/services/financial/cash-and-bank-rules.ts:91-93`. The balance test at
`association-accounts.ts:148` has the same tolerance.

**Scenario.** A legacy or raw row with an Opening Balance of 0.004 and a balance of 0.004 is excused and taken,
so 0.4 of a cent of Company money ends up in the association's account. The reconciliation's `toCents` also
reads it as 0, so no alarm is raised. New accounts cannot produce such a row, because `planOpeningBalance`
rounds to cents. The money impact is negligible, but the code does not do what the docstring promises.

**Fix.** Use `row.amount === 0` in `isEmptyOpeningLine`, and `account.balance === 0` (or
`Math.abs(balance) < 1e-9`) in the rule.

### F7. Low. The refusal comes after the first writes

**Where.** `association.service.ts:144-155` and `:188-189`, and `ensureAssociationAccounts` creating the three
Book accounts before `ensureAssociationBank`'s check (`association-accounts.ts:176-192`).

**Effect.** The result is correct only because the whole thing runs in one MongoDB transaction. A future caller
that passes a non-transactional client would leave an association pointing at a refused account, plus three
orphan Ledger Accounts. The header says "Callers pass a transaction", but nothing enforces it.

**Fix.** List it. If it is fixed: have `takeBankIntoBook` take the `moneyAccountId` and run the read-only part
of the check before `association.update`.

### F8. Low (existed before this change). The reconciliation does not tie `Account.balance` to its lines

**Where.** `reconciliation.service.ts:155-162`, where `CASH` compares the books bank with the sum of
`AccountTransaction`s.

**Effect.** A balance that drifted on an association account would not be flagged. P3-B narrows the gap,
because the take now refuses a balance that is not 0, but no control covers it afterwards.

**Fix.** List it. Add a check that `Account.balance` (per money account) equals the sum of its lines.

### F9. Low. Test gaps

The existing tests do fail before and pass after, by reading. The defect test fails on fac1d3e with "already
holds Company money", T1 is let in on fac1d3e, and FOREIGN_CASH fires on the zero line. Five cases have no test:

1. A **soft-deleted** account is refused. The report claims this, but only the "unknown id" and "other
   Company" cases are tested.
2. Company money that exists **only as Journal Lines** on the Cash & Bank Ledger Account (the `lines > 0`
   branch with no Cash & Bank movement) is refused.
3. **Concurrency** (F5). This needs a Mongo test.
4. An inactive account (F3), and the legacy unchecked association (F4).
5. Deleting or deactivating the association's account (F1, F2), once fixed.

### F10. Note (design). Money cannot leave an association's account, and existing association money cannot be brought in

This is N4 and the builder's Q3. A mistaken levy payment can be cancelled, so corrections are possible. Real
association spending, and a bank balance the association already has when it joins, cannot be recorded until
ADR-045's control-2 posting exists. List it. Do not work around it with two unrelated entries (ADR-045,
Brief 9 amendment).

## Verdict

may land after F1
