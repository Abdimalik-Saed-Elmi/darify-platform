/**
 * #214 (P2-17): A STAFF MEMBER'S LOGIN, WRITTEN ON A REAL POSTGRESQL (the requirement #206's Fable review set for every
 * login a slice ports).
 *
 * A staff login's 2xx never reaches the write comparator (the User's password is a bcrypt hash with a random salt), and
 * the handover test (src/gateway/hr-people-handover.test.ts) runs on the in-memory fake client, which returns WHOLE rows
 * for a nested `select` - so a `password` inside a recorded staff member's `user` there is the fake's, not the app's.
 * This file is where the real omission is proven: the NestJS HrPeopleController's create and edit run on their real
 * ports (PrismaStaff, PrismaDesignations) through the process's REAL client (src/lib/prisma.ts with SUKAAN_DB=postgres:
 * the translation shim and the ADR-018 omit included), against real tables, and the test asserts
 *   - the 201 (and the 200 of an edit that sets a new password) names exactly EMPLOYEE_SELECT's keys, and its `user`
 *     exactly id, email, isActive and lastLogin; the serialised body carries neither `password` nor a bcrypt prefix `$2`;
 *   - the stored User.password is the bcrypt hash (10 rounds) of the password the request sent;
 *   - no audit row carries a hash (these handlers write none: the table holds no row naming the login or the Employee).
 * Planted: with EMPLOYEE_SELECT's `user: { select: ... }` made `user: true`, the first `it` goes red
 * (docs/docs/findings/P2-17-staff/plants/).
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a schema into (CI's gate job sets
 * it; scripts/suite-shards.js registers this file in POSTGRES_SUITES, so a skip fails the gate unless the run declares
 * --no-postgres with the URL unset). It makes and drops its OWN schema (`p217_staff_<pid>`), with every table of
 * migrations-postgres and no foreign keys (src/test-support/pg-race.ts).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";

const SCHEMA = `p217_staff_${process.pid}`;
const NOW = new Date("2026-12-17T09:00:00.000Z");
const C = hexId(0xc001);
const PLAN = hexId(0xd001);
const ADMIN = { id: hexId(0xa001), email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C };
const D_GUARD = hexId(0x6001);
const PASSWORD = "p2-17-staff-password";
const NEW_PASSWORD = "p2-17-staff-password-2";
const SELECTED = [
  "address", "bankAccountName", "bankAccountNumber", "bankName", "createdAt", "dateOfBirth", "designation", "designationId", "email",
  "emergencyContactName", "emergencyContactPhone", "employeeCode", "fullName", "gender", "id", "isActive", "isDeleted", "joiningDate",
  "loginEnabled", "phone", "twoFactorEnabled", "updatedAt", "user", "userId", "username",
];
const USER_KEYS = ["email", "id", "isActive", "lastLogin"];

let raw: Raw;
let controller: import("../presentation/people.controller").HrPeopleController;

type Answer = { status: number; body: Record<string, unknown>; text: string };
async function call(method: (req: never, res: never) => Promise<unknown>, req: Record<string, unknown>): Promise<Answer> {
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
  await method({ query: {}, params: {}, body: {}, ip: "127.0.0.1", get: () => "vitest", user: ADMIN, ...req } as never, res as never);
  return { status, body, text: JSON.stringify(body) };
}
const one = async <T>(sql: string, ...v: unknown[]) => (await raw.$queryRawUnsafe<T[]>(sql, ...v))[0];
const auditRowsNaming = async (...ids: string[]) =>
  raw.$queryRawUnsafe<Array<{ j: unknown }>>(`SELECT to_jsonb(a) AS j FROM audit_log a WHERE entity_id = ANY($1::text[]) OR position(chr(36) || '2' in to_jsonb(a)::text) > 0`, ids);

describe.skipIf(!PG_URL)("#214: a staff member's login, on a real PostgreSQL", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    await insertRow(raw, SCHEMA, "subscription_plan", { id: PLAN, name: "Growth", max_staff_users: -1, updated_at: NOW });
    await insertRow(raw, SCHEMA, "company", { id: C, name: "Hamar Homes", current_plan_id: PLAN, updated_at: NOW });
    await insertRow(raw, SCHEMA, "user", { id: ADMIN.id, email: ADMIN.email, name: ADMIN.name, role: "ADMIN", password: "x", company_id: C, updated_at: NOW });
    await insertRow(raw, SCHEMA, "designation", { id: D_GUARD, company_id: C, name: "Guard", code: "GRD", updated_at: NOW });
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    const { HrPeopleController } = await import("../presentation/people.controller");
    const { PrismaDesignations, PrismaStaff } = await import("./prisma-people");
    controller = new HrPeopleController(new PrismaDesignations(), new PrismaStaff());
  }, 180_000);

  afterAll(async () => {
    const prisma = (await import("@/lib/prisma")).default as unknown as { $disconnect: () => Promise<void> };
    await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  it("the staff login's 201 names only the selected fields, never the hash; the stored hash is the password's", async () => {
    const out = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Khadra Login", email: "khadra@x.test", phone: "+252610000102", designationId: D_GUARD, loginEnabled: true, password: PASSWORD, role: "MANAGER" },
    });
    expect(out.status, out.text).toBe(201);
    const data = out.body.data as Record<string, unknown> & { id: string; user: Record<string, unknown> };
    expect(Object.keys(data).sort()).toEqual(SELECTED);
    expect(Object.keys(data.user).sort()).toEqual(USER_KEYS);
    expect(data.user.email).toBe("khadra@x.test");
    expect(data.designation).toEqual({ id: D_GUARD, name: "Guard", code: "GRD" });
    expect(out.text).not.toContain("password");
    expect(out.text).not.toContain("$2");

    const user = await one<{ id: string; password: string; role: string; company_id: string }>(`SELECT id, password, role::text AS role, company_id FROM "user" WHERE id = $1`, data.user.id);
    expect(bcrypt.compareSync(PASSWORD, user.password)).toBe(true);
    expect(bcrypt.getRounds(user.password)).toBe(10);
    expect(user).toMatchObject({ role: "MANAGER", company_id: C });
    const employee = await one<{ user_id: string | null; login_enabled: boolean }>(`SELECT user_id, login_enabled FROM employee WHERE id = $1`, data.id);
    expect(employee).toEqual({ user_id: user.id, login_enabled: true });

    expect(await auditRowsNaming(user.id, data.id)).toEqual([]);
  });

  it("an edit that sets a new password answers the same safe fields; the stored hash is the new password's", async () => {
    const created = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Liban Login", email: "liban@x.test", loginEnabled: true, password: PASSWORD },
    });
    expect(created.status, created.text).toBe(201);
    const id = (created.body.data as { id: string }).id;
    const out = await call(controller.updateStaffMember.bind(controller) as never, { params: { employeeId: id }, body: { fullName: "Liban Renamed", password: NEW_PASSWORD } });
    expect(out.status, out.text).toBe(200);
    const data = out.body.data as Record<string, unknown> & { user: Record<string, unknown> };
    expect(Object.keys(data).sort()).toEqual(SELECTED);
    expect(Object.keys(data.user).sort()).toEqual(USER_KEYS);
    expect(out.text).not.toContain("password");
    expect(out.text).not.toContain("$2");

    const user = await one<{ id: string; password: string; name: string }>(`SELECT id, password, name FROM "user" WHERE id = $1`, data.user.id);
    expect(bcrypt.compareSync(NEW_PASSWORD, user.password)).toBe(true);
    expect(bcrypt.getRounds(user.password)).toBe(10);
    expect(user.name).toBe("Liban Renamed");
    expect(await auditRowsNaming(user.id, id)).toEqual([]);
  });

  it("the reads name the same safe fields", async () => {
    const list = await call(controller.listStaff.bind(controller) as never, {});
    expect(list.status, list.text).toBe(200);
    const rows = list.body.data as Array<Record<string, unknown> & { user: Record<string, unknown> | null }>;
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const r of rows) {
      expect(Object.keys(r).sort()).toEqual(SELECTED);
      expect(Object.keys(r.user ?? {}).sort()).toEqual(USER_KEYS);
    }
    expect(list.text).not.toContain("password");
    expect(list.text).not.toContain("$2");
  });
});
