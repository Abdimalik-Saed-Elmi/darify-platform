import express from "express";
import http from "http";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("./redis", () => ({ getRedisClient: () => null, isRedisConnected: () => false }));
vi.mock("./config", () => ({ JWT_Secret: "route-limiters-test-secret-of-32-characters" }));
import { profileLimiter } from "./route-limiters";

/**
 * WHOSE COUNT THE PROFILE'S LIMITER USES. Its route, behind `authenticate` and with today's answers, is proved in
 * src/business/pm/save-routes/sign-in-answers.postgres.test.ts; here a stand-in names the login.
 */
let server: http.Server;
beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use((req, _res, next) => {
    const id = req.header("x-login");
    if (id) (req as unknown as { user: { id: string } }).user = { id };
    next();
  }, profileLimiter);
  app.get("/", (_req, res) => void res.json({}));
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
const left = async (address: string, login?: string) => {
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { headers: { "x-forwarded-for": address, ...(login && { "x-login": login }) } });
  await res.text();
  return Number(res.headers.get("x-ratelimit-remaining"));
};

describe("the profile's limiter", () => {
  it("counts each login alone, whatever address it asks from", async () => {
    expect(await left("203.0.113.1", "u1")).toBe(299);
    expect(await left("203.0.113.1", "u2")).toBe(299);
    expect(await left("203.0.113.2", "u1")).toBe(298);
  });

  it("counts a request with no login by its address, apart from every login", async () => {
    expect(await left("203.0.113.1")).toBe(299);
    expect(await left("203.0.113.1")).toBe(298);
    expect(await left("203.0.113.2")).toBe(299);
    expect(await left("203.0.113.3", "203.0.113.1")).toBe(299); // a login's id is never taken for an address
  });
});
