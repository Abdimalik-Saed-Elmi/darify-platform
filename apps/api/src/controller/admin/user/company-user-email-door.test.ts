import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE ROUTE THE OWNER ACTUALLY NAMED, AND I TOLD HIM IT DID NOT EXIST.
 *
 * His item, 23 November 2026: "the owner's e-mail writable by an administrator - **same family as the
 * invitation link: close it.** An administrator who can change the address can redirect the
 * invitation."
 *
 * I swept the API, found that `ownerUpdateSchema` has no `email` field and `updateOwner` writes only
 * name, phone and isActive, concluded the owner's address was not writable, closed the
 * service-provider route instead, and wrote in a commit message that **"exactly ONE"** route in the
 * codebase writes an address. A reviewer that had not written any of it found this one in minutes.
 *
 * It was open the whole time. `PUT /api/v1/admin/users/:userId`, behind `authorize(UserRole.ADMIN)`,
 * scoped by `companyUsersWhere` to `TENANT_ROLES` - which **includes `PROPERTY_OWNER`**. One request
 * moved a property owner's login address. Through the manager mount the same handler serves
 * `MANAGER_CREATABLE_ROLES`, which also includes `PROPERTY_OWNER`, so a building manager could do it
 * too.
 *
 * HOW THE SWEEP MISSED IT, which is the part worth keeping. I searched the `user.update` data blocks
 * for an `email` key anchored at the start of a line. The write here is
 * `...(email !== undefined && { email: ... })`, where `email:` sits mid-line after `&& {`, so the
 * anchor skipped it. Then I reported the result as "all 34 call sites". That is L-50 again, word for
 * word: "Four from memory out of 109 is not a check, it is a sample - and I presented it as a check."
 * A regex over source is a sample too. The lesson is not "write a better regex"; it is that a
 * security claim needs a test at the door, which is this file.
 *
 * PLANTED: against the handler as it stood, test 1 answered **200** and the stored address became the
 * attacker's. Tests 3 to 5 were green then and must stay green now - they are the ones that keep the
 * fix from breaking every administrator who edits a user.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));
vi.mock("@/lib/token-blacklist", () => ({ blacklistAllUserTokens: async () => undefined }));
vi.mock("@/services/otp-delivery.service", () => ({
  getCompanyOtpChannelAvailability: async () => ({ emailConfigured: true, whatsappConfigured: true }),
}));
vi.mock("@/utils/plan-limits", () => ({
  checkPlanLimit: async () => undefined,
  PlanLimitError: class PlanLimitError extends Error {},
}));

import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";
import { updateCompanyUser } from "@/controller/admin/user/CompanyUsers.Controller";

const COMPANY = "665f0000000000000000c001";
const OWNER = "665f0000000000000000a0b1";
const STORED = "owner@hamarhomes.test";

function put(body: Record<string, unknown>, userId = OWNER) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = {
    params: { userId },
    body,
    user: { id: "admin1", name: "Admin", email: "admin@hamarhomes.test", role: "ADMIN", companyId: COMPANY },
    ip: "127.0.0.1",
    get: () => undefined,
  };
  return Promise.resolve(
    updateCompanyUser(req as unknown as Request, res as unknown as Response),
  ).then(() => ({ status, body: payload as { success: boolean; error?: unknown; code?: string } }));
}

const stored = (field: string) =>
  (h.db.all("user") as Array<Record<string, unknown>>).find((u) => u.id === OWNER)?.[field];

function seedOwner(email = STORED) {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: COMPANY, name: "Hamar Homes", isActive: true, isDeleted: false });
  h.db.seed("user", {
    id: OWNER,
    companyId: COMPANY,
    role: "PROPERTY_OWNER",
    name: "Owner One",
    email,
    phone: "+252611111111",
    password: "hashed",
    isActive: true,
    isDeleted: false,
    twoFactorEnabled: false,
    utilityCompanyIds: [],
  });
}

beforeEach(() => seedOwner());

describe("PUT /admin/users/:userId - a property owner's login address", () => {
  it("PLANTED: an administrator cannot move it, and nothing is stored", async () => {
    const out = await put({ name: "Owner One", email: "attacker@elsewhere.test", role: "PROPERTY_OWNER" });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe("EMAIL_IS_LOGIN_IDENTITY");
    expect(String(out.body.error)).toContain("add the new address as a new user");
    expect(stored("email")).toBe(STORED);
  });

  it("PLANTED: a MIXED-CASE stored address passes, so the fix cannot lock a user out", async () => {
    // `User.email` is a plain `@unique` column and live routes write whatever case was typed, so this
    // row is reachable. Comparing a normalised sent address to a raw stored one would 409 the row
    // against its own pre-filled self and freeze every future edit of that user.
    seedOwner("Owner@HamarHomes.test");
    const out = await put({ name: "Owner One", email: "Owner@HamarHomes.test", phone: "+252619999999", role: "PROPERTY_OWNER" });
    expect(out.status).toBe(200);
    expect(stored("phone")).toBe("+252619999999");
  });

  it("THE OTHER HALF: the pre-filled address passes and the edit lands", async () => {
    // The user edit screen sends `email` on every edit. If this 409s, every administrator who wants
    // to fix a phone number is blocked - the failure this test exists to catch, not the one above.
    const out = await put({ name: "Owner Two", email: STORED, phone: "+252615555555", role: "PROPERTY_OWNER" });
    expect(out.status).toBe(200);
    expect(out.body.success).toBe(true);
    expect(stored("name")).toBe("Owner Two");
    expect(stored("email")).toBe(STORED);
  });

  it("a case-only difference in the SENT address is not a change", async () => {
    const out = await put({ name: "Owner One", email: STORED.toUpperCase(), role: "PROPERTY_OWNER" });
    expect(out.status).toBe(200);
    expect(stored("email")).toBe(STORED);
  });

  it("an edit that omits the address entirely still works", async () => {
    const out = await put({ name: "Owner Three", role: "PROPERTY_OWNER" });
    expect(out.status).toBe(200);
    expect(stored("email")).toBe(STORED);
  });

  it("another company's administrator cannot reach the user at all", async () => {
    let status = 200;
    const res = { status(c: number) { status = c; return res; }, json() { return res; } };
    const req = {
      params: { userId: OWNER },
      body: { name: "Owner One", email: "attacker@elsewhere.test", role: "PROPERTY_OWNER" },
      user: { id: "admin2", name: "Other", email: "a@other.test", role: "ADMIN", companyId: "665f0000000000000000c999" },
      ip: "127.0.0.1",
      get: () => undefined,
    };
    await updateCompanyUser(req as unknown as Request, res as unknown as Response);
    expect(status).toBe(404);
    expect(stored("email")).toBe(STORED);
  });
});
describe("PUT /admin/users/:userId - whose password an administrator may set (item 4)", () => {
  /*
   * The owner, 23 November 2026, 22:35: "'It leaves a record' is too weak here: the record says an
   * administrator reset a password. It does not say he then signed in as the owner and approved a
   * payout." Staff logins unchanged; PROPERTY_OWNER and any role whose money we hold, refused.
   *
   * PLANTED: every refusal below answered 200 before this change, and the password was written.
   */
  const PW = "a-long-enough-password";

  function seedAs(role: string) {
    h.db = new FakePrisma({ schema: true });
    h.db.seed("company", { id: COMPANY, name: "Hamar Homes", isActive: true, isDeleted: false });
    h.db.seed("user", {
      id: OWNER,
      companyId: COMPANY,
      role,
      name: "Somebody",
      email: STORED,
      phone: "+252611111111",
      password: "hashed",
      isActive: true,
      isDeleted: false,
      twoFactorEnabled: false,
      utilityCompanyIds: [],
    });
  }

  it("PLANTED: a PROPERTY_OWNER's password is refused, and nothing is written", async () => {
    seedAs("PROPERTY_OWNER");
    const out = await put({ name: "Somebody", email: STORED, role: "PROPERTY_OWNER", password: PW });
    expect(out.status).toBe(403);
    expect(out.body.code).toBe("PASSWORD_RESET_NOT_PERMITTED_FOR_ROLE");
    expect(String(out.body.error)).toContain("holds money for them");
    // The refusal says what is coming, because a no with no remedy sends them to support.
    expect(String(out.body.error)).toContain("set their own password from a link");
    expect(stored("password")).toBe("hashed");
  });

  it("PLANTED: a TENANT's password is refused - their deposit is held", async () => {
    seedAs("TENANT");
    const out = await put({ name: "Somebody", email: STORED, role: "TENANT", password: PW });
    expect(out.status).toBe(403);
    expect(stored("password")).toBe("hashed");
  });

  it("STAFF ARE UNCHANGED: an ADMIN's and a MANAGER's password may still be set", async () => {
    for (const role of ["ADMIN", "MANAGER"]) {
      seedAs(role);
      const out = await put({ name: "Somebody", email: STORED, role, password: PW });
      expect(out.status, role).toBe(200);
      expect(stored("password"), role).not.toBe("hashed");
    }
  });

  it("the STORED role decides, not the role in the body", async () => {
    // Otherwise a request could buy itself the reset by renaming the user in the same call.
    seedAs("PROPERTY_OWNER");
    const out = await put({ name: "Somebody", email: STORED, role: "MANAGER", password: PW });
    expect(out.status).toBe(403);
    expect(stored("password")).toBe("hashed");
  });

  it("an edit with no password still works on a protected role", async () => {
    seedAs("PROPERTY_OWNER");
    const out = await put({ name: "Renamed", email: STORED, role: "PROPERTY_OWNER" });
    expect(out.status).toBe(200);
    expect(stored("name")).toBe("Renamed");
  });
});
