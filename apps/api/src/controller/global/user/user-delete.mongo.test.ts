import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";

/**
 * Brief 11 S5, ARCH-REVIEW-S5 D1: deleting a login that uploaded Documents.
 *
 * Kernel split K-S2 dropped `Document.uploadedBy -> User`. On MongoDB Prisma emulates referential
 * actions, and that required relation's default Restrict is what refused `prisma.user.delete` for an
 * uploader (P2014 -> the handler's catch -> 500 "Failed to delete user"). With the relation gone the
 * delete went through, left `Document.uploadedById` dangling, and answered 200: a frozen-response
 * change (ADR-018). The handler now refuses explicitly with the same response. This test fails at
 * 244dd72 (200, user gone) and passes after.
 *
 * Runs against a REAL local mongod (synthetic data only), only when TIER2_INDEX_TEST_URL is set and
 * names 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27185/?replicaSet=rs0&directConnection=true npx vitest run src/controller/global/user/user-delete.mongo.test.ts
 * It uses its own database (b11s5_user_delete_test), dropped before each case. The handler's Prisma
 * client (`@/lib/prisma`) is this file's client, as the other *.mongo.test.ts files do it.
 */
// Phase 4 (the owner, 15 November 2026): the refusal above answered 500 because the Prisma error it
// replaced did (ADR-018). "A refusal is an answer, not a crash" - it is now 409 with a readable
// sentence and a code, and this file moved with it.
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b11s5_user_delete_test";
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
// Not on the delete path; keeps the test's import graph off Redis.
vi.mock("@/lib/token-blacklist", () => ({ blacklistAllUserTokens: async () => undefined }));

type Res = { status: number; body: unknown };
const call = async (handler: (req: any, res: any) => Promise<unknown>, params: Record<string, string>): Promise<Res> => {
  const out: Res = { status: 200, body: undefined };
  const res = {
    status(code: number) { out.status = code; return res; },
    json(body: unknown) { out.body = body; return res; },
  };
  const req = { params, body: {}, query: {}, ip: "127.0.0.1", get: () => "vitest", user: { id: "000000000000000000000a01", email: "admin@example.test", role: "GLOBAL_ADMIN", name: "Admin" } };
  await handler(req, res);
  return out;
};

describe.skipIf(!local)("DELETE /global/user/delete/:id on a real mongod (K-S2, ARCH-REVIEW-S5 D1)", () => {
  let db: PrismaClient;
  let deleteUser: (req: any, res: any) => Promise<unknown>;

  beforeAll(async () => {
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
    shared.db = db as unknown as Record<string | symbol, unknown>;
    await db.$connect();
    ({ deleteUser } = await import("./UserController"));
  });
  afterAll(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 }).catch(() => undefined);
    await db.$disconnect();
  });
  beforeEach(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 });
  });

  const makeUser = (email: string) => db.user.create({ data: { email, password: "x".repeat(60), name: "Uploader", role: "ADMIN" } });

  it("refuses to delete a login that uploaded a Document, as a refusal and not a crash (409, naming the count; phase 4); nothing is deleted", async () => {
    const uploader = await makeUser("uploader@example.test");
    const doc = await db.document.create({
      data: { name: "Licence", fileName: "licence.pdf", type: "LICENCE", url: "s3://test/licence.pdf", fileSize: 10, fileType: "application/pdf", uploadedById: uploader.id, companyId: "000000000000000000000c01", isDeleted: true },
    });

    const out = await call(deleteUser, { id: uploader.id });

    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "USER_HAS_UPLOADED_DOCUMENTS", details: { uploadedDocuments: 1 } });
    expect(String((out.body as { error: string }).error)).toContain("1 document(s)");
    expect(await db.user.findUnique({ where: { id: uploader.id } })).not.toBeNull();
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).uploadedById).toBe(uploader.id);
    expect(await db.auditLog.count({ where: { entityType: "USER", action: "DELETE" } })).toBe(0);
  });

  it("still deletes a login with no uploaded Documents (200, audit row written), and answers 404 for an unknown id", async () => {
    const plain = await makeUser("plain@example.test");
    const other = await makeUser("other@example.test");
    await db.document.create({
      data: { name: "Other", fileName: "o.pdf", type: "OTHER", url: "s3://test/o.pdf", fileSize: 1, fileType: "application/pdf", uploadedById: other.id, companyId: "000000000000000000000c01" },
    });

    const ok = await call(deleteUser, { id: plain.id });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ success: true, message: "User deleted successfully" });
    expect(await db.user.findUnique({ where: { id: plain.id } })).toBeNull();
    expect(await db.auditLog.count({ where: { entityType: "USER", action: "DELETE", entityId: plain.id } })).toBe(1);

    const missing = await call(deleteUser, { id: "000000000000000000000fff" });
    expect(missing.status).toBe(404);
  });
});
