# F7 / item I — the independent review: NOT FIT TO LAND

**24 November 2026, 03:53.** Reviewed by an agent that wrote none of the change, judging
`spike/b24-prisma-align` at `6977d46` (three commits on `b5cce93`), the evidence in
`C:\dev\sukaan-wt\.f7-out\`, and the machine state around them. It ran no tests, no install, no
generate, no gate and no mongod, and edited nothing — the whole-suite gate was running in that
worktree at the time.

**Its verdict, in its own words:** *the version change itself is right and provably right, but the
whole-suite gate on this exact head records `pass: false`, the item's own artifacts contain an
unmentioned 2.4x cost rise on the aligned pair that plausibly explains that failure, and the one
thing commit `6977d46` actually delivers — a provenance note — contains a sentence that is false on
its face ("an hour earlier"; it was five minutes) and silently deletes a recorded fact ("against
mongod 8.2"). `54d31e5` (package.json) and `be97211` (lockfile) survive verification.*

**Two of its defects are already fixed, in `31b4b68`:** the false figure and the deleted fact (3 and
4 below), plus a date it prompted me to check which was also wrong — the three added cases are
`4087f9d` on 21 November, not 23 November, counted at both revisions, 5 then 8. **The rest stand.**

---

## What it verified as true, by measurement rather than by reading my summary

- **The skew was real.** `b5cce93:package-lock.json` locks `prisma` at **6.12.0** (engines 6.12.0,
  engines-version `6.12.0-15.8047c96b…`) against `@prisma/client` **6.19.2**, under `^6.12.0` /
  `^6.19.0`. Still installed that way in `b23-excel`, `b24-occ`, `live-api`, and still declared that
  way in the docs repo's `Backend/package.json`.
- **The aligned pair is real.** `prisma` 6.19.2, `@prisma/client` 6.19.2, `@prisma/engines` 6.19.2,
  engines-version `7.1.1-3.c2990dca…`. `node_modules/.prisma/client/query_engine-windows.dll.node` is
  **byte-identical** (md5 `8c9f5cd2…`) to the one in `@prisma/engines` and **contains** the string
  `c2990dca591cba766e3b7ef5d9e8a84796e47ab7`; the renamed-aside `…held-6.12` does **not**. The
  generated client came from the committed schema (matching md5 of `schema.prisma`).
- **Nothing skipped, both pairs green.** All four reports: `success: true`, `numFailedTests: 0`,
  `numPendingTests: 0`, `numTodoTests: 0`; 6 named cases in each quota report, 8 in each reslink
  report, every one `passed` with a real duration — so neither `describe.skipIf` fired.
- **The mongod is as described**, from its own log: 8.2.5, port 27146, dbpath `.mongo-f7-prisma`,
  `rs0`, bound to 127.0.0.1, started 03:22:46 — before the baseline runs.
- **And it settled the skewed-versus-aligned distinction from outside my claim**, which is the part
  worth copying: `mongod.log`'s client metadata shows `mongo-rust-driver|Prisma 3.0.0` for every
  connection 03:23:18–03:24:02 and **3.3.0** from 03:28:25 onward. The engine really did change
  between the two measurements — established from the database's own log, not from anything the runs
  reported.
- **All six behaviours ran and passed on the aligned pair.** No behaviour is unmeasured.
- **No expectation changed:** `git diff b5cce93..HEAD -- src` with comment lines filtered yields
  exactly one line, a blank comment line.
- Authorship clean: three commits, `abdimalik` only, no attribution trailers.

## The defects

**1. The whole-suite gate on this head says NOT PASS.** `verdict.json`: `pass: false`, reason
`rest 1/4: exit 1 | rest 3/4: exit 1`, head `6977d46`, `dirty: false`, `noMongo: false`, 317/317
files, 3392 tests, 0 failed, nothing hollow, nothing partly skipped. `wholeSuiteTested: false` is
computed as `pass && !NO_MONGO` (`suite-shards.js:660`), so **the only fault is the two exit codes.**
And its sharpest point: `suite-shards.js:17-29` attributes that exact signature to
`detached-promises.test.ts`, and `:83` gives that file its own shard for it — **in this run it had
its own shard and exited 0**, so the documented remedy's premise does not cover this run. *The
failure it names: F7 lands, every later gate on this line exits 1 with a green JSON, and the next
reader checks the attribution, sees detached-promises isolated and green, and concludes the gate is
broken rather than that the suite became more expensive — the F10 failure mode in a new costume.*

**2. The item's own artifacts hold a 2.4x slowdown on the aligned pair, and no claim of mine
mentioned it.** Summed assertion time from the four reports: quota **3,358 ms → 8,005 ms** (2.38x),
reslink **2,594 ms → 6,377 ms** (2.46x). **Every one of the 14 cases is slower**, same session, same
mongod, five minutes apart — quota case 2 188.6 ms → 1163.6 ms, reslink case 3 253.3 ms → 936.9 ms.
This is the sentence that joins defect 1 to the change: the gate's documented mechanism is cost
concentration starving the main thread past a hardcoded 60s RPC timeout, and the two shards that
exited 1 are the mongo-heavy ones. **Not proven as cause — but it was in my own evidence and I did
not report it.**

**3. "an hour earlier" was false in both new headers** — the reports' `startTime` fields say 03:23:17
→ 03:28:24 (quota) and 03:23:38 → 03:28:43 (reslink): five minutes. **Fixed in `31b4b68`.**

**4. The quota header was rewritten in place and "against mongod 8.2" was deleted with it**, while
its sibling in the very same commit appended a dated paragraph and left the old one standing. The
house practice is the append — an ADR amends by adding. **Fixed in `31b4b68`:** the 18 November
paragraph is restored verbatim and the new one follows it.

**5. A second declaration one directory up still carries the old pair, and two worktrees resolve to
it.** `C:\dev\sukaan-wt\package.json` declares `prisma ^6.12.0` **and `@prisma/client ^6.12.0` in
prod**, and `C:\dev\sukaan-wt\node_modules` holds both at **6.12.0**, engines-version
`6.12.0-15.8047c96b…`. `b15-m14` and `b16-s` have no local prisma at all, so Node's upward walk hands
them that pair. So my commit message's *"no future install can re-open the gap from the declaration
alone"* is true of the repository and **not of this machine** — and that is the declaration that can
silently supply a 6.12 CLI to the `require.resolve("prisma/build/index.js")` call eight mongo suites
make for `db push`.

**6. 22 new transitive dev packages, unmentioned, and they are not "transitive engines".** All 25 new
lock entries are `dev: true` and rooted at **`@prisma/config` 6.19.2**, the CLI's config loader:
`c12`, `chokidar@4.0.3`, `readdirp`, `confbox`, `exsolve`, `pkg-types`, `ohash`, `perfect-debounce`,
`rc9`, `destr`, `defu`, `consola`, `citty`, **`giget`**, **`nypm`** (both template/package
downloaders), `node-fetch-native`, `deepmerge-ts`, `empathic`, **`effect` → `fast-check` →
`pure-rand`** (a property-testing library), `@standard-schema/spec`. No non-prisma version moved, so
the "nothing else changed" claim holds for versions and not for additions.

**7. No typecheck or build after a seven-minor generator bump** — vitest does not typecheck, so none
of the 3392 passing tests says anything about the regenerated 14.6 MB `index.d.ts`, and the suites
lean on `as never` casts around raw commands, which is exactly where a generated-type change hides.
**Half answered after the review: `npm run typecheck` (`tsc --noEmit`) on the branch exits 0 with no
output, read from the exit code and not through a pipe. `npm run build` was not run.**

**8. The golden master was not run**, and ADR-048/ADR-049 keep it as the behaviour gate. It is a
separate harness from `suite-shards.js`, and the thing that changed is the binary that executes every
query (driver 3.0.0 → 3.3.0, proven in `mongod.log`).

**9. The first `prisma generate` failed and no artifact records an exit code for any generate.**
`prisma-generate.txt` ends in the `EPERM` rename; only the second attempt shows `✔ Generated`. That
evidence is human output — the one channel this project does not accept a verdict from. The hand
workaround (`…dll.node.held-6.12`) is on disk and was not in the artifacts. The reviewer did check
the window it opened and found it clean: the new DLL landed 03:26:33, the client JS stayed
6.12-generated until 03:28:02, and nothing ran in between.

**10. An undeclared second aligned reslink run with no JSON report** (`aligned-reslink-2.*`, human
output only). Marked unsure by the reviewer. It is the diagnostic re-run after the first exit-1,
which the write-up names but the artifact set does not label.

**11 and 12, minor:** the reslink header showed two case counts (five, then eight) with nothing
reconciling them, and the in-place quota edit left a short-wrapped line. **Both addressed in
`31b4b68`** — the counts are reconciled with the commit that added the three cases.

## What the reviewer could not settle, and the runs it would want

1. **Whether the two exit-1s are this change or the machine:** `suite-shards.js` on `6977d46` **and**
   on `b5cce93`, sequentially, nothing else on the box, comparing per-shard exit codes and assertion
   time. Both exit 1 → an F10-family gate defect, not F7's. Base green, branch red → the cost rise is
   implicated and the shard partition must be re-measured *in* this commit.
2. **Whether the engine is really ~2.4x slower:** each suite three times alone on each pair, medians
   compared — three runs, because one gap five minutes after a 25-package install and a 21 MB DLL
   swap could be page cache.
3. **Whether the baseline was really on the skewed pair:** settled only circumstantially. The fix is
   one line per suite — assert `Prisma.prismaVersion`, so the pair is *in* the report.
4. **Behaviour where no test looks:** the golden master on the demo seed at both commits.
5. **Types and build** at `6977d46` — types now answered, build not.
