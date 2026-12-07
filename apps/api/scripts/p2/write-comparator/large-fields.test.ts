/*
 * Issue #141 under the owner ruling of 6 Dec (#122): building pictures stay embedded as data URLs through Phase 2,
 * and a large field is compared and reported by FINGERPRINT - its byte length and sha256, the vocabulary of the
 * recorder's manifest (mongo-bound-suites/replay-proof/m1c-manifest.json: bytes, sha256) - never by its bytes.
 * These prove large-fields.ts both ways: what is fingerprinted, what is left alone, and that one changed byte
 * changes the fingerprint.
 */
import crypto from "crypto";
import { describe, expect, it } from "vitest";
import { LARGE_FIELD_MIN_BYTES, fingerprintLarge, isLargeField, largeFieldFingerprint } from "./large-fields";

const sha = (s: string) => crypto.createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex");
const dataUrl = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString("base64")}`;

describe("isLargeField", () => {
  it("is every data URL, however small: a picture is compared by the same rule at any size", () => {
    expect(isLargeField(dataUrl)).toBe(true);
    expect(isLargeField("data:,x")).toBe(true);
  });
  it("is every string of LARGE_FIELD_MIN_BYTES or more (UTF-8 bytes)", () => {
    expect(isLargeField("a".repeat(LARGE_FIELD_MIN_BYTES))).toBe(true);
    expect(isLargeField("a".repeat(LARGE_FIELD_MIN_BYTES - 1))).toBe(false);
    // two bytes per character in UTF-8: half as many characters reach the threshold
    expect(isLargeField("é".repeat(LARGE_FIELD_MIN_BYTES / 2))).toBe(true);
  });
  it("is not an ordinary value, nor a string that only mentions data:", () => {
    for (const s of ["", "Hodan Towers", "https://x/y.png", "fallback://abc-cover.png", "metadata: x", " data:image/png;base64,AA"]) expect(isLargeField(s)).toBe(false);
  });
});

describe("largeFieldFingerprint", () => {
  it("names the bytes and the sha256, and a data URL's media type", () => {
    expect(largeFieldFingerprint(dataUrl)).toBe(`<large-field data:image/png;base64 bytes=${Buffer.byteLength(dataUrl)} sha256=${sha(dataUrl)}>`);
    const big = "z".repeat(LARGE_FIELD_MIN_BYTES);
    expect(largeFieldFingerprint(big)).toBe(`<large-field bytes=${LARGE_FIELD_MIN_BYTES} sha256=${sha(big)}>`);
  });
  it("differs when one byte of the picture differs", () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const other = Buffer.from(bytes);
    other[other.length - 1] ^= 0x01;
    const a = largeFieldFingerprint(`data:image/png;base64,${bytes.toString("base64")}`);
    const b = largeFieldFingerprint(`data:image/png;base64,${other.toString("base64")}`);
    expect(a).not.toBe(b);
  });
});

describe("fingerprintLarge", () => {
  it("replaces every large string, deeply, in objects and arrays, and leaves everything else as it was", () => {
    const v = { success: true, url: dataUrl, n: 3, nil: null, data: [{ id: "65a1", url: dataUrl }, "plain"], nested: { json: { image: dataUrl } } };
    const fp = largeFieldFingerprint(dataUrl);
    expect(fingerprintLarge(v)).toEqual({ success: true, url: fp, n: 3, nil: null, data: [{ id: "65a1", url: fp }, "plain"], nested: { json: { image: fp } } });
  });
  it("answers a top-level string (a body that is not JSON) the same way", () => {
    expect(fingerprintLarge(dataUrl)).toBe(largeFieldFingerprint(dataUrl));
    expect(fingerprintLarge("short")).toBe("short");
  });
  it("does not change its input", () => {
    const v = { url: dataUrl };
    fingerprintLarge(v);
    expect(v.url).toBe(dataUrl);
  });
});
