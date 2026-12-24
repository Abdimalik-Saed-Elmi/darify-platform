import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express, { type NextFunction, type Request, type Response } from "express";

/**
 * THE REQUEST LOGGER WRITES NO SECRET OF THE AUTHENTICATOR APP. With API logging on, it logs each request's body and
 * each answer's body; every field that carries an app's key, a code of it, a recovery code or a token is written as
 * [REDACTED], whatever the case of its name, at any depth.
 */
const logged = vi.hoisted(() => [] as unknown[]);
const lines = vi.hoisted(() => [] as string[]);
vi.mock("../lib/logger", () => ({
  default: { info: () => undefined, success: () => undefined, debug: (m: string, o: unknown) => (lines.push(m), logged.push(o)), warn: (m: string, o: unknown) => (lines.push(m), logged.push(o)), error: (m: string, o: unknown) => (lines.push(m), logged.push(o)) },
}));

import { apiLogger, redactUrl } from "./api-logger";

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

  it("apiLogger hides them in an address that an answer or a body carries, such as the one of a route that is not found", () => {
    // sanitizeAll has been over the request's body before the logger: `&` is `&amp;` there and a quote is `&#x27;`.
    const body = { callbackUrl: "https://example.test/done?page=2&amp;key=key-3&amp;token=tok&#x27;9&amp;a[otp]=4321&amp;ref=r-1", note: "Why? The token expired at time=12:00 today" };
    const req = { method: "PUT", path: "/api/v1/webhooks/waafipay/platform", query: { token: "tok-1" }, ip: "127.0.0.1", headers: {}, body } as unknown as Request;
    const res = { statusCode: 404, json: (b: unknown) => b, send: (b: unknown) => b } as unknown as Response;
    apiLogger(req, res, (() => undefined) as NextFunction);
    res.json({ error: "Route not found", path: "/api/v1/webhooks/waafipay/platform?token=tok-1&page=2", next: { href: "/x?TOKEN=tok-8" } });
    const text = JSON.stringify(logged);
    for (const hidden of ["tok-1", "key-3", "tok&#x27;9", "x27;9", "4321", "tok-8"]) expect(text).not.toContain(hidden);
    expect(text).toContain("/api/v1/webhooks/waafipay/platform?token=[redacted]&page=2");
    expect(text).toContain("https://example.test/done?page=2&amp;key=[redacted]&amp;token=[redacted]&amp;a[otp]=[redacted]&amp;ref=r-1");
    expect(text).toContain("Why? The token expired at time=12:00 today"); // a sentence is not an address: written as it is
    expect(text).toContain("Route not found");
  });

  it("the work for one address is bounded, whatever its length", () => {
    const long = `/x?${"a=1&".repeat(2_000_000)}token=tok-1`;
    const started = Date.now();
    const written = redactUrl(long);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(written).not.toContain("tok-1");
    expect(written).toBe(`/x?${Array(100).fill("a=1").join("&")}&[redacted]`);
    // A body's address past 2048 characters: its whole query is hidden.
    const res = { statusCode: 404, json: (b: unknown) => b, send: (b: unknown) => b } as unknown as Response;
    apiLogger({ method: "GET", path: "/x", query: {}, ip: "127.0.0.1", headers: {} } as unknown as Request, res, (() => undefined) as NextFunction);
    res.json({ path: `/x?${"b=2&".repeat(600)}token=tok-1` });
    expect(JSON.stringify(logged)).toContain('"path":"/x?[redacted]"');
  });

  it("the work for one logged body is bounded, whatever the number of addresses in it", () => {
    // Each address is short, and each of its parts has an escape that is no text. 20 addresses of a body are looked at part by part.
    const address = `/x?${"%E0=%E0&".repeat(98)}token=tok-1`;
    const body = Array.from({ length: 1_000 }, () => ({ path: address }));
    const req = { method: "POST", path: "/x", query: {}, ip: "127.0.0.1", headers: {}, body } as unknown as Request;
    const started = Date.now();
    apiLogger(req, { json: vi.fn(), send: vi.fn() } as unknown as Response, (() => undefined) as NextFunction);
    expect(Date.now() - started).toBeLessThan(2_000);
    const written = (logged[0] as { body: { path: string }[] }).body.map((item) => item.path);
    expect(JSON.stringify(written)).not.toContain("tok-1");
    expect(written.slice(0, 20)).toEqual(Array(20).fill(`/x?${"%E0=%E0&".repeat(98)}token=[redacted]`));
    expect(written.slice(20)).toEqual(Array(980).fill("/x?[redacted]"));
  });

  it("a name behind a quote or a bracket that sanitizeAll rewrote is still read, and a code behind many spaces", () => {
    expect(redactUrl("/p?a=1&lt;token=S-1")).toBe("/p?a=1&lt;token=[redacted]");
    expect(redactUrl("/p?a=1&quot;token=S-2&b=2")).toBe("/p?a=1&quot;token=[redacted]&b=2");
    expect(redactUrl("/p?quot;token=S-3")).toBe("/p?quot;token=[redacted]");
    expect(redactUrl("/p?a=1&#39;key=S-4")).toBe("/p?a=1&#39;key=[redacted]");
    expect(redactUrl(`/p?code=${"%20".repeat(30)}573914&page=2`)).toBe("/p?code=[redacted]&page=2");
    expect(redactUrl("/p?code=NOT_FOUND&%zz=1&bad=%E0%A4%A")).toBe("/p?code=NOT_FOUND&%zz=1&bad=%E0%A4%A");
  });

  it("a list under code is hidden when its text is a code, as before, and written when it is not", () => {
    const req = { method: "POST", path: "/x", query: {}, ip: "127.0.0.1", headers: {}, body: { a: { code: ["E1", 404] }, b: { code: [1, 2] }, c: { code: ["573 914"] } } } as unknown as Request;
    apiLogger(req, { json: vi.fn(), send: vi.fn() } as unknown as Response, (() => undefined) as NextFunction);
    expect((logged[0] as { body: unknown }).body).toEqual({ a: { code: ["E1", 404] }, b: { code: [1, 2] }, c: { code: "[REDACTED]" } });
  });

  it("with logging off, nothing of the request is read for the log", () => {
    vi.stubEnv("ENABLE_API_LOGGING", "false");
    let reads = 0;
    const counting = <T extends object>(target: T): T => new Proxy(target, { get: (t, k, r) => (reads++, Reflect.get(t, k, r)), ownKeys: (t) => (reads++, Reflect.ownKeys(t)) });
    const next = vi.fn();
    const req = { method: "POST", path: "/api/v1/auth/login", query: counting({ token: "tok-1" }), ip: "127.0.0.1", headers: {}, body: counting({ note: "x" }) } as unknown as Request;
    apiLogger(req, { json: vi.fn(), send: vi.fn() } as unknown as Response, next as unknown as NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
    expect(reads).toBe(0);
    expect(logged).toEqual([]);
  });

  it("a one-time code in a list inside a list is hidden, as it was", () => {
    const req = { method: "POST", path: "/auth/verify", query: { code: [["573914"]] }, ip: "127.0.0.1", headers: {}, body: { code: [["648201"]] } } as unknown as Request;
    apiLogger(req, { json: vi.fn(), send: vi.fn() } as unknown as Response, (() => undefined) as NextFunction);
    for (const hidden of ["573914", "648201"]) expect(JSON.stringify(logged)).not.toContain(hidden);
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
      for (const query of [`?${new URLSearchParams({ ...SECRET_QUERY, ...PLAIN_QUERY })}`, "?%74oken=tok-7&TOKEN=tok-8&token[]=tok-9", "?page=2&bad=%E0%A4%A", "", "/auth/invitation/inv-tok-1/accept?page=2"]) {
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
      "/no-such-route/auth/invitation/[redacted]/accept?page=2",
    ]);
  }, 240_000); // it loads the whole app
});

describe("an address whose path carries a token: an invitation, a reservation link", () => {
  beforeEach(() => {
    logged.length = 0;
    lines.length = 0;
    vi.stubEnv("ENABLE_API_LOGGING", "true");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("redactUrl writes [redacted] in place of the token, and the rest of the address as it is", () => {
    expect(redactUrl("/api/v1/auth/invitation/inv-tok-1")).toBe("/api/v1/auth/invitation/[redacted]");
    expect(redactUrl("/api/v1/auth/invitation/inv-tok-1/accept?page=2&token=tok-1")).toBe("/api/v1/auth/invitation/[redacted]/accept?page=2&token=[redacted]");
    expect(redactUrl("/API/v1/Auth/Reservation-Link/res-tok-2")).toBe("/API/v1/Auth/Reservation-Link/[redacted]"); // Express reads a path in any case
    for (const plain of ["/api/v1/auth/invitation", "/api/v1/auth/invitation/", "/api/v1/auth/login", "/api/v1/admin/invitations/abc", "/x?back=/auth/invitation/abc"]) expect(redactUrl(plain)).toBe(plain);
  });

  it("apiLogger writes no token of a path: not in the request's line, the answer's lines, or an address the answer carries", () => {
    const path = "/api/v1/auth/invitation/inv-tok-1/accept";
    const req = { method: "POST", path, query: {}, ip: "127.0.0.1", headers: {}, body: { name: "Deqa" } } as unknown as Request;
    const res = { statusCode: 404, json: (b: unknown) => b, send: (b: unknown) => b } as unknown as Response;
    apiLogger(req, res, (() => undefined) as NextFunction);
    res.json({ error: "Route not found", path });
    res.send("Not found");
    const text = JSON.stringify([lines, logged]);
    expect(text).not.toContain("inv-tok-1");
    expect(lines).toEqual(["[API Request] POST /api/v1/auth/invitation/[redacted]/accept", "[API Response] POST /api/v1/auth/invitation/[redacted]/accept 404", "[API Response] POST /api/v1/auth/invitation/[redacted]/accept 404"]);
    expect(logged.map((line) => (line as { path: string }).path)).toEqual(Array(3).fill("/api/v1/auth/invitation/[redacted]/accept"));
    expect((logged[1] as { response: unknown }).response).toEqual({ error: "Route not found", path: "/api/v1/auth/invitation/[redacted]/accept" });
    expect(req.path).toBe(path); // the handler still reads the real one
  });

  it("on a real Express mount, the answer's lines write the whole path too, with no token", async () => {
    // Inside a mounted router Express shortens req.path to what follows the mount: the logger keeps the path it met first.
    const auth = express.Router();
    auth.post("/invitation/:token/accept", (_req, res) => void res.status(400).json({ success: false }));
    auth.get("/invitation/:token", (_req, res) => void res.status(404).send("no such invitation"));
    const server = express().use(apiLogger).use("/api/v1/auth", auth).listen(0, "127.0.0.1");
    try {
      await new Promise((done) => server.once("listening", done));
      const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/auth/invitation`;
      await (await fetch(`${at}/inv-tok-1/accept`, { method: "POST" })).text();
      await (await fetch(`${at}/inv-tok-2`)).text();
    } finally {
      await new Promise((done) => server.close(done));
    }
    expect(JSON.stringify([lines, logged])).not.toContain("inv-tok-");
    expect([...new Set(lines)]).toEqual([
      "[API Request] POST /api/v1/auth/invitation/[redacted]/accept",
      "[API Response] POST /api/v1/auth/invitation/[redacted]/accept 400",
      "[API Request] GET /api/v1/auth/invitation/[redacted]",
      "[API Response] GET /api/v1/auth/invitation/[redacted] 404",
    ]);
    expect([...new Set(logged.map((line) => (line as { path: string }).path))]).toEqual(["/api/v1/auth/invitation/[redacted]/accept", "/api/v1/auth/invitation/[redacted]"]);
  });

  it("redactUrl reads a doubled slash as Express does, a code written in escapes of more than one byte, and a one-time code under a list name", () => {
    expect(redactUrl("/api/v1/auth//invitation/inv-tok-1")).toBe("/api/v1/auth//invitation/[redacted]");
    expect(redactUrl("/api/v1/auth/reservation-link//res-tok-2?page=2")).toBe("/api/v1/auth/reservation-link//[redacted]?page=2");
    expect(redactUrl("/p?code=%C2%A0573914&page=2")).toBe("/p?code=[redacted]&page=2");
    expect(redactUrl("/p?code=573%E2%80%AF914")).toBe("/p?code=[redacted]");
    expect(redactUrl("/p?otp[0]=1234&code[0]=573914&otp[]a=77&code[0]=NOT_FOUND")).toBe("/p?otp[0]=[redacted]&code[0]=[redacted]&otp[]a=[redacted]&code[0]=NOT_FOUND");
    for (const plain of ["/p?bad=%E0%A4%A&%zz=1&name=%C3%A9", "/p?codes=573914&encode=1"]) expect(redactUrl(plain)).toBe(plain);
  });
});
