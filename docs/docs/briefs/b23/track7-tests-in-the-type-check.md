# Track 7: tests in the type check, measured

16 November 2026. Measured on the API worktree `b15-int` (working tree as it stood at 18:00, with the
in-flight change uncommitted) and the web worktree `b13-land-web`. No source file and no tsconfig was
changed; every run used a temporary config in scratch space, deleted afterwards.

**It is not large. 148 errors in 37 of 266 API test files, and about one working day (6 to 8 hours)
to bring every test into the type check at full strictness with a gate that fails by exit code.**

## The count, by kind

| Kind | Errors | What fixes it |
|---|---|---|
| `FakePrisma.seed()` / `.all()` return `Record<string, unknown>`, and `asGlobalClient.$transaction` is `unknown` | 64 | Four lines in `src/test-support/fake-prisma.ts` |
| Untyped locals in test bodies that strict inference cannot follow (`const inv = []` is `never[]`, a helper object narrowed to its literal, a possibly-undefined field) | 37 | About 12 annotations |
| A test's own mock typed too narrowly (one holder object, two `vi.fn` declarations, one `Handler` type) | 26 | 4 lines |
| `let prisma: PrismaClient` assigned a client built with options, in the real-Mongo tests | 10 | One shared type, used in 10 files |
| The config, not the code (6 imports from `scripts/`, outside `rootDir`; 1 top-level `await`) | 7 | Set in the new tests config; no test changes |
| Fixtures the real Prisma client would refuse (a `deal.create` and a `bankDeposit.create` missing required fields) | 3 | Read each one; see below |
| **Stale signature** | **1** | `subscription-plan.service.test.ts:141` |
| Total | 148 | |

By compiler code: TS2345 49, TS2339 38, TS2322 35, TS6059 6, TS2783 4, TS2352 4, TS18046 4, TS2554 2,
TS2493 2, TS18048 2, TS7030 1, TS1378 1.

The one stale signature is the finding itself, still in the tree:
`createMembershipPeriod({ companyId: "c9", planId: plan.id })` with no `intent`, the parameter made
required this afternoon. The type check names it at once (`TS2345 ... is not assignable to parameter
of type '{ companyId: string; planId: string; intent: "renew" | "sell"; ...`). That is the proof
that the proposed step fails in the direction we care about. The ledger review already noted this
call site as passing at runtime.

I found no test whose logic is wrong. The three fixture errors are the nearest thing: two
`g.deal.create` calls in `TitleController.test.ts:84-85` and one `tx.bankDeposit.create` in
`books.service.test.ts:151` leave out fields the schema requires. The fake accepts them; the real
client would not. The books one looks deliberate (the case expects a rejection). All three need
reading, not just silencing.

**Recommendation: option A below. Build it whole.** The cheaper subsets save three or four hours
and each leaves a place where a stale call can still hide.

## 1. Why tests are outside the project today

**API.** `tsconfig.json`:

```
"include": [ "src/**/*" ],
"exclude": [ "node_modules", "dist", "src/controller/global/system-fee/**", "src/**/*.test.ts", "src/test-support/**" ]
```

There is no `types` line. `scripts/tsconfig.phase0.json` and `scripts/golden-master/tsconfig.json`
extend it and replace `include` with their own script files, so neither looks at tests.
`vitest.config.ts` has `include: ["src/**/*.test.ts"]` and runs through esbuild, which strips types
without checking them.

Deliberate or inherited: **inherited, with a reason that is about the build and not about checking.**
Both exclude lines are in the first commit of the repository (`bb33179`, 6 November 2026, "Initial
commit: Sukaan API baseline"), which is also the only commit that touches `tsconfig.json`. No commit
message, ADR or convention document gives a reason. The one written trace is the header of
`fake-prisma.ts`: "test-only; excluded from the build". `npm run build` is `tsc && tsc-alias` on this
same config, so the exclusion keeps tests out of `dist`. `npm run typecheck` and the gate use the
same config, so the tests fell out of the check as a side effect. I found nothing that says anyone
decided tests should not be type checked.

Two smaller facts from the same lines. `noImplicitAny` is `false` in this config, for production
code too, so loose `any` in fakes is already allowed and is not a source of errors. And
`src/controller/global/system-fee/**` is excluded from the check as well; that is production code,
outside this track, and worth its own look.

**Web.** `tsconfig.json` as it stood at 18:00:

```
"include": [ "next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts", "middleware.tsxs", ".next/dev/types/**/*.ts" ],
"exclude": [ "node_modules" ]
```

**The web has no hole.** Tests are inside the project. I listed the program's files and all six test
files were in it (`lib/country-phone.test.ts`, `lib/module-off-means-gone.test.ts`,
`lib/override-words.test.ts`, `lib/sale-sentence.test.ts`, `lib/association-levy-documents.test.tsx`,
`components/ui/country-phone-field.test.tsx`), with 0 errors in them. `vitest.config.mts` includes
`lib/**` and `components/**` tests, all covered by the tsconfig glob.

Two things I saw in the web worktree that are not about tests:

- At 18:00 `tsc` there exited 2 on seven syntax errors in `.next/dev/types/routes.d.ts`, a
  generated, git-ignored file that had been left half-written at 17:56. So the web type check could
  fail, or be dismissed as failing, for a reason unrelated to the code.
- At 18:01, during my run, someone else's work changed the web `tsconfig.json` to add `.next` to
  `exclude` (which removes that problem) and added `lib/safe-callback-url.test.ts`. Neither is mine.
  The web count is therefore 6 test files as measured, 7 now; I did not re-measure the seventh.

## 2. How many files, how many errors

| | Files in program | Lines | Errors | tsc time | Memory |
|---|---|---|---|---|---|
| API, production only (today's config) | 1,781 | 134,366 | 0 | 45 s | 1.27 GB |
| API, with tests and test-support | 2,133 | 185,923 | 148 | 63 to 84 s over three runs | 2.36 GB |
| Web (tests already included) | 3,003 | 199,217 | 0 in tests | 24 s | |

266 API test files (49,212 lines) and 3 test-support files. 229 test files are clean as they stand.
The 148 errors sit in 37 test files; the six worst hold 80 of them (`address-backfill.test.ts` 23,
`account-ledger.service.known-bugs.test.ts` 16, `platform-dashboard.service.test.ts` 12,
`rental-profile.service.test.ts` 12, `unit-handover.mongo.test.ts` 11, `b9-sa-reopened.test.ts` 6).

The machine was running the other tracks at the same time, so the times are upper bounds.

## 3. The cheaper subsets, measured

**Relaxing `strict` for the tests config makes it worse, not better: 161 errors, 48 of them in
production code.** I ran the same program with `strict`, `strictNullChecks`, `strictFunctionTypes`
and `noImplicitReturns` off. One tsc program has one set of options, and the tests import production
code, so the production files are checked under the loose options too; some of them only type check
with `strictNullChecks` on (`BuildingAttachmentController.ts`, `sales.controller.ts`,
`levy-run.service.ts` and others). The errors that matter in tests are `unknown` values and missing
properties, which no strictness flag relaxes. This option is dead. (It still caught the stale
signature.)

**Fixing only the fake: 148 down to 79.** I type checked against a patched copy of `fake-prisma.ts`
kept in scratch space (the repository's file was not touched): rows returned by `seed()` and `all()`
typed as `{ id: string; [key: string]: any }`, and `$transaction` given its two real call shapes. 64
errors went, one new cast was needed in `deal-papers-private.test.ts`, and one cast inside the fake.
A big step for four lines, but 79 is not zero, and a gate needs zero.

**A separate `tsconfig.tests.json` run as its own gate step** is not a subset; it is how option A is
built. The main config must keep its exclusion because the build emits from it.

**A baseline of known errors that may only shrink.** Possible, but tsc publishes errors as text for a
person, so the standing rule would need a small script on the compiler API to count them as JSON, and
the stale call at line 141 would start life inside the baseline. It saves perhaps three hours against
option A and leaves a permanent list to police.

## 4. What it costs the gate

The static gate took 7 min 10 s on its last run (`b23-ruling5-static.log`, 15:47:08 to 15:54:18).
The tests check adds 65 to 85 seconds, about 17%. It needs about 2.4 GB, against 1.3 GB today; that
ran inside Node 22's default heap here, but it is the first thing to look at if the step ever dies
without an error.

Where it belongs: in `b16-static.sh`, directly after the three existing tsc lines, as a fourth:
`npx tsc -p tsconfig.tests.json`.

**And one thing has to change with it, or the new step decides nothing. The static gate does not
fail on a tsc error today.** The three tsc exit codes are printed (`tsc exit $?`) and then dropped.
The verdict line is:

```
if [ ${ARCH_OK:-1} -eq 0 ] && [ ${SUITE_OK:-1} -eq 0 ] && [ $BD_OK -eq 0 ]; then
```

No tsc result is in it, and `land.sh` judges the static gate by that exit code alone. Vitest does not
type check, so a type error in production code would print `tsc exit 2` in the log and the landing
would go through unless a test happened to fail too. This is the same family as the 05:10 finding,
and it covers production code, not only tests. I read this from the two scripts; I did not run a
failing landing to show it. The fix is to capture each tsc exit code and require all four to be 0 in
that condition, and to stop there on a failure, since a type error makes the seven minutes of tests
pointless. tsc's exit code is a machine-readable result, so this satisfies the rule without reading
its text.

`.github/workflows/deploy.yml` in the API has no tsc, test or typecheck step that I could find.

## 5. The test-support code

**`fake-prisma.ts` is not the bulk of the work, and it is typed well enough.** 735 lines, no `any`
anywhere, and 0 errors inside it under the production strictness. Its client is typed as the real
`Prisma.TransactionClient`, so a test that goes through `db.direct` or `db.asGlobalClient` is already
held to the real model types. 134 test files import it.

It is the largest single source of errors in the tests (64 of 148, 43%) for one narrow reason: the
two helpers that hand rows back to the test, `seed()` and `all()`, return `Record<string, unknown>`,
so `seeded.id` is `unknown` wherever a test passes it to a function wanting a string. Four lines fix
that, measured above. `double-sale-suite.ts` and `express-routes.ts` have no errors.

## The options and the hours

**A. Everything, at production strictness. 6 to 8 hours. Recommended.**

- New `tsconfig.tests.json` (extends the main config, `noEmit`, `rootDir` at the repository root as
  the two script configs already do, includes tests and test-support, a module setting that allows
  the one top-level `await`): half an hour, including confirming the build config is untouched.
- The fake: half an hour. Four lines, then the full suite to show nothing changed at runtime.
- The remaining 79 errors, about 30 edit sites in 30 files, almost all annotations and one-line
  type fixes: 3 to 4 hours. The compile loop is 70 seconds, and several are "one fix clears sixteen".
- The stale call and the three fixtures, read properly: half an hour.
- The gate: the fourth step, all four tsc exit codes into the verdict, stop on failure; then proving
  it by breaking a signature on purpose and watching the landing refuse: 1 hour.
- Full gates and a review: 1 hour.

**B. The config and the gate now, with `// @ts-nocheck` on the 37 failing files, burned down later.
About 2.5 hours.** Closes the hole for 229 of 266 test files today. The 37 unchecked files include
the one with the stale call, and they are the heaviest users of mocks, which is where the next stale
call is likeliest. Saves about four hours and leaves a list. Estimated, not measured.

**C. A shrink-only baseline with a JSON diagnostics script. About 3 to 4 hours.** As described in
section 3. Not worth it when A is a day.

**D. Relax strictness for tests. Not available.** Measured: more errors, in production code.

Separately from all four, and worth doing even if none is chosen: put the existing tsc exit codes
into the static gate's verdict. Half an hour.

The web needs nothing.

Built by Claude, on Fable 5.2 (`claude-fable-5-2`), as a read-only measuring agent.
