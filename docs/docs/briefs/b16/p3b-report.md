# P3-B report: an association can be given a Cash & Bank account, and levy payments can be recorded

Builder P3-B. Worktree `C:\dev\sukaan-wt\b16-aa` (sukaan-api), branch `spike/b16-p3b`, cut from
`phase-0/boundaries` @ fac1d3e. One commit, pushed: **71b3579**.

Shape copied: `src/areas/assoc/levy-payments.service.ts` and its caller of books,
`src/areas/assoc/association-books.ts` (rule in the service, books' refusal answered as a 400, one transaction,
tests on FakePrisma through the real services).

**Nothing was run.** There are no node_modules in the worktree: no tsc, no vitest, no mongod. Everything below
is by reading. Every test is written to fail on fac1d3e and pass on 71b3579, but none has been seen to do either.
The orchestrator's gates are the first run (section 6).

Contract for the web: `docs/briefs/b16/p3b-contract.md` (no new endpoint, no new request or response field).

## 1. Diagnosis

Three things were wrong, not one. (All line numbers are on fac1d3e.)

**1a. The rule counted a line of nothing as Company money.**
`src/controller/admin/financial/AccountController.ts:103-121` creates every Cash & Bank account by writing the
row, then `postOpeningBalance` (`src/services/financial/cash-and-bank-posting.service.ts:139-210`), which
always writes an `AccountTransaction` with reference `OPENING_BALANCE`, even when the amount is 0 (line 195).
(At 0 it writes no Journal Entry: `planCashAndBankOpeningJournal`, `src/services/books/posting-plans.ts:250`.)
The association rule, `ensureAssociationBank` in `src/services/books/association-accounts.ts:129-137`, counted
every `AccountTransaction` on the account and refused if there was even one. So every account made on the
screen was refused, for ever. Only an account inserted raw (the demo seed, the test seeds) had no line.

**1b. The account was stored unchecked and judged later, somewhere else.**
`amendAssociationDetails` (`src/areas/assoc/association.service.ts:148`) wrote whatever `moneyAccountId` it was
given: an account holding money, a deleted one, an id that does not exist. The PATCH answered 200. The rule in
1a ran only at the first levy run or levy payment (`association-books.ts:23`). That is exactly what the tester
saw at step 24: the PATCH "worked", and the payment then refused.

It also left a gap. Between the PATCH and the first levy posting the account was still in the Company's Book,
so a rent receipt or an expense could go into it. (No money was mixed by that: the claim then refused. But the
association was stuck again.)

**1c. The association's own control would have raised a false alarm.**
`src/areas/assoc/reconciliation.service.ts:157` counts every Cash & Bank line on the association's account
that a levy did not write, and fails the three-way reconciliation with `FOREIGN_CASH` if there is one. Had 1a
alone been fixed, every association with a screen-made account would have shown `MISMATCH` on its first
reconciliation, because of the same line of 0.

Found on the way, and they are real (section 5): the rule in 1a was never asked at all for an account that had
no Ledger Account yet, and it never looked at the account's balance.

## 2. The fix chosen

Candidate (i), plus two things it needs to be correct. Four small changes, 88 lines of production code.

1. **One definition of "a line that moves no money"**:
   `isEmptyOpeningLine` in `src/services/financial/cash-and-bank-rules.ts`: reference `OPENING_BALANCE` and an
   amount of exactly 0. An Opening Balance of one cent is money. A zero line with any other reference is not
   excused. The rule (1a) and the control (1c) both use it, so they cannot disagree.

2. **The rule** (`ensureAssociationBank`, `src/services/books/association-accounts.ts`). An account not yet in
   the association's Book comes in only if **all three** hold: no Journal Line on its Ledger Account; a balance
   of 0; no Cash & Bank line other than the empty opening line. This is looser than before in one way only
   (the line of 0) and tighter in two (section 5, T1 and T2). The messages are unchanged.

3. **The control** (`reconciliation.service.ts`): the empty opening line is not `FOREIGN_CASH`. It adds 0 to the
   `CASH` sum, so that check is untouched.

4. **The account is checked and taken when it is given** (`takeBankIntoBook` in `association.service.ts`,
   called by `amendAssociationDetails` and `createAssociation` when a `moneyAccountId` is given). It calls the
   same books rule through the area's existing caller, inside the caller's transaction. A refusal becomes a 400
   with the rule's words and rolls the whole change back. An accepted account is the association's at once, so
   `postCashAndBank`'s existing refusal (`cash-and-bank-posting.service.ts:100`) protects it from that moment.

And one hole closed, six lines (section 5, H1): `postOpeningBalance` now refuses an association's account.

### Why not the others

- **(ii) no opening line when the opening balance is 0.** It changes what the account-creation controller writes
  for every Company, so the golden master very likely moves (every account opened at 0 loses its first statement
  line). The statement code also treats the opening line as the first line of every account
  (`account-statement.service.ts:93-97`). And it fixes nothing for accounts that already exist: the tester's
  account, and any account a customer has already made, would still be refused. (i) fixes those too.
- **(iii) the association creates its own fresh account.** It needs either a new endpoint or a new body field
  carrying an account's details (name, kind, bank name, number), and a second place that creates Cash & Bank
  accounts. The brief says the API is given, and the Cash & Bank screen already does this well. It would also
  leave the existing accounts refused. I would still call (iii) the better long-term shape (question Q1).
- **(i) alone, without change 4.** It works, but leaves 1b: a wrong choice is accepted and fails later on
  another screen, and the gap stays open. Change 4 is 12 lines and uses only what exists.

### What did not change

No endpoint, route, validation schema, response shape or Prisma schema. The account-creation controller is
untouched. `listAccounts` is untouched. The messages of the rule are untouched. The levy payment and levy run
services are untouched (they still ask the rule on every posting; it is idempotent).

## 3. Behaviour the caller will notice

- `PATCH /admin/associations/:id { moneyAccountId }` now refuses (400) an account that holds money, belongs to
  another association, is deleted, is another Company's, or does not exist. Before, all of those answered 200.
- `POST /admin/associations` with a `moneyAccountId` applies the same rule. The building's Association tick does
  not pass one, so it is unaffected.
- Once given, the account leaves `GET /admin/financial/accounts` (that list has always shown the Company's Book
  only). Before, it left the list at the first levy posting.
- An association whose `moneyAccountId` was already set before this fix (the tester's) needs nothing done: its
  next levy run or payment takes the account under the corrected rule.

## 4. Tests: what each one proves

"Fails before" means on fac1d3e, by reading. "Control" means it passes before and after, and is there to show
the rule was not loosened.

### `src/services/books/association-book-guards.test.ts` (the rule; accounts opened exactly as the controller opens them)

| Test | Proves | Before |
| --- | --- | --- |
| the line itself: only an Opening Balance of exactly 0 moves no money | The definition: 0 yes; 0.01 no; a zero line with another reference, a null one, or none, no. | Fails (function did not exist) |
| THE DEFECT: an account made on the Cash & Bank screen with Opening Balance 0 is taken | The defect. Also: the same Ledger Account is moved, never a second one; asking again changes nothing. | Fails: "already holds Company money" |
| an Opening Balance of one cent is Company money | Refused; account and Ledger Account stay the Company's. | Control |
| an Opening Balance dated before the Books Start Date is still Company money | No Journal Entry exists for it, only the Cash & Bank line; still refused. | Control |
| opened at 0 and then used by the Company, even back to a balance of 0 | A receipt in and its deletion out: balance 0, still refused. | Control |
| a movement of 0 that is not the Opening Balance line is not excused | The excuse is for that one line only. | Control |
| tightened: Company money but no Ledger Account yet | T1 in section 5. | Fails: it was let in |
| tightened: a balance that no movement explains | T2 in section 5 (with and without a Ledger Account). | Fails: it was let in |
| an account another association has taken is refused by name | Unchanged rule, on a screen-made account. | Fails only because the first take was refused |
| once it is the association's, Company money cannot be put into it | Receipt, expense, transfer refused; and the Opening Balance path (H1). | Fails at the take; the H1 half fails by itself too |

### `src/areas/assoc/association.service.test.ts` (giving the account; schema-aware FakePrisma)

| Test | Proves | Before |
| --- | --- | --- |
| an empty account is taken into the Association's Book in the same transaction | Change 4; giving it twice is harmless. | Fails (no `bookRef`) |
| holds Company money: refused (400) with the rule's words, nothing saved | Status, exact message, and that a name change in the same PATCH is rolled back too. | Fails (accepted) |
| an unknown account, and another Company's, are refused (400) | The id is no longer stored unchecked; record scope. | Fails (accepted) |
| an account another Association has taken is refused, and stays with the first | | Fails (accepted) |
| clearing the field is still allowed, and the account stays the Association's | `null` still works; the account never goes back to the Company. | Fails at the first step |
| an amendment that does not name the account touches no account | No side effect on other PATCHes. | Control |
| createAssociation with a money account applies the same rule | Taken when empty; when not, the association is not created at all. | Fails |

One existing test changed, and I declare it: "lists the Company's Associations ... and amends details" gave the
association an account id that did not exist. It now seeds that account first. The old behaviour (any id is
accepted) is the defect in 1b.

### `src/controller/admin/association/association-api.test.ts` (through the real router, gate, validation, controller)

| Test | Proves | Before |
| --- | --- | --- |
| PATCH { moneyAccountId }: empty taken (200); Company money refused (400) with the reason; nothing saved | The contract, as the web sees it: body shapes for the refusal, the unknown id, the malformed id; 200 with `data.moneyAccountId`; a refused change writes no audit row, an accepted one writes one. | Fails (first PATCH answered 200) |

### `src/areas/assoc/reconciliation.b9.test.ts` (end to end through the real levy run, payment and reconciliation)

| Test | Proves | Before |
| --- | --- | --- |
| THE DEFECT, end to end | Account opened at 0 on the screen, given to the association, a levy payment of 200.00 recorded into it, the account's lines are the opening 0 and the levy 200, and the reconciliation is MATCHED with no failed check. | Fails |
| the Opening Balance line of 0 is not foreign cash; nothing else is excused by it | Change 3. And one cent of Opening Balance still raises `CASH` and `FOREIGN_CASH`. | Fails (FOREIGN_CASH) |
| an account holding Company money is refused when it is given, and the association keeps the account it had | The next levy payment still goes to the old account. | Fails (accepted) |
| after it is given, a rent receipt into it is refused | The gap in 1b is closed. | Fails (accepted: 750.00 landed) |

## 5. Can Company money get into an association's account afterwards?

I traced every writer of `Account.balance` and `AccountTransaction` in `src` (there are two functions, both in
`cash-and-bank-posting.service.ts`).

**Closed already, before this work:** rent receipt, expense, transfer (either side), payroll, salary advance,
owner top-up and payout, deposit refund, POS, stock, supplier and bulk utility payments, sales deposits, PM
holding deposits, Manual Journals. All go through `postCashAndBank`, which refuses an association's account for
any reference but a levy payment or its cancellation (line 100). On top of that, the books refuse a Journal
Entry whose lines are in two Books. The pickers on those screens do not list an association's account.

**H1. Opening Balance. Was open; fixed here.**
`POST /admin/financial/accounts/:id/opening-balance` calls `postOpeningBalance`, which does not go through
`postCashAndBank`. On an association's account that has no opening date yet (any account not made on the
screen: the demo seed's, or a customer's from before Opening Balances existed), with a date before the Books
Start Date, it added the amount to the balance and wrote the line, and nothing was journalled, so the books'
two-Books refusal never ran. Money that is not levy money, in the association's account, with no entry in any
Book. The reconciliation would have caught it afterwards (`CASH`, `FOREIGN_CASH`); nothing prevented it.
Now refused with the same words as line 100. Accounts made on the screen were never exposed ("already set").

**T1. An account with no Ledger Account was never asked. Was open; fixed here.**
On fac1d3e the money check sat inside `if (ledger && ...)`. An account from before the books, with rent in its
Cash & Bank record and no Ledger Account yet (a Company that has never opened an accounting page), was given a
new Ledger Account in the association's Book with no question. Its rent would then have counted as the
association's cash. The check is now asked whether or not a Ledger Account exists.

**T2. The balance was never looked at. Fixed here.**
An account whose balance is not 0 but which has no line explaining it (older data) is now refused.

**The gap before the first levy posting (1b). Fixed here** for anything given through the service. An
association row whose account was set before this fix is taken at its next levy posting, by the same rule.

**Still open, not money but worth knowing. Not fixed:**

- N1. An association's account can be renamed, deactivated or soft-deleted from the Cash & Bank endpoints by id
  (`AccountController.ts:138-192, 259-286`), even while it holds levy money. Levy payments then refuse
  ("not found or inactive"). Nothing is lost; it is a way to lock oneself out.
- N2. An inactive account can be given to an association (the PATCH does not ask). The first payment refuses.
  The picker's list shows only active accounts, so it needs the API.
- N3. Two administrators giving the same empty account to two associations at the same instant: the database
  aborts one of them (both write the account row), and that one gets a 500, not a clear message. Safe, unkind.
- N4. Money cannot leave an association's account at all. There is no association expense, and a transfer is
  refused. That is this slice's design, but it means a mistaken levy payment can only be cancelled, and money
  truly spent by the association cannot be recorded (Q3).

## 6. Golden master, and what the orchestrator must run

**Expected golden-master effect: none.** No output should move. The reasons, so they can be checked:

- The account-creation controller is not changed, and `postOpeningBalance` writes exactly what it wrote; it
  only selects two more fields and refuses when `bookRef` is set, which no golden-master row has.
- `isEmptyOpeningLine` is used only on the association paths.
- The golden-master scenario has no association and no `bookRef` (`scripts/golden-master/scenario.ts`: no match
  for either word).

If anything does move, it is a mistake of mine, not a declared change.

Run, in this order:

1. `npx tsc --noEmit` (I could not compile; most likely place for a slip is the tests' typing).
2. The four changed test files:
   `npx vitest run src/services/books/association-book-guards.test.ts src/areas/assoc/association.service.test.ts src/areas/assoc/reconciliation.b9.test.ts src/controller/admin/association/association-api.test.ts`
3. Fail-then-pass: the same four on fac1d3e with only the test files from 71b3579 checked out. Expected: the
   rows marked "Fails" in section 4 fail, the "Control" rows pass.
4. The architecture tests (`src/architecture/**`): `association.service.ts` (assoc) now imports
   `@/services/books/journal-rules` and `./association-books`; `association-accounts.ts` (books) now imports
   `@/services/financial/cash-and-bank-rules`. Both edges already exist elsewhere in the same areas
   (`levy-payment.controller.ts:6`; `event-postings.service.ts:3`), so I expect no new violation.
5. The whole unit suite, then the Mongo suites, in particular
   `src/areas/assoc/assoc-statements-fund.mongo.test.ts` (its "refuses a bank that already holds Company
   money" test must still pass) and `src/areas/assoc/levy-payments.mongo.test.ts`.
6. The golden master.
7. By hand, the tester's story: create an account with Opening Balance 0, give it to the association, record
   the three payments, look at arrears and the reconciliation.

Where I am least sure, by reading only:

- The schema-aware FakePrisma (`association.service.test.ts`, `association-api.test.ts`) has not created Ledger
  Accounts in those two files before. If it rejects `ledgerAccount.create` for a reason of its own, those tests
  fail for a test-support reason, not a rule reason.
- `rejects.toMatchObject({ statusCode, message })` on an error object: I believe it matches; if not, the
  assertion needs `toThrow` for the message and a separate check for the status.

## 7. Questions for the owner

- **Q1.** Is "make an empty account on Cash & Bank, then choose it on the association" the flow you want, or
  should the association screen (or the building's Association tick) create the account itself? The second
  needs a new field carrying the account's details, which is an API change, so I did not do it. I am asking
  plainly because the brief says the API is given.
- **Q2.** Once an account is an association's, it never returns to the Company, even if the field is cleared or
  the choice was a mistake (an empty account chosen for the wrong association). Is that right? Today the only
  remedy for a mistake is to make another empty account. A "give it back while it is still empty" rule is
  possible and safe, but it is new behaviour.
- **Q3.** An association that already has money in its bank when it joins Sukaan cannot record it: an Opening
  Balance is refused (rightly, since that path credits the Company's own opening account). It needs its own
  entry in the association's Book (bank against fund). Is that wanted, and when?
- **Q4.** Should deleting or deactivating an association's account from the Cash & Bank screen be refused while
  it is the association's (N1)? I think yes; it is a small change in the account controller.
- **Q5.** The association's account does not appear on the Cash & Bank list at all (by design since Brief 9).
  Where should an administrator see its balance and statement? The single-account read answers it by id; no
  screen links to it that I know of.

## 8. Undone

- Nothing run (see the top).
- N1 to N4 not fixed; Q1 to Q5 open.
- No change to the web. The picker's "offer only accounts with a balance of 0" is a convenience on the web side;
  the server is the judge. A server-side list of exactly the accounts that may be chosen would need a query
  parameter on the accounts list; I did not add it, since the refusal on save is clear and exact.

## 9. After the ledger review (`p3b-ledger-review.md`, verdict "may land after F1")

Second commit, pushed: **3c6e533** (on 71b3579). Again nothing was run; by reading only.

**F1 (High, required): done.** `deleteAccount` in `src/controller/admin/financial/AccountController.ts` now
refuses an account whose `bookRef` is set:

- 400 `{ "success": false, "error": "<account name> is an association's account; it cannot be deleted", "code": "ASSOCIATION_ACCOUNT_NOT_DELETABLE" }`
- The check comes after the existing Module check, so a Company that may not use Association Management still
  gets the same 404 as before. `bookRef` is hidden from whole-row reads, so it is read by an explicit select.
- A Company account is deleted exactly as before; no golden-master output moves (no golden-master row has a
  `bookRef`).
- This is N1's delete half and my Q4's delete half. Deactivate and rename (F2) are left alone, as told.

Tests, in `src/services/financial/association-account-pickers.test.ts` (the existing file that drives
`AccountController` handlers against an association's account):

| Test | Proves | On 71b3579 |
| --- | --- | --- |
| DELETE on the association's account is refused (400) in plain words with a stable code, and the account is untouched | Status, exact message, code; the row is still live, active and the association's. | Fails (200, deleted) |
| so a levy payment in it can still be cancelled afterwards | The reviewer's scenario: 200.00 in, Delete tried, the cancellation still posts and the balance is 0. | Fails ("Cash & Bank Account not found") |
| the Company's own account is deleted as before | Soft delete unchanged. | Control |
| while the Company may not use Association Management the account still answers as not found | The earlier 404 is unchanged. | Control |

The file's `call` helper gained a `params` argument (default `{}`), so the three existing tests are unchanged.

**F6 (Low): done.** `isEmptyOpeningLine` is now `amount === 0`, and the rule's balance test is `balance !== 0`
(a balance that was never written still reads as 0). The comment now says what the code does. Tests, in
`src/services/books/association-book-guards.test.ts`: two rows added to the definition's table (0.004 and
-0.004 are not empty), and a new test "ledger review F6: 0.004 is not nothing, as an Opening Balance line or as
a balance" (an account with an Opening Balance line of 0.004, and one with a balance of 0.004, are both
refused). Both fail on 71b3579, where they rounded to 0 cents. Side effect, intended: in the reconciliation such
a line on an association's account now counts as `FOREIGN_CASH`.

**F5: comment only, done.** Above the Account write in `ensureAssociationBank`
(`src/services/books/association-accounts.ts`): that write is what makes two requests at once safe, and must
never become conditional on anything else.

**Left alone, for the owner's list:** F2, F3, F4, F7, F8, F9, F10.

**Test files changed in 3c6e533:** exactly two:
`src/services/financial/association-account-pickers.test.ts` and
`src/services/books/association-book-guards.test.ts`.

**Add to the orchestrator's run (section 6, step 2):** `src/services/financial/association-account-pickers.test.ts`.
The one place I am unsure of in it: the new tests switch Association Management on through
`process.env.ENABLED_MODULES` and a seeded `entitlement` row, as `association-api.test.ts` does; if the access
check needs more than that on the plain (schema-less) FakePrisma, the first two new tests answer 404 for a
test-support reason.
