import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE PLATFORM END OF THE INVITATION (phase 6's route, tested on 20 Nov 2026 - late).
 *
 * This file exists because item Z ticket 06's remainder gave that route a second caller and moved
 * the issuing, the e-mail and the hand-back of the link into `invitation-dispatch.service.ts`. The
 * route had NO test of its own, so after the move there was nothing in the suite to notice if its
 * answer changed - and platform onboarding depends on that link coming back when a brand-new
 * company has no working e-mail yet. A refactor nothing can catch is not a refactor, it is a bet.
 */
const mail = vi.hoisted(() => ({ sent: false }));

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/services/integration/platform-email-template.service", async (importActual) => {
  const actual = await importActual<typeof import("@/services/integration/platform-email-template.service")>();
  return { ...actual, sendInvitationEmail: async () => mail.sent };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

import { UserRole } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { inviteUserToSetPassword } from "./UserInvitationController";

const C = "665f0000000000000000c001";
const STAFF = { id: "665f0000000000000000f001", email: "staff@platform.test", name: "Staff", role: UserRole.GLOBAL_ADMIN };

type Res = { status: number; body: any };
const handler = inviteUserToSetPassword as unknown as (req: any, res: any) => Promise<unknown>;

const invite = async (id: string): Promise<Res> => {
  const out: Res = { status: 200, body: undefined };
  const res = {
    headersSent: false,
    status(code: number) {
      out.status = code;
      return res;
    },
    json(payload: unknown) {
      out.body = payload;
      return res;
    },
  };
  await handler({ params: { id }, body: {}, query: {}, ip: "127.0.0.1", get: () => "vitest", user: STAFF }, res);
  return out;
};

const USED = "665f0000000000000000a001";

beforeEach(() => {
  mail.sent = false;
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Dayax Holdings", currency: "USD", isActive: true });
  h.db.seed("user", {
    id: USED,
    email: "admin@dayaxholdings.test",
    name: "Ayan",
    password: "hash",
    role: UserRole.ADMIN,
    companyId: C,
    isDeleted: false,
    isActive: true,
    lastLogin: new Date("2026-11-18T07:00:00.000Z"),
  });
});

describe("POST /global/user/invite/:id", () => {
  it("hands the link back when the e-mail failed - onboarding a company with no working e-mail needs it", async () => {
    const answer = await invite(USED);

    expect(answer.status).toBe(200);
    expect(answer.body.data.emailSent).toBe(false);
    expect(answer.body.data.link).toMatch(/\/auth\/invitation\/[0-9a-f]{64}$/);
    expect(h.db.all("userInvitation")).toHaveLength(1);
  });

  it("hands over nothing when the e-mail went", async () => {
    mail.sent = true;
    const answer = await invite(USED);

    expect(answer.status).toBe(200);
    expect(answer.body.data.emailSent).toBe(true);
    expect(answer.body.data.link).toBeUndefined();
    expect(JSON.stringify(answer.body)).not.toMatch(/[0-9a-f]{64}/);
  });

  it("writes an audit row that never carries the token", async () => {
    const answer = await invite(USED);
    const token = String(answer.body.data.link).split("/").pop();

    const rows = h.db.all("auditLog");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe("INVITE");
    expect(rows[0]!.entityId).toBe(USED);
    // The Company, so the row is visible on that company's own audit screen, which filters on it.
    expect(rows[0]!.companyId).toBe(C);
    expect(JSON.stringify(rows[0])).not.toContain(token);
  });

  it("answers 404 for a login that is not there, and issues nothing", async () => {
    const answer = await invite("665f0000000000000000aaaa");

    expect(answer.status).toBe(404);
    expect(h.db.all("userInvitation")).toHaveLength(0);
  });
});
