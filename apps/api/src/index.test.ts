import http from "http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE SERVER'S START-UP AND THE SCHEDULED JOBS. This runs src/index.ts itself, with the real scheduler and `node-cron` replaced:
 * the settings decide, and src/services/jobs/scheduler.test.ts holds every case of them. The gateway is replaced by an empty
 * one, because no request is made here; src/realtime/scanner.test.ts runs the same file with the real one.
 */
const seen = vi.hoisted(() => ({ scheduled: [] as string[] }));
vi.mock("node-cron", () => ({ default: { schedule: (expression: string) => void seen.scheduled.push(expression) } }));
vi.mock("@/lib/prisma", () => ({ default: { $connect: async () => undefined, $disconnect: async () => undefined } }));
vi.mock("@/lib/redis", () => ({ initializeRedis: () => undefined, getRedisClient: () => null, isRedisConnected: () => false }));
// Port 0: the system picks a free port as the server listens.
vi.mock("@/lib/config", async (original) => ({ ...(await original<typeof import("@/lib/config")>()), port: "0" }));
vi.mock("@/lib/process-fault", async (original) => ({
  ...(await original<typeof import("@/lib/process-fault")>()),
  installProcessFaultHandlers: () => true,
  flushProcessFaults: async () => undefined,
}));
vi.mock("@/routes/gateway-input", () => ({ createGatewayInput: () => ({ whitelist: [] }) }));
vi.mock("@/gateway/create-gateway", () => ({ createGateway: async () => ({ getHttpAdapter: () => ({ getInstance: () => () => undefined }) }) }));

const signals = ["SIGTERM", "SIGINT"] as const;
const before = signals.map((s) => process.listeners(s));
let server: http.Server | undefined;

/** Starts src/index.ts with this setting; answers when the server listens and what follows on that has run. */
async function startServer(enabled: string): Promise<void> {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SUKAAN_DB", "mongo");
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:1/never-opened");
  vi.stubEnv("JWT_SECRET_KEY", "server-start-test-key-of-at-least-32-characters");
  // "" and not deleted: dotenv would fill a deleted one again from a developer's .env.
  for (const name of ["REDIS_URL", "AUTOMATION_DISABLED", "AUTOMATION_DEMO_JOB", "AUTOMATION_CRON"]) vi.stubEnv(name, "");
  vi.stubEnv("AUTOMATION_ENABLED", enabled);
  vi.resetModules();
  const createServer = vi.spyOn(http, "createServer");
  await import("@/index");
  await vi.waitFor(() => expect((server = createServer.mock.results.map((r) => r.value as http.Server).find((s) => s.listening))).toBeDefined(), { timeout: 30_000 });
  await new Promise((r) => setImmediate(r)); // the listening callback has run
}

describe("src/index.ts starts the scheduled jobs by their setting", () => {
  beforeEach(() => {
    seen.scheduled.length = 0;
  });
  afterEach(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    server = undefined;
    signals.forEach((s, i) => process.listeners(s).filter((l) => !before[i].includes(l)).forEach((l) => process.off(s, l as never)));
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("schedules the hourly jobs once with AUTOMATION_ENABLED=true", async () => {
    await startServer("true");
    expect(seen.scheduled).toEqual(["0 * * * *"]);
  }, 120_000);

  it("schedules nothing when the setting is empty", async () => {
    await startServer("");
    expect(seen.scheduled).toEqual([]);
  }, 120_000);
});
