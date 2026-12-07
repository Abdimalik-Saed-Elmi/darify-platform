/*
 * Issue #141 - LARGE FIELDS ARE COMPARED BY FINGERPRINT. PURE: no database, no network.
 *
 * The owner ruling of 6 Dec (#122): building pictures stay embedded as data URLs through Phase 2 and are copied
 * as-is (moving them to Spaces is #126, after cutover); recordings store a large field by its fingerprint - its
 * length and sha256 - rather than its bytes, and the comparator compares fingerprints for those fields. The
 * fingerprint here is the recorder's own vocabulary: `bytes` and `sha256`, as each answer of
 * mongo-bound-suites/replay-proof/m1c-manifest.json carries them.
 *
 * WHICH FIELDS: every string that is a data URL, however small - a picture is compared by the same rule whether
 * it is a 2 MB photograph of the fixture or a 70-byte test file - and every other string of LARGE_FIELD_MIN_BYTES
 * UTF-8 bytes or more. run.ts applies fingerprintLarge to every response body and every row it reads, BEFORE the
 * judge sees them, so a large field reaches the comparison, the differences and the report only as
 *
 *   <large-field data:image/png;base64 bytes=2148598 sha256=...>
 *
 * One changed byte changes the sha256, so the comparison loses nothing; the report carries no picture.
 */
import crypto from "crypto";

export const LARGE_FIELD_MIN_BYTES = 64 * 1024;

const DATA_URL_HEAD = /^data:([^,]{0,200}),/;

export function isLargeField(s: string): boolean {
  return DATA_URL_HEAD.test(s) || Buffer.byteLength(s, "utf8") >= LARGE_FIELD_MIN_BYTES;
}

export function largeFieldFingerprint(s: string): string {
  const bytes = Buffer.from(s, "utf8");
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  const m = s.match(DATA_URL_HEAD);
  return `<large-field ${m ? `data:${m[1]} ` : ""}bytes=${bytes.length} sha256=${sha256}>`;
}

/** The value with every large string replaced by its fingerprint, deeply; a new value, the input unchanged. */
export function fingerprintLarge(v: unknown): unknown {
  if (typeof v === "string") return isLargeField(v) ? largeFieldFingerprint(v) : v;
  if (Array.isArray(v)) return v.map(fingerprintLarge);
  if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, fingerprintLarge(x)]));
  }
  return v;
}

export const LARGE_FIELD_RULE = {
  rule: "large fields (owner ruling of 6 Dec, #122): every data URL, and every other string of minBytes UTF-8 bytes or more, in a response body or a row, is compared and reported as its fingerprint - bytes and sha256 - never as its bytes",
  minBytes: LARGE_FIELD_MIN_BYTES,
  form: "<large-field [data:<media type>] bytes=<n> sha256=<hex>>",
};
