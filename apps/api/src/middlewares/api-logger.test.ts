import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

/**
 * THE REQUEST LOGGER WRITES NO SECRET OF THE AUTHENTICATOR APP. With API logging on, it logs each request's body and
 * each answer's body; every field that carries an app's key, a code of it, a recovery code or a token is written as
 * [REDACTED], whatever the case of its name, at any depth.
 */
const logged = vi.hoisted(() => [] as unknown[]);
vi.mock("../lib/logger", () => ({
  default: { debug: (_m: string, o: unknown) => logged.push(o), warn: (_m: string, o: unknown) => logged.push(o), error: (_m: string, o: unknown) => logged.push(o) },
}));

import { apiLogger } from "./api-logger";

// Invented values: none is a real key or code.
const KEY = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const URL = `otpauth://totp/Darify:deqa%40example.test?secret=${KEY}&issuer=Darify`;
const CODES = ["AAAA-AAAA-AAAA", "BBBB-BBBB-BBBB"];

function run(body: unknown, answer: unknown, status = 200) {
  const req = { method: "POST", path: "/auth/app/start", query: {}, ip: "127.0.0.1", headers: {}, body } as unknown as Request;
  const res = { statusCode: status, json: (b: unknown) => b, send: (b: unknown) => b } as unknown as Response;
  apiLogger(req, res, (() => undefined) as NextFunction);
  res.json(answer);
  return JSON.stringify(logged);
}

describe("apiLogger redaction of the authenticator app's fields", () => {
  beforeEach(() => {
    logged.length = 0;
    vi.stubEnv("ENABLE_API_LOGGING", "true");
    vi.stubEnv("NODE_ENV", "development");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("hides the app's key, its otpauth address, the recovery codes and the enrolment token of an answer", () => {
    const text = run({}, { success: true, data: { secret: KEY, otpauthUrl: URL, recoveryCodes: CODES, enrolmentToken: "eyJ.invented.token" } });
    for (const hidden of [KEY, "otpauth://", ...CODES, "eyJ.invented.token"]) expect(text).not.toContain(hidden);
    expect(text).toContain("[REDACTED]");
  });

  it("hides the app code and the recovery code of a sign-in body, and keeps the address", () => {
    const text = run({ email: "deqa@example.test", password: "Invented-pass-1!", appCode: "492039", recoveryCode: CODES[0] }, { success: true });
    for (const hidden of ["492039", CODES[0], "Invented-pass-1!"]) expect(text).not.toContain(hidden);
    expect(text).toContain("deqa@example.test");
  });

  it("hides a one-time code sent as code or otp, and keeps the word code of an answer", () => {
    const text = run({ code: "573 914", nested: { otp: "648201" } }, { success: false, code: "EMAIL_IS_LOGIN_IDENTITY" }, 409);
    for (const hidden of ["573 914", "648201"]) expect(text).not.toContain(hidden);
    expect(text).toContain("EMAIL_IS_LOGIN_IDENTITY");
  });

  it("matches the names in any case, nested and in lists", () => {
    const text = run({ outer: [{ AppCode: "112233", RECOVERYCODES: CODES, OtpAuthUrl: URL }] }, { success: false }, 400);
    for (const hidden of ["112233", ...CODES, "otpauth://"]) expect(text).not.toContain(hidden);
  });
});
