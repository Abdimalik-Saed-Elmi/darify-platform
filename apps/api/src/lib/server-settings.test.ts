/** What a server says when a setting is missing or wrong: the setting's name, never its value. */
import { afterEach, describe, expect, it, vi } from "vitest";
import logger from "./logger";

const SECRET = "s3cret-value-that-must-not-show-anywhere";
const GOOD = {
  NODE_ENV: "production",
  SUKAAN_DB: "postgres",
  DATABASE_URL_POSTGRES: "postgresql://person:word@db.example.test:5432/app",
  DATABASE_URL: "",
  JWT_SECRET_KEY: "k".repeat(40),
  FRONTEND_URL: "https://app.example.test",
};

/** Runs the check with these settings; returns what it logged, and whether it stopped the process. */
async function check(settings: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries({ ...GOOD, ...settings })) vi.stubEnv(k, v);
  const said: string[] = [];
  const log = (await import("./logger")).default as typeof logger;
  for (const level of ["info", "success", "warn", "error"] as const) vi.spyOn(log, level).mockImplementation((m: string) => void said.push(m));
  const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
  (await import("./env-validation")).validateEnvironmentVariables();
  return { stopped: exit.mock.calls.length > 0, said: said.join("\n") };
}

describe("the server's settings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("a PostgreSQL server needs no MongoDB address, and outside production a MongoDB one needs no PostgreSQL address", async () => {
    expect((await check({})).stopped).toBe(false);
    expect((await check({ NODE_ENV: "development", SUKAAN_DB: "", DATABASE_URL_POSTGRES: "", DATABASE_URL: "mongodb://localhost:27017/x" })).stopped).toBe(false);
  });

  it.each([
    ["DATABASE_URL_POSTGRES", ""],
    ["DATABASE_URL_POSTGRES", `mongodb://person:${SECRET}@localhost/app`],
    ["DATABASE_URL_POSTGRES", `postgresql://person:${SECRET}@localhost`],
    ["DATABASE_URL_POSTGRES", `postgresql://person:${SECRET}#@localhost/app`],
    ["JWT_SECRET_KEY", "short"],
    ["JWT_SECRET_KEY", "your-super-secret-jwt-key-at-least-32-characters-long"],
    ["SUKAAN_DB", `postgress-${SECRET}`],
    ["FRONTEND_URL", ""],
    ["FRONTEND_URL", SECRET],
  ])("%s wrong (case %#): the server stops, names it, and does not repeat what it holds", async (name, value) => {
    const r = await check({ [name]: value });
    expect(r.stopped).toBe(true);
    expect(r.said).toContain(name);
    expect(r.said).not.toContain(SECRET);
    if (value) expect(r.said).not.toContain(value);
  });

  it.each(["", "mongo", "Mongo"])("production refuses MongoDB (SUKAAN_DB=%j), also with a good MongoDB address there", async (SUKAAN_DB) => {
    for (const DATABASE_URL_POSTGRES of ["", GOOD.DATABASE_URL_POSTGRES]) {
      const r = await check({ SUKAAN_DB, DATABASE_URL_POSTGRES, DATABASE_URL: "mongodb://localhost:27017/x" });
      expect(r.stopped).toBe(true);
      expect(r.said).toContain("SUKAAN_DB");
    }
  });

  it("without SUKAAN_DB, the message for the missing MongoDB address says how to choose PostgreSQL", async () => {
    const r = await check({ NODE_ENV: "development", SUKAAN_DB: "" });
    expect(r.stopped).toBe(true);
    expect(r.said).toMatch(/DATABASE_URL\b[\s\S]*set SUKAAN_DB to postgres/);
  });

  it("a database that cannot be opened is explained by its code, without the host, user or database Prisma names", async () => {
    const { databaseStartFailure } = await import("./connect-database");
    const error = (code: string) => Object.assign(new Error(`Authentication failed for ${SECRET}`), { errorCode: code });
    expect(databaseStartFailure(error("P1000"))).toMatch(/user name or the password.*P1000/);
    expect(databaseStartFailure(Object.assign(new Error("x"), { code: "P2010", meta: { code: "42P01" } }))).toMatch(/no tables yet/);
    expect(databaseStartFailure(error("P9999"))).toBe("the database could not be opened (P9999)");
    expect(databaseStartFailure(undefined)).not.toContain(SECRET);
  });
});
