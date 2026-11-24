/**
 * TICKET 02's classifier, in its own module so that the prover exercises THE SAME CODE the gate
 * runs rather than a copy of it. `suite-shards.js` executes a whole suite on require, so it cannot
 * be imported by a test; a copied classifier would be two lists that must agree with no link
 * between them, which is the defect this project has fixed twice.
 */
/*
 * TICKET 02's whole point: the gate must tell a STARVED WORKER from a FAILING TEST, and say which.
 *
 * Before this, a shard that hit `[vitest-worker]: Timeout calling "onTaskUpdate"` reported
 * `exit 1` and `0 failed tests` as two separate facts and left a person to join them — which is
 * how 317 of 317 files and 3,392 passing tests came to read as a gate failure nobody could act on.
 *
 * Four classes, and every one of them still FAILS. Naming the class is not forgiving it: an
 * infrastructure fault is a real fault, and `suite-shards.js` has no authority to decide that a
 * run which could not complete is a run that passed. What changes is that the verdict says which
 * thing happened, so the next person fixes the right one.
 */
const FAILING_TEST = "FAILING_TEST";
const STARVED_WORKER = "STARVED_WORKER";
const UNEXPLAINED = "UNEXPLAINED";
const CLEAN = "CLEAN";

function classify(r) {
  const testsFailed = r.failedTests > 0 || r.failedSuites > 0 || r.success === false;
  if (testsFailed) return { kind: FAILING_TEST };
  if (r.exit === 0) return { kind: CLEAN };
  /* exit is non-zero and the reporter saw no failing test: the two channels are measuring
     different things, and the unhandled artifact is the only one that can say what happened. */
  if (r.unhandled === null)
    return {
      kind: UNEXPLAINED,
      why:
        "no unhandled-error artifact was written for this shard, so the gate cannot tell a " +
        "starved worker from something it has never seen. It refuses to guess.",
    };
  if (r.unhandled.length > 0)
    return {
      kind: STARVED_WORKER,
      why: r.unhandled
        .map((e) => `${e.name}: ${e.message}`)
        .slice(0, 4)
        .join(" | "),
      count: r.unhandled.length,
    };
  return {
    kind: UNEXPLAINED,
    why:
      "exit was non-zero, the JSON reporter saw no failing test, and no unhandled error was " +
      "recorded. Three channels and none of them explains it.",
  };
}


module.exports = { classify, FAILING_TEST, STARVED_WORKER, UNEXPLAINED, CLEAN };
