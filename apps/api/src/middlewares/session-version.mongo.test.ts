import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";

/**
 * A login's sessions end on a real mongod: setting its password, or switching it off, refuses every token signed before,
 * through the sign-in check itself. On MongoDB `sessionVersion` is optional, and a login stored without it is at 0.
 *
 * Runs against a REAL local mongod (synthetic data only), only when TIER2_INDEX_TEST_URL is set and names 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27185/?replicaSet=rs0&directConnection=true npx vitest run src/middlewares/session-version.mongo.test.ts
 * It uses its own database (p3_session_version_test), dropped before each case and at the end.
 */
// src/lib/config.ts exits without a signing key, so a synthetic one is set here, before any import reads it.
const SECRET = vi.hoisted(() => (process.env.JWT_SECRET_KEY = "session-version-synthetic-key-0123456789"));
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "p3_session_version_test";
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

type Res = { status: number; body: any; next: boolean };
const reply = () => {
  const out: Res = { status: 200, body: undefined, next: false };
  const res = {
    status(code: number) { out.status = code; return res; },
    json(body: unknown) { out.body = body; return res; },
    cookie() { return res; },
  };
  return { out, res };
};
const SIGNED_IN = "000000000000000000000a01";

describe.skipIf(!local)("a login's sessions on a real mongod", () => {
  let db: PrismaClient;
  let authenticate: (req: any, res: any, next: () => void) => Promise<unknown>;
  let updateUser: (req: any, res: any) => Promise<unknown>;

  beforeAll(async () => {
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
    shared.db = db as unknown as Record<string | symbol, unknown>;
    await db.$connect();
    ({ authenticate } = await import("./auth"));
    ({ updateUser } = await import("@/controller/global/user/UserController"));
  });
  afterAll(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 }).catch(() => undefined);
    await db.$disconnect();
  });
  beforeEach(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 });
  });

  /** A platform login stored WITHOUT the field, as every login made before it existed. */
  const makeLogin = async (email: string) => {
    const u = await db.user.create({ data: { email, password: "x".repeat(60), name: "Nasra", role: "GLOBAL_ADMIN" } });
    await db.$runCommandRaw({ update: "User", updates: [{ q: { email }, u: { $unset: { sessionVersion: "" } } }] });
    return u;
  };
  const tokenOf = (u: { id: string; email: string }, sv?: number) =>
    jwt.sign({ id: u.id, email: u.email, role: "GLOBAL_ADMIN", ...(sv !== undefined && { sv }) }, SECRET, { expiresIn: "1h" });
  const signIn = async (token: string) => {
    const { out, res } = reply();
    const req = { cookies: {}, header: (name: string) => (name === "Authorization" ? `Bearer ${token}` : undefined), ip: "127.0.0.1" };
    await authenticate(req, res, () => { out.next = true; });
    return out;
  };
  const update = async (id: string, body: Record<string, unknown>, by = SIGNED_IN) => {
    const { out, res } = reply();
    const req = { params: { id }, body, query: {}, ip: "127.0.0.1", get: () => "vitest", user: { id: by, email: "a@example.test", role: "GLOBAL_ADMIN", name: "A" } };
    await updateUser(req, res);
    return out;
  };
  const versionOf = async (id: string) => (await db.user.findUnique({ where: { id }, select: { sessionVersion: true } }))?.sessionVersion;
  const REVOKED = { success: false, error: "Token has been revoked. Please login again.", code: "TOKEN_REVOKED" };

  it("a password set ends every session, each time: the old token is refused and the new number is let in", async () => {
    const login = await makeLogin("bashir@example.test");
    await makeLogin("other@example.test");
    const before = tokenOf(login); // a token signed before versions existed carries none: 0
    expect((await signIn(before)).next).toBe(true);

    expect((await update(login.id, { password: "a-long-password-1" })).status).toBe(200);
    expect(await versionOf(login.id)).toBe(1);
    expect(await signIn(before)).toMatchObject({ status: 401, body: REVOKED, next: false });
    const second = tokenOf(login, 1);
    expect((await signIn(second)).next).toBe(true);

    expect((await update(login.id, { password: "a-long-password-2" })).status).toBe(200);
    expect(await versionOf(login.id)).toBe(2);
    expect(await signIn(second)).toMatchObject({ status: 401, body: REVOKED });
    expect((await signIn(tokenOf(login, 2))).next).toBe(true);
  });

  it("a login switched off and on again: its old tokens stay refused", async () => {
    const login = await makeLogin("bashir@example.test");
    await makeLogin("other@example.test");
    const before = tokenOf(login);
    expect((await update(login.id, { isActive: false })).status).toBe(200);
    expect((await update(login.id, { isActive: true })).status).toBe(200);
    expect(await versionOf(login.id)).toBe(1);
    expect(await signIn(before)).toMatchObject({ status: 401, body: REVOKED });
    expect((await signIn(tokenOf(login, 1))).next).toBe(true);
  });

  it("refuses switching off oneself (400) and the last live platform administrator (409); nothing changes", async () => {
    const one = await makeLogin("one@example.test");
    const two = await makeLogin("two@example.test");
    expect(await update(one.id, { isActive: false }, one.id)).toMatchObject({ status: 400, body: { error: "You cannot deactivate your own account" } });
    expect((await update(two.id, { isActive: false })).status).toBe(200);
    expect(await update(one.id, { isActive: false })).toMatchObject({ status: 409, body: { code: "LAST_PLATFORM_ADMIN" } });
    expect(await db.user.findUnique({ where: { id: one.id }, select: { isActive: true, sessionVersion: true } })).toEqual({ isActive: true, sessionVersion: null });
  });
});
