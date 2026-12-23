import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APP_CODE_STEP_SECONDS,
  base32Decode,
  base32Encode,
  codeAt,
  hotp,
  newAppSecret,
  newRecoveryCodes,
  normaliseRecoveryCode,
  otpauthUrl,
  stepAt,
  stepOfCode,
} from "./app-code";
import { AppKeyMissing, openAppSecret, recoveryCodeHash, sealAppSecret } from "./app-secret-crypto";

/*
 * The authenticator app's code against the RFCs' own test vectors, and what is stored of it. Pure: no database.
 */

// RFC 6238, Appendix B: the seeds are the ASCII digits, of the hash's own length.
const SEED = {
  sha1: Buffer.from("12345678901234567890", "ascii"),
  sha256: Buffer.from("12345678901234567890123456789012", "ascii"),
  sha512: Buffer.from("1234567890123456789012345678901234567890123456789012345678901234", "ascii"),
};
const RFC6238: Array<[number, string, string, string]> = [
  // [time in seconds, SHA1, SHA256, SHA512], eight digits
  [59, "94287082", "46119246", "90693936"],
  [1111111109, "07081804", "68084774", "25091201"],
  [1111111111, "14050471", "67062674", "99943326"],
  [1234567890, "89005924", "91819424", "93441116"],
  [2000000000, "69279037", "90698825", "38618901"],
  [20000000000, "65353130", "77737706", "47863826"],
];
// RFC 4226, Appendix D: HOTP of the counters 0 to 9, six digits.
const RFC4226 = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];

describe("the authenticator app's code (RFC 6238)", () => {
  it("RFC 4226: the HOTP of counters 0 to 9", () => {
    expect(RFC4226.map((_, counter) => hotp(SEED.sha1, counter))).toEqual(RFC4226);
  });

  it.each(RFC6238)("RFC 6238 at %i seconds: SHA1, SHA256 and SHA512", (seconds, sha1, sha256, sha512) => {
    const step = stepAt(seconds * 1000);
    expect(step).toBe(Math.floor(seconds / 30));
    expect([hotp(SEED.sha1, step, 8, "sha1"), hotp(SEED.sha256, step, 8, "sha256"), hotp(SEED.sha512, step, 8, "sha512")]).toEqual([sha1, sha256, sha512]);
    // The six-digit code an app shows is the last six of the same number.
    expect(codeAt(SEED.sha1, seconds * 1000)).toBe(sha1.slice(2));
  });

  it("a code is accepted in its own step and one either side, and in no other", () => {
    const key = SEED.sha1;
    const now = 1234567890 * 1000;
    const step = stepAt(now);
    for (const offset of [-1, 0, 1]) expect(stepOfCode(key, hotp(key, step + offset), now)).toBe(step + offset);
    for (const offset of [-3, -2, 2, 3]) expect(stepOfCode(key, hotp(key, step + offset), now)).toBeNull();
    for (const typed of ["", "12345", "1234567", "abcdef", " 123456"]) expect(stepOfCode(key, typed, now)).toBeNull();
    expect(APP_CODE_STEP_SECONDS).toBe(30);
  });

  it("base32 as RFC 4648 gives it, and back, in any case and with spaces", () => {
    const vectors: Array<[string, string]> = [["", ""], ["f", "MY"], ["fo", "MZXQ"], ["foo", "MZXW6"], ["foob", "MZXW6YQ"], ["fooba", "MZXW6YTB"], ["foobar", "MZXW6YTBOI"]];
    for (const [plain, encoded] of vectors) {
      expect(base32Encode(Buffer.from(plain))).toBe(encoded);
      expect(base32Decode(encoded.toLowerCase())!.toString()).toBe(plain);
    }
    const secret = newAppSecret();
    expect(secret).toHaveLength(20);
    const typed = base32Encode(secret).replace(/(.{4})/g, "$1 ").toLowerCase();
    expect(base32Decode(typed)!.equals(secret)).toBe(true);
    expect(base32Decode("not base32!")).toBeNull();
  });

  it("the QR code's address names the issuer, the login, the key and the rules", () => {
    const url = new URL(otpauthUrl("Darify", "nasra@example.test", SEED.sha1));
    expect(url.protocol).toBe("otpauth:");
    expect([url.host, decodeURIComponent(url.pathname)]).toEqual(["totp", "/Darify:nasra@example.test"]);
    expect(Object.fromEntries(url.searchParams)).toEqual({ secret: base32Encode(SEED.sha1), issuer: "Darify", algorithm: "SHA1", digits: "6", period: "30" });
  });

  it("ten recovery codes, all different, 60 bits each, read in any case with or without the dashes", () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/);
    expect(normaliseRecoveryCode(` ${codes[0].toLowerCase().replace(/-/g, " ")} `)).toBe(codes[0].replace(/-/g, ""));
  });
});

describe("what is stored of the app: sealed for one login, under a key derived from SMS_CREDENTIALS_KEY", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("a secret opens for its own login only, and not under another key", () => {
    vi.stubEnv("SMS_CREDENTIALS_KEY", "invented-key-for-this-test-only");
    const secret = newAppSecret();
    const sealed = sealAppSecret("665f0000000000000000a001", secret);
    expect(sealed).toMatch(/^v1:/);
    expect(sealed).not.toContain(base32Encode(secret));
    expect(sealed).not.toContain(secret.toString("base64"));
    expect(openAppSecret("665f0000000000000000a001", sealed)!.equals(secret)).toBe(true);
    // Sealed twice, two different texts (a new nonce each time).
    expect(sealAppSecret("665f0000000000000000a001", secret)).not.toBe(sealed);
    expect(openAppSecret("665f0000000000000000a002", sealed)).toBeNull();
    expect(openAppSecret("665f0000000000000000a001", `${sealed.slice(0, -4)}AAAA`)).toBeNull();
    expect(openAppSecret("665f0000000000000000a001", null)).toBeNull();
    vi.stubEnv("SMS_CREDENTIALS_KEY", "another-invented-key");
    expect(openAppSecret("665f0000000000000000a001", sealed)).toBeNull();
  });

  it("a recovery code's hash: the same for the same code however typed; another key, another hash; not the code", () => {
    vi.stubEnv("SMS_CREDENTIALS_KEY", "invented-key-for-this-test-only");
    const [code] = newRecoveryCodes(1);
    const hash = recoveryCodeHash(code);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(recoveryCodeHash(code.toLowerCase().replace(/-/g, ""))).toBe(hash);
    vi.stubEnv("SMS_CREDENTIALS_KEY", "another-invented-key");
    expect(recoveryCodeHash(code)).not.toBe(hash);
  });

  it("without the setting no app is sealed, opened or checked", () => {
    vi.stubEnv("SMS_CREDENTIALS_KEY", "");
    expect(() => sealAppSecret("665f0000000000000000a001", newAppSecret())).toThrow(AppKeyMissing);
    expect(() => openAppSecret("665f0000000000000000a001", "v1:AAAA")).toThrow(AppKeyMissing);
    expect(() => recoveryCodeHash("AAAA-BBBB-CCCC")).toThrow(AppKeyMissing);
  });
});
