import dotenv from "dotenv";

/**
 * THE SUITE DOES NOT READ `.env` (18 November 2026).
 *
 * `src/lib/config.ts` and `src/lib/env-validation.ts` both call `dotenv.config()` at import time, so
 * every test run inherited whatever `.env` happened to be on the machine. That is not a theory: a
 * `.env` written so the owner could click through the app by hand - PORT, SMS_CREDENTIALS_KEY and the
 * rest - turned three green tests red, among them two characterisation suites whose whole job is to
 * answer "exactly as on the base commit". `/settings/sms` and `/settings/waafipay` began returning
 * 400 "Merchant UID and API user ID are required", because with a credentials key present the
 * controller gets far enough to reach a validation it could not reach before.
 *
 * The frozen answers were recorded with no `.env`, and CI has no `.env`, so **absent is the defined
 * state** and this file makes it the only one. `setupFiles` run before the test file is imported, and
 * therefore before anything imports `config.ts`, so replacing the function here means the file is
 * never read rather than read and then unpicked.
 *
 * WHY NOT DELETE THE KEYS AFTERWARDS: because that is the bug this is the sibling of. `run.ts`'s
 * PINNED_ENV deleted `process.env.PORT` and a later `dotenv.config()` put it straight back, since
 * dotenv skips a key that is present and SETS one that is absent. A deletion is an invitation; not
 * loading the file is a fact.
 *
 * A test that genuinely needs a variable sets it itself, which is also the only way a reader can see
 * that it needed one.
 */
const noop = (() => ({ parsed: {} })) as unknown as typeof dotenv.config;
dotenv.config = noop;

// `dotenv/config` is a second door to the same thing; nothing in src uses it today, and if something
// starts to, this keeps the suite honest rather than letting the file back in through the side.
process.env.DOTENV_CONFIG_PATH = require("path").join(__dirname, "no-such-.env");
