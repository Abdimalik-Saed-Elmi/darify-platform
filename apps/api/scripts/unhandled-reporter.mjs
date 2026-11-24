/**
 * THE CHANNEL THE JSON REPORTER DOES NOT HAVE (ticket 02, item U).
 *
 * The fault: an unhandled error during a run sets vitest's process exit code to 1, and the JSON
 * reporter has no field in which to say so. Its top-level keys are the suite and test counts,
 * `snapshot`, `startTime`, `success` and `testResults` — and nothing else. So when the only fault
 * of a run is an unhandled error, `success` stays `true`, both failure counts stay `0`, and the
 * process still exits `1`. The two channels are not contradicting each other; they are measuring
 * different things, and only one of them can see this class of failure.
 *
 * `docs/findings/U-exit-code-disagrees-with-the-reporter.md` proved that by construction: a
 * passing test plus `void Promise.reject(...)` gives `success: true`, 1 passed, 0 failed — and
 * exit 1.
 *
 * This reporter writes the missing field to its own file. It is NOT a parse of human output: the
 * gate reads a JSON artifact this reporter produced, so the standing rule holds — a verdict is
 * never grepped from a console.
 *
 * Written on every run, including a clean one, and that is deliberate: a missing file and an empty
 * list are different facts, and the gate has to be able to tell "no unhandled errors" from "this
 * reporter never ran". An absent file is the reason the gate reports `unexplained` rather than
 * guessing innocence.
 */
import fs from "node:fs";
import path from "node:path";

const OUT = process.env.VITEST_UNHANDLED_OUT;

const one = (e) => {
  if (e == null) return { name: "null", message: String(e), stack: null };
  if (typeof e === "string") return { name: "string", message: e, stack: null };
  return {
    name: e.name ?? e.constructor?.name ?? "Error",
    message: String(e.message ?? e),
    stack: typeof e.stack === "string" ? e.stack.split("\n").slice(0, 6).join("\n") : null,
  };
};

export default class UnhandledReporter {
  constructor() {
    this.errors = [];
    this.wrote = false;
  }

  onInit() {
    // Truncate at the start of the run, so a stale file from an earlier run can never be read as
    // this run's answer.
    this.write();
  }

  /*
   * WHERE THE ERRORS ACTUALLY ARRIVE, measured rather than assumed. vitest 3.2.7's reporter
   * interface is `onFinished?: (files, errors: unknown[], coverage?)` - the unhandled errors are
   * the SECOND ARGUMENT - and it has no `onUnhandledError` at all. The first version of this file
   * implemented only `onUnhandledError`, and the prover caught it: the planted run reproduced U
   * exactly (exit 1, success true, 0 failed) and this reporter recorded zero errors, so the gate
   * said UNEXPLAINED. A hook nobody calls is a channel that does not exist.
   *
   * `onUnhandledError` is kept as well, because other vitest versions do call it and a reporter
   * that only works on one minor is a gate that answers differently on two machines.
   */
  onFinished(_files, errors) {
    for (const e of errors ?? []) this.errors.push(one(e));
    this.write();
  }

  onUnhandledError(errors) {
    for (const e of errors ?? []) this.errors.push(one(e));
    this.write();
  }

  write() {
    if (!OUT) return;
    try {
      fs.mkdirSync(path.dirname(OUT), { recursive: true });
      fs.writeFileSync(
        OUT,
        JSON.stringify(
          { writtenBy: "scripts/unhandled-reporter.mjs", count: this.errors.length, errors: this.errors },
          null,
          2,
        ) + "\n",
        "utf8",
      );
      this.wrote = true;
    } catch {
      /* The gate treats an absent or unreadable file as `unexplained` and fails. It must not be
         this reporter's job to decide a verdict, and a throw here would lose the run's own output. */
    }
  }
}
