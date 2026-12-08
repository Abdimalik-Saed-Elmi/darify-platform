#153 - THE BUG MEASURED FIRST: Express on MongoDB (arm A, the pin fe746ffb) against Express on PostgreSQL WITHOUT the
kind fix (arm B, p3/153-measure b6d3e9b2 = the pin with 40d02bd3 taken back). as-run.sh MEASURE=1, run 1 only.
as-run.sh exit 1 (expected RED). verdicts.json:

  grant  run 1 FAIL exit=1 - every 2xx grant answers 500 "Failed to grant the override" on PostgreSQL and writes no row
         (CompanyOverride: 6 rows on PostgreSQL, 13 on MongoDB after the scenarios); the read-back bill differs.
  revoke run 1 FAIL exit=1 - the revoke writes the same rows on both (money checksum EQUAL), but every read-back of
         the bill differs: PostgreSQL ignores every override.
  charge probe, PostgreSQL arm (grant/run1/charge-probe-postgres.json): with the three planted live overrides
         (12.50 off, 10%, +1 building) the bill is 424 - the plan 399 plus 25 for the building over the allowance,
         no discount - where it is 346.60; three more live overrides written in the client's own spelling move
         nothing; the payment intent is written for 424. FULL PRICE.
  checksumSeenRed false here only because the arms already differ before the planted cent (it is a pin-vs-head step).
  The MongoDB arm's probe step 3 failed on a cent of display rounding (see charge-probe.ts, step 3's comment); fixed in
  the probe at the head, which allows that cent and still asserts the charge to the cent.
