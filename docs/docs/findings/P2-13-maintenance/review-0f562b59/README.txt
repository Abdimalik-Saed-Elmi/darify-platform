Review runs for PR #173, at head 0f562b59 (contains main 5523b184), by the orchestrator after the Opus review
(MERGE-WITH-FIXES: no code defect; the reviewer could not get 3 GB free RAM for these two runs).

suite/verdict.json   node apps/api/scripts/suite-shards.js --no-mongo --no-postgres --out=<absolute dir> - exit 0,
                     pass true; missing, duplicated, notInSuite and broken all empty; 4179 tests, 0 failed (shard JSONs).
coverage-covered-routes.json   node scripts/coverage-across-refs.mjs --covered-routes=<file>, no timeout - exit 0;
                     counts.covered 452 (answeringIdentically 448 + ownerRuledCounted 4, held 0). coverage.log is the
                     human output, kept for reference only; the figure is the JSON's.

The only change after 0f562b59 is the header comment of maintenance.module.ts (review finding 3). Finding 2 is #174.
