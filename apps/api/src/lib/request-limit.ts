import type { Request } from "express";
import jwt from "jsonwebtoken";
import { JWT_Secret } from "./config";

/**
 * WHO A REQUEST IS COUNTED FOR. An office shares one internet address, and the web app's own server calls the API from
 * one address for everybody, so a limit by address alone stops people for what others did. A signed-in user is counted
 * alone, with a wider limit; everybody else is counted by address, as before. Sign-in has its own limits (authRoutes.ts).
 *
 * This runs before `authenticate`, so the token's signature is checked here: a made-up token must not get a count of
 * its own. Nothing else is decided here - a signed-out or switched-off user is still refused by `authenticate`.
 */
export const REQUEST_WINDOW_MS = 15 * 60 * 1000;
export const REQUESTS_PER_ADDRESS = 100;
const REQUESTS_PER_USER = 1000;

/** API_REQUESTS_PER_USER, or 1000 when it is absent or not a number; 0 counts everybody by address. */
export function requestsPerUser(): number {
  const set = process.env.API_REQUESTS_PER_USER?.trim();
  return set && /^\d+$/.test(set) ? Number(set) : REQUESTS_PER_USER;
}

/** The user whose valid sign-in token the request carries, read where `authenticate` reads it; null for a visitor. */
function signedInUserId(req: Request): string | null {
  // cookie-parser runs after the limiter.
  const cookie = /(?:^|;\s*)auth_token=([^;]*)/.exec(req.headers.cookie ?? "")?.[1];
  const header = req.headers.authorization;
  const token = cookie || (header?.startsWith("Bearer ") ? header.slice(7) : "");
  if (!token || !JWT_Secret) return null;
  try {
    const claims = jwt.verify(token, JWT_Secret);
    // A token with a purpose only sets up the authenticator app: that person has not signed in yet.
    if (typeof claims === "string" || claims.purpose || typeof claims.id !== "string" || !claims.id) return null;
    return claims.id;
  } catch {
    return null;
  }
}

/** The two settings of the API's limiter; the user of a request is worked out once. */
export function requestLimit(perUser = requestsPerUser()) {
  const users = new WeakMap<Request, string | null>();
  const userOf = (req: Request) => {
    if (perUser === 0) return null;
    if (!users.has(req)) users.set(req, signedInUserId(req));
    return users.get(req) ?? null;
  };
  return {
    max: (req: Request) => (userOf(req) ? perUser : REQUESTS_PER_ADDRESS),
    keyGenerator: (req: Request) => {
      const user = userOf(req);
      return user ? `user:${user}` : (req.ip ?? "");
    },
  };
}
