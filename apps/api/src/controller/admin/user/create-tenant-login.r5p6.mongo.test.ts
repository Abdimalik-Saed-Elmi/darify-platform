import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { MongoClient } from "mongodb";

/**
 * R5-P-6 (round 5, changed default; brief 8 section A), on a REAL local mongod, not FakePrisma.
 *
 * The characterisation test (user-identity-writers.characterisation.test.ts) observed on the fake that
 * the company screen answers 500 when it creates a TENANT login with a `tenantId`:
 * createCompanyUser runs validateUserForTenantProfile(user.id, …) inside its prisma.$transaction, and
 * that function reads through the GLOBAL client, which cannot see the transaction's uncommitted User.
 * This test asks whether real MongoDB does the same. Nothing is mocked except the logger (spied, to
 * read the error the handler swallows): the real Prisma client, the real transaction, the real audit
 * writer and bcrypt.
 *
 * Runs only when R5P6_MONGO_URL is set, and only against 127.0.0.1 (a replica set: transactions), e.g.
 *   R5P6_MONGO_URL="mongodb://127.0.0.1:27153/?replicaSet=rs0&directConnection=true" npx vitest run src/controller/admin/user/create-tenant-login.r5p6.mongo.test.ts
 * It uses its own database (r5p6_create_tenant_login), dropped before and after.
 */
const URL = process.env.R5P6_MONGO_URL;
const DB = "r5p6_create_tenant_login";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);

const errors = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/utils/logger", async (orig) => {
  const real = (await orig()) as { default: Record<string, unknown> };
  return {
    default: new Proxy(real.default, {
      get: (t, prop) =>
        prop === "error"
          ? (...args: unknown[]) => {
              errors.push(args);
            }
          : t[prop as never],
    }),
  };
});

type Handler = (req: Request, res: Response) => unknown;
async function call(handler: Handler, body: object, user: object): Promise<{ status: number; body: unknown }> {
  let status = 200;
  let out: unknown;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      out = b;
      return res;
    },
  };
  const req = { params: {}, query: {}, body, user, ip: "127.0.0.1", get: () => "vitest" };
  await handler(req as unknown as Request, res as unknown as Response);
  return { status, body: JSON.parse(JSON.stringify(out ?? null)) };
}

describe.skipIf(!local)("R5-P-6 on a real mongod: the company screen creates a TENANT login with a tenantId", () => {
  let raw: MongoClient;
  let prisma: typeof import("@/lib/prisma").default;
  let companyUsers: typeof import("./CompanyUsers.Controller");
  let companyId: string;
  let tenantId: string;
  let admin: object;

  beforeAll(async () => {
    raw = new MongoClient(URL!);
    await raw.connect();
    await raw.db(DB).dropDatabase();
    process.env.DATABASE_URL = dbUrl();
    prisma = (await import("@/lib/prisma")).default;
    companyUsers = await import("./CompanyUsers.Controller");

    const company = await prisma.company.create({
      data: {
        name: "R5-P-6 Co", businessType: "PROPERTY_MANAGEMENT", phone: "0610000000", email: "r5p6@x.test",
        country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu",
      },
    });
    companyId = company.id;
    const person = await prisma.person.create({ data: { companyId, origin: "BACKFILL_TENANT", name: "Asha Tenant", phone: "0611" } });
    const tenant = await prisma.tenant.create({ data: { companyId, displayName: "Asha Tenant", contactPhone: "0611", personId: person.id } });
    tenantId = tenant.id;
    const adminUser = await prisma.user.create({
      data: { name: "Admin", email: "admin@r5p6.test", password: "x", role: "ADMIN", companyId, isActive: true },
    });
    admin = { id: adminUser.id, email: adminUser.email, role: "ADMIN", companyId, name: "Admin" };
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await raw?.db(DB).dropDatabase();
    await raw?.close();
  });

  it("control: an owner login (no profile) is created, 201", async () => {
    const out = await call(companyUsers.createCompanyUser as Handler, {
      name: "Omar Owner", email: "omar@r5p6.test", password: "secret123", role: "PROPERTY_OWNER", phone: "0630",
    }, admin);
    expect(out.status).toBe(201);
  }, 60_000);

  it("a TENANT login with a tenantId: the observed answer on real MongoDB", async () => {
    errors.length = 0;
    const out = await call(companyUsers.createCompanyUser as Handler, {
      name: "Asha Login", email: "asha@r5p6.test", password: "secret123", role: "TENANT", tenantId,
    }, admin);
    const users = await raw.db(DB).collection("User").countDocuments({ email: "asha@r5p6.test" });
    const tenant = await raw.db(DB).collection("Tenant").findOne({});
    const swallowed = errors.map((e) => e.map((x) => (x instanceof Error ? x.message : String(x))).join(" | "));
    // Printed so the run log carries the evidence, whatever the outcome.
    console.log(JSON.stringify({ status: out.status, body: out.body, usersWithThatEmail: users, tenantUserId: tenant?.userId ?? null, swallowed }));
    expect({ status: out.status, users, tenantLinked: !!tenant?.userId }).toEqual({ status: 500, users: 0, tenantLinked: false });
    expect(swallowed.join("\n")).toMatch(/User not found/);
  }, 60_000);

  it("a TENANT login without a tenantId is refused, 400: so the company screen has no other way to create one", async () => {
    const out = await call(companyUsers.createCompanyUser as Handler, {
      name: "Bile Login", email: "bile@r5p6.test", password: "secret123", role: "TENANT",
    }, admin);
    expect(out.status).toBe(400);
  }, 60_000);
});
