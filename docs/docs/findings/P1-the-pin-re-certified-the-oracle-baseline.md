# P1 — the pin is certified: 6.12.0 on both ranges, and the oracle baseline did not move

**25 November 2026.** The owner's ruling of 12:15 — *"pin 6.12.0"*, because **every link-3
baseline was certified against the client CLI 6.12.0 generated**, and *"never move the measuring
instrument and the thing being measured in the same change."*

**Why this file exists.** The pin landed in `06a6b4b9`, whose message argues the pin is safe from
what the baseline *was* measured against. **That is an argument, not a measurement.** The gate was
run against the pinned pair and this is its verdict, read from the artifact. A pin whose whole
justification is *"the oracle still measures the same thing"* is worth exactly the re-run that
shows it does.

---

## The split that was pinned

`apps/api/package.json` declared **two independent ranges for one thing**: `"@prisma/client":
"^6.19.0"` against `"prisma": "^6.12.0"`. Two installers, two answers:

| | `@prisma/client` | `prisma` CLI |
|---|---|---|
| this machine, npm (`apps/api/package-lock.json`) | **6.19.2** | **6.12.0** |
| CI, pnpm (`pnpm-lock.yaml`) | **6.19.3** | **6.19.3** |

Both ranges are now the exact string `6.12.0`, **and both lockfiles were regenerated**, because
both are real: `package-lock.json` is what this machine installs from and `pnpm-lock.yaml` is what
CI installs from. Pinning one would have left the split standing in the tree that runs the gate.

## The pair, after the pin

`npx prisma --version`, in `apps/api`:

```
prisma                  : 6.12.0
@prisma/client          : 6.12.0
Query Engine (Node-API) : libquery-engine 8047c96bbd92db98a2abc7c9323ce77c02c89dbc
PSL                     : @prisma/prisma-schema-wasm 6.12.0-15.8047c96bbd92db98a2abc7c9323ce77c02c89dbc
```

**One version and one engine hash**, which is the property the split did not have.
`npx prisma generate` exits **0** and reports *"Generated Prisma Client (v6.12.0)"*;
`node_modules/.prisma/client/package.json` reads `6.12.0`.

## The gate, read from `verdict.json` and not from the console

`node scripts/suite-shards.js --no-mongo`, the same declared invocation the link-3 baseline was
taken with. **Process exit 0**, and the artifact:

| field | value |
|---|---|
| `pass` | **true** |
| `expectedFiles` / `ranFiles` | **316 / 316** |
| `totalTests` | **3,361** |
| failed tests / failed suites | **0 / 0** |
| `missing`, `duplicated`, `notInSuite`, `broken` | **all empty** |
| `noMongo` / `wholeSuiteTested` | `true` / `false` — declared, so this green cannot be read as the whole suite's |
| `declaredSkips` | 28 mongo suites, by name |
| `wallMs` | 426,219 |

| shard | label | files | exit | `success` | tests | failed | suites failed | wall |
|---|---|---|---|---|---|---|---|---|
| 1 | own `src/architecture/detached-promises.test.ts` | 1 | 0 | true | 10 | 0 | 0 | 33s |
| 2 | rest 1/4 | 79 | 0 | true | 887 | 0 | 0 | 110s |
| 3 | rest 2/4 | 79 | 0 | true | 863 | 0 | 0 | 102s |
| 4 | rest 3/4 | 79 | 0 | true | 881 | 0 | 0 | 88s |
| 5 | rest 4/4 | 78 | 0 | true | 720 | 0 | 0 | 93s |

**That is the link-3 baseline to the test and to the file: 3,361 tests across 316 of 316 files, 0
failed.** Both channels agree — the JSON reporter and the process exit code — which is the
disagreement `suite-shards.js` exists to catch, and it did not occur here.

**`wholeSuiteTested` is `false` and that is the honest field.** This run declared `--no-mongo`, so
28 mongo suites are skipped by name and the gate marks the green as a declared one. It is the same
invocation the baseline used, which is what makes the two comparable; it is **not** a claim about
the mongo half. Whoever lands the no-mongo switches in CI must keep that declaration (the owner,
12:15: *"declared, never `--no-mongo`"*).

## One thing in the lockfile diff that is worth reading

`@prisma/engines-version` moved from **`7.1.1-3.c2990dca…`** to **`6.12.0-15.8047c96b…`**. The
6.19.3 line **was shipping a Prisma 7 engine.** The 202 deleted `pnpm-lock.yaml` lines are that
engine's dependency subtree — `@prisma/config` pulling `c12`, `chokidar` and the rest — which
6.12.0 does not need. **Nothing outside prisma changed resolution**: the importers section of the
diff was read line by line and every other specifier and version is byte-identical.

## What this does not establish

- **It is not CI.** This is the npm-installed tree on this machine. CI installs from
  `pnpm-lock.yaml`, and the lockfile now names 6.12.0 for both — but the claim *"CI is green on
  the pinned pair"* is Lane 1's next item and nothing here measures it.
- **The 44 are untouched.** None of them was fixed, excused or re-run. The upgrade is its own
  ticket at P3 and its first job is still the owner's question: *"expected 400 to be 200"* is the
  shape of stricter validation, so **are the 44 regressions, or defects 6.12.0 was hiding?**
- **A warning this run printed, named rather than swallowed:** every shard logged
  `▲ [WARNING] Cannot find base config file "@sukaan/tsconfig/base.json"`, because the repository
  root has no installed `node_modules` on this machine — only `apps/api` does. It is a property of
  this machine's install and not of the pin; it was present before the pin and the gate passes
  either way. CI installs the workspace, so CI does not have it.
