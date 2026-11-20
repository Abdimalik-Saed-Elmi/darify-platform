import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import express from "express";

/**
 * INVITING AN OWNER TO SET A PASSWORD, THROUGH THE REAL ROUTER (item Z ticket 06's remainder).
 *
 * Driven through `src/routes/admin/index.ts` with the real `authorize` and writable-Company checks,
 * the pattern `sheets.route.test.ts` uses: only `authenticate` is stubbed, to read the caller from a
 * header, and the in-memory client stands in for prisma.
 *
 * The thing most likely to be wrong here is not the handler, it is WHO the route will act for. This
 * route can set another human being's password, so every case below is about refusing: another
 * company's owner, a tenant, a deleted row, a switched-off login, a building manager. The one
 * positive case proves the invitation is real - a row whose hash matches the link that came back.
 */
const mail = vi.hoisted(() => ({ sent: false }));

const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) {
    process.env.JWT_SECRET_KEY = Array.from({ length: 48 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  }
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/middlewares/auth", async (importActual) => {
  const actual = await importActual<typeof import("@/middlewares/auth")>();
  return {
    ...actual,
    authenticate: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      const raw = req.header("x-test-user");
      if (raw) (req as unknown as { user: unknown }).user = JSON.parse(raw);
      next();
    },
  };
});
vi.mock("@/services/integration/platform-email-template.service", async (importActual) => {
  const actual = await importActual<typeof import("@/services/integration/platform-email-template.service")>();
  return { ...actual, sendInvitationEmail: async () => mail.sent };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

import { UserRole } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { hashInvitationToken } from "@/areas/platform/onboarding/user-invitation.service";

const C = "665f0000000000000000c001";
const OTHER_C = "665f0000000000000000c002";
/**
 * The caller these cases act as. `role: UserRole` is the point of declaring this type at all: the
 * first version of this file wrote `role: "BUILDING_MANAGER"`, which is not a role this system has -
 * the enum is GLOBAL_ADMIN, ADMIN, MANAGER, PROPERTY_OWNER, TENANT, UTILITY_ADMIN. The manager case
 * passed anyway, because `authorize` refuses any string that is not ADMIN, so it pinned "some unknown
 * role is refused" while claiming to pin "a manager is refused". A review found it.
 *
 * Annotating the constant does NOT make typecheck the guard, and I wrote that it did before
 * checking: `tsconfig.json` excludes every `.test.ts` under `src`, so **no test file here is
 * typechecked at all**, and vitest strips types without checking them. The annotation is worth
 * keeping for an editor, but the only thing that would notice a made-up role is the case named
 * PLANTED below, which is why it is a case and not a comment.
 */
interface Caller {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  companyId?: string | undefined;
}
const ADMIN: Caller = { id: "665f0000000000000000a001", email: "a@x.test", name: "Ayan", role: UserRole.ADMIN, companyId: C };
const MANAGER: Caller = { id: "665f0000000000000000a002", email: "m@x.test", name: "Maryan", role: UserRole.MANAGER, companyId: C };

const NEW_OWNER = "665f0000000000000000b001";
const USED_OWNER = "665f0000000000000000b002";
const OTHER_OWNER = "665f0000000000000000b003";
const A_TENANT = "665f0000000000000000b004";
const GONE_OWNER = "665f0000000000000000b005";
const OFF_OWNER = "665f0000000000000000b006";

let server: http.Server | undefined;
let base = "";

beforeAll(async () => {
  const adminRoutes = (await import("@/routes/admin/index")).default;
  const app = express();
  app.use(express.json());
  app.use("/api/v1/admin", adminRoutes);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin`;
}, 180_000);
afterAll(() => server?.close());

beforeEach(() => {
  mail.sent = false;
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Dayax Holdings", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER_C, name: "Hodan Estates", currency: "USD", isActive: true });
  h.db.seed("user", { ...ADMIN, isDeleted: false, isActive: true });
  h.db.seed("user", { ...MANAGER, isDeleted: false, isActive: true });

  const owner = (id: string, over: Record<string, unknown> = {}) =>
    h.db.seed("user", {
      id,
      email: `${id}@owners.test`,
      name: "Owner",
      password: "hash",
      role: "PROPERTY_OWNER",
      companyId: C,
      isDeleted: false,
      isActive: true,
      lastLogin: null,
      ...over,
    });

  owner(NEW_OWNER);
  owner(USED_OWNER, { lastLogin: new Date("2026-11-18T07:00:00.000Z") });
  owner(OTHER_OWNER, { companyId: OTHER_C });
  owner(A_TENANT, { role: "TENANT" });
  owner(GONE_OWNER, { isDeleted: true });
  owner(OFF_OWNER, { isActive: false });
});

interface Answer {
  status: number;
  body: any;
}

const invite = async (ownerId: string, as: Caller = ADMIN): Promise<Answer> => {
  const res = await fetch(`${base}/owners/${ownerId}/invite`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-user": JSON.stringify(as) },
    body: "{}",
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};

describe("POST /admin/owners/:ownerId/invite", () => {
  it("PLANTED: the roles these cases act as are roles this system actually has", () => {
    /*
     * This exists because `role: "BUILDING_MANAGER"` sat in this file, and in `sheets.route.test.ts`,
     * and nothing noticed. `authorize` refuses every string that is not ADMIN, so the manager case
     * went green while pinning something weaker than it claimed - and test files are excluded from
     * tsc, so typecheck had no opinion either. A fixture naming a role the system does not have is a
     * test that proves a different thing than it says.
     *
     * It covers THIS file's callers and nothing else. The same two lines are in
     * `sheets.route.test.ts` for its own, because a case in one file cannot vouch for another's.
     */
    for (const caller of [ADMIN, MANAGER]) {
      expect(Object.values(UserRole), `${caller.name} acts as a role this system does not have`).toContain(caller.role);
    }
  });

  it("issues an invitation for the company's own owner, and the row matches the link that came back", async () => {
    const answer = await invite(NEW_OWNER);

    expect(answer.status).toBe(200);
    expect(answer.body.data.emailSent).toBe(false);
    // The e-mail could not be sent, so the link comes back - the only way this owner ever signs in.
    expect(answer.body.data.link).toMatch(/\/auth\/invitation\/[0-9a-f]{64}$/);

    const rows = h.db.all("userInvitation");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.userId).toBe(NEW_OWNER);
    expect(rows[0]!.companyId).toBe(C);
    expect(rows[0]!.createdById).toBe(ADMIN.id);
    const token = String(answer.body.data.link).split("/").pop();
    expect(rows[0]!.tokenHash).toBe(hashInvitationToken(String(token)));
    // The token is in the answer and in that one link only; the row keeps a hash of it.
    expect(JSON.stringify(rows[0])).not.toContain(token);
  });

  it("says nothing but that it was sent when the e-mail went", async () => {
    mail.sent = true;
    const answer = await invite(NEW_OWNER);

    expect(answer.status).toBe(200);
    expect(answer.body.data.emailSent).toBe(true);
    expect(answer.body.data.link).toBeUndefined();
    // No token anywhere in the answer: the link exists in that inbox and nowhere else.
    expect(JSON.stringify(answer.body)).not.toMatch(/[0-9a-f]{64}/);
    expect(h.db.all("userInvitation")).toHaveLength(1);
  });

  it("treats an owner who has signed in before exactly the same, which is the point of the rule I removed", async () => {
    /*
     * This case is here because the opposite was built first. The link was withheld from an
     * administrator whenever the owner had signed in, which stopped nobody - the same administrator
     * can set that password outright through PUT /admin/users/:userId - and left an owner who had
     * lost their password with no way back while platform e-mail was down. The account is in
     * `invitation-dispatch.service.ts`. This pins the behaviour that replaced it.
     */
    const answer = await invite(USED_OWNER);

    expect(answer.status).toBe(200);
    expect(answer.body.data.emailSent).toBe(false);
    expect(answer.body.data.link).toMatch(/\/auth\/invitation\/[0-9a-f]{64}$/);
    expect(h.db.all("userInvitation")).toHaveLength(1);
  });

  it("writes an audit row that names the company and whether the link was handed over, and never the token", async () => {
    const answer = await invite(NEW_OWNER);
    const token = String(answer.body.data.link).split("/").pop();

    const rows = h.db.all("auditLog");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe("INVITE");
    expect(rows[0]!.entityType).toBe("USER");
    expect(rows[0]!.entityId).toBe(NEW_OWNER);
    expect(rows[0]!.companyId).toBe(C);
    expect(rows[0]!.userId).toBe(ADMIN.id);
    expect((rows[0]!.metadata as { linkHandedOver: boolean }).linkHandedOver).toBe(true);
    expect(JSON.stringify(rows[0])).not.toContain(token);
  });

  it("records that the link was NOT handed over when the e-mail carried it instead", async () => {
    mail.sent = true;
    await invite(NEW_OWNER);
    const rows = h.db.all("auditLog");
    expect((rows[0]!.metadata as { linkHandedOver: boolean }).linkHandedOver).toBe(false);
    expect((rows[0]!.metadata as { emailSent: boolean }).emailSent).toBe(true);
  });

  it.each([
    ["an owner of another company", () => OTHER_OWNER],
    ["a tenant login in the same company", () => A_TENANT],
    ["an owner that has been deleted", () => GONE_OWNER],
    ["a login id that does not exist", () => "665f0000000000000000bbbb"],
  ])("refuses %s, and issues nothing", async (_name, id) => {
    const answer = await invite(id());

    expect(answer.status).toBe(404);
    expect(answer.body.error).toBe("Owner not found");
    expect(h.db.all("userInvitation")).toHaveLength(0);
    expect(h.db.all("auditLog")).toHaveLength(0);
  });

  it("refuses a switched-off login, because an invitation to one is an e-mail to a door that will not open", async () => {
    const answer = await invite(OFF_OWNER);

    expect(answer.status).toBe(409);
    expect(answer.body.code).toBe("OWNER_LOGIN_DISABLED");
    expect(h.db.all("userInvitation")).toHaveLength(0);
  });

  it("refuses a manager, by the /admin router's own role check", async () => {
    const answer = await invite(NEW_OWNER, MANAGER);

    expect(answer.status).toBe(403);
    expect(h.db.all("userInvitation")).toHaveLength(0);
  });

  it("refuses a caller with no company at all", async () => {
    const answer = await invite(NEW_OWNER, { ...ADMIN, companyId: undefined });

    // backend-http section 5.3: this is the documented answer, so it is asserted exactly.
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("Company ID required");
    expect(h.db.all("userInvitation")).toHaveLength(0);
  });
});
