# The write comparator on GitHub's runners

`.github/workflows/write-comparator.yml` runs a slice's write comparator on GitHub-hosted runners, one runner per
lane, instead of on the PC. It is manual (`workflow_dispatch`). The owner approved it on 17 Dec 2026.

## What it runs

Each lane job does the following:

1. Checks out the pin and the head as two worktrees.
2. Installs both trees and generates both Prisma clients in each.
3. Runs the slice's own `docs/docs/findings/<slice>/as-run.sh` from the head tree, with `ONLY=<lane>`,
   `RUNS=<runs>`, `PIN_SHA=<pin>` and `SKIP_JUDGE=1`.

The comparator scripts are not changed. On the Ubuntu runner, the Windows tools they call are replaced by
stand-ins in `.github/write-comparator/shims/`: `powershell.exe` runs `pwsh`, and `cygpath` prints the path
unchanged. mongod is MongoDB's own 8.2.5 build. PostgreSQL 16 runs as the container `sukaan-pg`.

The `summary` job writes `summary.json` from four sources:

- each lane's as-run.sh exit code (`lane.json`);
- each `report-runN.json` (`verdict`, `exitCode`);
- a byte compare of run 1 and run 2;
- each `money-checksum.json` (`equal`).

It exits non-zero and names the lane if any lane fails. `SKIP_JUDGE=1` means the ruled-writes judge is not run
here. A slice that has one runs it on the PC over the downloaded `judge-runs`.

## Start a run

```sh
gh workflow run write-comparator.yml --ref main \
  -f pin=<pin tag or sha> -f head=<head sha> -f slice=<findings dir, e.g. P2-16-tenants> \
  -f lanes=all -f runs=2
# or only some lanes:  -f lanes='["admin-post","manager-put"]'
gh run list --workflow write-comparator.yml --limit 3       # the run id
gh run watch <run-id> --exit-status                          # its exit status is the summary's verdict
```

`lanes=all` lists the slugs the slice's as-run.sh passes to `one_route`. To get that list, the script is run under
`bash -x` with `ONLY` set to a name that matches no lane, so nothing starts.

## Fetch the artifacts and commit them as the slice's evidence

```sh
RUN=<run-id>
SLICE=docs/docs/findings/<slice>
mkdir -p "$SLICE/ci-run-$RUN"
gh run download "$RUN" --dir "$SLICE/ci-run-$RUN"    # one directory per artifact: lane-<slug>/, write-comparator-summary/
gh run view "$RUN" --json url,headSha,createdAt,updatedAt,conclusion,jobs > "$SLICE/ci-run-$RUN/run.json"
node -e 'const s=require(process.argv[1]);console.log(s.verdict,s.lanesPassed+"/"+s.lanesTotal,s.failedLanes)' \
  "$SLICE/ci-run-$RUN/write-comparator-summary/summary.json"
git add "$SLICE/ci-run-$RUN" && git commit -m "<slice>: the comparator run of record, CI run $RUN"
```

Each `lane-<slug>/` holds as-run.sh's whole outdir: the reports for every run, `cmp-run1-run2.txt`, the money
checksums, `verdicts.json` and `trees.txt`. It also holds `lane.json` (the exit code and wall-clock seconds),
`as-run.log` and `fixture-sha256.json`. Artifacts are kept for 30 days, so commit them before then.

## The fixture (encrypted; the owner holds the key)

`run-lane.sh` copies its source from `sukaan_b23_test` on `127.0.0.1:27017`. That database exists only on the PC.
It is seeded test data, but the repository is public. So the owner decided on 17 Dec that it is committed
encrypted, as `.github/write-comparator/fixture/sukaan_b23_test.tar.gz.enc`, and that the owner sets the key.

The owner makes the file, and re-makes it whenever the fixture changes:

```sh
bash .github/write-comparator/make-fixture.sh            # add --update-sha if the fixture changed on purpose
bash .github/write-comparator/make-fixture.sh --check    # the same, with a throwaway key; writes nothing
```

The script does five things:

- dumps the database read-only with `scripts/m2/ejson-backup-database.mjs`;
- checks every collection's sha256 against `fixture/sha256.json`;
- keeps the key in `~/.darify/write-cmp-fixture.key`, never printed;
- encrypts with `openssl enc -aes-256-cbc -pbkdf2 -iter 200000`;
- sets the secret `WRITE_CMP_FIXTURE_KEY` from stdin.

A worker then commits the `.enc` file. The workflow decrypts it with the same parameters, restores it, and
checks the sha256 again.
