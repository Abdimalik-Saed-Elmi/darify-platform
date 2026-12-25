/*
 * M3 (Phase 4 started) - THE NEW STACK, SERVED FOR A BROWSER: the NestJS gateway
 * on PostgreSQL, on one port the web app is pointed at.
 *
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=postgresql://.../p202_m3 NEWSTACK_PORT=4000 \
 *     node -r ts-node/register/transpile-only -r tsconfig-paths/register scripts/p4/serve-newstack.ts
 *
 * Started by scripts/dev-newstack.mjs at the repository root (`pnpm dev:newstack`); not run on its own.
 *
 * WHAT IT SERVES is what src/index.ts serves and what the write comparator's PostgreSQL arm serves
 * (scripts/p2/write-comparator/serve-arm.ts): `createGateway(createGatewayInput())`. NestJS answers every route
 * (ADR-060), reading and writing PostgreSQL through the same Prisma client.
 *
 * WHAT DIFFERS FROM src/index.ts, each for a reason:
 *   - no socket.io, no Redis, no scheduler: none is on the facilities screen's path.
 *   - it REFUSES TO SERVE unless the live connection is PostgreSQL and the database is a scratch one
 *     (name starts with p202_): this is a local preview, never production and never the Mongo fixture.
 *   - outbound HTTP to anything but this machine is refused (SMS, email, object storage), so a preview
 *     click can never reach a real person or a real bucket.
 */
import http from "http";
import https from "https";
import prisma from "@/lib/prisma";
import { createGatewayInput } from "@/routes/gateway-input";
import { createGateway } from "@/gateway/create-gateway";
import { readLiveDatabaseIdentity, identityLine } from "../postgres-boot/live-database-identity";

const PORT = Number(process.env.NEWSTACK_PORT || 4000);
const log = (line: string) => process.stdout.write(`[newstack-api] ${line}\n`);
const refuse = (why: string): never => {
  log(`REFUSING TO SERVE: ${why}`);
  process.exit(2);
};

const isLocal = (host: string) => host === "127.0.0.1" || host === "localhost" || host === "::1";
for (const mod of [http, https] as Array<typeof http>) {
  for (const fn of ["request", "get"] as const) {
    const orig = mod[fn] as (...a: unknown[]) => http.ClientRequest;
    (mod as unknown as Record<string, unknown>)[fn] = (...args: unknown[]) => {
      const a0 = args[0] as string | URL | { hostname?: string; host?: string };
      const host =
        typeof a0 === "string"
          ? new URL(a0).hostname
          : a0 instanceof URL
            ? a0.hostname
            : a0?.hostname || a0?.host || "";
      if (!isLocal(String(host).replace(/:\d+$/, "")))
        throw new Error(`newstack: outbound call to ${host} refused`);
      return orig.apply(mod, args);
    };
  }
}
const origFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | globalThis.Request, init?: RequestInit) => {
  const u = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : (input as unknown as { url: string }).url,
  );
  if (!isLocal(u.hostname)) throw new Error(`newstack: outbound fetch to ${u.hostname} refused`);
  return origFetch(input as never, init);
}) as typeof fetch;

async function main() {
  if ((process.env.SUKAAN_DB || "").toLowerCase() !== "postgres")
    refuse("SUKAAN_DB is not postgres");
  const url = process.env.DATABASE_URL_POSTGRES || "";
  const dbName = url.replace(/\?.*$/, "").split("/").pop() || "";
  if (!/^p202_/.test(dbName))
    refuse(
      `DATABASE_URL_POSTGRES names database "${dbName}"; only a scratch p202_* database is served`,
    );
  if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url))
    refuse("DATABASE_URL_POSTGRES is not on this machine");

  const identity = await readLiveDatabaseIdentity(prisma as never).catch((e: Error) =>
    refuse(e.message),
  );
  if (identity.provider !== "postgresql")
    refuse(`the live connection answered ${identity.provider}`);
  log(identityLine(identity, "live database identity"));

  const gateway = await createGateway(createGatewayInput());
  const express = gateway.getHttpAdapter().getInstance() as unknown as {
    router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> };
  } & http.RequestListener;
  // The routes NestJS registered, read back out of the outer Express 5 router - not a list kept here.
  const nestRoutes = express.router.stack
    .filter((l) => l.route)
    .flatMap((l) =>
      Object.keys(l.route!.methods).map((m) => ({ method: m.toUpperCase(), path: l.route!.path })),
    );
  // A parameterised route (/buildings/:buildingId) matches any one path segment in the parameter's place.
  // An exact string compare missed every parameterised NestJS route (found driving the buildings
  // screens, P4); only this log line changes, never a response.
  const nestMatchers = nestRoutes.map((r) => ({
    method: r.method,
    re: new RegExp(
      `^${r.path
        .split("/")
        .map((s) => (s.startsWith(":") ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
        .join("/")}/?$`,
    ),
  }));
  const servedBy = (method: string, url: string) =>
    nestMatchers.some((r) => r.method === method && r.re.test(url.replace(/\?.*$/, "")))
      ? "NestJS"
      : "no route";
  // One line per request, so the terminal shows whether a route answered each click. It changes no response.
  const server = http.createServer((req, res) => {
    // Read before anything behind the gateway can rewrite req.url.
    const line = `${req.method} ${req.url}`;
    const by = servedBy(req.method || "", req.url || "");
    res.on("finish", () => log(`${line} -> ${res.statusCode} (${by})`));
    express(req, res);
  });
  server.listen(PORT, () => {
    log(
      `NestJS answers: ${[...new Set(nestRoutes.map((r) => `${r.method} ${r.path}`))].join(", ") || "(none)"}`,
    );
    log("everything else: /health, or the 404");
    log(`listening on http://localhost:${PORT}`);
  });
}

main().catch((e) => refuse((e as Error).stack || String(e)));
