/**
 * THE FIRST PLATFORM ADMINISTRATOR on a real PostgreSQL 16, through the real client. Its own schema in the database
 * LEDGER_TOTALS_PG_URL names (src/test-support/pg-race.ts).
 */
import { createRequire } from "node:module";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";

const SCHEMA = `install_admin_${process.pid}`;
const GOOD = { email: " First.Admin@Example.Test ", password: "A-typed-Pass-1" };

describe.skipIf(!PG_URL)("the first platform administrator", { timeout: 120_000 }, () => {
  let raw: Raw;
  let create: typeof import("./create-platform-admin").createPlatformAdmin;
  let prisma: typeof import("../lib/prisma").default;

  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.stubEnv("JWT_SECRET_KEY", "x".repeat(40));
    vi.resetModules();
    ({ createPlatformAdmin: create } = await import("./create-platform-admin"));
    prisma = (await import("../lib/prisma")).default;
  }, 120_000);
  afterAll(async () => {
    await prisma?.$disconnect();
    await raw?.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await raw?.$disconnect();
    vi.unstubAllEnvs();
  }, 60_000);

  it("refuses the passwords the app refuses, naming the rule and never the password", async () => {
    for (const password of ["Short-1", "Nine-ch1!", "no-capital-1", "NO-SMALL-1", "No-number-x", "NoSpecial123"]) {
      const e = await create({ ...GOOD, password }).catch((x: Error) => x);
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).message).toMatch(/^password: Password must/);
      expect((e as Error).message).not.toContain(password);
    }
    await expect(create({ ...GOOD, email: "not-an-address" })).rejects.toThrow(/^email: /);
    expect(await prisma.user.count()).toBe(0);
  });

  it("two at once make one; it is stored as sign-in looks it up, hashed, with one audit row; a second is refused", async () => {
    const both = await Promise.allSettled([create(GOOD), create({ ...GOOD, email: "other@example.test" })]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const users = await prisma.user.findMany({ omit: { password: false } });
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ role: "GLOBAL_ADMIN", isActive: true, isDeleted: false });
    expect(["first.admin@example.test", "other@example.test"]).toContain(users[0].email);
    expect(await bcrypt.compare(GOOD.password, users[0].password)).toBe(true);
    const audit = await prisma.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(GOOD.password);
    await expect(create({ ...GOOD, email: "third@example.test" })).rejects.toThrow(/already exists/);
    expect(await prisma.user.count()).toBe(1);
  });

  it("the way back in never closes the last one: another is made first, and of two closing each other one stays", async () => {
    const { wayBackIn } = createRequire(__filename)("../../scripts/install/way-back-in.js") as {
      wayBackIn: (db: Raw, option: string, email: string) => Promise<number>;
    };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const live = () => prisma.user.findMany({ where: { role: "GLOBAL_ADMIN", isDeleted: false, isActive: true }, select: { email: true } });
    const [{ email: old }] = await live();
    const written = await prisma.auditLog.count();
    await expect(wayBackIn(raw, "--close", old)).rejects.toThrow(/is the last platform administrator/);
    expect(await live()).toEqual([{ email: old }]);
    expect(await prisma.auditLog.count()).toBe(written);

    await create({ ...GOOD, email: "another@example.test" }, { another: true });
    expect(await wayBackIn(raw, "--close", old)).toBe(0);
    expect(await live()).toEqual([{ email: "another@example.test" }]);
    expect(await prisma.auditLog.count()).toBe(written + 2);

    for (let i = 0; i < 5; i += 1) {
      const two = [(await live())[0].email, `pair${i}@example.test`];
      await create({ ...GOOD, email: two[1] }, { another: true });
      const both = await Promise.allSettled(two.map((email) => wayBackIn(raw, "--close", email)));
      expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(await live()).toHaveLength(1);
    }
    log.mockRestore();
  });

  it("the way back in unlocks a login locked after wrong passwords, with its audit record; run again, it changes nothing", async () => {
    const { wayBackIn } = createRequire(__filename)("../../scripts/install/way-back-in.js") as {
      wayBackIn: (db: Raw, option: string, email: string) => Promise<number>;
    };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const [{ email, id }] = await prisma.user.findMany({ where: { role: "GLOBAL_ADMIN", isDeleted: false, isActive: true }, select: { email: true, id: true } });
    await raw.$executeRawUnsafe(`UPDATE "${SCHEMA}"."user" SET failed_sign_ins = 5, sign_in_locked_until = now() + interval '10 minutes' WHERE id = $1`, id);
    const written = await prisma.auditLog.count();
    expect(await wayBackIn(raw, "--unlock", email.toUpperCase())).toBe(0);
    expect(await prisma.user.findUnique({ where: { id }, select: { failedSignIns: true, signInLockedUntil: true } })).toEqual({ failedSignIns: 0, signInLockedUntil: null });
    const [audit] = await prisma.auditLog.findMany({ where: { entityId: id }, orderBy: { createdAt: "desc" }, take: 1 });
    expect(audit).toMatchObject({ description: `Unlocked sign-in for ${email}, from the server`, newData: { failedSignIns: 0, signInLockedUntil: null } });
    expect(await wayBackIn(raw, "--unlock", email)).toBe(0);
    expect(await prisma.auditLog.count()).toBe(written + 1);
    expect(log).toHaveBeenLastCalledWith(`${email} is not locked already.`);
    log.mockRestore();
  });

  it("the way back in resets the last platform administrator's app: no app, every session ended, its audit record; run again, it changes nothing", async () => {
    const { wayBackIn } = createRequire(__filename)("../../scripts/install/way-back-in.js") as {
      wayBackIn: (db: Raw, option: string, email: string) => Promise<number>;
    };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const [{ email, id }] = await prisma.user.findMany({ where: { role: "GLOBAL_ADMIN", isDeleted: false, isActive: true }, select: { email: true, id: true } });
    await raw.$executeRawUnsafe(
      `UPDATE "${SCHEMA}"."user" SET app_secret = 'v1:sealed-invented', app_enabled_at = now(), app_last_step = 59000000, app_recovery_codes = ARRAY['a1', 'b2'] WHERE id = $1`,
      id,
    );
    const app = () =>
      prisma.user.findUnique({ where: { id }, select: { appSecret: true, appPendingSecret: true, appEnabledAt: true, appLastStep: true, appRecoveryCodes: true, sessionVersion: true } });
    const before = (await app())!.sessionVersion;
    const written = await prisma.auditLog.count();
    expect(await wayBackIn(raw, "--reset-app", email.toUpperCase())).toBe(0);
    expect(await app()).toEqual({ appSecret: null, appPendingSecret: null, appEnabledAt: null, appLastStep: null, appRecoveryCodes: [], sessionVersion: before + 1 });
    const [audit] = await prisma.auditLog.findMany({ where: { entityId: id }, orderBy: { createdAt: "desc" }, take: 1 });
    expect(audit).toMatchObject({
      description: `Reset the authenticator app of ${email}, from the server`,
      userRole: "SERVER",
      oldData: { appOn: true, appSettingUp: false },
      newData: { appOn: false, appSettingUp: false, sessionsEnded: true },
    });
    expect(JSON.stringify(audit)).not.toContain("sealed-invented");
    expect(await wayBackIn(raw, "--reset-app", email)).toBe(0);
    expect(await prisma.auditLog.count()).toBe(written + 1);
    expect((await app())!.sessionVersion).toBe(before + 1);
    expect(log).toHaveBeenLastCalledWith(`${email} has no authenticator app already.`);
    log.mockRestore();
  });

  it("the starting data makes the plans and no login, and leaves them as they are the next time", async () => {
    const { createStartingData } = await import("./starting-data");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const users = await prisma.user.count();
    const plans = await createStartingData();
    await prisma.subscriptionPlan.update({ where: { id: plans.Starter }, data: { monthlyPrice: 1 } });
    const before = [await prisma.subscriptionPlan.findMany(), await prisma.subscriptionPlanVersion.count(), await prisma.subscriptionFeatureDefinition.findMany()];
    expect(await createStartingData()).toEqual(plans);
    expect([await prisma.subscriptionPlan.findMany(), await prisma.subscriptionPlanVersion.count(), await prisma.subscriptionFeatureDefinition.findMany()]).toEqual(before);
    expect(await prisma.user.count()).toBe(users);
    log.mockRestore();
  });
});
