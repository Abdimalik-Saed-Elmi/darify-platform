THE RUN OF RECORD (attempt 6, after merging origin/main ceaeea3e): pin ce589272 (p3/153-pin2), head 85cbf883.
as-run.sh exit 0. verdicts.json:
  grant:  run 1 PASS, run 2 PASS, cmp exit 0; money checksum equal in both runs (CompanyOverride 13 rows, PlatformPayment 0);
          seen red once (+0.01 on the revoked row on PostgreSQL, tablesThatDiffer CompanyOverride) and equal after the revert;
          charge probe PASS on both arms.
  revoke: run 1 PASS, run 2 PASS, cmp exit 0; money checksum equal in both runs (6 rows).
