# Two lanes could not answer: the comparator's fetch failed mid-run

`financial-admin` (batch A, run 2) and `leases` (batch B, run 1) each ended **exit 2, CANNOT
ANSWER**: `scripts/ab-comparator/run.ts` threw `TypeError: fetch failed` inside `fetchSide` and wrote
no report. Exit 2 is not a verdict, so both are kept as `financial-admin-attempt1/` and
`leases-attempt1/` and the lanes are re-run.

Measured, not assumed:

- Both harness processes were **still alive and listening** after the failure; the Mongo-side
  `financial-admin` harness answered its identity probe in 0.34 s afterwards.
- `leases`: with batch B finished and its harnesses still up, the driver's `compare` step alone was
  run again against them. **Once it failed the same way (rc 2, 68 s); the next time, with a fetch
  wrapper preloaded to print the cause, it passed (rc 0).** So it is intermittent, not a request that
  always breaks a side.
- Both failures came with three lanes plus another session's mongod and node processes on the
  machine (about 2 GB physical and 4.4 GB virtual memory free at the `financial-admin` failure).

The comparator does not retry a failed fetch and does not print `error.cause`, so the underlying
socket error was not captured. Those probe runs went to a scratch directory, not the evidence tree.

## The re-runs

Both lanes were re-run alone or beside one other lane, from their own empty dbpaths: **`leases`
exit 0, PASS, 711 comparisons**, and **`financial-admin` exit 0, PASS, 345 comparisons**, both with
the tree held still (`leases/`, `financial-admin/`).

## One run that was discarded and not kept

`associations` was launched **twice** by mistake at 01:57: once from a `nohup ... &` that did not
seem to start, and again a few seconds later. The two runs shared one output directory, dbpath,
mongod port and PostgreSQL database. One ended exit 1 and the other was killed by process tree. That
directory is **not evidence of anything** and was deleted, not committed. `associations` was then
run once, alone with `financial-admin`, from an empty dbpath: **exit 0, PASS, 93 comparisons**
(`associations/`).
