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

## The fixture: needs the owner's decision before the first run

`run-lane.sh` copies its source from `sukaan_b23_test` on `127.0.0.1:27017`. That database exists only on the PC.
It is not in the repository, and no seed script recreates it. It is a seeded test database, not production. It holds
146 collections and 3,923 documents (5.9 MB), including User rows with emails, phone numbers and bcrypt password
hashes.

The workflow restores it with `scripts/m2/ejson-backup-database.mjs --restore` from
`.github/write-comparator/fixture/sukaan_b23_test.tar.gz.enc`, decrypted with the repository secret
`WRITE_CMP_FIXTURE_KEY`. Then it checks every collection's sha256 against `.github/write-comparator/fixture/sha256.json`,
taken on the PC by `scripts/m2/sha256-collections.mjs`. Until both files and the secret exist, every lane stops at
that step ("no fixture"), and nothing is compared.

The repository is public, so whatever is committed there is published. Encrypting the file keeps the data private,
but the key has to be a repository secret.
