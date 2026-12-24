import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express, { type Request, type Response } from "express";
import http from "http";
import type { AddressInfo } from "net";
import type { INestApplication } from "@nestjs/common";

/**
 * The sign-in limit on the route NestJS serves (ADR-060), through the production composition root; only the sign-in itself is
 * played: `right` answers 200, else 401. What NestJS does not serve would answer 299.
 */
vi.hoisted(() => {
  process.env.JWT_SECRET_KEY ||= "auth-limit-test-secret-of-32-characters";
});
vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("../controller/auth/AuthController", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  login: (req: Request, res: Response) => void res.status(req.body.right ? 200 : 401).json({}),
}));
import { createGateway } from "@/gateway/create-gateway";
import { registerHandover } from "@/gateway/handover";
import { PortedRoutesModule } from "./nest/ported-routes";
import { REFUSED_SIGN_INS_PER_ADDRESS as MAX } from "../lib/request-limit";

let gateway: INestApplication;
let server: http.Server;
beforeAll(async () => {
  const legacy = express();
  legacy.use((_req, res) => void res.status(299).json({ fellThrough: true }));
  registerHandover(legacy, { modules: [PortedRoutesModule.register({ front: [express.json()] })], errorHandler: (err, _req, _res, next) => next(err) });
  gateway = await createGateway(legacy, { logger: false });
  server = http.createServer(gateway.getHttpAdapter().getInstance());
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
}, 60_000);
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await gateway.close();
});

/** From this machine, as the web app calls; `visitor` is the address it passes on, `from` one Caddy saw elsewhere. */
const signIn = async (right: boolean, { visitor, from }: { visitor?: string; from?: string } = {}) => {
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(visitor && { "X-Visitor-Address": visitor }), ...(from && { "x-forwarded-for": from }) },
    body: JSON.stringify({ right }),
  });
  return { status: res.status, body: await res.json() };
};

describe("the sign-in limit", () => {
  it("an office of sixty signs in from one address", async () => {
    for (let i = 0; i < 60; i++) expect((await signIn(true, { visitor: "41.0.0.1" })).status).toBe(200);
  });

  it("refused tries stop the visitor's own address and nobody else who comes through the web app", async () => {
    for (let i = 0; i < MAX; i++) expect((await signIn(false, { visitor: "41.0.0.2" })).status).toBe(401);
    expect(await signIn(true, { visitor: "41.0.0.2" })).toMatchObject({ status: 429, body: { code: "RATE_LIMIT_EXCEEDED", maxAttempts: 50, windowMinutes: 15 } });
    expect((await signIn(true, { visitor: "41.0.0.3" })).status).toBe(200);
  });

  it("a caller from another machine cannot choose the address it is counted under", async () => {
    for (let i = 0; i < MAX; i++) expect((await signIn(false, { from: "203.0.113.9", visitor: `41.1.0.${i}` })).status).toBe(401);
    expect((await signIn(false, { from: "203.0.113.9", visitor: "41.1.1.1" })).status).toBe(429);
    expect((await signIn(false, { visitor: "41.1.0.1" })).status).toBe(401);
  });
});
