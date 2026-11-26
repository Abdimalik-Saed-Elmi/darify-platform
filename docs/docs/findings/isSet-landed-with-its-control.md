# The isSet translation landed, and the control is why that sentence is worth anything

**26 November 2026.** `m2-isset-translation` merged into `main` as `5b5c8043`.

## The gate is RED, and it was red before

The full sharded suite **exits 1** on the merged tree. That is not a reason to refuse the merge, and
it is not a reason to wave it through either — it is a reason to run the control, because
*"the merge did not break anything"* and *"the merge left it broken"* read identically in a report
and mean opposite things.

So the suite was run twice: once on the merged tree, once on a detached worktree at `ee6fe7fc`, the
commit immediately before the merge.

| | before the merge | after the merge |
|---|---|---|
| script exit code | **1** | **1** |
| `pass` | false | false |
| `wholeSuiteTested` | false | false |
| failing assertions | **1** | **1** |
| which | `ownership-single-writer` | `ownership-single-writer` |

**Identical failure set. The merge is provably neutral**, and the red gate is inherited, not caused.

**Nobody had run that control.** The money reviewer established that the offending write
(`collection("Ownership")` in `scripts/ab-comparator/lanes.ts`) is present at the base and said
plainly that it had *not* re-run the suite there. Landing on that gap would have been landing on an
assumption.

## What `pass: false` is made of, so the next reader does not re-derive it

1. **`ownership-single-writer`** — a pure text scan that flags any file other than the core service
   writing `Ownership`. Its offender is comparator tooling, present before this work, and none of
   the isSet commits touches that file.
2. **`wholeSuiteTested: false`** — **28 `.mongo.test.ts` files ran nothing**, because their own env
   switches were not set and the run did not declare `--no-mongo`. *A suite that skips is not a
   suite that passed.* Among them is `repost-guard.mongo.test.ts`, so **the real-mongod tests of the
   new PostgreSQL arms have never executed in any run.** That is a gap in what this landing proves,
   not a detail.

## What the landing claims, exactly

**"The money routes that go through the three `mongo-filters.ts` helpers are unblocked on
PostgreSQL."** Not *"`isSet` is closed"*: about **17 inline sites never call the helpers**
(`shop-account.service.ts:37` writes the filter inline; `units-of-measure.service.ts:56` has its
own), so those routes still answer 500 and their declarations stay valid.

**And the twenty routes this unblocks have still never been compared.** Their bodies were never
seen, because they answered 500 on one side. Landing the translation makes the comparison *possible*;
it does not perform it. Until the three hygiene lanes are re-run, their committed PASS reports
describe code that no longer exists, so coverage for those twenty routes is **stale, not proven**.

## The one open question that outranks this page

`FinancialPayment.fromHoldingDeposit` is exact only conditionally, and production is unmeasured.
`db.FinancialPayment.countDocuments({ fromHoldingDeposit: { $type: 10 } })` settles it. Non-zero
means PostgreSQL reads **higher** by the sum of those payments across dashboard-financials,
monthly-income, building-performance NOI, rent-collection and the three platform revenue queries.
