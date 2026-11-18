import fs from "fs";
import path from "path";
import dotenv from "dotenv";

/**
 * THE SUITE DOES NOT READ `.env` (18 November 2026).
 *
 * WHY IT HAD TO. `src/lib/config.ts` and `src/lib/env-validation.ts` call `dotenv.config()` at import
 * time, and `require("@prisma/client")` loads `.env` all by itself - proved with a two-line script in
 * the worktree: `SMS_CREDENTIALS_KEY` and `PORT` are undefined before it and set after it. So every
 * test run inherited whatever `.env` was on the machine. A `.env` written so the owner could click
 * through the app by hand turned three green tests red, among them two characterisation suites whose
 * entire job is to answer "exactly as on the base commit": `/settings/sms` and `/settings/waafipay`
 * began returning 400 "Merchant UID and API user ID are required", because with a credentials key
 * present the controller reaches a validation it could not reach before.
 *
 * WHAT ACTUALLY FIXES IT, and this is the only part the plants hold up: every key `.env` defines is
 * set to **""**. A key that is PRESENT is a key neither loader will touch - dotenv skips a key that is
 * present and sets one that is absent, and Prisma's loader behaves the same way - and "" is falsy, so
 * every reader in this codebase reads it as absent. Absent is the state every frozen answer was
 * recorded under and the state CI runs in.
 *
 * NOT by deleting the keys. That is the sibling bug fixed in `scripts/golden-master/run.ts` the same
 * day, where a pinned `PORT: undefined` deleted the variable and a later `dotenv.config()` put it
 * straight back. **A deletion is an invitation; a value is a fact.**
 *
 * THE HONEST NOTE ABOUT THE LINE BELOW. An earlier version of this file replaced `dotenv.config` and
 * stopped there, and was reported as "proved in the hostile case" on the strength of two suites that
 * passed. It was not proved: it caught one loader of two, and the suites went red the moment the
 * Prisma client was regenerated for a new model. So this time each step was planted away with `.env`
 * in place. Blanking the keys was the only step that reddened anything. Replacing `dotenv.config`
 * reddened nothing, because the blanking already makes every key untouchable; it is kept as cheap
 * defence for a key that might somehow reach `process.env` by another route, and it is labelled here
 * as unproved rather than left looking load-bearing.
 */
const noop = (() => ({ parsed: {} })) as unknown as typeof dotenv.config;
dotenv.config = noop;

/**
 * `DATABASE_URL` is kept because `src/lib/prisma.ts` reads it to construct a client, and the
 * in-memory fake is reached THROUGH that import.
 *
 * Also unproved, and said so deliberately: blanking it alongside the rest left the two
 * characterisation suites green, so those two do not need it. That is not evidence that nothing does
 * - the live-Mongo suites and anything constructing a real client would, and they skip in this
 * environment. Keeping one key is a smaller claim than blanking it on the word of two files.
 */
const KEEP = new Set(["DATABASE_URL"]);

/** Exactly what `.env` defines - no guessed list, so a key added to `.env` tomorrow cannot leak in. */
const ENV_FILE = path.resolve(__dirname, "..", "..", ".env");
if (fs.existsSync(ENV_FILE)) {
  const parsed = dotenv.parse(fs.readFileSync(ENV_FILE));
  for (const key of Object.keys(parsed)) {
    if (!KEEP.has(key)) process.env[key] = "";
  }
}

// `dotenv/config` is a third door to the same file. Nothing in src uses it today; if something starts
// to, this keeps it pointed at nothing rather than letting the file back in through the side. Also
// unproved by a plant, for the same reason as the line above.
process.env.DOTENV_CONFIG_PATH = path.join(__dirname, "no-such-.env");
