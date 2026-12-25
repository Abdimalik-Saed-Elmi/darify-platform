import { describe, expect, it } from "vitest";

/**
 * THE ENV NEUTRALITY IS NOW TESTED, NOT ASSERTED.
 *
 * `no-dotenv.setup.ts` exists so that a suite's verdict cannot turn on what happens to be in the
 * environment of the machine running it. Most of that file's layers are honestly labelled unproved;
 * **this is the one layer it says is load-bearing**, and until now nothing held it down.
 *
 * It needed holding down because the blanking was conditional on a `.env` file existing. A reviewer on
 * a machine with no `.env` and `SMS_CREDENTIALS_KEY` set in its shell reproduced the exact drift the
 * file was written to prevent: `cryptoConfigured` flipped from false to true and a settings route
 * answered 400 where the characterisation suite expects 503. That is the shape of continuous
 * integration, not an exotic setup.
 *
 * `pm-routes-characterisation.test.ts` had already PREDICTED this in a comment - *"check for a `.env`
 * before you check the code"*. A prediction in a comment is not a guard, and the distance between the
 * two is this file.
 */
describe("the environment cannot decide a verdict", () => {
  it("PLANTED: a key a verdict turns on is blank, whether or not this machine has a .env", () => {
    /*
     * The setup file runs before this, via `setupFiles`. If the blanking ever goes back to being
     * conditional on the file existing, this reddens on any machine without one - which is the machine
     * the fault appeared on.
     */
    expect(process.env.SMS_CREDENTIALS_KEY ?? "", "SMS_CREDENTIALS_KEY decides cryptoConfigured, so it decides a route's status code").toBe("");
  });

  it.each(["AUTOMATION_ENABLED", "AUTOMATION_DISABLED", "AUTOMATION_DEMO_JOB"])("%s is blank: a suite that runs src/index.ts must not schedule the real jobs", (name) => {
    expect(process.env[name]).toBe("");
  });

  /*
   * AND WHAT IS DELIBERATELY NOT TESTED HERE. `DATABASE_URL` is kept rather than blanked, because
   * `src/lib/prisma.ts` reads it to construct a client and the in-memory fake is reached THROUGH that
   * import. The obvious case to add beside the one above is "DATABASE_URL survives" - and it is not
   * here, because it cannot be written honestly at this level: `KEEP` only stops us CLEARING the
   * variable, it does not supply one, so on a machine that never had it the assertion reads as a
   * failure of this file when nothing is wrong. I wrote that assertion first and it failed for exactly
   * that reason - a test whose verdict turns on the environment, which is the fault this whole file
   * exists to prevent.
   *
   * Its proof is elsewhere and is stronger: the live-Mongo suites construct a real client and cannot
   * pass without a real `DATABASE_URL`. If `KEEP` ever stops keeping it, they go red together. A
   * guarantee held by the suites that actually need the thing beats a conditional assertion here that
   * is green on every machine for two different reasons.
   */
});
