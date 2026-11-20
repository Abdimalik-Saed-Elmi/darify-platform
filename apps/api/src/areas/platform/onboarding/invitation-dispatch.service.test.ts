import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * ISSUING AN INVITATION AND GETTING IT TO THE PERSON (item Z ticket 06's remainder, 20 Nov 2026).
 *
 * One question: **when the e-mail could not be sent, does the link come back?** It does, for both
 * callers, and the service's own header says why that is the only honest answer here - and records
 * the narrower rule I built for company administrators, and the false premise that took it out again.
 *
 * So what these cases pin is: a sent e-mail NEVER returns a link, a failed one always does, the link
 * that comes back is the one the stored row will accept, and the token is nowhere else in the answer.
 */
const mail = vi.hoisted(() => ({ sent: true, calls: [] as unknown[] }));
vi.mock("@/services/integration/platform-email-template.service", async (importActual) => {
  const actual = await importActual<typeof import("@/services/integration/platform-email-template.service")>();
  return {
    ...actual,
    // getInvitationUrl stays real: the link's shape is part of what is being proved.
    sendInvitationEmail: async (input: unknown) => {
      mail.calls.push(input);
      return mail.sent;
    },
  };
});

import { dispatchInvitation } from "./invitation-dispatch.service";
import { hashInvitationToken } from "./user-invitation.service";

let db: FakePrisma;
const NOW = new Date("2026-11-20T09:00:00.000Z");

const LOGIN = {
  id: "665f0000000000000000b001",
  name: "Hodan",
  email: "hodan@dayaxholdings.test",
  companyId: "665f0000000000000000c001",
};

beforeEach(() => {
  db = new FakePrisma({ schema: true });
  mail.sent = true;
  mail.calls = [];
});

describe("dispatching an invitation", () => {
  it("e-mails it and returns no link, because the link exists only in that inbox", async () => {
    const out = await dispatchInvitation(db.direct, {
      login: LOGIN,
      companyName: "Dayax Holdings",
      createdById: "665f0000000000000000a001",
      now: NOW,
    });

    expect(out.emailSent).toBe(true);
    expect(out.link).toBeNull();
    expect(JSON.stringify(out)).not.toMatch(/[0-9a-f]{64}/);
    expect(mail.calls).toHaveLength(1);

    const rows = db.all("userInvitation");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.userId).toBe(LOGIN.id);
    expect(rows[0]!.companyId).toBe(LOGIN.companyId);
    expect(rows[0]!.createdById).toBe("665f0000000000000000a001");
    expect(out.invitationId).toBe(String(rows[0]!.id));
    expect(out.expiresAt.getTime()).toBeGreaterThan(NOW.getTime());
  });

  it("hands the link back when the e-mail could not be sent, and it is the link the row will accept", async () => {
    mail.sent = false;
    const out = await dispatchInvitation(db.direct, {
      login: LOGIN,
      companyName: "Dayax Holdings",
      now: NOW,
    });

    expect(out.emailSent).toBe(false);
    expect(out.link).toMatch(/\/auth\/invitation\/[0-9a-f]{64}$/);

    // The row keeps only a hash of it, so a reader of the database cannot accept an invitation.
    const token = String(out.link).split("/").pop();
    const rows = db.all("userInvitation");
    expect(rows[0]!.tokenHash).toBe(hashInvitationToken(String(token)));
    expect(JSON.stringify(rows[0])).not.toContain(token);
  });

  it("issuing a second one closes the first, so an old link cannot be used after a re-invitation", async () => {
    mail.sent = false;
    const first = await dispatchInvitation(db.direct, { login: LOGIN, companyName: "Dayax Holdings", now: NOW });
    const later = new Date(NOW.getTime() + 60_000);
    const second = await dispatchInvitation(db.direct, { login: LOGIN, companyName: "Dayax Holdings", now: later });

    expect(second.link).not.toBe(first.link);
    const rows = db.all("userInvitation").sort((a, b) => Number(a.expiresAt) - Number(b.expiresAt));
    expect(rows).toHaveLength(2);
    // The first is expired as of the moment the second was issued; the second is live.
    expect(Number(rows[0]!.expiresAt)).toBe(later.getTime());
    expect(Number(rows[1]!.expiresAt)).toBeGreaterThan(later.getTime());
  });

  it("tells the e-mail what it needs and nothing about the password", async () => {
    await dispatchInvitation(db.direct, { login: LOGIN, companyName: "Dayax Holdings", now: NOW });

    const sent = mail.calls[0] as { to: string; adminName: string; companyName: string; token: string };
    expect(sent.to).toBe(LOGIN.email);
    expect(sent.adminName).toBe("Hodan");
    expect(sent.companyName).toBe("Dayax Holdings");
    expect(sent.token).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(sent)).not.toContain("password");
  });
});

describe("nothing turns a token into a link except the files that may", () => {
  it("PLANTED: no other source file calls getInvitationUrl", () => {
    /*
     * The link sets one login's password, so whoever holds it can sign in as that login. This scan
     * is what keeps the answer to "who is handed one" in one place: a route that issued an
     * invitation and built the URL itself would answer with a password-setting link for anybody it
     * liked, and nothing here would know. A scan rather than a spy, for the reason the owner-create
     * one gives: a spy proves the path a test happens to drive, a scan covers what somebody writes
     * next year.
     *
     * THREE are allowed, and each is a different job:
     *   - `platform-email-template.service.ts` declares it, and puts the link in the e-mail. That is
     *     the ordinary case: the link exists in an inbox and nowhere else.
     *   - this file's service, which hands it back only when the e-mail could not be sent.
     *   - `CompanyController.ts`, company onboarding, which puts the link in its OWN welcome e-mail
     *     rather than the invitation e-mail - a third inbox-only use, not a hand-over. That one is
     *     why this is a list and not a single name.
     */
    const ROOT = path.resolve(__dirname, "..", "..", "..", "..");
    const allowed = [
      path.join("src", "services", "integration", "platform-email-template.service.ts"),
      path.join("src", "areas", "platform", "onboarding", "invitation-dispatch.service.ts"),
      path.join("src", "controller", "global", "company", "CompanyController.ts"),
    ];
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "node_modules" || entry.name === "test-support") continue;
          walk(full);
          continue;
        }
        if (!entry.name.endsWith(".ts") || entry.name.includes(".test.")) continue;
        const rel = path.relative(ROOT, full);
        if (allowed.some((a) => rel === a)) continue;
        const text = fs.readFileSync(full, "utf8");
        if (/getInvitationUrl\s*\(/.test(text)) offenders.push(`${rel} builds an invitation link of its own`);
      }
    };
    walk(path.join(ROOT, "src"));

    expect(
      offenders,
      "these build a password-setting link outside the three files that may, so nothing governs who is given one",
    ).toEqual([]);
  });
});
