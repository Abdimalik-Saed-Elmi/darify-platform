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
 * migrations-postgres and no foreign keys (src/test-support/pg-race.ts) - plus the two foreign keys these writes cross,
 * added back from 0001 verbatim: employee.user_id -> user and employee.designation_id -> designation.
 *
 * Fable's review of #217 added four more `it`s, after the reads (a staff member without a login would fail the reads'
 * every-row-has-a-login assertion): the login taken away on an edit (retireLogin, then unlinkLogin's disconnect); the
 * delete of a staff member with a login; a login email another User already holds (the duplicate-key `.join` path);
 * and a designationId that names no row, with a login (the orphaned login the README records).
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
/** migrations-postgres/0001_prisma_baseline.sql, the two statements, verbatim. */
const FOREIGN_KEYS = [
  `ALTER TABLE "employee" ADD CONSTRAINT "employee_designation_id_fkey" FOREIGN KEY ("designation_id") REFERENCES "designation"("id") ON DELETE SET NULL ON UPDATE CASCADE`,
  `ALTER TABLE "employee" ADD CONSTRAINT "employee_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE`,
];
/**
 * What a login email another live User holds answers on PostgreSQL, MEASURED (not chosen): the User write meets
 * user_email_live_key, Prisma's P2002 names its target as a LIST here (["email"]), so validators.ts's
 * employeeUniqueViolationMessage `.join`s it and answers the staff-email 409 - for a holder who is not a staff member.
 * (On MongoDB the target is the index NAME, a string, and `.join` is not a function: README, engine differences.)
 */
const TAKEN_ANSWER = { status: 409, body: { success: false, error: "A staff member with this email already exists" } };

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
    for (const fk of FOREIGN_KEYS) await raw.$executeRawUnsafe(fk);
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

  it("an edit that switches the login off ends its sessions, as the Company's user routes do; switched on again, it stays ended", async () => {
    const created = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Hibo Switched", email: "hibo@x.test", loginEnabled: true, password: PASSWORD },
    });
    expect(created.status, created.text).toBe(201);
    const { id, userId } = created.body.data as { id: string; userId: string };
    const off = await call(controller.updateStaffMember.bind(controller) as never, { params: { employeeId: id }, body: { isActive: false } });
    expect(off.status, off.text).toBe(200);
    expect(await one(`SELECT is_active, is_deleted, session_version FROM "user" WHERE id = $1`, userId)).toEqual({ is_active: false, is_deleted: false, session_version: 1 });
    const on = await call(controller.updateStaffMember.bind(controller) as never, { params: { employeeId: id }, body: { isActive: true } });
    expect(on.status, on.text).toBe(200);
    // Switched on, it is not a new session: the version stays where switching off put it.
    expect(await one(`SELECT is_active, session_version FROM "user" WHERE id = $1`, userId)).toEqual({ is_active: true, session_version: 1 });
  });

  it("an edit that makes a manager an administrator, or an administrator a manager, ends its sessions; a role kept does not", async () => {
    const created = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Ayaan Promoted", email: "ayaan@x.test", loginEnabled: true, password: PASSWORD, role: "MANAGER" },
    });
    expect(created.status, created.text).toBe(201);
    const { id, userId } = created.body.data as { id: string; userId: string };
    const edit = async (body: Record<string, unknown>) => {
      const out = await call(controller.updateStaffMember.bind(controller) as never, { params: { employeeId: id }, body });
      expect(out.status, out.text).toBe(200);
      return one(`SELECT role::text AS role, session_version FROM "user" WHERE id = $1`, userId);
    };
    expect(await edit({ role: "ADMIN" })).toEqual({ role: "ADMIN", session_version: 1 });
    // The role kept: the sessions signed after the change stay.
    expect(await edit({ fullName: "Ayaan Renamed", role: "ADMIN" })).toEqual({ role: "ADMIN", session_version: 1 });
    expect(await edit({ role: "MANAGER" })).toEqual({ role: "MANAGER", session_version: 2 });
  });

  it("an edit whose login changes role at the same moment writes nothing", async () => {
    const created = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Raaxo Raced", email: "raaxo@x.test", loginEnabled: true, password: PASSWORD, role: "MANAGER" },
    });
    expect(created.status, created.text).toBe(201);
    const { id, userId } = created.body.data as { id: string; userId: string };
    let edit: Promise<Answer> | undefined;
    await (raw as unknown as { $transaction: (f: (tx: Raw) => Promise<void>, o: object) => Promise<void> }).$transaction(async (tx) => {
      const [{ pid }] = await tx.$queryRawUnsafe<Array<{ pid: number }>>(`SELECT pg_backend_pid() AS pid`);
      await tx.$executeRawUnsafe(`UPDATE "user" SET role = 'ADMIN', session_version = session_version + 1 WHERE id = $1`, userId);
      // It reads MANAGER, as the change above is not committed, then waits for the row.
      edit = call(controller.updateStaffMember.bind(controller) as never, { params: { employeeId: id }, body: { fullName: "Raaxo Raced", role: "MANAGER" } });
      const waits = async () => (await tx.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid))[0].n;
      await vi.waitFor(async () => expect(await waits()).toBe(1), { timeout: 10_000, interval: 50 });
    }, { timeout: 20_000 });
    expect((await edit!).status).toBe(500);
    expect(await one(`SELECT role::text AS role, session_version FROM "user" WHERE id = $1`, userId)).toEqual({ role: "ADMIN", session_version: 1 });
  });

  it("an edit that sets a new password unlocks a login locked after wrong passwords", async () => {
    const created = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Guled Locked", email: "guled@x.test", loginEnabled: true, password: PASSWORD },
    });
    expect(created.status, created.text).toBe(201);
    const { id, userId } = created.body.data as { id: string; userId: string };
    await raw.$executeRawUnsafe(`UPDATE "user" SET failed_sign_ins = 5, sign_in_locked_until = now() + interval '10 minutes' WHERE id = $1`, userId);
    const out = await call(controller.updateStaffMember.bind(controller) as never, { params: { employeeId: id }, body: { password: NEW_PASSWORD } });
    expect(out.status, out.text).toBe(200);
    expect(await one(`SELECT failed_sign_ins, sign_in_locked_until FROM "user" WHERE id = $1`, userId)).toEqual({ failed_sign_ins: 0, sign_in_locked_until: null });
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
  it("an edit that takes the login away retires the User and unlinks it; the 200 names the safe fields with no login", async () => {
    const created = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Hodan Unlinked", email: "hodan@x.test", loginEnabled: true, password: PASSWORD },
    });
    expect(created.status, created.text).toBe(201);
    const { id, userId } = created.body.data as { id: string; userId: string };
    expect(userId).toBeTruthy();

    const out = await call(controller.updateStaffMember.bind(controller) as never, { params: { employeeId: id }, body: { loginEnabled: false } });
    expect(out.status, out.text).toBe(200);
    const data = out.body.data as Record<string, unknown>;
    expect(Object.keys(data).sort()).toEqual(SELECTED);
    expect(data).toMatchObject({ id, loginEnabled: false, userId: null, user: null });
    expect(out.text).not.toContain("password");
    expect(out.text).not.toContain("$2");

    expect(await one(`SELECT user_id, login_enabled, is_deleted FROM employee WHERE id = $1`, id)).toEqual({ user_id: null, login_enabled: false, is_deleted: false });
    // retireLogin: the User stays, inactive and deleted (its address freed by user_email_live_key's WHERE is_deleted = false),
    // and every session it had ends.
    expect(await one(`SELECT is_active, is_deleted, session_version FROM "user" WHERE id = $1`, userId)).toEqual({ is_active: false, is_deleted: true, session_version: 1 });
    expect(await auditRowsNaming(userId, id)).toEqual([]);
  });

  it("the delete of a staff member with a login retires the login and soft-deletes the Employee, which keeps its user_id", async () => {
    const created = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Warsame Deleted", email: "warsame@x.test", loginEnabled: true, password: PASSWORD },
    });
    expect(created.status, created.text).toBe(201);
    const { id, userId } = created.body.data as { id: string; userId: string };

    const out = await call(controller.deleteStaffMember.bind(controller) as never, { params: { employeeId: id } });
    expect(out.status, out.text).toBe(200);
    expect(out.body).toEqual({ success: true, message: "Staff member deleted" });

    expect(await one(`SELECT user_id, login_enabled, is_active, is_deleted FROM employee WHERE id = $1`, id)).toEqual({
      user_id: userId,
      login_enabled: false,
      is_active: false,
      is_deleted: true,
    });
    expect(await one(`SELECT is_active, is_deleted, session_version FROM "user" WHERE id = $1`, userId)).toEqual({ is_active: false, is_deleted: true, session_version: 1 });
    const again = await call(controller.deleteStaffMember.bind(controller) as never, { params: { employeeId: id } });
    expect(again.status, again.text).toBe(404);
    expect(await auditRowsNaming(userId, id)).toEqual([]);
  });

  it("a login email another User already holds: the staff-email 409 (P2002, target a list), and nothing is written", async () => {
    // A live User of the Company who is not a staff member, so emailTaken (which reads Employee.email) lets it through
    // and the write meets user_email_live_key.
    const holder = hexId(0xa0e1);
    await insertRow(raw, SCHEMA, "user", { id: holder, email: "taken@x.test", name: "Not staff", role: "TENANT", password: "x", company_id: C, updated_at: NOW });
    const usersBefore = await one<{ n: number }>(`SELECT count(*)::int AS n FROM "user"`);

    const out = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Asha Taken", email: "taken@x.test", loginEnabled: true, password: PASSWORD },
    });
    expect({ status: out.status, body: out.body }, out.text).toEqual(TAKEN_ANSWER);
    expect(out.text).not.toContain("$2");

    expect(await one(`SELECT count(*)::int AS n FROM "user"`)).toEqual(usersBefore);
    expect(await one(`SELECT count(*)::int AS n FROM employee WHERE email = 'taken@x.test'`)).toEqual({ n: 0 });
  });

  it("a designationId that names no row, with a login: the User is written, the Employee's foreign key refuses (500), a retry answers 409", async () => {
    const dangling = hexId(0x6999);
    const body = { fullName: "Omar Orphan", email: "orphan@x.test", designationId: dangling, loginEnabled: true, password: PASSWORD };
    const out = await call(controller.createStaffMember.bind(controller) as never, { body });
    expect(out.status, out.text).toBe(500);
    expect(out.text).not.toContain("$2");
    // No transaction (Express had none): the login is left behind, ACTIVE, with no staff member.
    const orphan = await one<{ is_active: boolean; is_deleted: boolean; company_id: string }>(`SELECT is_active, is_deleted, company_id FROM "user" WHERE email = 'orphan@x.test'`);
    expect(orphan).toEqual({ is_active: true, is_deleted: false, company_id: C });
    expect(await one(`SELECT count(*)::int AS n FROM employee WHERE email = 'orphan@x.test'`)).toEqual({ n: 0 });

    const retry = await call(controller.createStaffMember.bind(controller) as never, { body: { ...body, designationId: D_GUARD } });
    expect({ status: retry.status, body: retry.body }, retry.text).toEqual(TAKEN_ANSWER);
  });

  it("the login address does not move on an edit: another or a cleared one is a 409 with nothing written; the stored one passes", async () => {
    const created = await call(controller.createStaffMember.bind(controller) as never, {
      body: { fullName: "Sagal Address", email: "sagal@x.test", loginEnabled: true, password: PASSWORD },
    });
    expect(created.status, created.text).toBe(201);
    const { id, userId } = created.body.data as { id: string; userId: string };
    const edit = (body: Record<string, unknown>) => call(controller.updateStaffMember.bind(controller) as never, { params: { employeeId: id }, body });
    const rows = async () => ({
      user: (await one<{ j: unknown }>(`SELECT to_jsonb(u) AS j FROM "user" u WHERE id = $1`, userId)).j,
      employee: (await one<{ j: unknown }>(`SELECT to_jsonb(e) AS j FROM employee e WHERE id = $1`, id)).j,
    });

    const before = await rows();
    for (const email of ["elsewhere@x.test", null]) {
      const out = await edit({ email, fullName: "Sagal Renamed", role: "ADMIN", password: NEW_PASSWORD });
      expect(out.status, out.text).toBe(409);
      expect(out.body.code).toBe("EMAIL_IS_LOGIN_IDENTITY");
      expect(await rows()).toEqual(before);
    }

    // An older staff member: their own e-mail is not the login's.
    await raw.$executeRawUnsafe(`UPDATE employee SET email = 'sagal.old@x.test' WHERE id = $1`, id);
    const out = await edit({ email: "sagal.old@x.test", fullName: "Sagal Renamed", role: "ADMIN" });
    expect(out.status, out.text).toBe(200);
    expect(await one(`SELECT email, name, role::text AS role FROM "user" WHERE id = $1`, userId)).toEqual({ email: "sagal@x.test", name: "Sagal Renamed", role: "ADMIN" });
    expect(await one(`SELECT email FROM employee WHERE id = $1`, id)).toEqual({ email: "sagal.old@x.test" });
  });
});
