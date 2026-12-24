import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

/**
 * THE REQUEST LOGGER WRITES NO SECRET OF THE AUTHENTICATOR APP. With API logging on, it logs each request's body and
 * each answer's body; every field that carries an app's key, a code of it, a recovery code or a token is written as
 * [REDACTED], whatever the case of its name, at any depth.
 */
const logged = vi.hoisted(() => [] as unknown[]);
vi.mock("../lib/logger", () => ({
  default: { info: () => undefined, success: () => undefined, debug: (_m: string, o: unknown) => logged.push(o), warn: (_m: string, o: unknown) => logged.push(o), error: (_m: string, o: unknown) => logged.push(o) },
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

/** Query values that are secrets, by the names they are sent under. Invented values. */
const SECRET_QUERY = { token: "tok-1", secret: "sec-2", key: "key-3", password: "pas-4", signature: "sig-5" };
const PLAIN_QUERY = { page: "2", search: "token", keyword: "water", reference: "plat-1" };

describe("query values that are secrets", () => {
  beforeEach(() => {
    logged.length = 0;
    vi.stubEnv("ENABLE_API_LOGGING", "true");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("apiLogger writes [redacted] in their place, and every other value as it is", () => {
    const req = { method: "GET", path: "/api/v1/webhooks/waafipay/platform", query: { ...PLAIN_QUERY, ...SECRET_QUERY, list: { token: ["tok-6"] } }, headers: {} } as unknown as Request;
    apiLogger({ ...req, ip: "127.0.0.1" } as Request, { json: vi.fn(), send: vi.fn() } as unknown as Response, (() => undefined) as NextFunction);
    expect((logged[0] as { query: unknown }).query).toEqual({
      ...PLAIN_QUERY,
      ...Object.fromEntries(Object.keys(SECRET_QUERY).map((name) => [name, "[redacted]"])),
      list: { token: "[redacted]" },
    });
    expect(req.query).toMatchObject(SECRET_QUERY); // the handler still reads the real ones
  });

  it("apiLogger hides them in an address that an answer carries, such as the one of a route that is not found", () => {
    const req = { method: "PUT", path: "/api/v1/webhooks/waafipay/platform", query: { token: "tok-1" }, ip: "127.0.0.1", headers: {}, body: { back: "https://example.test/done?page=2&secret=sec-2" } } as unknown as Request;
    const res = { statusCode: 404, json: (b: unknown) => b, send: (b: unknown) => b } as unknown as Response;
    apiLogger(req, res, (() => undefined) as NextFunction);
    res.json({ error: "Route not found", path: "/api/v1/webhooks/waafipay/platform?token=tok-1&page=2", tried: ["/x?TOKEN=tok-8"] });
    const text = JSON.stringify(logged);
    for (const hidden of ["tok-1", "sec-2", "tok-8"]) expect(text).not.toContain(hidden);
    expect(text).toContain("/api/v1/webhooks/waafipay/platform?token=[redacted]&page=2");
    expect(text).toContain("https://example.test/done?page=2&secret=[redacted]");
    expect(text).toContain("Route not found");
  });

  it("a value the logger cannot turn into text does not stop the request", () => {
    // Express reads ?code[toString]=1 as { code: { toString: "1" } }, which has no text form.
    for (const [method, query, body] of [["GET", { code: { toString: "1" } }, undefined], ["POST", {}, { code: { toString: 1 }, otp: { toString: 1 } }]] as const) {
      const next = vi.fn();
      const req = { method, path: "/api/v1/webhooks/waafipay/platform", query, ip: "127.0.0.1", headers: {}, body } as unknown as Request;
      expect(() => apiLogger(req, { json: vi.fn(), send: vi.fn() } as unknown as Response, next as unknown as NextFunction)).not.toThrow();
      expect(next).toHaveBeenCalledTimes(1);
    }
    expect(JSON.stringify(logged)).toContain('"code":{"toString":"1"}');
  });

  it("the request line of the whole app (morgan) writes [redacted] in their place, and the rest of the address as it is", async () => {
    const lines: string[] = [];
    const out = vi.spyOn(process.stdout, "write").mockImplementation((text) => (lines.push(String(text)), true));
    vi.stubEnv("JWT_SECRET_KEY", "harness-only-not-a-secret-at-least-32-characters-long");
    const { createLegacyExpressApp } = await import("@/legacy-express-app");
    const server = createLegacyExpressApp().app.listen(0, "127.0.0.1");
    try {
      await new Promise((done) => server.once("listening", done));
      const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/no-such-route`;
      for (const query of [`?${new URLSearchParams({ ...SECRET_QUERY, ...PLAIN_QUERY })}`, "?%74oken=tok-7&TOKEN=tok-8&token[]=tok-9", "?page=2&bad=%E0%A4%A", ""]) {
        await (await fetch(at + query)).text();
      }
    } finally {
      await new Promise((done) => server.close(done));
      out.mockRestore();
    }
    const urls = stripVTControlCharacters(lines.join("")).split("\n").flatMap((line) => line.match(/\/no-such-route\S*/) ?? []);
    expect(urls).toEqual([
      "/no-such-route?token=[redacted]&secret=[redacted]&key=[redacted]&password=[redacted]&signature=[redacted]&page=2&search=token&keyword=water&reference=plat-1",
      "/no-such-route?%74oken=[redacted]&TOKEN=[redacted]&token[]=[redacted]",
      "/no-such-route?page=2&bad=%E0%A4%A",
      "/no-such-route",
    ]);
  }, 240_000); // it loads the whole app
});
