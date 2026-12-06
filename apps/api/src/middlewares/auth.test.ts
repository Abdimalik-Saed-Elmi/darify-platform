import { beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import type { NextFunction, Response } from "express";

/**
 * S4 (docs/findings/EXISTING-DEFECTS.md): optionalAuth (GET /auth/check) must
 * apply the same revoked-token and active-user checks as authenticate. A token
 * that fails them is treated as anonymous, never as a 401 (optional semantics).
 */

const SECRET = "test-secret-test-secret-test-secret-1234";
vi.mock("@/lib/config", () => ({ JWT_Secret: "test-secret-test-secret-test-secret-1234" }));

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { blacklistToken } from "@/lib/token-blacklist";
import { authenticate, optionalAuth, type AuthRequest } from "./auth";

function setup() {
  const db = new FakePrisma();
  holder.db = db as unknown as typeof holder.db;
  db.seed("company", { id: "c1", isActive: true, name: "Acme" });
  const base = { name: "U", role: "ADMIN", companyId: "c1", isDeleted: false };
  db.seed("user", { ...base, id: "active", email: "active@x", isActive: true });
  db.seed("user", { ...base, id: "inactive", email: "inactive@x", isActive: false });
  db.seed("user", { ...base, id: "deleted", email: "deleted@x", isActive: true, isDeleted: true });
  return db;
}

const tokenFor = (id: string) =>
  jwt.sign({ id, email: `${id}@x`, role: "ADMIN", companyId: "c1", nonce: Math.random() }, SECRET, {
    expiresIn: "1h",
  });

async function run(
  mw: (req: AuthRequest, res: Response, next: NextFunction) => Promise<void>,
  token?: string,
) {
  const req = {
    cookies: token ? { auth_token: token } : {},
    header: () => undefined,
  } as unknown as AuthRequest;
  const out: { status?: number; body?: any; next: boolean } = { next: false };
  const res = {
    status(code: number) {
      out.status = code;
      return this;
    },
    json(body: unknown) {
      out.body = body;
      return this;
    },
  } as unknown as Response;
  await mw(req, res, () => {
    out.next = true;
  });
  return { req, out };
}

beforeEach(() => {
  setup();
});

describe("S4: optionalAuth applies the blacklist and active-user checks", () => {
  it("no token: anonymous", async () => {
    const { req, out } = await run(optionalAuth);
    expect(out.next).toBe(true);
    expect(out.status).toBeUndefined();
    expect(req.user).toBeUndefined();
  });

  it("valid token for an active user: authenticated", async () => {
    const { req, out } = await run(optionalAuth, tokenFor("active"));
    expect(out.next).toBe(true);
    expect(req.user).toMatchObject({ id: "active", email: "active@x", role: "ADMIN", companyId: "c1" });
  });

  it("revoked (blacklisted) token: anonymous, not a 401", async () => {
    const token = tokenFor("active");
    await blacklistToken(token, "active");
    const { req, out } = await run(optionalAuth, token);
    expect(out.next).toBe(true);
    expect(out.status).toBeUndefined();
    expect(req.user).toBeUndefined();
  });

  it("inactive user: anonymous", async () => {
    const { req, out } = await run(optionalAuth, tokenFor("inactive"));
    expect(out.next).toBe(true);
    expect(out.status).toBeUndefined();
    expect(req.user).toBeUndefined();
  });

  it("deleted user: anonymous", async () => {
    const { req, out } = await run(optionalAuth, tokenFor("deleted"));
    expect(out.next).toBe(true);
    expect(req.user).toBeUndefined();
  });

  it("invalid token: anonymous", async () => {
    const { req, out } = await run(optionalAuth, "not-a-jwt");
    expect(out.next).toBe(true);
    expect(out.status).toBeUndefined();
    expect(req.user).toBeUndefined();
  });
});

describe("authenticate keeps its responses (shares the same checks)", () => {
  it("valid token: next() with the user", async () => {
    const { req, out } = await run(authenticate, tokenFor("active"));
    expect(out.next).toBe(true);
    expect(req.user).toMatchObject({ id: "active", buildingIds: [] });
    expect(req.companyAccess).toBeDefined();
  });

  it("revoked token: 401 TOKEN_REVOKED", async () => {
    const token = tokenFor("active");
    await blacklistToken(token, "active");
    const { out } = await run(authenticate, token);
    expect(out.next).toBe(false);
    expect(out.status).toBe(401);
    expect(out.body).toEqual({
      success: false,
      error: "Token has been revoked. Please login again.",
      code: "TOKEN_REVOKED",
    });
  });

  it("deleted user: 401 USER_NOT_FOUND", async () => {
    const { out } = await run(authenticate, tokenFor("deleted"));
    expect(out.status).toBe(401);
    expect(out.body).toEqual({ success: false, error: "Invalid token. User not found.", code: "USER_NOT_FOUND" });
  });

  it("inactive user: 403 USER_INACTIVE", async () => {
    const { out } = await run(authenticate, tokenFor("inactive"));
    expect(out.status).toBe(403);
    expect(out.body).toEqual({
      success: false,
      error: "Account is inactive. Contact your administrator.",
      code: "USER_INACTIVE",
    });
  });

  it("invalid token: 401 INVALID_TOKEN", async () => {
    const { out } = await run(authenticate, "not-a-jwt");
    expect(out.status).toBe(401);
    expect(out.body).toEqual({ success: false, error: "Invalid token.", code: "INVALID_TOKEN" });
  });

  // Issue #125 (owner ruling 6 Dec 2026): TokenExpiredError extends JsonWebTokenError, so the expired
  // branch must be tested first; before the fix an expired token answered INVALID_TOKEN.
  it("expired token: 401 TOKEN_EXPIRED", async () => {
    const expired = jwt.sign(
      { id: "active", email: "active@x", role: "ADMIN", companyId: "c1", exp: Math.floor(Date.now() / 1000) - 60 },
      SECRET,
    );
    const { out } = await run(authenticate, expired);
    expect(out.next).toBe(false);
    expect(out.status).toBe(401);
    expect(out.body).toEqual({
      success: false,
      error: "Token has expired. Please login again.",
      code: "TOKEN_EXPIRED",
    });
  });

  it("wrongly signed token: still 401 INVALID_TOKEN", async () => {
    const forged = jwt.sign({ id: "active", email: "active@x", role: "ADMIN", companyId: "c1" }, "another-secret-another-secret-12345", {
      expiresIn: "1h",
    });
    const { out } = await run(authenticate, forged);
    expect(out.status).toBe(401);
    expect(out.body).toEqual({ success: false, error: "Invalid token.", code: "INVALID_TOKEN" });
  });
});
