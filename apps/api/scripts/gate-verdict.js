/*
 * THE GATE'S VERDICT, DECIDED IN ONE PLACE FOR BOTH CHANNELS.
 *
 * Why this is its own file (24 November 2026, the gate's second independent review): the gate used to
 * compute `pass` for the JSON and then, separately, choose an exit code. On 23 November I made a
 * declared `--no-mongo` run exit 9 instead of 0 - and left `pass: true` in the JSON. My own
 * verification artifact proves it: `pass: true, noMongo: true, wholeSuiteTested: false`, exit 9. The
 * gate's own comment forbids exactly that - "a green from a declared no-mongo run must never read as
 * a green from the whole suite" - and `pass: true` is that green. I hardened one channel and left the
 * other lying, which is worse than the agreement it replaced, because now the two disagree BY DESIGN
 * and a consumer reading the machine channel lands work the exit code refused.
 *
 * So the decision is made once, here, and the gate reports whatever it returns. The two channels
 * cannot disagree because there is nothing left to disagree with.
 *
 * AND THE EXIT VALUE IS NOT 9. Node itself uses 9 for "Invalid Argument":
 *   node --definitely-not-a-flag -e "0"      -> 9
 *   NODE_OPTIONS="--bogus-opt" node -e "0"   -> 9
 * On this machine the standing problem is a memory ceiling and the standing remedy is
 * `NODE_OPTIONS=--max-old-space-size=...`, so a typo in that variable makes node refuse to start, run
 * zero tests, write no verdict - and exit 9. A caller that had taken up my own invitation to "test
 * for 9 deliberately" would read that as a declared-skip pass. That is green-by-running-less
 * re-entering through the channel I was hardening. 20 is outside every value Node reserves.
 *
 * This file is required by `scripts/suite-shards.js` and proved by
 * `src/architecture/gate-verdict.test.ts`, which the gate's own runner collects - so the newest
 * verdict value is proved by the suite rather than by hand, once, in a commit message.
 */

/** A run that was green but deliberately did not test everything. Not 0; not 1; not Node's 9. */
const EXIT_NOT_WHOLE = 20;

/**
 * The verdict in both channels.
 *
 * `pass` answers one question only: did this run clear the whole suite? A narrowed run and a declared
 * no-mongo run are both green-as-far-as-they-went and neither is a pass, so both say false and say
 * why. `exit` always agrees with `pass`: 0 if and only if `pass`.
 */
function gateVerdict({ broken = [], coverage = [], only = "", noMongo = false, notTested = 0 } = {}) {
  /*
   * A REAL FAULT OUTRANKS THE NARROWING HATCH, and the order is the whole point.
   *
   * `only` used to be checked first, which made the gate's own proof a tautology - found by a peer
   * session, verified here: every prover run passes `--only`, so the gate refused for the HATCH
   * before it ever reached the fault, the refusal reason never named the plant, and
   * `prove-suite-shards.js`'s `exit === 1` was satisfied by the narrowing alone. The demonstration is
   * brutal: delete the refusal-on-broken branch entirely and the prover still reported "PLANTS
   * CAUGHT: 5 of 5", while a real un-narrowed run would have passed a suite with failing shards.
   *
   * So the plants proved the gate DETECTS a fault and never that it REFUSES one - which is the same
   * shape as the defect this file was written to fix (computed, printed, written, not judged) and the
   * structural reason that defect survived its own proof.
   *
   * With the fault first, a plant's refusal names the plant, so the prover can assert ATTRIBUTION
   * rather than the mere fact of a non-zero exit. A clean narrowed run still refuses, on the next
   * branch, because a narrowed suite is still never a pass.
   */
  if (broken.length || coverage.length) {
    return { pass: false, exit: 1, reason: [...broken, ...coverage].join(" | ") };
  }
  if (only) {
    return {
      pass: false,
      exit: 1,
      reason: `--only=${only} was used: a narrowed suite is never a pass.`,
    };
  }
  if (noMongo) {
    return {
      pass: false,
      exit: EXIT_NOT_WHOLE,
      reason:
        `--no-mongo was declared: every shard was green and every file present, but ${notTested} ` +
        "mongo suite(s) were not fully tested. Green as far as it went, which is not a pass of the " +
        "suite.",
    };
  }
  return { pass: true, exit: 0, reason: undefined };
}

module.exports = { gateVerdict, EXIT_NOT_WHOLE };
