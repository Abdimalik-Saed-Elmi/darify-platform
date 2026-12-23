import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import rateLimit from "express-rate-limit";
import http from "http";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "net";

const SECRET = "request-limit-test-secret-of-32-characters";
vi.mock("./config", () => ({ JWT_Secret: "request-limit-test-secret-of-32-characters" }));
import { requestLimit, requestsPerUser } from "./request-limit";

/** An office behind one address: every request here comes from 127.0.0.1. */
let server: http.Server;
let base: string;
beforeEach(async () => {
  const app = express();
  app.use(rateLimit({ windowMs: 60_000, standardHeaders: true, legacyHeaders: false, ...requestLimit(1000) }));
  app.get("/", (_req, res) => void res.json({}));
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
const token = (claims: object, secret = SECRET, expiresIn = 3600) => jwt.sign(claims, secret, { expiresIn });
const ask = async (headers: Record<string, string> = {}) => {
  const res = await fetch(base, { headers });
  await res.text();
  return { status: res.status, limit: Number(res.headers.get("ratelimit-limit")), left: Number(res.headers.get("ratelimit-remaining")) };
};
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

describe("the API's request limit", () => {
  it("counts each signed-in user alone, and a visitor's used-up address does not stop them", async () => {
    for (let i = 0; i < 100; i++) expect((await ask()).status).toBe(200);
    expect(await ask()).toMatchObject({ status: 429, limit: 100 });
    expect(await ask(bearer(token({ id: "u1" })))).toEqual({ status: 200, limit: 1000, left: 999 });
    expect(await ask(bearer(token({ id: "u2" })))).toEqual({ status: 200, limit: 1000, left: 999 });
    // A second token of the same user, in the cookie: the same count.
    expect(await ask({ cookie: `theme=dark; auth_token=${token({ id: "u1", n: 2 })}` })).toEqual({ status: 200, limit: 1000, left: 998 });
  });

  it("counts by address a token that is made up, expired, only for setting up the app, or names nobody", async () => {
    const doubtful = [
      token({ id: "u1" }, "another-secret-of-more-than-32-characters"),
      token({ id: "u1" }, SECRET, -10),
      token({ id: "u1", purpose: "app-enrolment" }),
      token({ email: "a@x.test" }),
      jwt.sign({ id: "u1" }, "", { algorithm: "none" }),
      "not-a-token",
    ];
    for (const [i, t] of doubtful.entries()) expect(await ask(bearer(t)), String(i)).toEqual({ status: 200, limit: 100, left: 99 - i });
  });

  it("reads the setting: 1000 unless a whole number is given", () => {
    for (const [set, want] of [["", 1000], ["many", 1000], ["-5", 1000], ["2500", 2500], ["0", 0]] as const) {
      vi.stubEnv("API_REQUESTS_PER_USER", set);
      expect(requestsPerUser(), set).toBe(want);
    }
  });
});
