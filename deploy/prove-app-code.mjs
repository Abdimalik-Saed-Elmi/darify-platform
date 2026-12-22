/*
 * THE AUTHENTICATOR APP, PLAYED BY A SCRIPT, for prove-fresh-install.sh. Administrators sign in with the 6-digit code of
 * an authenticator app (RFC 6238: HMAC-SHA1, 30-second steps); this computes the codes a phone would show.
 *
 *   node deploy/prove-app-code.mjs code <last step used>         the code of a step after <last step used>, waiting
 *                                                                for one if need be (a code works once). The key, in
 *                                                                base32, is read from APP_SECRET.
 *   node deploy/prove-app-code.mjs enrol <API address> <e-mail>  signs in (password from APP_PASSWORD), which for an
 *                                                                administrator with no app gives only the token that
 *                                                                sets one up; sets the app up with it, and prints the
 *                                                                key in base32 as its only line.
 * Nothing here is logged; the exit code is the verdict.
 */
import { createHmac } from "node:crypto";

const STEP_MS = 30_000;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of text.replace(/[\s=]/g, "").toUpperCase()) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("the key is not base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function codeAt(key, ms) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(ms / STEP_MS)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const at = mac[mac.length - 1] & 0x0f;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** The code of the first step after `last`, waiting for it if it has not come yet; at least 2 seconds into its step. */
async function freshCode(key, last) {
  for (;;) {
    const now = Date.now();
    const step = Math.floor(now / STEP_MS);
    if (step > last && now % STEP_MS >= 2_000 && now % STEP_MS <= STEP_MS - 3_000) return codeAt(key, now);
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function post(base, path, body, token) {
  const res = await fetch(`${base.replace(/\/$/, "")}/api/v1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status !== 200 || !json.success) throw new Error(`${path} answered ${res.status} ${json.code ?? ""}`);
  return json.data;
}

const [command, ...args] = process.argv.slice(2);
if (command === "code") {
  if (!process.env.APP_SECRET) throw new Error("APP_SECRET is needed");
  console.log(await freshCode(base32Decode(process.env.APP_SECRET), Number(args[0] || 0)));
} else if (command === "enrol") {
  const [base, email] = args;
  const first = await post(base, "/auth/login", { email, password: process.env.APP_PASSWORD });
  if (!first.appEnrolmentRequired) throw new Error("the sign-in did not ask for an authenticator app to be set up");
  const { secret } = await post(base, "/auth/app/start", {}, first.enrolmentToken);
  const done = await post(base, "/auth/app/confirm", { code: await freshCode(base32Decode(secret), 0) }, first.enrolmentToken);
  if (!done.token || done.recoveryCodes?.length !== 10) throw new Error("setting the app up did not finish the sign-in");
  console.log(secret);
} else {
  console.error("usage: prove-app-code.mjs code <last step> | enrol <API address> <e-mail>");
  process.exitCode = 2;
}
