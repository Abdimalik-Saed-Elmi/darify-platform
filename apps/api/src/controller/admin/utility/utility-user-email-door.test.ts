import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AN ADMINISTRATOR MAY NOT MOVE A USER'S LOGIN ADDRESS.
 *
 * The owner, 23 November 2026, section 3: "the owner's e-mail writable by an administrator - **same
 * family as the invitation link: close it.** An administrator who can change the address can redirect
 * the invitation."
 *
 * WHAT THE SWEEP ACTUALLY FOUND, because the item as written was not quite the hole. The owner's
 * address is NOT writable: `ownerUpdateSchema` has no `email` field, `updateOwner` writes only name,
 * phone and isActive with "email never does (ADR-026)" beside it, and the owner screen renders the
 * address as text. All 34 `user.update` call sites in `src/` were read, including a check for a
 * `...body` spread and for raw writes; exactly ONE wrote an address, and it is this one - the
 * service-provider admin, editable by a parent-company administrator. So the family is real and the
 * route is not the one named.
 *
 * THE ATTACK IS SHORT: edit the address to one you control, ask for an invitation or a reset, receive
 * somebody else's account. The sister ruling this week made the invitation refuse rather than return
 * a link; this closes the other end, where the link's DESTINATION was editable. The tell was already
 * in the file - a password change blacklists every token here and an address change did not, so it
 * treated one credential as security-bearing and the other as a contact detail.
 *
 * PLANTED, AND BOTH HALVES MATTER. Against the handler as it stood, test 1 was RED (200, and the
 * stored address became the new one) and test 2 was GREEN - and test 2 is the one that keeps this fix
 * honest: the utilities screen PRE-FILLS the form with the stored address and sends `email` on every
 * edit, so refusing the FIELD rather than the CHANGE would 400 an administrator who only wanted to
 * fix a phone number. That exact mistake was made this week on a 500-unit batch.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));

/** The token blacklist is a port here: the test records whether it was called, it does not need Redis. */
const blacklisted: string[] = [];
vi.mock("@/lib/token-blacklist", () => ({
  blacklistAllUserTokens: async (id: string) => {
    blacklisted.push(id);
  },
}));

import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";
import { updateUtilityCompanyUser } from "@/controller/admin/utility/UtilityCompanyUsersController";

const COMPANY = "665f0000000000000000c001";
const UTILITY = "665f0000000000000000e001";
const USER = "665f0000000000000000a001";
const STORED = "ahmed@waterco.test";

function put(body: Record<string, unknown>) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      payload = b;
      return res;
    },
  };
  const req = {
    params: { utilityCompanyId: UTILITY, userId: USER },
    body,
    user: { id: "admin1", name: "Admin", email: "admin@hamar.test", role: "COMPANY_ADMIN", companyId: COMPANY },
    ip: "127.0.0.1",
    get: () => undefined,
  };
  return Promise.resolve(
    updateUtilityCompanyUser(req as unknown as Request, res as unknown as Response),
  ).then(() => ({
    status,
    body: payload as { success: boolean; error?: unknown; code?: string },
  }));
}

const storedEmail = () =>
  (h.db.all("user") as Array<Record<string, unknown>>).find((u) => u.id === USER)?.email;

beforeEach(() => {
  blacklisted.length = 0;
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: COMPANY, name: "Hamar Homes", isActive: true, isDeleted: false });
  h.db.seed("utilityCompany", {
    id: UTILITY,
    parentCompanyId: COMPANY,
    name: "Water Co",
    type: "WATER",
    isActive: true,
    isDeleted: false,
  });
  h.db.seed("user", {
    id: USER,
    companyId: COMPANY,
    utilityCompanyId: UTILITY,
    utilityCompanyIds: [UTILITY],
    role: "UTILITY_ADMIN",
    name: "Ahmed",
    email: STORED,
    phone: "+252611111111",
    password: "hashed",
    isActive: true,
    isDeleted: false,
  });
});

describe("PUT /admin/utility-companies/:utilityCompanyId/users/:userId - the address", () => {
  it("PLANTED: refuses a changed address, by code, and stores nothing", async () => {
    const out = await put({ name: "Ahmed", email: "attacker@elsewhere.test", loginEnabled: true });
    expect(out.status).toBe(409);
    expect(out.body.success).toBe(false);
    expect(out.body.code).toBe("EMAIL_IS_LOGIN_IDENTITY");
    // The sentence says what to do instead, because a refusal that only says no sends them to support.
    expect(String(out.body.error)).toContain("add the new address as a new user");
    expect(storedEmail()).toBe(STORED);
  });

  it("a change of case alone is not a change: the address is stored lower-cased", async () => {
    const out = await put({ name: "Ahmed", email: STORED.toUpperCase(), loginEnabled: true });
    expect(out.status).toBe(200);
    expect(storedEmail()).toBe(STORED);
  });

  it("THE OTHER HALF: the pre-filled address passes, and the phone edit lands", async () => {
    // The live screen always sends `email`. If this returns 409, every edit of a service-provider
    // admin is broken - which is the failure mode this test exists to catch, not the one above.
    const out = await put({ name: "Ahmed", email: STORED, phone: "+252615555555", loginEnabled: true });
    expect(out.status).toBe(200);
    expect(out.body.success).toBe(true);
    expect(storedEmail()).toBe(STORED);
    const row = (h.db.all("user") as Array<Record<string, unknown>>).find((u) => u.id === USER)!;
    expect(row.phone).toBe("+252615555555");
  });

  it("an edit that omits the address entirely still works", async () => {
    const out = await put({ name: "Ahmed Cali", loginEnabled: true });
    expect(out.status).toBe(200);
    expect(storedEmail()).toBe(STORED);
  });

  it("a password change still blacklists every token - the asymmetry that gave this away", async () => {
    const out = await put({ name: "Ahmed", email: STORED, password: "a-long-enough-password", loginEnabled: true });
    expect(out.status).toBe(200);
    expect(blacklisted).toContain(USER);
  });
});
