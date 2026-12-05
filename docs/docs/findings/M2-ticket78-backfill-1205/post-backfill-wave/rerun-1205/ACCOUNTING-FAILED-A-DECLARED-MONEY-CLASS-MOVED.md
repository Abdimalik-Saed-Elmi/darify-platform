# accounting FAILED: two declared money classes on the chart of accounts moved

**Reported, not re-declared.** `accounting` exit **1**, comparator verdict **FAIL**, tree held still
(`accounting/00-tree-verdict.txt`). 0 undeclared, 0 stale, **2 classes moved**
(`accounting/comparator-report-run1.json`, `judgement.classesChanged`; `accounting/comparator-run1.log`).

The two classes are the ticket-66 float-summation-order money classes on
`GET /api/v1/admin/accounting/chart`, declared in
`apps/api/scripts/m2/expected-differences-accounting.json` at the leaf and pinned by `membersSha`
(2 members each, exact values). After the backfill each class still has 2 members, but **not the
same two** - the drift moved to other accounts and other values:

| pointer | MongoDB | PostgreSQL |
|---|---|---|
| `/data/groups/0/accounts/4/credit` | 60882.3 | 60882.30000000001 |
| `/data/groups/1/accounts/4/credit` | 6029.2 | 6029.199999999999 |
| `/data/groups/1/accounts/4/debit` | 5170.1 | 5170.100000000001 |
| `/data/groups/4/accounts/4/debit` | 5254 | 5253.999999999999 |

The declaration recorded 32611.46 / 2565.4 (credit) and 5170.1 / 5254 (debit). Each pair is a few
ulps apart and no value is a cent wrong when rounded - the same mechanism the declaration names
(Float journal-line amounts summed in a different order on the two engines) - but the pin exists so
that a moved member is a FAIL and a reviewer decides, and that is what happened. The comparator
stopped at run 1 (a FAIL ends the driver), so there is no run 2 for this lane.

Re-declaring these members, or re-holding the route, is the owner's decision with its own evidence.
