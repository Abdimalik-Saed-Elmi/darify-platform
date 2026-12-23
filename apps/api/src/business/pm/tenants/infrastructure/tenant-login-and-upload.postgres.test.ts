/**
 * #203 (P2-16), FABLE'S REVIEW OF #206: A TENANT'S PORTAL LOGIN AND A TENANT DOCUMENT, WRITTEN ON A REAL POSTGRESQL.
 *
 * Neither 2xx reaches the write comparator (a login's password is a bcrypt hash with a random salt; an upload's url is
 * the store's), and the handover test (src/gateway/tenants-handover.test.ts) runs on the in-memory fake client, which
 * returns WHOLE rows for a `select` - so a `password` key in a recorded body there is the fake's, not the app's. This
 * file is where the real omission is proven: createTenantUser and uploadTenantDocument (the handlers the NestJS
 * TenantsController is given, moved unchanged from TenantController.ts / TenantDocumentController.ts) run through the
 * process's REAL client (src/lib/prisma.ts with SUKAAN_DB=postgres: the translation shim and the ADR-018 omit
 * included), against real tables, and the test asserts
 *   - the login's 201 names exactly the selected user fields - on `data.user` and on `data.tenant.user` - and its
 *     serialised body carries neither `password` nor a bcrypt prefix `$2`;
 *   - the stored User.password is the bcrypt hash (10 rounds) of the password the request sent, the role TENANT and
 *     the email lower-cased; the Tenant and its Person carry the login; neither audit row carries a hash;
 *   - an upload answers 200 with a PENDING Document of the Tenant, by its uploader, and a PASSPORT_PHOTO becomes the
 *     Tenant's photoUrl and its Person's.
 * Planted: with the `select` of createTenantUser's user.create removed, the first `it` goes red
 * (docs/docs/findings/P2-16-tenants/plants/).
 *
 * The object store is faked as in the handover test: uploadFile answers a url derived from the bytes.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a schema into (CI's gate job sets
 * it; scripts/suite-shards.js registers this file in POSTGRES_SUITES, so a skip fails the gate unless the run declares
 * --no-postgres with the URL unset). It makes and drops its OWN schema (`p216_tenants_<pid>`), with every table of
 * migrations-postgres and no foreign keys (src/test-support/pg-race.ts).
 */
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

vi.mock("@/lib/digitalocean-spaces", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/digitalocean-spaces")>();
  return {
    ...actual,
    uploadFile: async (file: { buffer: Buffer; originalname: string }) => {
      const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
      return { success: true, document: { fileUrl: `https://storage.example.invalid/tenant/${sha256.slice(0, 16)}-${file.originalname}` } };
    },
  };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";

const SCHEMA = `p216_tenants_${process.pid}`;
const NOW = new Date("2026-12-17T09:00:00.000Z");
const C = hexId(0xc001);
const ADMIN = { id: hexId(0xa001), email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C };
const T_LOGIN = hexId(0x7001);
const T_DOCS = hexId(0x7002);
const PASSWORD = "p2-16-portal-password";

let raw: Raw;
let handlers: typeof import("./tenant-handlers");
let documents: typeof import("./tenant-document-handlers");

type Answer = { status: number; body: Record<string, unknown>; text: string };
async function call(handler: (req: never, res: never) => Promise<unknown>, req: Record<string, unknown>): Promise<Answer> {
  let status = 200;
  let body: Record<string, unknown> = {};
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Record<string, unknown>) {
      body = b;
      return res;
    },
  };
  await handler({ query: {}, body: {}, ip: "127.0.0.1", get: () => "vitest", user: ADMIN, ...req } as never, res as never);
  return { status, body, text: JSON.stringify(body) };
}
const file = (originalname: string, bytes: string) => {
  const buffer = Buffer.from(bytes);
  return { fieldname: "file", originalname, mimetype: "image/png", size: buffer.length, buffer };
};
const one = async <T>(sql: string, ...v: unknown[]) => (await raw.$queryRawUnsafe<T[]>(sql, ...v))[0];

describe.skipIf(!PG_URL)("#203: a tenant's portal login and a tenant document, on a real PostgreSQL", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    await insertRow(raw, SCHEMA, "company", { id: C, name: "Hamar Homes", updated_at: NOW });
    await insertRow(raw, SCHEMA, "user", { id: ADMIN.id, email: ADMIN.email, name: ADMIN.name, role: "ADMIN", password: "x", company_id: C, updated_at: NOW });
    for (const [id, displayName] of [[T_LOGIN, "Cali Portal"], [T_DOCS, "Amina Documents"]]) {
      await insertRow(raw, SCHEMA, "tenant", { id, company_id: C, display_name: displayName, contact_phone: "+252610000000", is_active: true, is_deleted: false, updated_at: NOW });
    }
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    handlers = await import("./tenant-handlers");
    documents = await import("./tenant-document-handlers");
  }, 180_000);

  afterAll(async () => {
    const prisma = (await import("@/lib/prisma")).default as unknown as { $disconnect: () => Promise<void> };
    await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  it("the portal login's 201 names only the selected user fields, never the hash; the stored hash is the password's", async () => {
    const out = await call(handlers.createTenantUser as never, {
      params: { tenantId: T_LOGIN },
      body: { name: "Cali Portal", email: "Cali.Portal@X.test", password: PASSWORD, phone: "+252610002222" },
    });
    expect(out.status, out.text).toBe(201);
    const data = out.body.data as { user: Record<string, unknown>; tenant: { user: Record<string, unknown> } };
    expect(Object.keys(data.user).sort()).toEqual(["email", "id", "isActive", "name", "phone", "role"]);
    expect(Object.keys(data.tenant.user).sort()).toEqual(["email", "id", "isActive", "name", "phone", "role"]);
    expect(out.text).not.toContain("password");
    expect(out.text).not.toContain("$2");

    const user = await one<{ id: string; password: string; role: string; email: string }>(`SELECT id, password, role::text AS role, email FROM "user" WHERE id = $1`, data.user.id);
    expect(bcrypt.compareSync(PASSWORD, user.password)).toBe(true);
    expect(bcrypt.getRounds(user.password)).toBe(10);
    expect(user.role).toBe("TENANT");
    expect(user.email).toBe("cali.portal@x.test");

    const tenant = await one<{ user_id: string | null; person_id: string | null }>(`SELECT user_id, person_id FROM tenant WHERE id = $1`, T_LOGIN);
    expect(tenant.user_id).toBe(user.id);
    expect(tenant.person_id).toBeTruthy();
    const person = await one<{ user_id: string | null }>(`SELECT user_id FROM core_persons WHERE id = $1`, tenant.person_id);
    expect(person.user_id).toBe(user.id);

    const audits = await raw.$queryRawUnsafe<Array<{ j: unknown }>>(`SELECT to_jsonb(a) AS j FROM audit_log a WHERE entity_id IN ($1, $2)`, user.id, T_LOGIN);
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits)).not.toContain("$2");
  });

  it("an upload answers 200 with a PENDING Document of the Tenant; a PASSPORT_PHOTO becomes the Tenant's and its Person's photo", async () => {
    const id = await call(documents.uploadTenantDocument as never, {
      params: { tenantId: T_DOCS },
      body: { documentType: "NATIONAL_ID", name: "ID card" },
      files: [file("id.png", "id card bytes")],
    });
    expect(id.status, id.text).toBe(200);
    const doc = await one<{ status: string; tenant_id: string; uploaded_by_id: string; company_id: string; type: string }>(
      `SELECT status, tenant_id, uploaded_by_id, company_id, type FROM document WHERE id = $1`,
      (id.body.data as { id: string }).id,
    );
    expect(doc).toEqual({ status: "PENDING", tenant_id: T_DOCS, uploaded_by_id: ADMIN.id, company_id: C, type: "NATIONAL_ID" });
    const before = await one<{ photo_url: string | null }>(`SELECT photo_url FROM tenant WHERE id = $1`, T_DOCS);
    expect(before.photo_url).toBeNull();

    const photo = await call(documents.uploadTenantDocument as never, {
      params: { tenantId: T_DOCS },
      body: { documentType: "PASSPORT_PHOTO" },
      files: [file("photo.png", "passport photo bytes")],
    });
    expect(photo.status, photo.text).toBe(200);
    const url = (photo.body.data as { url: string }).url;
    expect(url).toMatch(/^https:\/\/storage\.example\.invalid\/tenant\/[0-9a-f]{16}-photo\.png$/);
    const tenant = await one<{ photo_url: string | null; person_id: string | null }>(`SELECT photo_url, person_id FROM tenant WHERE id = $1`, T_DOCS);
    expect(tenant.photo_url).toBe(url);
    const person = await one<{ photo_url: string | null }>(`SELECT photo_url FROM core_persons WHERE id = $1`, tenant.person_id);
    expect(person.photo_url).toBe(url);
  });
});
