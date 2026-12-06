/*
 * P2-02 (issue #100) - ONE ARM OF THE WRITE COMPARATOR: Express on MongoDB, or Express on PostgreSQL.
 *
 *   SUKAAN_DB=mongo    DATABASE_URL=...          P2_ARM_PORT=4821 ts-node ... serve-arm.ts
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=... P2_ARM_PORT=4822 ts-node ... serve-arm.ts
 *
 * WHAT IT SERVES. The APPLICATION'S OWN admin and manager routers at the paths src/index.ts mounts
 * them at, built by scripts/p2/core-writes/module.ts `buildApp()` - the same app P2-01's observation
 * walked and drove. So the guard chain is the real one: `authenticate` verifies a real signed JWT and
 * loads the user from THIS arm's database, `requireWritableCompany` and `authorize(ADMIN)` run as in
 * production. Unlike the read harness (serve-aggregate.ts), nothing here fakes `req.user`: a write's
 * refusals are part of what is compared.
 *
 * WHICH DATABASE it writes is read back out of the live connection (live-database-identity.ts) and
 * checked against SUKAAN_DB at boot; a mismatch refuses to serve.
 *
 * OUTBOUND CALLS ARE REFUSED (the SMS / email / object-storage stub): http/https.request and fetch to
 * any host but 127.0.0.1 throw. A write that tries is visible in its 5xx, never sent.
 *
 * THE TEST-BUILD HOOKS (arm-hooks.ts) are installed here and nowhere else - never in product code.
 * They are inert unless a request carries one of their headers; the comparator sends a fault header
 * to BOTH arms (a declared partial-failure scenario, or the 5xx-on-both plant) and a plant header to
 * ONE arm (a planted difference that the verdict must catch). Every hook that acts says so in a
 * response header, so a plant that did not land is seen not to have landed.
 *
 * `/__p2/identity` answers this arm's live database identity; it is the readiness probe.
 */
import http from "http";
import https from "https";
import type { Request, Response, NextFunction } from "express";
import prisma from "@/lib/prisma";
import { buildApp } from "../core-writes/module";
import { readLiveDatabaseIdentity, identityLine, type LiveDatabaseIdentity } from "../../postgres-boot/live-database-identity";
import { installArmHooks, hookContext, HOOK_HEADERS } from "./arm-hooks";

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
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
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
  installArmHooks(ASKED_FOR);

  const outer = (await import("express")).default();
  outer.disable("x-powered-by");
  // The hook context is opened BEFORE the application's app, so it spans the whole request.
  outer.use((req: Request, res: Response, next: NextFunction) => {
    const ctx = {
      fault: req.header(HOOK_HEADERS.fault) || null,
      plant: req.header(HOOK_HEADERS.plant) || null,
      fired: [] as string[],
    };
    const origWriteHead = res.writeHead.bind(res);
    // Report what the hooks did, in a header set at the last moment the headers can still change.
    (res as unknown as { writeHead: (...a: unknown[]) => unknown }).writeHead = (...a: unknown[]) => {
      if (ctx.fired.length) res.setHeader(HOOK_HEADERS.fired, ctx.fired.join(","));
      return (origWriteHead as (...b: unknown[]) => unknown)(...a);
    };
    hookContext.run(ctx, () => next());
  });
  outer.get("/__p2/identity", async (_req: Request, res: Response) => {
    try {
      res.status(200).json(await readLiveDatabaseIdentity(prisma as never));
    } catch (e) {
      res.status(503).json({ error: (e as Error).message });
    }
  });
  outer.use(buildApp());
  outer.listen(PORT, "127.0.0.1", () => log(`serving on 127.0.0.1:${PORT}`));
}

main().catch((e) => {
  log(`REFUSING TO SERVE: ${(e as Error).stack}`);
  process.exit(2);
});
