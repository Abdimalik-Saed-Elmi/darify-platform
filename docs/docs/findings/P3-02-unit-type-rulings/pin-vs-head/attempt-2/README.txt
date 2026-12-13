Attempt 2 (as-run.sh, pin 1825b081, head 798bc791, SKIP_JUDGE=1): stopped by its runner during admin PUT. Not the run of record.
- admin bulk ruled: run 1 and run 2 reports differ (cmp exit 1), only in reuse-the-name-of-a-deleted-type. After
  the reuse PostgreSQL holds a deleted and a live "P2 Reuse Me"; the two-field natural key collides and run.ts
  names the pair #1/#2 by a content sha that holds a database-generated id, so the names swap between runs
  (attempt 1 drew the same order twice by chance). Fixed at pin 1e168e69: the ruled bulk files key UnitType by
  companyId, name and isDeleted. The run was stopped (as-run, run.ts, both arms, mongod, by PID; its lane database
  dropped) rather than spend an hour on trees that were about to change.
