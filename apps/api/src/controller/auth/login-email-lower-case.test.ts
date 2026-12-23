import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A LOGIN IS STORED AS SIGN-IN LOOKS IT UP: lower case, no outer spaces. Sign-in lower-cases the typed address and looks
 * it up exactly, so a login stored as "Ali@X.test" could never sign in, and "ali@x.test" could be made beside it. Every
 * handler that makes a login, and the platform's edit, which is the only one that changes an address, then the real
 * sign-in handler. Only the client and the outside services are fakes.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/lib/config", () => ({ JWT_Secret: "a-long-enough-value-for-this-suite-only" }));
vi.mock("@/lib/audit-logger", () => ({ logFailedLoginAttempt: async () => undefined }));
// The count of wrong passwords is a raw statement the fake client has no stand-in for; it is proved on both databases
// (src/lib/sign-in-lock.mongo.test.ts, the auth-users save-routes suite on PostgreSQL). Here every try may be spent.
vi.mock("@/lib/sign-in-lock", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/sign-in-lock")>()), spendTry: async () => ({ lockedUntil: null }), giveBack: async () => undefined }));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));
vi.mock("@/services/otp-delivery.service", () => ({ sendOtpCode: async () => undefined, getCompanyOtpChannelAvailability: async () => ({}) }));
vi.mock("@/services/integration/platform-email-template.service", () => ({
  getInvitationUrl: () => "https://invented.test/invitation",
  sendCompanyOnboardingEmails: async () => ({ welcomeSent: false, credentialsSent: false }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { createBranchUser } from "@/controller/admin/branch/BranchUsers.Controller";
import { bootstrapOwnerForUnit, createOwner } from "@/controller/admin/owner/OwnerController";
import { HrPeopleController } from "@/business/hr/people/presentation/people.controller";
import { PrismaDesignations, PrismaStaff } from "@/business/hr/people/infrastructure/prisma-people";
import { giveOwnerLoginHandler } from "@/platform/owner-login/owner-login.controller";
import { createTenantUser } from "@/business/pm/tenants/infrastructure/tenant-handlers";
import { createCompanyUser } from "@/controller/admin/user/CompanyUsers.Controller";
import { createUtilityCompany } from "@/controller/admin/utility/UtilityCompanyController";
import { createUtilityCompanyUser } from "@/controller/admin/utility/UtilityCompanyUsersController";
import { createCompany } from "@/controller/global/company/CompanyController";
import { createUser, updateUser } from "@/controller/global/user/UserController";
import { login } from "./AuthController";

const C = "665f0000000000000000c001";
const PLAN = "665f0000000000000000d001";
const BUILDING = "665f0000000000000000b101";
const UNIT = "665f0000000000000000b201";
const TENANT = "665f0000000000000000b301";
const PROVIDER = "665f0000000000000000b401";
const STAFF_MEMBER = "665f0000000000000000b501";
const PLATFORM_USER = "665f0000000000000000a0f1";
const PASSWORD = "a-password-of-24-letters";
const PERSON = "665f0000000000000000b601";
const TYPED = "Ali.Warsame@X.test";
const STORED = "ali.warsame@x.test";

const staff = new HrPeopleController(new PrismaDesignations(), new PrismaStaff());

type Handler = (req: never, res: never) => Promise<unknown>;
interface Site {
  name: string;
  handler: unknown;
  params?: Record<string, string>;
  body: (email: string) => Record<string, unknown>;
  /** Outer spaces are taken off; the other handlers refuse them, as they did. */
  trims?: true;
}
const person = (email: string) => ({ name: "Ali Warsame", email, password: PASSWORD });
const SITES: Site[] = [
  { name: "staff, with the staff member", handler: staff.createStaffMember.bind(staff), body: (email) => ({ fullName: "Ali Warsame", email, loginEnabled: true, password: PASSWORD }), trims: true },
  { name: "staff, login turned on later", handler: staff.updateStaffMember.bind(staff), params: { employeeId: STAFF_MEMBER }, body: (email) => ({ email, loginEnabled: true, password: PASSWORD }), trims: true },
  { name: "an owner", handler: createOwner, body: person, trims: true },
  { name: "an owner, from a unit", handler: bootstrapOwnerForUnit, params: { unitId: UNIT }, body: (email) => ({ ...person(email), startDate: "2026-01-01" }), trims: true },
  { name: "an owner, for a person already known", handler: giveOwnerLoginHandler, params: { personId: PERSON }, body: person, trims: true },
  { name: "a branch user", handler: createBranchUser, params: { branchId: BUILDING }, body: (email) => ({ ...person(email), role: "ADMIN" }), trims: true },
  { name: "a Company User", handler: createCompanyUser, body: (email) => ({ ...person(email), role: "ADMIN" }), trims: true },
  { name: "a tenant", handler: createTenantUser, params: { tenantId: TENANT }, body: person, trims: true },
  { name: "a provider user", handler: createUtilityCompanyUser, params: { utilityCompanyId: PROVIDER }, body: person },
  { name: "a provider's first user", handler: createUtilityCompany, body: (email) => ({ name: "Invented Power", type: "ELECTRICITY", initialUser: person(email) }) },
  {
    name: "a Company's first administrator",
    handler: createCompany,
    body: (email) => ({
      businessType: "PROPERTY_MANAGEMENT", name: "Invented Homes", email: "info@invented.test", phone: "+252610000000", country: "Somalia",
      city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, superAdminName: "Ali", superAdminEmail: email, password: PASSWORD,
    }),
  },
  { name: "a platform user", handler: createUser, body: (email) => ({ ...person(email), role: "GLOBAL_ADMIN" }) },
  { name: "the platform's edit", handler: updateUser, params: { id: PLATFORM_USER }, body: (email) => ({ email, password: PASSWORD }) },
];

async function call(handler: unknown, body: Record<string, unknown>, params: Record<string, string> = {}) {
  let status = 200;
  let answer: unknown;
  const res = { status(c: number) { status = c; return res; }, json(b: unknown) { answer = b; return res; }, cookie() { return res; } };
  const user = { id: "665f0000000000000000a001", role: "ADMIN", companyId: C, name: "Admin", email: "admin@x.test" };
  await (handler as Handler)({ params, body, query: {}, headers: {}, user, ip: "127.0.0.1", get: () => undefined } as never, res as never);
  return { status, text: JSON.stringify(answer) };
}
const make = (site: Site, email: string) => call(site.handler, site.body(email), site.params);
const addresses = () => h.db.all("user").map((u) => String(u.email)).sort();

beforeEach(() => {
  vi.stubEnv("LOGIN_ENV", "development");
  // An administrator's right password is answered 200 with the token that sets up an authenticator app, which needs
  // the key the app is kept with; the address matched either way, which is what this suite is about.
  vi.stubEnv("SMS_CREDENTIALS_KEY", "invented-key-for-this-suite-only");
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  h.db = new FakePrisma({ schema: true });
  const live = { isActive: true, isDeleted: false };
  h.db.seed("subscriptionPlan", { id: PLAN, name: "Growth", maxBuildings: -1, maxUnits: -1, maxStaffUsers: -1, isActive: true });
  h.db.seed("company", { id: C, name: "Hamar Homes (invented)", email: "info@hamar.test", currentPlanId: PLAN, ...live });
  h.db.seed("building", { id: BUILDING, companyId: C, name: "Block A", ...live });
  h.db.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "1", ...live });
  h.db.seed("tenant", { id: TENANT, companyId: C, displayName: "Ali Warsame", userId: null, ...live });
  h.db.seed("person", { id: PERSON, companyId: C, name: "Ali Warsame", phone: "+252610000001", userId: null, isCompanySelf: false, isDeleted: false });
  h.db.seed("utilityCompany", { id: PROVIDER, parentCompanyId: C, name: "Invented Water", type: "WATER", ...live });
  h.db.seed("employee", { id: STAFF_MEMBER, companyId: C, fullName: "Ali Warsame", email: null, role: "MANAGER", loginEnabled: false, userId: null, ...live });
  h.db.seed("user", { id: PLATFORM_USER, companyId: null, email: "before@x.test", name: "Platform", role: "GLOBAL_ADMIN", password: "x", ...live });
});

describe.each(SITES)("the address of a new or changed login: $name", (site) => {
  it("typed with capitals, is stored in lower case and signs in however it is typed", async () => {
    const made = await make(site, TYPED);
    expect(made.status, made.text).toBeLessThan(300);
    expect(addresses()).toContain(STORED);
    expect(addresses()).not.toContain(TYPED);
    for (const email of [TYPED, STORED, STORED.toUpperCase()]) {
      const out = await call(login, { email, password: PASSWORD });
      expect(out.status, `${email} ${out.text}`).toBe(200);
    }
  });

  it("with outer spaces, is never stored with them", async () => {
    const made = await make(site, `  ${TYPED} `);
    expect(made.status < 300, made.text).toBe(site.trims === true);
    expect(addresses().includes(STORED)).toBe(site.trims === true);
    expect(addresses().filter((a) => a !== a.trim())).toEqual([]);
  });

  it("is in use when another login has it in another case", async () => {
    h.db.seed("user", { id: "665f0000000000000000a0f2", companyId: C, email: STORED, name: "First", role: "ADMIN", password: "x", isActive: true, isDeleted: false });
    const logins = addresses().length;
    const made = await make(site, TYPED);
    expect(made.status, made.text).toBeGreaterThanOrEqual(400);
    expect(addresses()).toHaveLength(logins);
    expect(addresses()).not.toContain(TYPED);
  });
});

describe.each(SITES.filter((s) => [createBranchUser, createCompanyUser].includes(s.handler as never)))("no address at all: $name", (site) => {
  it.each(["", "   ", null, undefined])("%j is refused", async (email) => {
    const before = addresses();
    expect((await make(site, email as string)).status).toBe(400);
    expect(addresses()).toEqual(before);
  });
});

it("a staff member's own e-mail, which is not the login, stays as typed", async () => {
  expect((await make(SITES[0], TYPED)).status).toBe(201);
  expect(h.db.all("employee").map((e) => e.email)).toContain(TYPED);
});
