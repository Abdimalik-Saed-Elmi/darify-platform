/*
 * P2-02 (issue #100) - ONE ARM OF THE WRITE COMPARATOR: Express on MongoDB, or Express on PostgreSQL.
 *
 *   SUKAAN_DB=mongo    DATABASE_URL=...          P2_ARM_PORT=4821 node -r ts-node/register ... serve-arm.ts
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=... P2_ARM_PORT=4822 node -r ts-node/register ... serve-arm.ts
 *
 * WHAT IT SERVES: THE PRODUCTION CHAIN. src/index.ts builds the app with `createLegacyExpressApp()`
 * (helmet, CORS, the rate limiter, morgan, express.json, cookieParser, `sanitizeAll`, apiLogger, every
 * router, the JSON 404 and the JSON error handler) and serves it through the NestJS gateway
 * (`createGateway`). This does exactly that, with the same two calls, so every write is compared after
 * the middleware production runs - `sanitizeAll` rewrites stored text (`&` -> `&amp;`) and turns an
 * array body into an object, and a harness that skipped it would pin bodies production cannot emit.
 *
 * WHAT DIFFERS FROM src/index.ts, deliberately, each with its reason:
 *   - no socket.io, no process-wide catch, no Redis (REDIS_URL unset): none is on a write's path; the
 *     rate limiter therefore uses its in-memory store, exactly its own documented fallback. It is KEPT:
 *     run-lane.sh restarts both arms before every run, so both count the same requests from zero, and
 *     run.ts refuses a run that would send either arm more than the limiter's 100 per window.
 *   - NODE_ENV=test, not production: the hooks below need the base Prisma client src/lib/prisma.ts keeps
 *     on globalThis.__prisma outside production. The app branches on NODE_ENV in two places only - CORS
 *     with no Origin (allowed in both) and the error handler's message (development only) - so the
 *     answers are production's.
 *   - one wrapper in front of the gateway: it answers `/__p2/identity` (the readiness probe, this arm's
 *     live database identity) and opens the hook context below. It changes no request.
 *
 * WHICH DATABASE it writes is read back out of the live connection (live-database-identity.ts) and
 * checked against SUKAAN_DB at boot; a mismatch refuses to serve.
 *
 * OUTBOUND CALLS ARE REFUSED (the SMS / email / object-storage stub): http/https.request and fetch to
 * any host but 127.0.0.1 throw. A write that tries is visible in its 5xx, never sent.
 *
 * THE TEST-BUILD HOOKS (arm-hooks.ts) are installed here and nowhere else - never in product code. They
 * are inert unless a request carries one of their headers; the comparator sends a fault header to BOTH
 * arms (a declared fault scenario, or the 5xx-on-both plant) and a plant header to ONE arm. Every hook
 * that acts says so in the x-p2-hooks-fired response header, so a plant that did not land is seen.
 */
import http from "http";
import https from "https";
import prisma from "@/lib/prisma";
import { createLegacyExpressApp } from "@/legacy-express-app";
import { createGateway } from "@/gateway/create-gateway";
import { readLiveDatabaseIdentity, identityLine, type LiveDatabaseIdentity } from "../../postgres-boot/live-database-identity";
import { installArmHooks, hookContext, HOOK_HEADERS, type HookCtx } from "./arm-hooks";
import { measureServingTree, servingTreeLine, type ServingTree } from "../../postgres-boot/serving-tree";

const PORT = Number(process.env.P2_ARM_PORT || 0);
const ASKED_FOR = (process.env.SUKAAN_DB || "mongo").toLowerCase() === "postgres" ? "postgresql" : "mongodb";
const log = (line: string) => process.stdout.write(`[p2-arm:${ASKED_FOR}] ${line}\n`);

// ---- outbound refusal ------------------------------------------------------------------------------
const isLocal = (host: string) => host === "127.0.0.1" || host === "localhost" || host === "::1";
for (const mod of [http, https] as Array<typeof http>) {
  for (const fn of ["request", "get"] as const) {
    const orig = mod[fn] as (...a: unknown[]) => http.ClientRequest;
    (mod as unknown as Record<string, unknown>)[fn] = (...args: unknown[]) => {
      const a0 = args[0] as string | URL | { hostname?: string; host?: string };
      const host = typeof a0 === "string" ? new URL(a0).hostname : a0 instanceof URL ? a0.hostname : a0?.hostname || a0?.host || "";
      if (!isLocal(String(host).replace(/:\d+$/, ""))) throw new Error(`p2-arm: outbound call to ${host} refused`);
      return orig.apply(mod, args);
    };
  }
}
const origFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | globalThis.Request, init?: RequestInit) => {
  const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : (input as unknown as { url: string }).url);
  if (!isLocal(u.hostname)) throw new Error(`p2-arm: outbound fetch to ${u.hostname} refused`);
  return origFetch(input as never, init);
}) as typeof fetch;

async function main() {
  if (!PORT) {
    log("REFUSING TO SERVE: P2_ARM_PORT is not set");
    process.exit(2);
  }
  let identity: LiveDatabaseIdentity;
  try {
    identity = await readLiveDatabaseIdentity(prisma as never);
  } catch (e) {
    log(`REFUSING TO SERVE: ${(e as Error).message}`);
    process.exit(2);
  }
  if (identity.provider !== ASKED_FOR) {
    log(`REFUSING TO SERVE: SUKAAN_DB asked for ${ASKED_FOR} and the live connection answered ${identity.provider}`);
    process.exit(2);
  }
  if (/:27017\b/.test(process.env.DATABASE_URL || "") && ASKED_FOR === "mongodb") {
    log("REFUSING TO SERVE: 27017 holds the shared fixture, which this harness never writes");
    process.exit(2);
  }
  log(identityLine(identity, "live database identity"));
  // #121: the code this arm serves - its tree's commit and whether it is dirty, measured from its own tree.
  let servingTree: ServingTree;
  try {
    servingTree = measureServingTree(__dirname);
  } catch (e) {
    log(`REFUSING TO SERVE: the serving tree's git commit could not be measured: ${(e as Error).message}`);
    process.exit(2);
  }
  log(servingTreeLine(servingTree));
  installArmHooks(ASKED_FOR);

  const { app } = createLegacyExpressApp();
  const gateway = await createGateway(app);
  const handler = gateway.getHttpAdapter().getInstance() as (req: http.IncomingMessage, res: http.ServerResponse) => void;
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/__p2/identity") {
      readLiveDatabaseIdentity(prisma as never)
        .then((id) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ...id, servingTree })); })
        .catch((e) => { res.writeHead(503, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: (e as Error).message })); });
      return;
    }
    const h = (name: string) => { const v = req.headers[name]; return typeof v === "string" && v ? v : null; };
    const ctx: HookCtx = { fault: h(HOOK_HEADERS.fault), plant: h(HOOK_HEADERS.plant), fired: [] };
    const origWriteHead = res.writeHead.bind(res) as (...a: unknown[]) => http.ServerResponse;
    // Reported at the last moment the headers can still change. The response-header plant acts here too.
    (res as unknown as { writeHead: (...a: unknown[]) => unknown }).writeHead = (...a: unknown[]) => {
      if (ctx.plant === "extra-response-header") {
        res.setHeader("Set-Cookie", "p2_planted=1; Path=/");
        ctx.fired.push(`plant:${ctx.plant}`);
      }
      if (ctx.fired.length) res.setHeader(HOOK_HEADERS.fired, ctx.fired.join(","));
      return origWriteHead(...a);
    };
    hookContext.run(ctx, () => handler(req, res));
  });
  server.listen(PORT, "127.0.0.1", () => log(`serving the gateway over createLegacyExpressApp() on 127.0.0.1:${PORT}`));
}

main().catch((e) => {
  log(`REFUSING TO SERVE: ${(e as Error).stack}`);
  process.exit(2);
});
