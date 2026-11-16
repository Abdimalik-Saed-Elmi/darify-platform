# Every verdict we have, and which of them were read out of human output

The owner's standing rule, 16 November 2026, 05:10:

> **A verdict is never read out of human-readable output.** A gate decides pass or fail from a
> machine-readable result — an exit code, a JSON reporter, a count the tool itself publishes — never
> by searching text written for a person to look at.
>
> *"Go through every other verdict we have and say which of them are grepped from human output. If
> there are more, they are all the same bug and I would rather read the list now than find the second
> one the way we found this."*

**The list is below, all of it, and there were three more than the one we found** — two of them of a
kind I would not have called a verdict until he wrote the rule down.

---

## The eleven things in this system that decide a pass or a fail

| # | What decides | Where | Source it read | Verdict? |
|---|---|---|---|---|
| 1 | **The architecture suite** | `b16-static.sh` | grep of vitest's **colour-coded** human output | **THE BUG. Fixed.** |
| 2 | **The whole suite** | `b16-static.sh` | the same grep | **THE BUG. Fixed.** |
| 3 | **The business-day zone check** | `b16-static.sh` | it was behind `npm test`'s `&&`, so **whenever vitest exited 1 on the worker timeout it never ran at all** — and its silence looked exactly like a pass | **A third of the same family. Fixed.** |
| 4 | **The live-Mongo suites** | `b16-mongo-gm.sh` | no verdict was computed: it printed counts and **I** read them | **Mine to get wrong. Fixed.** |
| 5 | **The golden master's four known differences** | `b16-mongo-gm.sh` + me | the compare's exit code is honest (1 if anything differs), but *"those are the four we expect"* was **me reading the list and diffing this log against the last landing's by eye** | **The rule broken by a person rather than a script. Fixed.** |
| 6 | `tsc`, phase-0 `tsc`, golden-master `tsc` | `b16-static.sh` | each command's **exit code** | ✅ sound |
| 7 | The golden master **run** | `b16-mongo-gm.sh` | exit code | ✅ sound |
| 8 | mongod up / down | `b16-mongo-gm.sh` | exit code | ✅ sound |
| 9 | The port check before a gate | `run-gates.sh` | `netstat` grep — but it **refuses** on a match, so its failure direction is safe: a mis-read means a gate waits, never that it runs on a busy port | ✅ safe by direction |
| 10 | The web's **diff guard** | `harness/diff-guard.mjs` | `violations.length` from its own data, then `process.exit(1)` | ✅ sound (it prints "FAIL" for a person *after* deciding) |
| 11 | `run-gates.sh`, `phase4-*`, `phase6-*` | those scripts | they **print** stripped summaries and compute no verdict at all | ✅ nothing to be wrong |

**So: five faults, four of them new tonight, and three of the five could only ever be wrong in the
passing direction** — which is the half of his sentence that matters.

---

## What replaced them

### One thing is allowed to judge a vitest run

`vitest-verdict.sh` runs the suite with **vitest's own JSON reporter** and reads `numFailedTests`,
`numTotalTests` and `numFailedTestSuites` out of the JSON **with a parser**. Nothing is grepped. The
human log is still written, and the summary lines are printed **after** the verdict so nobody
mistakes them for the thing that decided.

**Three things are a FAIL, and the third is the one that matters:**

1. a test failed;
2. **0 tests ran** — an empty run must never read as a pass (the mongo gate's own comment already
   warned that losing the URLs makes every suite skip);
3. **the JSON is missing or unparseable** — the gate could not learn the answer, so it does not guess.

The exit code is printed beside the verdict but does not decide, because vitest exits 1 on
`[vitest-worker]: Timeout calling "onTaskUpdate"` with every test passing — measured twice on
15 November. The exit code is machine-readable *and answers a different question*: "did the run end
cleanly", not "did anything fail".

**Proven both ways before it was trusted:**

```
proof-pass verdict: PASS (5 tests, 0 failed, read from the JSON reporter)
proof-fail verdict: FAIL (1 of 2 tests failed, 2 suite(s) failed)
  x a verdict must never read this as a pass fails on purpose
```

### The business-day check is no longer behind an `&&`

It runs on its own and is judged by its own exit code. It had been silently skipped on every run
where vitest hit the worker timeout, which is most of them.

### The golden master's expected differences are data now

`compare.ts` takes `--expected=<file>`, and the differing set must **equal** the recorded set:

- a file that differs and is **not** recorded → **FAIL**, named;
- a recorded file that is **now identical** → **FAIL**, because a baseline that quietly forgives
  itself is not a baseline; the entry comes out by hand, deliberately.

`scripts/golden-master/expected-differences.json` holds the four, each with its reason — the
`booksStartDate` recorded by a UTC+3 process against a UTC-pinned run, the same instant written from
a different zone, with no figure differing.

**Proven both ways:** with the four recorded, `golden master verdict: PASS (4 differ, every one of
them recorded)`; with one removed from the list, `UNEXPECTED DIFFERENCE(S), which is the gate
failing: 02-payment-allocation/waafipay.json` and `FAIL (1 unexpected, 0 stale)`.

### And one verdict for each gate

Each script now ends with a single line — `static gate verdict:` / `mongo+gm gate verdict:` — that is
the **and** of its parts, so a run cannot pass with one stage quietly failing inside it.

---

## The one place the rule still rests on a person

**Me reading these verdict lines.** The gates print them; nothing yet refuses to land on a FAIL. The
honest statement is that the landing step is a person following a rule, and tonight that person
reading the counts himself is the only reason three broken tests did not land. If you want that
closed too, the next step is a landing script that runs the gates and refuses to push on any FAIL —
about an hour, and it is the last human verdict in the chain.
