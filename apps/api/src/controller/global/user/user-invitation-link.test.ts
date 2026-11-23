import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";

/**
 * THE INVITATION LINK IS NEVER HANDED BACK (the owner's decision 4, 23 November 2026 16:50).
 *
 * This route used to answer 200 with the link in `data.link` whenever the e-mail could not be sent,
 * on my judgement, which the file offered to him as reversible in one line. He reversed it: "An
 * invitation link is a credential. Handing an owner's login to a company administrator in two calls
 * destroys the one thing we are actually selling - that the record says who did it."
 *
 * So the three things proved here are the three ways the old behaviour could come back:
 *   1. platform e-mail not ready -> 503, and NOTHING is issued (the order matters: issuing closes
 *      the previous invitation, so issuing first would destroy a link that might have worked);
 *   2. the provider refuses after the check passed -> 502, reported as a failure rather than dressed
 *      up as a 200;
 *   3. the happy path -> 200.
 * And in all three, the one assertion that is really the ruling: NO RESPONSE CONTAINS A LINK OR A
 * TOKEN, checked by scanning the whole serialised body rather than by naming the key that used to
 * carry it - a renamed key would slip past a check for `data.link`.
 */

const h = vi.hoisted(() => ({
  readiness: { ready: true } as { ready: true } | { ready: false; reason: string },
  sent: true,
  issued: 0,
  user: {
    id: "665f0000000000000000a001",
    name: "Hodan Yusuf",
    email: "owner@example.test",
    companyId: "665f0000000000000000c001",
  } as null | { id: string; name: string; email: string; companyId: string | null },
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    user: { findFirst: async () => h.user },
    company: { findFirst: async () => ({ name: "Hamar Homes" }) },
  },
}));

vi.mock("@/areas/platform/onboarding/user-invitation.service", () => ({
  issueInvitation: async () => {
    h.issued += 1;
    return {
      invitationId: "665f0000000000000000i001",
      token: "a".repeat(64),
      expiresAt: new Date("2026-12-01T00:00:00.000Z"),
    };
  },
}));

vi.mock("@/services/integration/platform-email-template.service", () => ({
  platformInvitationReadiness: async () => h.readiness,
  sendInvitationEmail: async () => h.sent,
}));

vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: async () => undefined }));

import { inviteUserToSetPassword } from "./UserInvitationController";

type Body = { success: boolean; code?: string; error?: string; message?: string; data?: unknown };

async function call() {
  let status = 0;
  let body: Body = { success: false };
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Body) {
      body = b;
      return res;
    },
  } as unknown as Response;
  await inviteUserToSetPassword(
    { params: { id: "665f0000000000000000a001" }, user: { id: "x" }, ip: "127.0.0.1", get: () => "test" } as never,
    res,
  );
  return { status, body, serialised: JSON.stringify(body) };
}

/** The token this file's mock issues, and the shape of the URL it would have been wrapped in. */
const TOKEN = "a".repeat(64);

function carriesNoLink(serialised: string) {
  expect(serialised).not.toContain(TOKEN);
  expect(serialised).not.toContain("/auth/invitation/");
  expect(serialised.toLowerCase()).not.toContain('"link"');
}

describe("the invitation link is never handed back (decision 4)", () => {
  beforeEach(() => {
    h.readiness = { ready: true };
    h.sent = true;
    h.issued = 0;
    h.user = {
      id: "665f0000000000000000a001",
      name: "Hodan Yusuf",
      email: "owner@example.test",
      companyId: "665f0000000000000000c001",
    };
  });

  it("platform e-mail not configured: 503, nothing issued, and no link", async () => {
    h.readiness = { ready: false, reason: "Platform e-mail is not configured, so an invitation cannot be sent." };
    const r = await call();
    expect(r.status).toBe(503);
    expect(r.body.success).toBe(false);
    expect(r.body.code).toBe("PLATFORM_EMAIL_NOT_CONFIGURED");
    expect(r.body.error).toContain("not configured");
    // THE ORDER IS THE POINT: issuing closes the previous invitation, so nothing may be issued here.
    expect(h.issued).toBe(0);
    carriesNoLink(r.serialised);
  });

  it("the provider refuses after the check passed: 502, and no link", async () => {
    h.sent = false;
    const r = await call();
    expect(r.status).toBe(502);
    expect(r.body.success).toBe(false);
    expect(r.body.code).toBe("INVITATION_EMAIL_FAILED");
    // It WAS issued - the check had passed - and that is why the answer is a failure, not a 200.
    expect(h.issued).toBe(1);
    carriesNoLink(r.serialised);
  });

  it("the happy path: 200, e-mailed, and no link", async () => {
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
    expect(r.body.message).toContain("e-mailed");
    expect(h.issued).toBe(1);
    carriesNoLink(r.serialised);
  });

  it("a login that does not exist is still 404, and no link", async () => {
    h.user = null;
    const r = await call();
    expect(r.status).toBe(404);
    expect(h.issued).toBe(0);
    carriesNoLink(r.serialised);
  });
});
