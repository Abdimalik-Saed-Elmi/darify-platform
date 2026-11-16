# Association money: controls 2 and 3, measured

16 November 2026. For the owner's ruling of 18:45, section 2: "Measure controls 2 and 3."
Measured only. No production code was written and no source file was changed.

## The two numbers, and the record

| | Hours | What is inside |
|---|---|---|
| **Control 2** (the invariant inside the posting's transaction) | **51** | 17 for the approval record it matches against, 26 for the invariant and its tests, 6 for a ledger review round, 2 for the gates |
| **Control 3** (the out-of-band re-check that alarms) | **28** | the re-check, the job, the alarm, the independence test, the planted failures, a ledger review round |
| Both | **79** | API only. No screen is in either number. |

**The approval record has to be an append-only authority, owned by the association, to pay one named payee up to a stated amount over stated dates, of one of three kinds (fee line, reimbursement, resolution), recorded by one person and approved by a different one, and drawn down by every posting that takes money out of the association's bank.**

Every hour here is a judgment from the size of the neighbouring code: **estimated, not counted**. Nothing was run. What I did count is marked "counted".

Control 3 cannot be built before the record exists. If he wants control 3 first, the record's 17 hours move with it.

## What I read, and what is true today (counted)

Specification 3.3.3, 3.8.1 to 3.8.6, 7.2.4, 7.2.6, 1.2.8, 1.2.9; ADR-045 and its amendment; PHASE-2-prerequisites P2-2. Code at `/c/dev/sukaan-wt/b15-int` (branch `spike/b19-int`, head `76865e1`).

1. **Association money has two writers, not one.** A Journal Entry is created in one place, `writeEntry` in `src/services/books/books.service.ts` (line 498). A Cash & Bank movement is created in one place that an association's account can reach, `postCashAndBank` in `src/services/financial/cash-and-bank-posting.service.ts` (line 114); the other creator, `postOpeningBalance`, refuses an association's account by name. Counted by searching every non-test file under `src` and `scripts` for a create, update or delete on the three delegates.
2. **The cash writer is the one that always runs.** `postJournalEntry` returns SKIPPED before the Books Start Date, so `writeEntry` is never reached there. `postCashAndBank` moves the balance regardless. The existing association refusal sits in `postCashAndBank` for exactly this reason (its own comment, lines 97 to 102).
3. **Today the wall is an allow-list, not a lock.** An association's account takes two reference types and nothing else: `LEVY_PAYMENT` and `LEVY_PAYMENT_CANCEL` (`ASSOCIATION_CASH_REFERENCES`, line 65). A Manual Journal cannot reach an association's Book (`createManualJournal` reads only `COMPANY_BOOK` accounts). An entry may not mix two Books (`bookOfLines`).
4. **One movement out already exists.** A cancelled levy payment debits the association's bank (`cancelLevyPayment`, `LEVY_PAYMENT_CANCEL`). Nothing at the writer checks that the debit undoes a real payment of the same amount; only the caller does.
5. **No record holds an approval.** Searched the schema for approval, resolution, budget and override. `AssocBudget` is one total with a `createdById`, no lines and no approver. `AssocReconciliationResolution` resolves a reconciliation mismatch and has nothing to do with a meeting's resolution. Governance is not built (1.2.8).
6. **A committee exists as a record.** `AssocCommitteeMember` holds a core Person in an office (CHAIR, TREASURER, SECRETARY, MEMBER) over dates. It is a Person, not a User. Whether a committee member can sign in: estimated, not counted; I found nothing that lets one.
7. **No scheduled job touches an association.** `src/services/jobs/registry.ts` lists nine jobs, none of them the reconciliation. Control 4 runs on demand only, as 3.8.2 says.
8. **On control 1.** I was told it is built. I counted the writers (item 1). I did not find a test that pins the Journal Entry writer or the Cash & Bank writer to one file: `money-writers.ts` says in its own header that it deliberately leaves out `JournalEntry`, `JournalLine`, `Account` and `AccountTransaction`. The area rule in `code-check.ts` may cover it at the level of the area. Whether it does: estimated, not counted. It matters for control 3's planted failure, below.

## 1. What the approval record has to be

### The model

A new model in the assoc area. Working name `AssocPaymentAuthority`, collection `assoc_payment_authorities`. The fields, all estimated, not counted:

| Field | Why |
|---|---|
| `companyId`, `associationId` | scope; an authority of another association is answered as not found |
| `kind`: `FEE_LINE`, `REIMBURSEMENT`, `RESOLUTION` | the three words of 3.8.1, in one model |
| `payeeKind` (`COMPANY`, `PERSON`, `SUPPLIER`), `payeeRef` (opaque), `payeeName` | the authority names who is paid; the name is copied so the row reads on its own |
| `ceilingMinor` (integer minor units, ADR-010) | the most that may ever leave under it |
| `perMonthMinor`, for a fee line only | a fee line is an amount per month, not a pot |
| `validFrom`, `validTo` | whole UTC days, as the reconciliation |
| `purpose`, at least 10 characters | the area's own length, as the exclusion and the budget cancellation |
| `decidedOn`, `decisionRef`, `documentId` | the association's decision: the date, the minute or letter number, the scanned paper |
| `approvedByPersonId` | the committee member who signed, who must hold an office on `decidedOn` |
| `recordedById`, `recordedAt` | the User who typed it |
| `confirmedById`, `confirmedAt` | a second User, never the first. Unconfirmed, it authorises nothing |

Two rows beside it, in the area's append-only habit:

- `AssocPaymentAuthorityRevocation`: one per authority, with a reason and a User. Revoking is its own record, the way `CompanyOverride` and `AssocBudgetCancellation` do it.
- `AssocAuthorityDraw`: one per movement out, holding the authority, the source document, the amount, the Cash & Bank row and the Journal Entry. **This is "the match is recorded on the posting"** (ADR-045). A cancelled outflow writes an opposite draw; nothing is edited.

And one tally document per authority, incremented inside the draw's transaction. That is what makes two payments at once safe: both write the same document and MongoDB aborts one, the device `ensureAssociationBank` already relies on (ledger review F5).

### Who approves, and what the approval records

This is his to rule, and it is the real question. **The Company is the payee of a management fee, and its staff are the only people who can type.** An approval that the Company's own user gives to the Company's own fee is not an approval.

What I measured: the record holds the association's decision as evidence (the date, the reference, the document, the committee member by name and office), typed by one User and confirmed by another. That is the most the system can hold today. It is the Company's record of the association's decision, not the association's own act, and the record should say so.

What I did not measure: a committee member confirming with their own sign-in. That needs a login for a Person who is not staff, which is governance (1.2.8). It is not in the 17 hours.

### Can it reuse an existing shape?

| Candidate | Verdict |
|---|---|
| `EntitlementChange` | No. It is platform's record of a Company's right to a module, written by platform staff. **Reuse its test**, not its table: `entitlement-change-append-only.test.ts` forbids update, upsert and delete on the delegate, and the authority needs the same. |
| `CompanyOverride` | No. It is a discount platform grants the Company, with money as a Float. **Reuse its habit**: granted with a reason, revoked by its own record. |
| `AssocBudget` | The tempting one, and no. "Fee line" reads like a budget line, but the budget has no lines, and its total is tied to the levies to the cent (the reconciliation checks each run against its budget). Giving it lines touches the levy run. The authority carries an optional `budgetId` instead. |
| `AssocReconciliationResolution` | No, and beware the word. It is the nearest shape in the area (who, why, which document, append-only), so copy its validations. It is not a resolution of the association. |

So: a new model, built from four habits the area already has. Nothing is invented except the record itself.

## 2. Control 2: where the invariant runs

**The transaction** is the caller's own, opened by `withCashAndBankTransaction`: the one in which the business record, the Cash & Bank movement and the Journal Entry already commit together or not at all. `recordLevyPayment` and `cancelLevyPayment` are today's two examples.

**The functions**, both, because there are two writers:

1. `postCashAndBank`, at the existing association refusal (lines 97 to 102). This is the essential one: it runs before the Books Start Date too.
2. `writeEntry`, beside `assertFundsBalance`. The same rule on the Journal side, so an entry that credits the association's bank cannot be written without the same match.

**What it must read to decide**, for each debit of an account that carries a `bookRef`:

- the account's `bookRef`, which is already read;
- if the reference is `LEVY_PAYMENT_CANCEL`: the original credit (same account, same `referenceId`, same amount), and that no earlier cancel exists. That is an undo, not a movement out, and it needs no authority;
- otherwise the match the caller passed, and then the authority (same Company, same association as the `bookRef`), its confirmation, its revocation, its dates against the posting's date, its payee, and the tally against the ceiling.

Then it writes the draw and increments the tally, in the same transaction.

**The books may not read the assoc area.** So the question is asked through a port that assoc registers at the composition root, the way `job-failures.port.ts` answers platform. A port nobody registered refuses: it fails closed.

**What it refuses, and with what sentence:**

| Refused | Sentence |
|---|---|
| A debit with no match | "Money cannot leave [account]: this movement is not matched to an approved fee line, reimbursement or resolution of the association" |
| An authority not yet confirmed | "This approval has been recorded but not confirmed by a second person" |
| A revoked authority | "This approval was revoked on [date]: [reason]" |
| A date outside its days | "This approval covers [from] to [to]; the payment is dated [date]" |
| More than is left | "This would take [amount] against an approval with [amount] left" |
| A payee who is not the authority's | "This approval is for [payee], not [payee]" |
| Another association's authority | answered as not found, `recordNotInScope()` |
| A levy cancellation with no payment behind it | "This cancellation matches no levy payment of [amount] in [account]" |
| No port registered | "Association money cannot move: the approval check is not available" |

**The invariant is on the money, not on who the caller says is paid.** The earlier measurement (track 6) asked whether a payment to the guard also needs an approval. I measured it strictly, and I recommend it: a lock that opens whenever the caller writes "the guard" in the payee field is not a lock. The three kinds cover every outflow: the Company's fee is a fee line, money paid back is a reimbursement, everything else is a resolution. **The consequence**: track 6's expense document was priced without an approval; under this reading every expense names an authority.

**The door stays shut after control 2 is built.** No production caller passes a match until he opens it. A pinned list of the callers that do, empty on the day it lands, fails the build when the first one appears, in the manner of `known-money-writers.ts`.

### Control 2: the hours (estimated, not counted)

| | Hours |
|---|---|
| **The record.** Three models and the tally, the area register, the append-only test | 3 |
| Its service: record, confirm (a different User; the committee member in office that day), revoke, list | 6 |
| Routes, validation, the code-area map, the module switch | 3 |
| Its tests, pure and on live Mongo | 5 |
| *The record* | *17* |
| **The invariant.** The port, failing closed, registered at the composition root | 2 |
| `postCashAndBank`: the outflow rule, the levy-cancel undo, the match on the row | 3 |
| `writeEntry`: the same rule on the Journal, the reversal case, the match on the entry | 3 |
| The assoc side: the authority read, the ceiling, the draw, the tally, the opposite draw | 5 |
| Two schema fields, hidden from frozen responses so the golden master does not move | 1.5 |
| Tests on live Mongo: unmatched rolls back with its business record; over the ceiling; revoked; out of dates; another association's; two at once; the levy cancel still works; before the Books Start Date; the empty caller list | 9 |
| The planted failures, below | 2.5 |
| *The invariant* | *26* |
| A ledger review round and its findings | 6 |
| The gates: full suite, type check, architecture tests, golden master | 2 |
| **Control 2** | **51** |

### Control 2: the planted failure

His rule: a gate is not finished until a planted failure makes it fail. Three, each run once and recorded:

1. **Delete the call in `postCashAndBank`.** The test "an unmatched debit of an association's account rolls back, and the business record with it" must go red. If it stays green, the test was testing the caller.
2. **Make the port answer yes to everything.** The over-the-ceiling test and the revoked test must go red.
3. **Unregister the port.** Every outflow must be refused, not allowed.

P2-2's acceptance for control 2 is the first: "an unmatched posting rolls back".

## 3. Control 3: a re-check that shares nothing with control 2

Control 2 goes **forward**: at the moment of writing, from the posting to the authority, through Prisma, through the port, trusting the tally.

Control 3 goes **backward**: afterwards, from the bank to the authority, trusting nothing control 2 wrote down about itself.

| | Control 2 | Control 3 |
|---|---|---|
| When | inside the transaction | a scheduled job, afterwards |
| Starts from | the posting being written | every debit already in an association's account |
| Route | Prisma delegates, the port | one raw aggregation on the collections (`$runCommandRaw`, already used in `src/lib/partial-unique-indexes.ts`) |
| The ceiling | the tally document | the debits themselves, summed from nothing |
| Constants | `CASH_AND_BANK_REFERENCE` and the rest | its own literals |
| Imports | the assoc matcher | neither the matcher, the port, nor the authority service |

**What it reports**, each a violation:

1. a debit of an association's account with no draw, that is not a levy cancellation with its payment behind it;
2. a draw whose authority was unconfirmed, revoked, out of dates or another association's on the posting's date;
3. debits under one authority that sum to more than its ceiling;
4. an association Journal Entry that credits the bank with no Cash & Bank debit of the same amount, or the reverse;
5. an authority confirmed by the User who recorded it.

**No watermark.** ADR-045 says "every posting since its last run". I measured every posting, every run. A watermark is state that can be wrong, a back-dated row slips under it, and an association has few outflows. The cost at volume: estimated, not counted.

**Independence is itself tested.** One architecture test reads the import graph and fails if control 3's file reaches any file of control 2, or the reverse. Without it, "shares no code" is true only until the first tidy-minded refactor.

**How it alarms, with what exists:**

- **Per violation**, `raisePostingFailure` with a new operation `ASSOC_OUTFLOW_UNMATCHED`, `sourceType` `ASSOC_OUTFLOW_RECHECK`, `sourceId` the Cash & Bank row. That is the durable row the Company's alarm screen already reads, and the tagged `[BOOKS_POSTING_FAILED]` line. One row per violation: before raising, it looks for its own earlier row on the existing index `(companyId, sourceType, sourceId)`, so the hourly run does not write the same alarm 24 times a day.
- **If the re-check itself fails**, nothing new is needed. Registered in `JOB_RUNNERS`, it runs on the hourly tick, and the tick already sends a throw to `raiseJobFailureAlarm` and a summary with errors to `raiseJobSummaryAlarm`: the platform alarm, an `AuditLog` row with action `PROCESS_FAULT` and no `companyId`.
- **A question for him.** The Company's alarm screen tells the Company that the Company took an association's money without authority. I measured a second row to the platform alarm for every violation, so that somebody other than the party in question sees it. It is half an hour of the 2.5 below. If he does not want it, it comes out.

### Control 3: the hours (estimated, not counted)

| | Hours |
|---|---|
| The re-check: one aggregation, five kinds of violation, a pure classifier | 7 |
| The job, the registry entry, one Company or all | 2 |
| The alarm: the new operation, one row per violation, the platform row | 2.5 |
| The independence test on the import graph | 1.5 |
| Tests on live Mongo: clean books raise nothing; each violation raises exactly one row; a second run raises none; a throw reaches the platform alarm | 7 |
| The planted failures, below | 2 |
| A ledger review round and its findings | 4 |
| The gates | 1.5 |
| **Control 3** | **27.5, put to him as 28** |

### Control 3: the planted failure

1. **Write an unmatched debit straight into an association's account with the delegate**, past the posting service. Control 2 never sees it. The alarm row must appear. This is P2-2's acceptance: "a violation planted past control 2 raises the alarm".
2. **Make control 2 accept everything, then post through it.** Control 3 must still alarm. This is the proof that it shares nothing: a re-check that imported the matcher would agree with it.
3. **Add an import of the matcher to control 3's file.** The independence test must go red.

On the first: whether control 1 would refuse that planted row at build time depends on item 8 above, which I could not settle. If no test pins the two writers to their files, that pin is a third thing to build, about 3 hours (estimated, not counted), and it is in neither number.

## 4. What is not in scope

Measured: the locks. Not measured, and not to be started:

- **The management fee itself**: its rate, its period and its posting. It waits.
- **Commission**, and anything in Real Estate.
- **The controlled posting**: the two entries in two Books that succeed or fail together (3.3.3). Control 2 gives it the match to carry; it does not build it. What the Company's side credits is still unnamed.
- **Anything that moves money.** After both controls land, no production caller can take a cent out of an association.
- **The association's expense and receipt documents** (7.2.4), measured in track 6. This measurement changes one thing there: an expense names an authority.
- **The reconciliation.** Control 4 counts any non-levy movement as foreign cash. Teaching it about outflows is track 6's work.
- **Screens.** Recording, confirming and revoking an authority, and a label for the new alarm: about 15 hours, estimated, not counted, in neither number.
- **A committee member's own sign-in**, and governance.
- **The period close** (3.8.5).

## 5. What he has to rule before either is built

1. **Who approves.** A second User of the Company confirming the association's recorded decision (measured), or nothing until a committee member can sign in (not measured).
2. **Every outflow, or only money bound for the Company.** Measured for every outflow. The narrow reading saves perhaps 4 hours (estimated, not counted) and leaves the payee field as the lock.
3. **One record of three kinds** (measured), or three records.
4. **Whether the platform also sees the alarm.**
5. **Whether cancelling a levy payment is "a movement out".** Measured as an undo, matched to its own payment, with no authority.

Built by a Claude subagent (general-purpose), on Fable 5.2 (claude-fable-5-2).
