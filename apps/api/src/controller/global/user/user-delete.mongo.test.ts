import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";

/**
 * DELETE /global/user/delete/:id is a soft delete. The row stays, so whatever names it (the Documents it uploaded,
 * the audit trail) still resolves; it is marked deleted and switched off. Nobody deletes their own login here, and
 * the last live platform administrator is never deleted.
 *
 * Runs against a REAL local mongod (synthetic data only), only when TIER2_INDEX_TEST_URL is set and
 * names 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27185/?replicaSet=rs0&directConnection=true npx vitest run src/controller/global/user/user-delete.mongo.test.ts
 * It uses its own database (b11s5_user_delete_test), dropped before each case. The handler's Prisma
 * client (`@/lib/prisma`) is this file's client, as the other *.mongo.test.ts files do it.
 */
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

type Res = { status: number; body: unknown };
const SIGNED_IN = "000000000000000000000a01";
const call = async (handler: (req: any, res: any) => Promise<unknown>, params: Record<string, string>): Promise<Res> => {
  const out: Res = { status: 200, body: undefined };
  const res = {
    status(code: number) { out.status = code; return res; },
    json(body: unknown) { out.body = body; return res; },
  };
  const req = { params, body: {}, query: {}, ip: "127.0.0.1", get: () => "vitest", user: { id: SIGNED_IN, email: "admin@example.test", role: "GLOBAL_ADMIN", name: "Admin" } };
  await handler(req, res);
  return out;
};

describe.skipIf(!local)("DELETE /global/user/delete/:id on a real mongod: a soft delete", () => {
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

  const makeUser = (email: string, role: "ADMIN" | "GLOBAL_ADMIN" = "ADMIN", id?: string) =>
    db.user.create({ data: { ...(id && { id }), email, password: "x".repeat(60), name: "Uploader", role } });

  it("deletes a login that uploaded a Document softly: the row stays, marked deleted and switched off, and the Document still names it", async () => {
    const uploader = await makeUser("uploader@example.test");
    const doc = await db.document.create({
      data: { name: "Licence", fileName: "licence.pdf", type: "LICENCE", url: "s3://test/licence.pdf", fileSize: 10, fileType: "application/pdf", uploadedById: uploader.id, companyId: "000000000000000000000c01", isDeleted: true },
    });

    const out = await call(deleteUser, { id: uploader.id });

    expect(out.status).toBe(200);
    expect(out.body).toEqual({ success: true, message: "User deleted successfully" });
    expect(await db.user.findUnique({ where: { id: uploader.id } })).toMatchObject({ isDeleted: true, isActive: false });
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).uploadedById).toBe(uploader.id);
    expect(await db.auditLog.count({ where: { entityType: "USER", action: "DELETE", entityId: uploader.id } })).toBe(1);
  });

  it("answers 404 for an unknown id and for a login deleted already", async () => {
    const plain = await makeUser("plain@example.test");

    expect((await call(deleteUser, { id: plain.id })).status).toBe(200);

    expect((await call(deleteUser, { id: "000000000000000000000fff" })).status).toBe(404);
    expect((await call(deleteUser, { id: plain.id })).status).toBe(404);
  });

  it("refuses the signed-in login itself (400) and the last live platform administrator (409); nothing changes", async () => {
    const self = await call(deleteUser, { id: SIGNED_IN });
    expect(self).toEqual({ status: 400, body: { success: false, error: "You cannot delete your own account" } });

    const last = await makeUser("last@example.test", "GLOBAL_ADMIN");
    const refused = await call(deleteUser, { id: last.id });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ success: false, code: "LAST_PLATFORM_ADMIN" });
    expect(await db.user.findUnique({ where: { id: last.id } })).toMatchObject({ isDeleted: false, isActive: true });

    // With a second live platform administrator, the first may go.
    await makeUser("second@example.test", "GLOBAL_ADMIN");
    expect((await call(deleteUser, { id: last.id })).status).toBe(200);
    expect(await db.auditLog.count({ where: { entityType: "USER", action: "DELETE" } })).toBe(1);
  });
});
