import http from "node:http";
import type { AddressInfo } from "node:net";
import type express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { createLastStep } from "@/platform/last-step";
import { databaseAnswers } from "@/lib/connect-database";

/**
 * GET /health/ready: 200 only while the database answers, 503 otherwise, and never a detail. /health itself is held to its
 * recording in src/gateway/last-step.test.ts; this is the check a container and a watching service use (deploy/DEPLOYMENT.md).
 */
const servers: http.Server[] = [];
afterEach(() => Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r)))));

const errorHandler: express.ErrorRequestHandler = (_e, _req, res, _next) => {
  res.status(500).end();
};

async function ask(ready: (() => Promise<boolean>) | undefined, to = "/health/ready") {
  const server = http.createServer(createLastStep({ front: [], whitelist: [], errorHandler, ready }));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const answer = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${to}`);
  return { status: answer.status, body: await answer.text() };
}

describe("GET /health/ready", () => {
  it("answers 200 while the database answers", async () => {
    expect(await ask(async () => true)).toEqual({ status: 200, body: '{"status":"OK","checks":{"database":"up"}}' });
  });

  it("answers 503 when it does not, and when the check itself fails, with no detail", async () => {
    const down = { status: 503, body: '{"status":"UNAVAILABLE","checks":{"database":"down"}}' };
    expect(await ask(async () => false)).toEqual(down);
    expect(await ask(() => Promise.reject(new Error("password authentication failed for user darify")))).toEqual(down);
  });

  it("is not served without a check, and /health is unchanged by it", async () => {
    expect((await ask(undefined)).status).toBe(404);
    const health = await ask(async () => false, "/health");
    expect([health.status, JSON.parse(health.body).status]).toEqual([200, "OK"]);
  });
});

describe("databaseAnswers", () => {
  const client = (query: () => Promise<unknown>) => ({ $queryRawUnsafe: query, $runCommandRaw: query }) as never;

  it("is true when the query answers, false when it fails", async () => {
    expect(await databaseAnswers(client(async () => [{ "?column?": 1 }]))).toBe(true);
    expect(await databaseAnswers(client(() => Promise.reject(new Error("down"))))).toBe(false);
  });

  it("is false when the query does not answer in time, and waits no longer", async () => {
    const started = Date.now();
    expect(await databaseAnswers(client(() => new Promise(() => undefined)), 50)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
