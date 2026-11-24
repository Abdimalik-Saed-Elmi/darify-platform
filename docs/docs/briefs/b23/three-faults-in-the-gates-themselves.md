# Three faults in the gates themselves, found by using them

Landing the first of the five paths put the gates through something they had not met before: **a
legitimate, intended change to the golden master.** All three faults below surfaced in that one run,
and none of them is in the product.

## 1. The mongo gate has never released its slot

```bash
trap '... ; rmdir "$SLOT"; echo "slot released"' EXIT
```

The script writes its own PID into `$SLOT/pid` at the top — so `rmdir` fails every single run with
*"Directory not empty"*, and the slot directory is left behind. The log even says it:

```
rmdir: failed to remove '/c/dev/sukaan-wt/.b13-run-slot': Directory not empty
slot released 03:56:51
```

**It says "slot released" on the line after failing to release it.**

**Why nobody noticed:** the takeover logic added on 16 November — *"slot held by pid N, which is
gone; taking it over"* — handles it, so the next run always gets in. The cost was invisible: a
pointless wait-and-take-over message on every start, and **anything watching for the slot to
disappear waits for ever.** I lost half an hour to that tonight, watching a gate that had already
finished.

`b16-static.sh` had it right all along: `rm -f "$SLOT/pid"; rmdir "$SLOT"`. The two now match.

## 2. The golden master's judge proof cried wolf

The run found a real undeclared difference and said so. The judge's own proof then printed:

```
WRONG the judge loads and judges under ts-node   -> exit 1 without judging
golden-master-judge proof: FAIL (1 of 5 cases wrong - THE JUDGE HAS STOPPED JUDGING)
```

**The judge had not stopped judging. It had judged, and said FAIL, which is what it is for.**

I wrote that case on 17 November with the right intent — *"a crash is a FAIL, which is safe, but it
is not judging, so the pass case has to show the judgement's own words"* — and then wrote the test as
`exit 0` **and** the PASS sentence. That is not "it judged"; it is **"it judged, and today happens to
be clean"**. So the control case fails on every landing that carries a legitimate new difference, and
it fails with the most alarming wording in the whole gate.

It now requires the verdict line, **either way**, and says which:

```
ok  the judge loads and judges under ts-node  -> it SAID "golden master verdict: FAIL"
    (the real run is NOT clean: an undeclared or stale difference is waiting - see the compare)
```

**Loosening a gate is exactly the move that needs a planted failure**, so it got one: the compare was
made to throw where the judge is called — the shape of the real crash of 17 November, where
`from "./expected-differences"` resolved to the JSON data file under ts-node. The case still catches
it: *"exit 1 and NO verdict line: it did not judge"*.

**A gate that cries wolf is a gate people learn to read past**, which is the thing these scripts
exist against.

## 3. A bug I put in the new gate step yesterday

The lint ratchet's pattern was copied for the catch-up label check, and the new step read

```bash
API_WORKTREE="$API_WT"
```

**`API_WT` does not exist.** The variable the script is given is `WT`. Under `set -u` that aborts the
subshell — *"API_WT: unbound variable"* — so the step would have failed **closed**, which is safe, and
**for the wrong reason**, which blocks a landing and teaches nothing. Fixed to `$WT`, and then run,
both as the step and with the bug restored, to see the difference with my own eyes.

This is the rule it breaks, and the rule it proves: **a gate is worth what the runner the gate uses
says.** I had proved the check itself three ways and not once run it the way the gate would.

## 4. And one that was not a fault: two tests timed out because the machine was short of memory

The same run reported:

```
mongo suites verdict: FAIL (2 of 215 tests failed, 4 suite(s) failed)
  x Management Mandate ... D1: refuses the fee while a live row is stranded on a closed Mandate
  x DELETE /global/company/delete/:id ... still deletes a Company with none of the six
```

Both were **`Test timed out in 5000ms`**, not assertion failures. Neither suite touches anything this
change edits. And in that same window the harness killed one of my own background processes because
the machine was **critically low on memory**.

**That is a hypothesis, not a verdict**, and three things made it worth testing rather than assuming:
a logic fault asserts, it does not hang; the same 215 tests were green two landings earlier with no
timeouts at all, so it was new to this run; and his standing rule is to **stop for a gate failure**.

So it was re-run on the same commit. **215 passed, 0 failed.** That is the evidence, and only now is
it fair to call the first run environmental.

**What is worth keeping from it:** the counting in that verdict line reads oddly — *"2 of 215 tests
failed, 4 suite(s) failed"* over 2 failed files. It is not wrong: vitest's JSON counts `describe`
blocks as suites (`numFailedTestSuites: 4` of `numTotalTestSuites: 67`) while its terminal output
counts files. The judge reads the JSON, which is the rule. But the word "suite" means two things in
one line, and a reader chasing four broken files would find two.

## What the first three have in common

None was found by reading. Each was found by **running the gates against a change they had not met
before** — an intended difference in the golden master — and then reading what they actually printed
rather than what I expected them to print.

And two of the three are mine, written within the last thirty hours, in the course of making the
gates stricter.

**The fourth is the one to keep in mind the next time a gate goes red:** it was red for a reason that
had nothing to do with the code, and the only way to know that was to run it again rather than to
decide it.
