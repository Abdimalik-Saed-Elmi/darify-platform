import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import express from "express";

/**
 * AN ADMINISTRATOR DOES NOT TYPE AN OWNER'S PASSWORD (the owner, 21 November 2026, answering
 * question 5: "narrow that PUT off owner passwords").
 *
 * `PUT /api/v1/admin/users/:userId` wrote a password for any user in `TENANT_ROLES`, and that list
 * includes PROPERTY_OWNER. So a company administrator could set an owner's password outright, sign
 * in as them, and leave an audit row reading "Updated user". That is the capability the owner read
 * about in question 5 and ruled off.
 *
 * Driven through the real `src/routes/admin/index.ts` - the pattern `owner-invite.route.test.ts` and
 * `sheets.route.test.ts` use - because a refusal that the router never reaches is not a refusal.
 * Only `authenticate` is stubbed, to read the caller from a header.
 *
 * Both directions are pinned here, and that is the point of the file. A guard that refuses too much
 * is as wrong as one that refuses too little: an administrator still sets a colleague's password and
 * a manager's password, and still edits an owner's name, phone and switch. Only the password, only
 * for an owner.
 */
const log = vi.hoisted(() => ({ warnings: [] as string[] }));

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
vi.mock("@/utils/logger", () => ({
  default: {
    error: () => undefined,
    warn: (...args: unknown[]) => {
      // JSON, not String: the house style passes named fields as an object, and `String({...})` is
      // "[object Object]" - a mock that flattens the fields away would let this file assert about a
      // log line it cannot actually see.
      log.warnings.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    },
    info: () => undefined,
    debug: () => undefined,
    success: () => undefined,
  },
}));

import { UserRole } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";

const C = "665f0000000000000000c001";

/**
 * The caller these cases act as. `role: UserRole` is declared because the first draft of a sibling
 * file wrote `role: "BUILDING_MANAGER"`, which is not a role this system has, and nothing noticed:
 * every `.test.ts` under `src` is excluded from tsc, so typecheck has no opinion about these
 * fixtures. The guard is the PLANTED case below, which runs.
 */
interface Caller {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  companyId?: string | undefined;
  /** `requireManagerScope` reads these off the token to build a manager's scope. */
  buildingIds?: string[] | undefined;
}
const ADMIN: Caller = { id: "665f0000000000000000a001", email: "ayan@x.test", name: "Ayan", role: UserRole.ADMIN, companyId: C };
const B = "665f0000000000000000e001";
const MANAGER: Caller = { id: "665f0000000000000000a002", email: "maryan@x.test", name: "Maryan", role: UserRole.MANAGER, companyId: C, buildingIds: [B] };

const AN_OWNER = "665f0000000000000000b001";
const A_COLLEAGUE = "665f0000000000000000b002";
const A_MANAGER = "665f0000000000000000b003";
const A_TENANT = "665f0000000000000000b004";

const OWNER_HASH = "the-owner-chose-this-hash";

let server: http.Server | undefined;
let base = "";
let managerBase = "";

beforeAll(async () => {
  const adminRoutes = (await import("@/routes/admin/index")).default;
  // Both mounts, because `CompanyUsers.Routes` is mounted under both and the rule has to hold on
  // each. Mounting only the one I happened to be thinking about is how a half-guard ships.
  const managerRoutes = (await import("@/routes/manager/Manager.Routes")).default;
  const app = express();
  app.use(express.json());
  app.use("/api/v1/admin", adminRoutes);
  app.use("/api/v1/manager", managerRoutes);
  server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}/api/v1/admin`;
  managerBase = `http://127.0.0.1:${port}/api/v1/manager`;
}, 180_000);
afterAll(() => server?.close());

beforeEach(() => {
  log.warnings = [];
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Dayax Holdings", currency: "USD", isActive: true });
  h.db.seed("user", { ...ADMIN, password: "admin-hash", isDeleted: false, isActive: true });
  h.db.seed("user", { ...MANAGER, password: "manager-hash", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B, companyId: C, name: "Dayax Tower", isDeleted: false });

  const user = (id: string, role: string, over: Record<string, unknown> = {}) =>
    h.db.seed("user", {
      id,
      email: `${id}@people.test`,
      name: "Before",
      password: role === "PROPERTY_OWNER" ? OWNER_HASH : "other-hash",
      role,
      companyId: C,
      isDeleted: false,
      isActive: true,
      twoFactorEnabled: false,
      lastLogin: null,
      ...over,
    });

  user(AN_OWNER, "PROPERTY_OWNER");
  user(A_COLLEAGUE, "ADMIN");
  user(A_MANAGER, "MANAGER");
  user(A_TENANT, "TENANT");
  h.db.seed("tenant", { id: "665f0000000000000000d001", companyId: C, userId: A_TENANT, displayName: "A Tenant", isDeleted: false });
});

interface Answer {
  status: number;
  body: any;
}

const put = async (userId: string, body: Record<string, unknown>, as: Caller = ADMIN): Promise<Answer> => {
  const res = await fetch(`${base}/users/${userId}`, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-test-user": JSON.stringify(as) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};

const putAsManager = async (userId: string, body: Record<string, unknown>): Promise<Answer> => {
  const res = await fetch(`${managerBase}/users/${userId}`, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-test-user": JSON.stringify(MANAGER) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};

const row = (id: string) => h.db.all("user").find((u) => u.id === id)!;

describe("PUT /admin/users/:userId - an owner's password", () => {
  it("PLANTED: the roles this file's callers act as are roles this system actually has", () => {
    /*
     * A review called this case vacuous - "built from the enum it checks against, it cannot fail".
     * Checked instead of argued: `role: "BUILDING_MANAGER"` was put back into MANAGER and this case
     * failed with `expected [...6 roles] to include 'BUILDING_MANAGER'`, then the file was restored
     * byte-identical. It cannot fail against TODAY'S fixtures, which is true of every green test;
     * it fails the moment one names a role this system does not have, which is the defect it is for
     * and the defect that shipped in two files yesterday.
     *
     * It has no entry in the plant runner on purpose: the thing that catches a made-up role is a
     * case, so a plant would have to break the case to prove the case, which proves nothing. Test
     * files are excluded from `tsconfig.json`, so typecheck has no opinion here either.
     */
    for (const caller of [ADMIN, MANAGER]) {
      expect(Object.values(UserRole), `${caller.name} acts as a role this system does not have`).toContain(caller.role);
    }
  });

  it("refuses a building manager the same way, on the other mount of the same routes", async () => {
    /*
     * `CompanyUsers.Routes` is mounted under /admin AND under /manager, and
     * `MANAGER_CREATABLE_ROLES` includes PROPERTY_OWNER - so a building manager could set an owner's
     * password too. I wrote in the first draft of this guard that only an ADMIN reaches this handler.
     * That was wrong, and this case is here so the next person does not have to find out by reading.
     */
    const answer = await putAsManager(AN_OWNER, { password: "a-password-i-chose" });

    expect(answer.status).toBe(403);
    expect(answer.body.code).toBe("OWNER_PASSWORD_FORBIDDEN");
    expect(row(AN_OWNER).password).toBe(OWNER_HASH);
  });

  it("refuses to set a property owner's password, and names the way that is allowed", async () => {
    const answer = await put(AN_OWNER, { password: "a-password-i-chose" });

    expect(answer.status).toBe(403);
    expect(answer.body.code).toBe("OWNER_PASSWORD_FORBIDDEN");
    // The refusal has to say what to do instead, or it reads as a broken screen: this capability was
    // replaced by the invitation, not withdrawn.
    expect(answer.body.error).toContain("invitation");
    expect(row(AN_OWNER).password).toBe(OWNER_HASH);
  });

  it("writes nothing else from a refused call", async () => {
    // A request that mixes a password with ordinary edits is refused WHOLE. Half-applying it would
    // leave the caller unsure which half landed, and would make the refusal look like a success.
    const answer = await put(AN_OWNER, { name: "After", phone: "+252610000000", password: "a-password-i-chose" });

    expect(answer.status).toBe(403);
    expect(row(AN_OWNER).name).toBe("Before");
    expect(row(AN_OWNER).phone).toBeFalsy();
    expect(row(AN_OWNER).password).toBe(OWNER_HASH);
    // Nothing was updated - and the only audit row is the refusal itself, never an UPDATE.
    const rows = h.db.all("auditLog").filter((a) => a.entityId === AN_OWNER);
    expect(rows.map((a) => a.action)).toEqual(["REFUSED"]);
  });

  it("records the refusal in the audit log, which is the log the owner reads", async () => {
    /*
     * A review's point, and it was right: question 5 objected to "no notice to the owner and an
     * audit row reading as an ordinary user update". A `logger.warn` nobody opens does not answer
     * that. The attempted password is in neither the row nor the log.
     */
    await put(AN_OWNER, { password: "a-password-i-chose" });

    const rows = h.db.all("auditLog");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe("REFUSED");
    expect(rows[0]!.entityId).toBe(AN_OWNER);
    expect(rows[0]!.userId).toBe(ADMIN.id);
    expect(JSON.stringify(rows[0])).not.toContain("a-password-i-chose");
  });

  it("refuses an owner's password before it checks whether the e-mail is free", async () => {
    /*
     * The guard used to sit next to the password hashing, below the e-mail-uniqueness query, so this
     * request answered "Email already in use" - a complaint about the wrong field, implying that a
     * free address would have let the password through. Both reviews found it. A guard belongs
     * before the work.
     */
    const answer = await put(AN_OWNER, { email: ADMIN.email, password: "a-password-i-chose" });

    expect(answer.status).toBe(403);
    expect(answer.body.code).toBe("OWNER_PASSWORD_FORBIDDEN");
    expect(row(AN_OWNER).password).toBe(OWNER_HASH);
  });

  it("refuses before it judges the password, so a weak one for an owner is still the owner answer", async () => {
    // Ordering matters: "Password must be at least 8 characters" would tell an administrator that a
    // longer one would work. It would not.
    const answer = await put(AN_OWNER, { password: "short" });

    expect(answer.status).toBe(403);
    expect(answer.body.code).toBe("OWNER_PASSWORD_FORBIDDEN");
  });

  it("refuses a password for a user being made an owner in the same call", async () => {
    // Otherwise the rule has a one-call exception and nobody can state it: promote, with a password
    // of my choosing, and the login is an owner's whose password I know.
    const answer = await put(A_TENANT, { role: UserRole.PROPERTY_OWNER, password: "a-password-i-chose" });

    expect(answer.status).toBe(403);
    expect(answer.body.code).toBe("OWNER_PASSWORD_FORBIDDEN");
    expect(row(A_TENANT).role).toBe("TENANT");
    expect(row(A_TENANT).password).toBe("other-hash");
  });

  it("refuses a password for an owner being moved off the role in the same call", async () => {
    // The owner is an owner when the request arrives. Reading only the role being assigned would let
    // one call do what the rule forbids: make them an administrator and set the password at once.
    const answer = await put(AN_OWNER, { role: UserRole.ADMIN, password: "a-password-i-chose" });

    expect(answer.status).toBe(403);
    expect(answer.body.code).toBe("OWNER_PASSWORD_FORBIDDEN");
    expect(row(AN_OWNER).role).toBe("PROPERTY_OWNER");
    expect(row(AN_OWNER).password).toBe(OWNER_HASH);
  });

  it("says in the log that it happened, because silence was the owner's objection", async () => {
    await put(AN_OWNER, { password: "a-password-i-chose" });

    const line = log.warnings.find((w) => w.includes(AN_OWNER));
    expect(line, "a refused takeover attempt left no trace").toBeDefined();
    expect(line).toContain(ADMIN.id);
    // The attempted password is not in the log. It may be one the administrator uses elsewhere.
    expect(log.warnings.join("\n")).not.toContain("a-password-i-chose");
  });

  it("still lets an administrator edit an owner's name, phone and switch", async () => {
    // The narrowing is about the password only. Taking the rest away would break the owners screen.
    const answer = await put(AN_OWNER, { name: "After", phone: "+252610000000", isActive: false });

    expect(answer.status).toBe(200);
    expect(row(AN_OWNER).name).toBe("After");
    expect(row(AN_OWNER).isActive).toBe(false);
    expect(row(AN_OWNER).password).toBe(OWNER_HASH);
  });

  it("still lets an administrator set a colleague administrator's password", async () => {
    const answer = await put(A_COLLEAGUE, { password: "a-password-i-chose" });

    expect(answer.status).toBe(200);
    expect(row(A_COLLEAGUE).password).not.toBe("other-hash");
  });

  it("still lets an administrator set a manager's password", async () => {
    const answer = await put(A_MANAGER, { password: "a-password-i-chose" });

    expect(answer.status).toBe(200);
    expect(row(A_MANAGER).password).not.toBe("other-hash");
  });

  it("treats an empty password as no password change, for an owner as for anyone", async () => {
    // `!!password` is what decides whether a password is written at all, and the guard reads the same
    // value. If the two ever disagree, one of them is wrong about what this request is.
    const answer = await put(AN_OWNER, { name: "After", password: "" });

    expect(answer.status).toBe(200);
    expect(row(AN_OWNER).name).toBe("After");
    expect(row(AN_OWNER).password).toBe(OWNER_HASH);
  });
});
