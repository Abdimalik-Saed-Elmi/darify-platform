# Gates at d3a92192

- **suite-shards** (`--no-mongo --no-postgres`): exit 1. Every shard is green except rest 2/4, where `src/gateway/units-handover.test.ts` ran nothing because of `read ECONNRESET` in `beforeAll`. That is the known harness flake, issue #154.
- **Rest 2/4 re-run once**, its 94 files in one vitest invocation: success true, 0 failed suites, 1087 tests, 0 failed. units-handover reached its assertions: 4 passed and 1 skipped by design. The report is `shard-rest-2-of-4-rerun-d3a92192.json`.
- **coverage-across-refs**, in a fresh single-branch clone at d3a92192: exit 0, COVERED 452. The report is `coverage-across-refs-d3a92192.txt`.
