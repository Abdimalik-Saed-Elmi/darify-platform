import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import express from "express";
import { createLegacyGlobalErrorHandler } from "./legacy-global-error-handler";

/**
 * Issue #104 (the #135 review): the legacy app's global error handler, as one function both the legacy app
 * (src/legacy-express-app.ts) and the read harness (scripts/postgres-boot/serve-aggregate.ts) hand to the
 * gateway - so an error a ported Nest route lets escape is answered the same way under the harness as in
 * production, instead of by Express's default HTML handler. Its answer is the one it always gave.
 */
let server: http.Server;
let base = "";
beforeAll(async () => {
  const app = express();
  app.get("/boom", () => {
    throw new Error("kaboom");
  });
  app.get("/invitation/:token", (_req, res) => void res.json({ ok: true }));
  app.use(createLegacyGlobalErrorHandler(["http://localhost:3000"]));
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("createLegacyGlobalErrorHandler", () => {
  it("answers 500 { error, message } with the internal message hidden outside development", async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = "test";
    try {
      const res = await fetch(`${base}/boom`);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Something went wrong!", message: "Internal server error" });
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    } finally {
      process.env.NODE_ENV = env;
    }
  });

  it("sets the CORS headers for a whitelisted Origin, and only for one", async () => {
    const ok = await fetch(`${base}/boom`, { headers: { origin: "http://localhost:3000" } });
    expect(ok.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    expect(ok.headers.get("access-control-allow-credentials")).toBe("true");
    const other = await fetch(`${base}/boom`, { headers: { origin: "https://elsewhere.example" } });
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("a part of the path that cannot be decoded is not printed: it may be a token", async () => {
    const printed: string[] = [];
    const spies = (["log", "error", "warn", "info", "debug"] as const).map((kind) => vi.spyOn(console, kind).mockImplementation((...args) => void printed.push(args.map(String).join(" "))));
    try {
      const res = await fetch(`${base}/invitation/inv-tok-1%`);
      expect(res.status).toBe(500);
      const again = await fetch(`${base}/boom`);
      expect(again.status).toBe(500);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const text = printed.join("\n");
    expect(text).not.toContain("inv-tok-1");
    expect(text).toContain("Failed to decode param");
    expect(text).toContain("kaboom"); // any other error's message is printed as it was
  });
});
