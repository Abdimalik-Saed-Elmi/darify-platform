# The issue-#32 twin now answers 200 on both sides

`GET /api/v1/manager/reports/communication/sms-by-building`, in the `reports-manager` lane, run
6 Dec 2026 00:43-01:00, tree held still (`reports-manager-attempt1/00-tree-verdict.txt`).

**What it answered:** all **4** requests the comparator made to it came back **200 on MongoDB and 200
on PostgreSQL, with 0 differences** (`reports-manager-attempt1/comparator-report-run1.json`, `perRequest`).
The ruled difference was the reverse of every other one: MongoDB answered **500** because
`prisma.smsMessage.groupBy({ by: ["buildingId", "status"] })` panicked the MongoDB query engine,
and PostgreSQL answered 200. On the normalised fixture MongoDB no longer panics.

**What that did to the lane:** `reports-manager` exit **1**, verdict **FAIL**, 0 undeclared,
**5 classes stale** - exactly the five declared on this route (`/(http status)`, `/data`, `/message`,
`/meta`, `/success`). A stale class fails the run so that it is retired by name. Those five, and
nothing else, were retired from `apps/api/scripts/m2/expected-differences-reports-manager.json`,
and the lane is re-run on the retired declaration.

**Not touched:** `scripts/owner-ruled-differences.json` (the issue-#32 (a) ruling for this route and
its admin twin) and `scripts/held-routes.json`. The ruling stays until the owner retires it.
