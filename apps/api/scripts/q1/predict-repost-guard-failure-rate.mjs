/*
 * Q1, the second half: a count is not an explanation. This derives the failure rate from the two
 * constants in the code itself and prints it, so the measured rate has something to be compared
 * against. A mechanism that predicts the number is an explanation; one that only fits it is a story.
 *
 * THE TWO CONSTANTS, read out of the source rather than typed in here (see the asserts below):
 *
 *   the hold   `repost-guard.mongo.test.ts` - the winner claims A, then `await wait(100)`, then
 *              writes the probe and commits. So A's guard document stays uncommitted for at least
 *              100 ms after the claim.
 *   the budget `cash-and-bank-posting.service.ts` - `maxAttempts = 5` and the backoff between
 *              attempts is `Math.random() * 20 * attempt`. The loser's attempts 2..5 are therefore
 *              preceded by sleeps drawn from U[0,20), U[0,40), U[0,60), U[0,80), and its LAST
 *              attempt begins at T = u1+u2+u3+u4 after the first conflict.
 *
 * E[T] = 10+20+30+40 = 100 ms, and max T = 200 ms. The hold is 100 ms. So the loser's last chance
 * lands before the winner lets go on roughly half of all runs, and on those runs the write conflict
 * escapes to the caller and the test fails. Neither number is wrong on its own; they have never
 * been stated in relation to each other.
 *
 * P(T < hold) is computed by Monte Carlo rather than analytically: the exact distribution of a sum
 * of four differently-scaled uniforms is an Irwin-Hall convolution, and an arithmetic slip in it
 * would be invisible. 2,000,000 draws puts the standard error near 0.0004.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const API = path.resolve(HERE, "..", "..");

const read = (rel) => readFileSync(path.join(API, rel), "utf8");

/*
 * READ THE CONSTANTS, DO NOT ASSERT THEM FROM MEMORY. If either file is edited, this script must
 * stop predicting the old numbers - a predictor that keeps printing a stale prediction is worse
 * than no predictor.
 */
const testSrc = read("src/services/books/repost-guard.mongo.test.ts");
const runnerSrc = read("src/services/financial/cash-and-bank-posting.service.ts");

/* The hold: the `wait(N)` inside the case titled "the work a lost claim protects ...". */
const theCase = testSrc.slice(testSrc.indexOf("the work a lost claim protects never reaches the database"));
const holdMatch = /await wait\((\d+)\)/.exec(theCase);
if (!holdMatch) throw new Error("could not read the hold (`await wait(N)`) out of the failing case");
const HOLD_MS = Number(holdMatch[1]);

const attemptsMatch = /maxAttempts\s*=\s*options\.maxAttempts\s*\?\?\s*(\d+)/.exec(runnerSrc);
const backoffMatch = /sleep\(Math\.random\(\)\s*\*\s*(\d+)\s*\*\s*attempt\)/.exec(runnerSrc);
if (!attemptsMatch || !backoffMatch) throw new Error("could not read maxAttempts / the backoff out of the transaction runner");
const MAX_ATTEMPTS = Number(attemptsMatch[1]);
const BACKOFF_UNIT = Number(backoffMatch[1]);

/* Attempts 1..MAX_ATTEMPTS; a sleep precedes each attempt after the first, scaled by the attempt
 * number that just failed. The last attempt begins after MAX_ATTEMPTS-1 sleeps. */
const SLEEPS = Array.from({ length: MAX_ATTEMPTS - 1 }, (_, k) => BACKOFF_UNIT * (k + 1));

const DRAWS = 2_000_000;
let before = 0;
let sum = 0;
for (let d = 0; d < DRAWS; d += 1) {
  let t = 0;
  for (const ceil of SLEEPS) t += Math.random() * ceil;
  sum += t;
  if (t < HOLD_MS) before += 1;
}
const p = before / DRAWS;

const out = {
  holdMs: HOLD_MS,
  maxAttempts: MAX_ATTEMPTS,
  backoffCeilings: SLEEPS,
  budgetMaxMs: SLEEPS.reduce((a, b) => a + b, 0),
  budgetExpectedMs: SLEEPS.reduce((a, b) => a + b, 0) / 2,
  budgetMeasuredMeanMs: Number((sum / DRAWS).toFixed(2)),
  draws: DRAWS,
  predictedFailureRate: Number(p.toFixed(4)),
  reading:
    `the loser's last attempt begins at T = ${SLEEPS.map((c) => `U[0,${c})`).join(" + ")}; ` +
    `E[T] = ${SLEEPS.reduce((a, b) => a + b, 0) / 2} ms and max T = ${SLEEPS.reduce((a, b) => a + b, 0)} ms, ` +
    `against a hold of ${HOLD_MS} ms. P(T < hold) = ${p.toFixed(4)} - the predicted share of runs in ` +
    "which the write conflict escapes to the caller. It is a property of these two constants, not of the machine's load.",
};
console.log(JSON.stringify(out, null, 2));
