import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

/**
 * THE LOGIN ADDRESS DOES NOT MOVE ON A STAFF EDIT (owner ruling of 18 December 2026), as on the Company Users edit
 * (src/controller/admin/user/company-user-email-door.test.ts): an edit that asks for another one answers 409 before
 * anything is written. The form sends the e-mail every time, so an unchanged one always passes - also for an older staff
 * member whose own e-mail already differs from the login's. The real controller on its real ports; only the client is a
 * fake. The same on a real PostgreSQL: ../infrastructure/prisma-people.postgres.test.ts.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { HrPeopleController } from "./people.controller";
import { PrismaDesignations, PrismaStaff } from "../infrastructure/prisma-people";

const C = "665f0000000000000000c001";
const USER = "665f0000000000000000a005";
const STAFF_MEMBER = "665f00000000000000007001";
const LOGIN = "guled.staff@x.test";
/** The edit form sends the e-mail every time. */
const FORM = { fullName: "Guled Staff", email: LOGIN, loginEnabled: true };
const REFUSAL = {
  success: false,
  error:
    "This user's e-mail address is their login, and the address an invitation or a password reset is sent to, so it cannot be changed here. To move the account to a different address, deactivate this user and add the new address as a new user.",
  code: "EMAIL_IS_LOGIN_IDENTITY",
};

function seed(employee: Record<string, unknown> = {}, user: Record<string, unknown> = {}) {
  h.db = new FakePrisma({ schema: true });
  const at = new Date("2026-11-02T00:00:00.000Z");
  h.db.seed("subscriptionPlan", { id: "665f0000000000000000d001", name: "Growth", maxBuildings: 10, maxUnits: -1, maxStaffUsers: -1, isActive: true });
  h.db.seed("company", { id: C, name: "Hamar Homes (invented)", isActive: true, isDeleted: false, currentPlanId: "665f0000000000000000d001" });
  h.db.seed("user", { id: USER, companyId: C, email: LOGIN, name: "Guled Staff", role: "MANAGER", phone: null, password: "stored-hash", isActive: true, isDeleted: false, createdAt: at, ...user });
  const staff = { companyId: C, role: "MANAGER", phone: null, employeeCode: null, loginEnabled: false, isActive: true, isDeleted: false, designationId: null, userId: null, createdAt: at, updatedAt: at };
  h.db.seed("employee", { ...staff, id: STAFF_MEMBER, fullName: "Guled Staff", email: LOGIN, loginEnabled: true, userId: USER, ...employee });
  h.db.seed("employee", { ...staff, id: "665f00000000000000007002", fullName: "Hibo Plain", email: "hibo@x.test" });
}
const login = () => h.db.all("user").find((u) => u.id === USER) as Record<string, unknown>;
const employee = () => h.db.all("employee").find((e) => e.id === STAFF_MEMBER) as Record<string, unknown>;
const rows = () => JSON.stringify([h.db.all("user"), h.db.all("employee")]);

async function put(body: Record<string, unknown>) {
  let status = 200;
  let answer: unknown;
  const res = { status(c: number) { status = c; return res; }, json(b: unknown) { answer = b; return res; } };
  const req = { params: { employeeId: STAFF_MEMBER }, body, query: {}, user: { id: "665f0000000000000000a001", role: "ADMIN", companyId: C }, ip: "127.0.0.1", get: () => undefined };
  await new HrPeopleController(new PrismaDesignations(), new PrismaStaff()).updateStaffMember(req as never, res as never);
  return { status, body: answer };
}
/** The edit is refused, and every login and staff member is as it was: the login's name, role and password included. */
async function refused(body: Record<string, unknown>, stored: Record<string, unknown> = {}) {
  seed(stored);
  const before = rows();
  expect(await put(body), JSON.stringify(body)).toEqual({ status: 409, body: REFUSAL });
  expect(rows(), JSON.stringify(body)).toBe(before);
}

beforeEach(() => seed());

describe("PUT /admin/hrm/staff/:employeeId: the e-mail of a staff member with a login", () => {
  it("another address is refused with 409, and nothing is written", async () => {
    for (const email of ["attacker@elsewhere.test", "GULED@elsewhere.test"]) {
      await refused({ email, fullName: "Renamed", role: "ADMIN", password: "a-new-password", phone: "+252610000999", isActive: false });
    }
  });

  it("a cleared address (blank or null) is another address", async () => {
    await refused({ email: "", fullName: "Renamed" });
    await refused({ email: "   ", fullName: "Renamed" });
    await refused({ email: null, fullName: "Renamed", password: "a-new-password" });
  });

  it("another address is refused also when the same edit takes the login away", async () => {
    await refused({ email: "attacker@elsewhere.test", loginEnabled: false });
    await refused({ email: null, loginEnabled: false });
  });

  it("another staff member's address gets the same refusal, so the answer does not say who holds it", async () => {
    await refused({ email: "hibo@x.test" });
  });

  it("the address the form sends back unchanged passes, and the rest of the edit lands", async () => {
    const out = await put({ ...FORM, phone: "+252610000999" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(employee()).toMatchObject({ phone: "+252610000999", email: LOGIN, userId: USER });
    expect(login()).toMatchObject({ email: LOGIN, password: "stored-hash" });
  });

  it("the same address in another case or with outer spaces passes, and the login keeps its own spelling", async () => {
    for (const email of [LOGIN.toUpperCase(), `  ${LOGIN} `]) {
      seed();
      const out = await put({ ...FORM, email, phone: "+252610000999" });
      expect(out.status, email).toBe(200);
      expect(employee().phone, email).toBe("+252610000999");
      expect(login().email, email).toBe(LOGIN);
    }
    seed({}, { email: "Guled.Staff@X.test" });
    expect((await put({ ...FORM })).status).toBe(200);
    expect(login().email).toBe("Guled.Staff@X.test");
  });

  it("name, role, active and a new password still reach the login; its address does not change", async () => {
    const out = await put({ ...FORM, fullName: "Guled Renamed", role: "ADMIN", isActive: false, password: "a-new-password" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(login()).toMatchObject({ name: "Guled Renamed", role: "ADMIN", isActive: false, isDeleted: false, email: LOGIN });
    expect(bcrypt.compareSync("a-new-password", login().password as string)).toBe(true);
    expect(employee()).toMatchObject({ fullName: "Guled Renamed", role: "ADMIN", isActive: false });
  });

  it("an edit that does not send the e-mail passes", async () => {
    expect((await put({ phone: "+252610000999" })).status).toBe(200);
    expect(login()).toMatchObject({ email: LOGIN, name: "Guled Staff" });
  });

  describe("an older staff member whose own e-mail differs from the login's", () => {
    const OLD = "old.address@x.test";

    it("sending back the stored one passes, and the login's address stays", async () => {
      seed({ email: OLD });
      const out = await put({ ...FORM, email: OLD, phone: "+252610000999" });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
      expect(employee()).toMatchObject({ email: OLD, phone: "+252610000999" });
      expect(login().email).toBe(LOGIN);
    });

    it("an edit that does not send the e-mail does not move the login's address either", async () => {
      seed({ email: OLD });
      expect((await put({ phone: "+252610000999" })).status).toBe(200);
      expect(login().email).toBe(LOGIN);
    });

    it("the login's own address passes too, and a third one is refused", async () => {
      await refused({ email: "third@x.test" }, { email: OLD });
      seed({ email: OLD });
      expect((await put({ email: LOGIN })).status).toBe(200);
      expect(employee().email).toBe(LOGIN);
    });

    it("no e-mail stored at all: the blank one sent back passes", async () => {
      seed({ email: null });
      const out = await put({ ...FORM, email: null, phone: "+252610000999" });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
      expect(employee()).toMatchObject({ email: null, phone: "+252610000999" });
      expect(login()).toMatchObject({ email: LOGIN, isDeleted: false });
    });
  });

  it("login access switched off with the login still linked: another address is refused, the unchanged one passes", async () => {
    await refused({ email: "attacker@elsewhere.test" }, { loginEnabled: false });
    await refused({ email: null }, { loginEnabled: false });
    seed({ loginEnabled: false });
    expect((await put({ email: LOGIN, loginEnabled: false, phone: "+252610000999" })).status).toBe(200);
    expect(employee().phone).toBe("+252610000999");
    expect(login().email).toBe(LOGIN);
  });

  it("a staff member with no login may change or clear the e-mail", async () => {
    for (const email of ["new.address@x.test", null]) {
      seed({ userId: null, loginEnabled: false });
      const out = await put({ ...FORM, loginEnabled: false, email });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
      expect(employee().email).toBe(email);
      expect(login()).toMatchObject({ email: LOGIN, name: "Guled Staff" });
    }
  });

  it("a login made on an edit takes the e-mail sent, and still needs one", async () => {
    seed({ userId: null, loginEnabled: false, email: null });
    const none = await put({ loginEnabled: true, password: "a-new-password" });
    expect(none).toEqual({ status: 400, body: { success: false, error: "Email is required when login access is enabled" } });
    const out = await put({ loginEnabled: true, password: "a-new-password", email: "new.address@x.test" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const made = h.db.all("user").find((u) => u.id === employee().userId);
    expect(made).toMatchObject({ email: "new.address@x.test", role: "MANAGER" });
    expect(login().email).toBe(LOGIN);
  });
});
