import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";

/**
 * Phase 6 (the owner, 15 November 2026): the invitation, driven through its two PUBLIC routes on a
 * real mongod, because this is the one path in the system a stranger can reach with no login at all.
 *
 * What it proves, in the order the cases run: a good token tells you only which address it is for; a
 * bad, an expired and an already-used token are **the same sentence** to the stranger; a weak
 * password is refused by the five rules; the accept writes the password and can never be used twice;
 * and the password that was written is the one typed, which is what makes the login work afterwards.
 *
 * Runs only when TIER2_INDEX_TEST_URL is set and names 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27255/?replicaSet=rs0&directConnection=true npx vitest run src/controller/auth/invitation.mongo.test.ts
 * It uses its own database (b21_invitation_test), dropped before each case.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b21_invitation_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const shared = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, prop) => {
        const v = shared.db[prop];
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(shared.db) : v;
      },
    },
  ),
}));
// The accept blacklists the login's tokens; Redis is not part of what this file is proving.
vi.mock("@/lib/token-blacklist", () => ({ blacklistAllUserTokens: async () => undefined }));

type Res = { status: number; body: any };
const call = async (
  handler: (req: any, res: any) => Promise<unknown>,
  params: Record<string, string>,
  body: unknown = {},
): Promise<Res> => {
  const out: Res = { status: 200, body: undefined };
  const res = {
    headersSent: false,
    status(code: number) {
      out.status = code;
      return res;
    },
    json(payload: unknown) {
      out.body = payload;
      return res;
    },
  };
  await handler({ params, body, query: {}, ip: "127.0.0.1", get: () => "vitest" }, res);
  return out;
};

const GOOD = "Sukaan!2026pass";

describe.skipIf(!local)("the invitation routes on a real mongod (phase 6)", () => {
  let db: PrismaClient;
  let checkInvitation: (req: any, res: any) => Promise<unknown>;
  let acceptInvitationRequest: (req: any, res: any) => Promise<unknown>;
  let issueInvitation: typeof import("@/areas/platform/onboarding/user-invitation.service").issueInvitation;

  beforeAll(async () => {
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
    shared.db = db as unknown as Record<string | symbol, unknown>;
    await db.$connect();
    ({ checkInvitation, acceptInvitationRequest } = await import("./InvitationController"));
    ({ issueInvitation } = await import("@/areas/platform/onboarding/user-invitation.service"));
  });
  afterAll(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 }).catch(() => undefined);
    await db.$disconnect();
  });
  beforeEach(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 });
  });

  const aLogin = () =>
    db.user.create({ data: { email: "ahmed@dayaxholdings.test", password: "x".repeat(60), name: "Ahmed", role: "ADMIN" } });

  const invite = async () => {
    const user = await aLogin();
    const issued = await issueInvitation(db as never, { userId: user.id, email: user.email });
    return { user, issued };
  };

  it("a good token says which address it is for, and nothing else about the login", async () => {
    const { issued } = await invite();
    const out = await call(checkInvitation, { token: issued.token });
    expect(out.status).toBe(200);
    expect(out.body.data).toEqual({ email: "ahmed@dayaxholdings.test", expiresAt: issued.expiresAt.toISOString() });
    // No name, no role, no company, and above all no token.
    expect(JSON.stringify(out.body)).not.toContain(issued.token);
    expect(JSON.stringify(out.body)).not.toContain("ADMIN");
  });

  it("a token that was never issued, and one that is not even a token, get the same sentence", async () => {
    const neverIssued = await call(checkInvitation, { token: "a".repeat(64) });
    const notAToken = await call(checkInvitation, { token: "../../etc/passwd" });
    expect(neverIssued.body.error).toBe(notAToken.body.error);
    expect(neverIssued.body.code).toBe("INVITATION_NOT_VALID");
    expect(notAToken.status).toBe(404);
  });

  it("an expired token gets that same sentence, and sets no password", async () => {
    const { user, issued } = await invite();
    await db.userInvitation.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const checked = await call(checkInvitation, { token: issued.token });
    expect(checked.body.code).toBe("INVITATION_NOT_VALID");

    const accepted = await call(acceptInvitationRequest, { token: issued.token }, { newPassword: GOOD, confirmPassword: GOOD });
    expect(accepted.body.code).toBe("INVITATION_NOT_VALID");
    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.password).toBe("x".repeat(60));
  });

  it("refuses a weak password by the five rules, and the invitation stays usable", async () => {
    const { user, issued } = await invite();
    const weak = await call(acceptInvitationRequest, { token: issued.token }, { newPassword: "sukaan", confirmPassword: "sukaan" });
    expect(weak.status).toBe(400);
    expect(JSON.stringify(weak.body.errors)).toContain("8 characters");

    const mismatch = await call(acceptInvitationRequest, { token: issued.token }, { newPassword: GOOD, confirmPassword: `${GOOD}x` });
    expect(mismatch.status).toBe(400);

    const good = await call(acceptInvitationRequest, { token: issued.token }, { newPassword: GOOD, confirmPassword: GOOD });
    expect(good.status).toBe(200);
    expect(await bcrypt.compare(GOOD, (await db.user.findUniqueOrThrow({ where: { id: user.id } })).password)).toBe(true);
  });

  it("works exactly once: the second accept is refused and the first password stands", async () => {
    const { user, issued } = await invite();
    expect((await call(acceptInvitationRequest, { token: issued.token }, { newPassword: GOOD, confirmPassword: GOOD })).status).toBe(200);

    const again = await call(acceptInvitationRequest, { token: issued.token }, { newPassword: "Other!2026pass", confirmPassword: "Other!2026pass" });
    expect(again.status).toBe(410);
    expect(again.body.code).toBe("INVITATION_NOT_VALID");
    expect(await bcrypt.compare(GOOD, (await db.user.findUniqueOrThrow({ where: { id: user.id } })).password)).toBe(true);
  });

  it("a re-invitation kills the first link", async () => {
    const { user, issued } = await invite();
    const second = await issueInvitation(db as never, { userId: user.id, email: user.email });

    expect((await call(checkInvitation, { token: issued.token })).body.code).toBe("INVITATION_NOT_VALID");
    expect((await call(checkInvitation, { token: second.token })).status).toBe(200);
  });

  it("stores no token anywhere, only its hash", async () => {
    const { issued } = await invite();
    const rows = await db.userInvitation.findMany({});
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(issued.token);
    expect(rows[0]!.tokenHash).toHaveLength(64);
  });
});
