import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * WHAT NO ROUTE TAKES, AND WHAT THE REQUEST FRONT REFUSES, ANSWERED BY THE GATEWAY (src/platform/last-step.ts, ADR-060).
 *
 * /health, an address nobody serves, a preflight, a body that is not JSON or is too large, an Origin that is not allowed: each is
 * asked of the real gateway, and the whole answer (status, every header in the order it is sent, body) must be the one RECORDED
 * from the Express app that answered these before:
 *
 *   RECORD_LAST_STEP=1 vitest run src/gateway/last-step.test.ts
 *
 * The Express app is still underneath the gateway, and the last test holds that it is asked nothing.
 */
vi.hoisted(() => {
  process.env.JWT_SECRET_KEY ||= "last-step-test-secret-at-least-32-characters";
  // The security headers and the allowed origins name these.
  process.env.FRONTEND_URL = "https://app.example.test";
  process.env.ADMIN_URL = "https://admin.example.test";
  delete process.env.AGENCY_URL;
  delete process.env.CORS_ORIGIN;
});
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { handoverOf, registerHandover } from "./handover";
import { send, startArms, type Arms, type RawAnswer, type RawRequest } from "@/test-support/gateway-arms";

const ORIGIN = "https://app.example.test";
const STRANGER = "https://not-allowed.example";
const RECORDING = path.join(__dirname, "__recordings__", "last-step.json");
const RECORD = process.env.RECORD_LAST_STEP === "1";
const underneath: string[] = [];
let arms: Arms;
let callers = 0;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T09:00:00.000Z") });
  vi.spyOn(process, "uptime").mockReturnValue(42);
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("./create-gateway");
  arms = await startArms(
    () => createLegacyExpressApp().app as never,
    (legacy) => {
      const watched: typeof legacy = (req, res) => {
        underneath.push(`${req.method} ${req.url}`);
        legacy(req, res);
      };
      registerHandover(watched, handoverOf(legacy)!);
      return createGateway(watched, { logger: false });
    },
  );
}, 180_000);
afterAll(async () => {
  await arms?.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Each case asks from an address of its own, so no answer depends on how many were asked before it. */
const from = (address: string, r: RawRequest): RawRequest => ({ ...r, headers: { ...r.headers, "x-forwarded-for": address } });
const get = (to: string, headers: Record<string, string> = {}, method = "GET"): RawRequest => ({ method, path: to, headers });
const post = (to: string, type: string, body: string, headers: Record<string, string> = {}): RawRequest => ({
  method: "POST",
  path: to,
  headers: { "content-type": type, "content-length": Buffer.byteLength(body), ...headers },
  body,
});
const preflight = (to: string, origin: string) => get(to, { origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type" }, "OPTIONS");

const SERVED = "/api/v1/auth/login"; // public, so what the front lets through is not refused by a sign-in first
const NOT_JSON = '{"email":';
const HUGE = () => `{"filler":"${"x".repeat(51 * 1024 * 1024)}"}`;

const CASES: Record<string, () => RawRequest> = {
  "/health": () => get("/health"),
  "/health, from the web app": () => get("/health", { origin: ORIGIN }),
  "/health, HEAD": () => get("/health", {}, "HEAD"),
  "/health, with a query, a slash and capitals": () => get("/Health/?x=1"),
  "/health, an Origin that is not allowed": () => get("/health", { origin: STRANGER }),
  "/health, POST": () => get("/health", {}, "POST"),
  "below /health": () => get("/health/more"),
  "/": () => get("/"),
  "no such address": () => get("/api/v1/no-such-address?x=1"),
  "no such address, from the web app": () => get("/api/v1/no-such-address?x=1", { origin: ORIGIN }),
  "no such address, HEAD": () => get("/api/v1/no-such-address", { origin: ORIGIN }, "HEAD"),
  "no such address, with a token": () => get("/api/v1/no-such-address", { authorization: "Bearer not-a-jwt" }),
  "no such address, an Origin that is not allowed": () => get("/api/v1/no-such-address", { origin: STRANGER }),
  "no such address, a part that cannot be decoded": () => get("/api/v1/no-such-address/%E0%A4%A"),
  "no such address, two slashes": () => get("//api/v1//no-such-address"),
  "no such address, POST": () => post("/api/v1/no-such-address", "application/json", '{"a":1}'),
  "no such address, POST of a form": () => post("/api/v1/no-such-address", "application/x-www-form-urlencoded", "a=1&b[c]=2"),
  "no such address, PATCH": () => get("/api/v1/no-such-address", { origin: ORIGIN }, "PATCH"),
  "no such address, a method the API does not use": () => get("/api/v1/no-such-address", {}, "PROPFIND"),
  "a served address, asked with a method it does not serve": () => get(SERVED, { origin: ORIGIN }, "DELETE"),
  "no such address, not JSON": () => post("/api/v1/no-such-address", "application/json", NOT_JSON, { origin: ORIGIN }),
  "a served address, not JSON": () => post(SERVED, "application/json", NOT_JSON, { origin: ORIGIN }),
  "no such address, a charset nobody reads": () => post("/api/v1/no-such-address", "application/json; charset=x-none", "{}"),
  "a served address, a charset nobody reads": () => post(SERVED, "application/json; charset=x-none", "{}"),
  "no such address, a body over the limit": () => post("/api/v1/no-such-address", "application/json", HUGE(), { origin: ORIGIN }),
  "a served address, a body over the limit": () => post(SERVED, "application/json", HUGE(), { origin: ORIGIN }),
  "a served address, an Origin that is not allowed": () => post(SERVED, "application/json", "{}", { origin: STRANGER }),
  "no such address, a preflight": () => preflight("/api/v1/no-such-address", ORIGIN),
  "a served address, a preflight": () => preflight(SERVED, ORIGIN),
  "no such address, a preflight from an Origin that is not allowed": () => preflight("/api/v1/no-such-address", STRANGER),
  "a served address, a preflight from an Origin that is not allowed": () => preflight(SERVED, STRANGER),
  "no such address, OPTIONS without an Origin": () => get("/api/v1/no-such-address", {}, "OPTIONS"),
};

const written = (a: RawAnswer) => ({ status: `${a.status} ${a.statusMessage}`, headers: a.headers.map(([k, v]) => `${k}: ${v}`), body: a.body.toString("utf8") });
const recorded: Record<string, unknown> = fs.existsSync(RECORDING) ? JSON.parse(fs.readFileSync(RECORDING, "utf8")) : {};
const taken: Record<string, unknown> = {};

describe("the gateway's own answers", () => {
  it.each(Object.keys(CASES))(
    "%s",
    async (name) => {
      const address = `10.1.${callers >> 8}.${callers++ & 255}`;
      if (RECORD) taken[name] = written(await send(arms.before, from(address, CASES[name]())));
      expect(written(await send(arms.after, from(address, CASES[name]())))).toEqual(RECORD ? taken[name] : recorded[name]);
    },
    60_000,
  );

  it("are recorded, each and no other", () => {
    if (RECORD) fs.writeFileSync(RECORDING, `${JSON.stringify(taken, null, 2)}\n`);
    else expect(Object.keys(recorded)).toEqual(Object.keys(CASES));
  });

  it("an address nobody serves and one that is served are counted together, and both are refused past the limit", async () => {
    const asked = (to: string) => send(arms.after, from("10.2.0.1", get(to)));
    const left = (a: RawAnswer) => Number(a.headers.find(([k]) => k === "RateLimit-Remaining")?.[1]);
    const first = left(await asked("/api/v1/no-such-address"));
    expect(first).toBeGreaterThan(10);
    for (let i = 1; i <= first; i++) expect(left(await asked(["/api/v1/auth/logout", "/api/v1/admin/buildings", "/api/v1/settings/no-such-page", "/"][i % 4])), `request ${i + 1}`).toBe(first - i);
    for (const to of ["/api/v1/no-such-address", "/api/v1/admin/buildings"]) {
      const refused = await asked(to);
      expect([refused.status, refused.body.toString("utf8")], to).toEqual([429, "Too many requests from this IP, please try again later."]);
    }
  });

  it("the Express app underneath was asked nothing", async () => {
    expect(underneath).toEqual([]);
    // The watch itself holds: without the last step, the same address reaches the app underneath.
    const { createLegacyExpressApp } = await import("@/legacy-express-app");
    const { createGateway } = await import("./create-gateway");
    const { app } = createLegacyExpressApp();
    const reached: string[] = [];
    const watched = (req: { url?: string }, res: { end(): void }) => {
      reached.push(req.url ?? "");
      res.end();
    };
    registerHandover(watched, { ...handoverOf(app)!, lastStep: undefined });
    const { gateway, after, close } = await startArms(() => watched as never, (legacy) => createGateway(legacy, { logger: false }));
    expect(gateway).toBeDefined();
    await send(after, get("/api/v1/no-such-address"));
    await close();
    expect(reached).toEqual(["/api/v1/no-such-address"]);
  }, 120_000);
});
