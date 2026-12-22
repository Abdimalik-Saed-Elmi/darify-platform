import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { base32Decode, codeAt, stepAt } from "./app-code";

/**
 * The authenticator app on a real mongod: the statements that use a code once (the step written only where the stored
 * one is older), take a recovery code out once ($pull, only where it is still in) and confirm an app once (only where
 * it is still the one pending), each raced; and the sign-in and set-up routes themselves on MongoDB. A login stored
 * without any app field (every login made before they existed) has no app.
 *
 * Runs against a REAL local mongod (synthetic data only), only when TIER2_INDEX_TEST_URL is set and names 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27185/?replicaSet=rs0&directConnection=true npx vitest run src/areas/platform/authenticator-app/app-store.mongo.test.ts
 * It uses its own database (p3_authenticator_app_test), dropped before each case and at the end.
 */
vi.hoisted(() => {
  process.env.JWT_SECRET_KEY = "authenticator-app-synthetic-key-0123456789";
});
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "p3_authenticator_app_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const shared = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, {
    get: (_t, prop) => {
      const v = shared.db[prop];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(shared.db) : v;
    },
  }),
}));

const NOW = new Date("2026-12-10T09:00:00.000Z");
const PASSWORD = "Seeded-pass-1!";
const KEY = Buffer.from("invented-app-key-mdb", "ascii");
const RUNS = 10;

type Answer = { status: number; body: any };
type Handler = (req: unknown, res: unknown) => Promise<unknown>;

describe.skipIf(!local)("the authenticator app on a real mongod", () => {
  let db: PrismaClient;
  let store: typeof import("./app-store");
  let crypto: typeof import("./app-secret-crypto");
  let login: Handler;
  let app: { startApp: Handler; confirmAppSetup: Handler; switchAppOff: Handler };

  beforeAll(async () => {
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
    shared.db = db as unknown as Record<string | symbol, unknown>;
    await db.$connect();
    store = await import("./app-store");
    crypto = await import("./app-secret-crypto");
    ({ login } = (await import("@/controller/auth/AuthController")) as unknown as { login: Handler });
    app = (await import("@/controller/auth/AppController")) as unknown as typeof app;
  });
  afterAll(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 }).catch(() => undefined);
    await db.$disconnect();
  });
  beforeEach(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubEnv("SMS_CREDENTIALS_KEY", "invented-key-for-this-test-only");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  /** A platform login stored WITHOUT any app field, as every login made before they existed; `withApp` gives it one. */
  const makeLogin = async (email: string, withApp = false) => {
    const u = await db.user.create({ data: { email, password: await bcrypt.hash(PASSWORD, 4), name: "Nasra", role: "GLOBAL_ADMIN", isActive: true } });
    await db.$runCommandRaw({
      update: "User",
      updates: [{ q: { email }, u: { $unset: { appSecret: "", appPendingSecret: "", appEnabledAt: "", appLastStep: "", appRecoveryCodes: "", failedSignIns: "", signInLockedUntil: "" } } }],
    });
    if (withApp) {
      await db.user.update({
        where: { id: u.id },
        data: { appSecret: crypto.sealAppSecret(u.id, KEY), appEnabledAt: NOW, appLastStep: stepAt(NOW.getTime()) - 10, appRecoveryCodes: ["AAAA-AAAA-AAAA", "BBBB-BBBB-BBBB"].map(crypto.recoveryCodeHash) },
      });
    }
    return db.user.findUniqueOrThrow({ where: { id: u.id }, select: { id: true, email: true, role: true, appSecret: true, appEnabledAt: true, appPendingSecret: true } });
  };
  const appOf = (id: string) =>
    db.user.findUniqueOrThrow({ where: { id }, select: { appSecret: true, appPendingSecret: true, appEnabledAt: true, appLastStep: true, appRecoveryCodes: true, failedSignIns: true, sessionVersion: true } });
  const call = async (handler: Handler, body: unknown, user?: { id: string; email: string; role: string }, appEnrolment = false): Promise<Answer> => {
    const out: Answer = { status: 200, body: undefined };
    const res = {
      status(code: number) { out.status = code; return res; },
      json(body: unknown) { out.body = body; return res; },
      cookie() { return res; },
    };
    const req = { body, headers: {}, cookies: {}, ip: "127.0.0.1", protocol: "http", get: () => undefined, header: () => undefined, user: user && { ...user, name: "Nasra" }, appEnrolment };
    await handler(req, res);
    return out;
  };

  it("a login stored without the fields has no app, and no code of it is accepted", async () => {
    const u = await makeLogin("nasra@example.test");
    expect(store.appIsOn(u)).toBe(false);
    expect(await store.useAppCode(db, u, codeAt(KEY, NOW.getTime()))).toBe(false);
    expect(await store.useRecoveryCode(db, u.id, "AAAA-AAAA-AAAA")).toBeNull();
  });

  it(`a code is used once: the same code twice at once, ${RUNS} runs, is accepted once; an older one after it never`, async () => {
    for (let run = 0; run < RUNS; run++) {
      await db.$runCommandRaw({ dropDatabase: 1 });
      const u = await makeLogin("nasra@example.test", true);
      const at = NOW.getTime() + run * 30_000;
      const both = await Promise.all([0, 1].map(() => store.useAppCode(db, u, codeAt(KEY, at), at)));
      expect(both.filter(Boolean)).toHaveLength(1);
      expect((await appOf(u.id)).appLastStep).toBe(stepAt(at));
      expect(await store.useAppCode(db, u, codeAt(KEY, at - 30_000), at)).toBe(false);
      expect(await store.useAppCode(db, u, codeAt(KEY, at + 30_000), at)).toBe(true);
    }
  });

  it(`a recovery code is used once: the same code twice at once, ${RUNS} runs, is taken out once and says one is left`, async () => {
    for (let run = 0; run < RUNS; run++) {
      await db.$runCommandRaw({ dropDatabase: 1 });
      const u = await makeLogin("nasra@example.test", true);
      const both = await Promise.all([0, 1].map(() => store.useRecoveryCode(db, u.id, "aaaa aaaa aaaa")));
      expect(both.sort()).toEqual([1, null]);
      expect((await appOf(u.id)).appRecoveryCodes).toEqual([crypto.recoveryCodeHash("BBBB-BBBB-BBBB")]);
    }
  });

  it(`an app confirmed twice at once, ${RUNS} runs: on once, with the step of the code that confirmed it`, async () => {
    for (let run = 0; run < RUNS; run++) {
      await db.$runCommandRaw({ dropDatabase: 1 });
      const u = await makeLogin("nasra@example.test");
      const pending = crypto.sealAppSecret(u.id, KEY);
      await db.user.update({ where: { id: u.id }, data: { appPendingSecret: pending } });
      const both = await Promise.all([["H1"], ["H2"]].map((codes) => store.confirmApp(db, u.id, pending, stepAt(NOW.getTime()), codes)));
      expect(both.filter(Boolean)).toHaveLength(1);
      const stored = await appOf(u.id);
      expect(stored).toMatchObject({ appSecret: pending, appPendingSecret: null, appEnabledAt: NOW, appLastStep: stepAt(NOW.getTime()) });
      expect([["H1"], ["H2"]]).toContainEqual(stored.appRecoveryCodes);
    }
  });

  it("the routes: an administrator with no app sets one up and is signed in; then the code, once; wrong codes count toward the lock; it cannot be switched off", async () => {
    const u = await makeLogin("nasra@example.test");
    const first = await call(login, { email: u.email, password: PASSWORD });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ appEnrolmentRequired: true, enrolmentToken: expect.any(String) });
    expect(first.body.data).not.toHaveProperty("token");
    const started = await call(app.startApp, {}, u, true);
    const secret = base32Decode(started.body.data.secret)!;
    expect((await appOf(u.id)).appPendingSecret).toMatch(/^v1:/);
    const done = await call(app.confirmAppSetup, { code: codeAt(secret, NOW.getTime()) }, u, true);
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({ token: expect.any(String), recoveryCodes: expect.any(Array) });
    expect(await appOf(u.id)).toMatchObject({ appPendingSecret: null, appEnabledAt: NOW, appLastStep: stepAt(NOW.getTime()), failedSignIns: 0 });

    expect((await call(login, { email: u.email, password: PASSWORD })).body.data).toEqual({ appCodeRequired: true, email: u.email });
    expect((await call(login, { email: u.email, password: PASSWORD, appCode: codeAt(secret, NOW.getTime()) })).status).toBe(401);
    expect((await appOf(u.id)).failedSignIns).toBe(1);
    const byRecovery = await call(login, { email: u.email, password: PASSWORD, recoveryCode: done.body.data.recoveryCodes[4] });
    expect(byRecovery.body.data).toMatchObject({ token: expect.any(String), recoveryCodesLeft: 9 });
    expect((await appOf(u.id)).failedSignIns).toBe(0);
    for (let i = 1; i <= 5; i++) expect((await call(login, { email: u.email, password: PASSWORD, appCode: "000000" === codeAt(secret, NOW.getTime()) ? "111111" : "000000" })).status).toBe(401);
    expect((await appOf(u.id)).failedSignIns).toBe(5);
    vi.setSystemTime(new Date(NOW.getTime() + 30_000));
    expect((await call(login, { email: u.email, password: PASSWORD, appCode: codeAt(secret, NOW.getTime() + 30_000) })).status).toBe(401);
    const kept = await call(app.switchAppOff, { recoveryCode: done.body.data.recoveryCodes[0] }, u);
    expect(kept.status).toBe(403);
  });

  it("the reset of a lost phone: every app field empty, the sessions ended, an audit row", async () => {
    const u = await makeLogin("nasra@example.test", true);
    const { resetApp } = await import("./app-reset");
    const done = await resetApp({ ip: "127.0.0.1", get: () => undefined, user: { id: "665f0000000000000000a0f2", name: "Bashir", role: "GLOBAL_ADMIN" } } as never, { ...u, companyId: null });
    expect(done).toEqual({ id: u.id, hadApp: true });
    expect(await appOf(u.id)).toMatchObject({ appSecret: null, appPendingSecret: null, appEnabledAt: null, appLastStep: null, appRecoveryCodes: [], sessionVersion: 1 });
    expect(await db.auditLog.findMany({ where: { entityId: u.id }, select: { description: true, newData: true } })).toEqual([
      { description: "Reset the authenticator app of nasra@example.test", newData: { appOn: false, appSettingUp: false, sessionsEnded: true } },
    ]);
  });
});
