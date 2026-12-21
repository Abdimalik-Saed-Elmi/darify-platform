import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";

/**
 * The lock after wrong passwords on a real mongod (src/lib/sign-in-lock.ts): the count in the login's own document, a
 * try spent in one statement with the lock check, so tries that arrive together cannot pass the count; and the sign-in
 * route itself, which answers an unknown address, a wrong password and a locked login in the same words. A login stored
 * without the two fields (every login made before they existed) starts at no try spent.
 *
 * Runs against a REAL local mongod (synthetic data only), only when TIER2_INDEX_TEST_URL is set and names 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27185/?replicaSet=rs0&directConnection=true npx vitest run src/lib/sign-in-lock.mongo.test.ts
 * It uses its own database (p3_sign_in_lock_test), dropped before each case and at the end.
 */
vi.hoisted(() => {
  process.env.JWT_SECRET_KEY = "sign-in-lock-synthetic-key-0123456789abc";
});
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "p3_sign_in_lock_test";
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
const MINUTE = 60_000;
const PASSWORD = "Seeded-pass-1!";

describe.skipIf(!local)("the lock after wrong passwords on a real mongod", () => {
  let db: PrismaClient;
  let lock: typeof import("./sign-in-lock");
  let login: (req: unknown, res: unknown) => Promise<unknown>;

  beforeAll(async () => {
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
    shared.db = db as unknown as Record<string | symbol, unknown>;
    await db.$connect();
    lock = await import("./sign-in-lock");
    ({ login } = (await import("@/controller/auth/AuthController")) as unknown as { login: typeof login });
  });
  afterAll(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 }).catch(() => undefined);
    await db.$disconnect();
  });
  beforeEach(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  /** A platform login stored WITHOUT the two fields, as every login made before they existed. */
  const makeLogin = async (email: string) => {
    const u = await db.user.create({ data: { email, password: await bcrypt.hash(PASSWORD, 4), name: "Nasra", role: "GLOBAL_ADMIN", isActive: true } });
    await db.$runCommandRaw({ update: "User", updates: [{ q: { email }, u: { $unset: { failedSignIns: "", signInLockedUntil: "" } } }] });
    return u;
  };
  const lockOf = async (id: string) => {
    const u = await db.user.findUnique({ where: { id }, select: { failedSignIns: true, signInLockedUntil: true } });
    return { n: u?.failedSignIns ?? null, until: u?.signInLockedUntil ?? null };
  };
  const signIn = async (email: string, password: string) => {
    const out = { status: 200, body: undefined as unknown };
    const res = {
      status(code: number) { out.status = code; return res; },
      json(body: unknown) { out.body = body; return res; },
      cookie() { return res; },
    };
    const req = { body: { email, password }, headers: {}, cookies: {}, ip: "127.0.0.1", protocol: "http", get: () => undefined, header: () => undefined };
    await login(req, res);
    return out;
  };

  it("five tries lock for 15 minutes; a locked login spends none; the lock runs out and the count starts again; a try given back", async () => {
    const u = await makeLogin("nasra@example.test");
    for (let i = 1; i <= 4; i++) {
      expect(await lock.spendTry(db, u.id)).toEqual({ lockedUntil: null });
      expect(await lockOf(u.id)).toEqual({ n: i, until: null });
    }
    const until = new Date(NOW.getTime() + 15 * MINUTE);
    // The fifth sets the lock, and says so.
    expect(await lock.spendTry(db, u.id)).toEqual({ lockedUntil: until });
    expect(await lockOf(u.id)).toEqual({ n: 5, until });

    vi.setSystemTime(new Date(NOW.getTime() + 14 * MINUTE));
    expect(await lock.spendTry(db, u.id)).toBe(false);
    expect(await lockOf(u.id)).toEqual({ n: 5, until });

    vi.setSystemTime(new Date(until.getTime() + 1_000));
    const spent = await lock.spendTry(db, u.id);
    expect(spent).toEqual({ lockedUntil: null });
    expect(await lockOf(u.id)).toEqual({ n: 1, until: null });
    await lock.giveBack(db, u.id, spent as lock.SpentTry);
    expect(await lockOf(u.id)).toEqual({ n: 0, until: null });
    await lock.giveBack(db, u.id, spent as lock.SpentTry);
    expect(await lockOf(u.id)).toEqual({ n: 0, until: null });
  });

  it("a try given back lifts only its own lock: a wrong try that locked the login meanwhile keeps it locked", async () => {
    const u = await makeLogin("nasra@example.test");
    for (let i = 1; i <= 3; i++) await lock.spendTry(db, u.id);
    const right = (await lock.spendTry(db, u.id)) as lock.SpentTry;
    const until = new Date(NOW.getTime() + 15 * MINUTE);
    expect(await lock.spendTry(db, u.id)).toEqual({ lockedUntil: until });
    await lock.giveBack(db, u.id, right);
    expect(await lockOf(u.id)).toEqual({ n: 4, until });
    // The try that set the lock itself, given back, lifts it.
    const other = await makeLogin("bashir@example.test");
    for (let i = 1; i <= 4; i++) await lock.spendTry(db, other.id);
    const own = (await lock.spendTry(db, other.id)) as lock.SpentTry;
    expect(own).toEqual({ lockedUntil: until });
    await lock.giveBack(db, other.id, own);
    expect(await lockOf(other.id)).toEqual({ n: 4, until: null });
  });

  it("an id no login has spends nothing and is refused", async () => {
    expect(await lock.spendTry(db, lock.NOBODY)).toBe(false);
    expect(await db.user.count()).toBe(0);
  });

  it("twenty tries at once: exactly five pass, and the login is locked", async () => {
    const u = await makeLogin("nasra@example.test");
    const passed = await Promise.all(Array.from({ length: 20 }, () => lock.spendTry(db, u.id)));
    expect(passed.filter(Boolean)).toHaveLength(5);
    expect(await lockOf(u.id)).toEqual({ n: 5, until: new Date(NOW.getTime() + 15 * MINUTE) });
  });

  it("the sign-in route: five wrong passwords lock; then the right one, a wrong one and an unknown address are answered alike; a right one clears the count", async () => {
    // A platform administrator with no app: the right password is answered with the token that sets one up (200).
    vi.stubEnv("SMS_CREDENTIALS_KEY", "invented-key-for-this-test-only");
    const u = await makeLogin("nasra@example.test");
    expect((await signIn(u.email, PASSWORD)).status).toBe(200);
    for (let i = 1; i <= 5; i++) expect((await signIn(u.email, `wrong-password-${i}`)).status).toBe(401);
    expect((await lockOf(u.id)).n).toBe(5);
    const answers = [await signIn(u.email, PASSWORD), await signIn(u.email, "wrong-password-6"), await signIn("nobody@example.test", PASSWORD)];
    for (const a of answers) expect(a).toEqual({ status: 401, body: { success: false, error: lock.SIGN_IN_REFUSED, code: "INVALID_CREDENTIALS" } });
    vi.setSystemTime(new Date(NOW.getTime() + 16 * MINUTE));
    expect((await signIn(u.email, PASSWORD)).status).toBe(200);
    expect(await lockOf(u.id)).toEqual({ n: 0, until: null });
  });
});
