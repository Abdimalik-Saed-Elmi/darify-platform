import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { newPasswordSchema } from "@/lib/password-rules";
import {
  acceptInvitation,
  hashInvitationToken,
  INVITATION_TTL_HOURS,
  InvitationRuleError,
  issueInvitation,
  readInvitation,
  unguessablePassword,
} from "./user-invitation.service";

/**
 * Phase 6 (the owner, 15 November 2026; R10-F16 on its default): *"an invitation by which the admin
 * sets their own password"*, instead of platform staff typing one and it being e-mailed in plain
 * text.
 *
 * The four rules are each a case below: the token is never stored, a new invitation closes the old
 * one, it expires, and it works exactly once.
 */
let db: FakePrisma;
const NOW = new Date("2026-11-15T09:00:00.000Z");
const GOOD = "Sukaan!2026pass";

beforeEach(() => {
  db = new FakePrisma({ schema: true });
});

const aLogin = (over: Record<string, unknown> = {}) =>
  db.seed("user", { email: "ahmed@dayaxholdings.test", name: "Ahmed", password: "old-hash", companyId: "c-1", isDeleted: false, ...over });

describe("the invitation by which a new login sets its own password", () => {
  it("returns the token once and stores only its hash", async () => {
    const user = aLogin();
    const issued = await issueInvitation(db.direct, { userId: String(user.id), companyId: "c-1", email: "Ahmed@Dayax.test", now: NOW });

    expect(issued.token).toMatch(/^[0-9a-f]{64}$/);
    const rows = db.all("userInvitation");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).toBe(hashInvitationToken(issued.token));
    // The token itself is nowhere in the row: a reader of the database cannot accept an invitation.
    expect(JSON.stringify(rows[0])).not.toContain(issued.token);
    expect(rows[0]!.email).toBe("ahmed@dayax.test");
    expect(issued.expiresAt.getTime()).toBe(NOW.getTime() + INVITATION_TTL_HOURS * 3600 * 1000);
  });

  it("a new invitation closes the one before it, so a forwarded old e-mail is dead", async () => {
    const user = aLogin();
    const first = await issueInvitation(db.direct, { userId: String(user.id), email: "a@b.test", now: NOW });
    const second = await issueInvitation(db.direct, { userId: String(user.id), email: "a@b.test", now: new Date(NOW.getTime() + 60_000) });

    await expect(readInvitation(db.direct, first.token, new Date(NOW.getTime() + 120_000))).rejects.toMatchObject({ code: "EXPIRED" });
    await expect(readInvitation(db.direct, second.token, new Date(NOW.getTime() + 120_000))).resolves.toMatchObject({ email: "a@b.test" });
  });

  it("refuses a token that was never issued", async () => {
    await expect(readInvitation(db.direct, "0".repeat(64), NOW)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses one that has expired", async () => {
    const user = aLogin();
    const issued = await issueInvitation(db.direct, { userId: String(user.id), email: "a@b.test", now: NOW });
    const later = new Date(issued.expiresAt.getTime() + 1000);
    await expect(readInvitation(db.direct, issued.token, later)).rejects.toMatchObject({ code: "EXPIRED" });
  });

  it("accepting writes the password, stamps the invitation, and the second accept is refused", async () => {
    const user = aLogin();
    const issued = await issueInvitation(db.direct, { userId: String(user.id), email: "a@b.test", now: NOW });

    const accepted = await acceptInvitation(db.asGlobalClient as never, { token: issued.token, newPassword: GOOD, now: NOW });
    expect(accepted.userId).toBe(user.id);

    const stored = db.all("user")[0]!;
    expect(stored.password).not.toBe("old-hash");
    expect(await bcrypt.compare(GOOD, String(stored.password))).toBe(true);
    expect(db.all("userInvitation")[0]!.acceptedAt).toBeTruthy();

    await expect(
      acceptInvitation(db.asGlobalClient as never, { token: issued.token, newPassword: "Another!2026pass", now: NOW }),
    ).rejects.toMatchObject({ code: "ALREADY_ACCEPTED" });
    // And the second password was NOT written.
    expect(await bcrypt.compare(GOOD, String(db.all("user")[0]!.password))).toBe(true);
  });

  it("refuses when the login it was for has gone", async () => {
    const user = aLogin();
    const issued = await issueInvitation(db.direct, { userId: String(user.id), email: "a@b.test", now: NOW });
    db.state.collections.set("user", []);
    await expect(acceptInvitation(db.asGlobalClient as never, { token: issued.token, newPassword: GOOD, now: NOW })).rejects.toBeInstanceOf(
      InvitationRuleError,
    );
    // Nothing was stamped, so a re-created login can still be invited.
    expect(db.all("userInvitation")[0]!.acceptedAt ?? null).toBeNull();
  });

  it("the password a login is created with satisfies the rules and is never told to anybody", () => {
    for (let i = 0; i < 20; i++) {
      const generated = unguessablePassword();
      expect(newPasswordSchema.safeParse(generated).success, generated).toBe(true);
      expect(generated.length).toBeGreaterThanOrEqual(20);
    }
    expect(unguessablePassword()).not.toBe(unguessablePassword());
  });
});
