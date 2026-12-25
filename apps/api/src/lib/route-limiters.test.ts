import express from "express";
import http from "http";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("./redis", () => ({ getRedisClient: () => null, isRedisConnected: () => false }));
vi.mock("./config", () => ({ JWT_Secret: "route-limiters-test-secret-of-32-characters" }));
import { passwordOtpLimiter, profileLimiter } from "./route-limiters";

/**
 * WHOSE COUNT THE PROFILE'S LIMITER AND THE PASSWORD ROUTES' ONE USE. Their routes, behind `authenticate` and with today's
 * answers, are proved in src/business/pm/save-routes/sign-in-answers.postgres.test.ts; here a stand-in names the login.
 */
let server: http.Server;
beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use((req, _res, next) => {
    const id = req.header("x-login");
    if (id) (req as unknown as { user: { id: string } }).user = { id };
    next();
  });
  app.get("/profile", profileLimiter, (_req, res) => void res.json({}));
  app.get("/password", passwordOtpLimiter, (_req, res) => void res.json({}));
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
const leftOf = (route: string, header: string) => async (address: string, login?: string) => {
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${route}`, { headers: { "x-forwarded-for": address, ...(login && { "x-login": login }) } });
  await res.text();
  return Number(res.headers.get(header));
};

describe.each([
  ["the profile's limiter", leftOf("/profile", "x-ratelimit-remaining"), 300],
  ["the password routes' limiter", leftOf("/password", "ratelimit-remaining"), 20],
] as const)("%s", (_name, left, max) => {
  it("counts each login alone, whatever address it asks from", async () => {
    expect(await left("203.0.113.1", "u1")).toBe(max - 1);
    expect(await left("203.0.113.1", "u2")).toBe(max - 1);
    expect(await left("203.0.113.2", "u1")).toBe(max - 2);
  });

  it("counts a request with no login by its address, apart from every login", async () => {
    expect(await left("203.0.113.1")).toBe(max - 1);
    expect(await left("203.0.113.1")).toBe(max - 2);
    expect(await left("203.0.113.2")).toBe(max - 1);
    expect(await left("203.0.113.3", "203.0.113.1")).toBe(max - 1); // a login's id is never taken for an address
  });
});
