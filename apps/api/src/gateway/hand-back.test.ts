import { describe, expect, it } from "vitest";
import http from "http";
import path from "path";
import type { AddressInfo } from "net";
import { createRequire } from "module";
import { handBackAsNodeMadeIt } from "./hand-back";

/**
 * #103 entry condition 3 (Fable review of PR #113): handBackAsNodeMadeIt removes EVERY own key Express 5
 * puts on a request - router 2's `Symbol(router.tracing.matchedRoute)` included - and the probe that
 * proves it reads Reflect.ownKeys, because Object.keys never lists a symbol.
 *
 * The symbol is set only when an Express 5 ROUTE layer matches, which is exactly where a ported route's
 * legacy chain runs (src/routes/nest/ported-routes.ts registers it as `instance.post(path, mw)`). A
 * fall-through never matches a route, so the fall-through probe alone could not see it either way.
 * This test serves a real Express 5 route - the instance Nest's adapter uses - and reads the request
 * inside it, before and after the hand-back.
 */
const requireFromAdapter = createRequire(path.join(path.dirname(require.resolve("@nestjs/platform-express/package.json")), "index.js"));
const express5 = requireFromAdapter("express") as typeof import("express");

async function ownKeysInsideAnExpress5Route(handBack: boolean) {
  const app = express5();
  let seen: { before: string[]; after: string[] } = { before: [], after: [] };
  app.post("/x", (req, res) => {
    const before = Reflect.ownKeys(req).map(String);
    if (handBack) handBackAsNodeMadeIt(req, res);
    const after = Reflect.ownKeys(req).map(String);
    seen = { before, after };
    res.statusCode = 204;
    res.end();
  });
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => {
    const rq = http.request({ host: "127.0.0.1", port, path: "/x", method: "POST", agent: false }, (rs) => rs.resume().on("end", resolve));
    rq.on("error", reject);
    rq.end();
  });
  await new Promise<void>((r) => server.close(() => r()));
  return seen;
}

const nodeRequestKeys = async () => {
  let keys: string[] = [];
  const server = http.createServer((req, res) => {
    keys = Reflect.ownKeys(req).map(String);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => {
    const rq = http.request({ host: "127.0.0.1", port, path: "/x", method: "POST", agent: false }, (rs) => rs.resume().on("end", resolve));
    rq.on("error", reject);
    rq.end();
  });
  await new Promise<void>((r) => server.close(() => r()));
  return keys;
};

describe("#103 entry condition 3: the hand-back leaves no Express 5 key, symbols included", () => {
  it("the probe sees the symbol when it is there (so a pass is not blindness)", async () => {
    const { before } = await ownKeysInsideAnExpress5Route(false);
    expect(before).toContain("Symbol(router.tracing.matchedRoute)");
  });

  it("after the hand-back the request's own keys - strings and symbols - are exactly Node's", async () => {
    const { after } = await ownKeysInsideAnExpress5Route(true);
    expect(after.sort()).toEqual((await nodeRequestKeys()).sort());
    expect(after).not.toContain("Symbol(router.tracing.matchedRoute)");
  });
});
