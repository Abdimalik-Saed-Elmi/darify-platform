import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CREATING AN OWNER (item Z, ticket 06).
 *
 * The seam the owners sheet goes through, and the reason it exists: `createOwner` and
 * `bootstrapOwnerForUnit` each had their own copy of "create the login, sync the Person", and an
 * import would have been the third. The static scan below is what keeps it at one.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
        const value = client[p];
        if (p === "$transaction" && typeof value === "function") {
          return (...args: unknown[]) => (value as (...a: unknown[]) => unknown).apply(client, args);
        }
        return value;
      },
    },
  ),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import bcrypt from "bcryptjs";
import { FakePrisma } from "@/test-support/fake-prisma";
import {
  createOwnerRecord,
  ownerEmailsTaken,
  ownerFieldsFromCreateBody,
  unguessablePassword,
} from "./owner-create.service";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
});

describe("nothing creates an owner login except the two services that may", () => {
  it("PLANTED: no other source file writes a user.create carrying PROPERTY_OWNER", () => {
    /*
     * A static scan rather than a spy, for the reason the Building one gives: a spy proves the path
     * a test happens to drive, while a scan covers every path anybody writes later. It is narrower
     * than the Building rule because `user.create` is legitimate all over this system - staff,
     * tenants, utility admins - so what is scanned for is a create whose data names PROPERTY_OWNER.
     *
     * TWO are allowed, and they are two because this branch has two directions for making an owner:
     *   - `pm/owner-create.service.ts`, login-first, which is what the owners SCREEN does and
     *     therefore what the owners SHEET does;
     *   - `platform/owner-login/owner-login.service.ts`, Person-first (brief 15 B): give an owner
     *     login to a Person who already exists.
     * ADR-026 makes Person the identity record, so the second is the direction that should win - but
     * the screen has to move before the sheet does, and that is not this ticket. Recorded rather
     * than quietly picked.
     */
    const ROOT = path.resolve(__dirname, "..", "..", "..");
    const allowed = [
      path.join("src", "areas", "pm", "owner-create.service.ts"),
      path.join("src", "areas", "platform", "owner-login", "owner-login.service.ts"),
      // The seed and the demo company: a composition root run by hand, exempt from every area rule.
      path.join("src", "prisma"),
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
        if (allowed.some((a) => rel === a || rel.startsWith(a + path.sep))) continue;

        const text = fs.readFileSync(full, "utf8");
        for (const match of text.matchAll(/\.user\.create\s*\(/g)) {
          // The data literal of that call, near enough: a role is named within a few lines of it.
          const window = text.slice(match.index + match[0].length, match.index + match[0].length + 700);
          if (window.includes("PROPERTY_OWNER")) offenders.push(`${rel} creates an owner login`);
        }
      }
    };
    walk(path.join(ROOT, "src"));

    expect(
      offenders,
      "these create an owner login without the service, so its rules do not apply to them",
    ).toEqual([]);
  });
});

describe("what an owner is created with", () => {
  it("the role is always PROPERTY_OWNER, and the Person is made with it", async () => {
    const owner = await createOwnerRecord(
      C,
      ownerFieldsFromCreateBody({ name: "  Amina Yusuf ", email: " amina@example.test ", phone: " " }),
      { password: "Aa1!typedbyanadmin" },
    );

    const [row] = h.db.all("user");
    expect(row.role).toBe("PROPERTY_OWNER");
    expect(row.companyId).toBe(C);
    expect(row.name, "trimmed, as the form trims it").toBe("Amina Yusuf");
    expect(row.email).toBe("amina@example.test");
    expect(row.phone, "a blank phone is nothing, not an empty string").toBeNull();
    expect(row.isActive).toBe(true);
    expect(h.db.all("person"), "every owner login has a Person (ADR-003)").toHaveLength(1);
    expect(owner.id).toBe(row.id);
  });

  it("PLANTED: the password is stored hashed, never as it was given", async () => {
    await createOwnerRecord(C, ownerFieldsFromCreateBody({ name: "A", email: "a@example.test" }), {
      password: "Aa1!typedbyanadmin",
    });
    const [row] = h.db.all("user");
    expect(row.password).not.toBe("Aa1!typedbyanadmin");
    expect(await bcrypt.compare("Aa1!typedbyanadmin", String(row.password))).toBe(true);
  });

  it("PLANTED: a password already hashed is not hashed twice, which would lock the owner out", async () => {
    /*
     * The owners import hashes before its transaction opens (one hash costs about a sixth of a
     * second) and the bootstrap path always did. Hashing a hash produces a row nobody can ever sign
     * in to, and nothing would say so until somebody tried.
     */
    const hash = await bcrypt.hash("Aa1!typedbyanadmin", 10);
    await createOwnerRecord(C, ownerFieldsFromCreateBody({ name: "A", email: "a@example.test" }), {
      password: hash,
      passwordIsHashed: true,
    });
    const [row] = h.db.all("user");
    expect(row.password).toBe(hash);
    expect(await bcrypt.compare("Aa1!typedbyanadmin", String(row.password))).toBe(true);
  });

  it("the password an import gives is unguessable, and a different one every time", () => {
    const a = unguessablePassword();
    const b = unguessablePassword();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(20);
    // One recovered plaintext must never open a second account, which is why it is called per row.
    expect(new Set([a, b, unguessablePassword()]).size).toBe(3);
  });
});

describe("whether an email is already a login", () => {
  it("PLANTED: the question is NOT company-scoped, because User.email is unique platform-wide", async () => {
    /*
     * A company-scoped check would pass and the create would then fail on the unique index, which is
     * a 500 rather than a reason somebody can read. The answer carries the companyId so the CALLER
     * can decide how much to say - the sheet names what the record is when it is this company's, and
     * says nothing at all about whose it is when it is not.
     */
    h.db.seed("user", { id: "u1", companyId: OTHER, name: "Elsewhere", email: "taken@example.test", role: "PROPERTY_OWNER", isDeleted: false, isActive: true });

    const taken = await ownerEmailsTaken(["taken@example.test", "free@example.test"]);
    expect(taken.get("taken@example.test")?.companyId).toBe(OTHER);
    expect(taken.has("free@example.test")).toBe(false);
  });

  it("nothing is asked when there is nothing to ask about", async () => {
    expect((await ownerEmailsTaken([])).size).toBe(0);
  });
});
