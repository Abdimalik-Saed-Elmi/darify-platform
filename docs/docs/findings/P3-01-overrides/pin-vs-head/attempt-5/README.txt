Attempt 5 (pin ce589272, head b480c107) - the run of record, INCOMPLETE:
  grant:  run 1 PASS exit=0, run 2 PASS exit=0, cmp exit 0; money checksum equal in both runs (CompanyOverride 13 rows,
          PlatformPayment 0); seen red once (+0.01 on the revoked row, PostgreSQL; tablesThatDiffer CompanyOverride) and
          equal again after the revert; charge probe PASS on both arms (payment intent 188.93 = effectiveMonthly).
  revoke: run 1 PASS exit=0, money checksum equal (6 rows). Run 2 was STOPPED while its arms were up: Claude Code
          killed as-run.sh because the machine ran low on memory (not a failure of the run). The arms and the lane
          mongod were stopped by their recorded PIDs and p202_w153 dropped (run-lane.sh stop dropdbs). verdicts.json
          was never closed for revoke; revoke run 2 and its cmp are still owed.
