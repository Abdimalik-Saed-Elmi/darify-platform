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

  it("a change of case alone is not a change", async () => {
    // RETITLED 23 November 2026. It used to end "the address is stored lower-cased", and a reviewer
    // pointed out the test cannot see that: nothing is written at all now, so the stored value is
    // unchanged because there was no write, not because of normalisation. A title that asserts what
    // the assertions cannot reach is the small version of the same fault as the rest of this file.
    const out = await put({ name: "Ahmed", email: STORED.toUpperCase(), loginEnabled: true });
    expect(out.status).toBe(200);
    expect(storedEmail()).toBe(STORED);
  });

  it("PLANTED: a MIXED-CASE STORED address still passes, and this was the live bug", async () => {
    /*
     * THE ONE BRANCH THE FIRST VERSION OF THIS FILE DID NOT COVER, and the bug was in it. Every case
     * seeded the stored address already lower-cased, so the comparison - which normalised only the
     * SENT side - was never distinguished from the correct one. `User.email` is a plain `@unique`
     * column and several live routes write whatever case was typed, so this row is reachable.
     *
     * Against the first version this answered 409 and that user could never be edited again through
     * this screen: not the phone, not the name, not login enable/disable. RED there, green here.
     */
    h.db = new FakePrisma({ schema: true });
    h.db.seed("company", { id: COMPANY, name: "Hamar Homes", isActive: true, isDeleted: false });
    h.db.seed("utilityCompany", { id: UTILITY, parentCompanyId: COMPANY, name: "Water Co", type: "WATER", isActive: true, isDeleted: false });
    h.db.seed("user", {
      id: USER,
      companyId: COMPANY,
      utilityCompanyId: UTILITY,
      utilityCompanyIds: [UTILITY],
      role: "UTILITY_ADMIN",
      name: "Ahmed",
      email: "Ahmed@WaterCo.test",
      phone: "+252611111111",
      password: "hashed",
      isActive: true,
      isDeleted: false,
    });
    const out = await put({ name: "Ahmed", email: "Ahmed@WaterCo.test", phone: "+252617777777", loginEnabled: true });
    expect(out.status).toBe(200);
    const row = (h.db.all("user") as Array<Record<string, unknown>>).find((u) => u.id === USER)!;
    expect(row.phone).toBe("+252617777777");
    expect(row.email).toBe("Ahmed@WaterCo.test");
  });

  it("another company's administrator cannot reach this user at all", async () => {
    // The scoping the fake really does evaluate, exercised in the refusing direction too.
    h.db.seed("company", { id: "665f0000000000000000c999", name: "Other Co", isActive: true, isDeleted: false });
    const res = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } } as never;
    const req = {
      params: { utilityCompanyId: UTILITY, userId: USER },
      body: { name: "Ahmed", email: STORED, loginEnabled: true },
      user: { id: "admin2", name: "Other", email: "a@other.test", role: "COMPANY_ADMIN", companyId: "665f0000000000000000c999" },
      ip: "127.0.0.1",
      get: () => undefined,
    } as never;
    await updateUtilityCompanyUser(req, res);
    expect((res as unknown as { code: number }).code).toBe(404);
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

  it("PLANTED (item 4): a password cannot be set here at all, and nothing is written", async () => {
    /*
     * The owner, 23 November 2026, 22:35, item 3. Every user this route edits is a UTILITY_ADMIN, and
     * the supplier's share of a kept utility payment is money owed OUT to them - so EVERY password
     * reset here is refused, not some. This test used to assert the opposite ("a password change
     * still blacklists every token"), which was the correct observation that gave the hole away: the
     * file already treated the password as security-bearing and the address as a contact detail.
     * Closing the address and leaving the password would have been half a door.
     *
     * The cost, which the owner named and accepted: until platform e-mail exists, a locked-out
     * service-provider admin cannot be let back in by an administrator at all.
     */
    const out = await put({ name: "Ahmed", email: STORED, password: "a-long-enough-password", loginEnabled: true });
    expect(out.status).toBe(403);
    expect(out.body.code).toBe("PASSWORD_RESET_NOT_PERMITTED_FOR_ROLE");
    expect(String(out.body.error)).toContain("share owed out");
    const row = (h.db.all("user") as Array<Record<string, unknown>>).find((u) => u.id === USER)!;
    expect(row.password).toBe("hashed");
    // And no tokens are blacklisted, because nothing changed.
    expect(blacklisted).not.toContain(USER);
  });

  it("the rest of the edit still works when no password is sent", async () => {
    const out = await put({ name: "Ahmed Cali", email: STORED, phone: "+252614444444", loginEnabled: true });
    expect(out.status).toBe(200);
    const row = (h.db.all("user") as Array<Record<string, unknown>>).find((u) => u.id === USER)!;
    expect(row.phone).toBe("+252614444444");
  });
});
