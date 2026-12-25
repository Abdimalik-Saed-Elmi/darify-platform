import type { Request } from "express";
import jwt from "jsonwebtoken";
import { isIP } from "net";
import { networkInterfaces } from "os";
import { JWT_Secret } from "./config";
import logger from "./logger";

/**
 * WHO A REQUEST IS COUNTED FOR. An office shares one internet address, and the web app's own server calls the API from
 * one address for everybody, so a limit by address alone stops people for what others did. A signed-in user is counted
 * alone, with a wider limit; everybody else is counted by address, as before. Sign-in has its own limits (route-limiters.ts).
 *
 * This runs before `authenticate`, so the token's signature is checked here: a made-up token must not get a count of
 * its own. Nothing else is decided here - a signed-out or switched-off user is still refused by `authenticate`.
 */
export const REQUEST_WINDOW_MS = 15 * 60 * 1000;
export const REQUESTS_PER_ADDRESS = 100;
/**
 * Refused tries at sign-in, a code or an invitation from one address in the window. Those that succeed are not counted:
 * a whole office signs in from one address in the morning. One login's own lock is stricter (sign-in-lock.ts: 5 tries).
 */
export const REFUSED_SIGN_INS_PER_ADDRESS = 50;
const REQUESTS_PER_USER = 1000;

/** API_REQUESTS_PER_USER, or 1000 when it is absent or not a number; 0 counts everybody by address. */
export function requestsPerUser(): number {
  const set = process.env.API_REQUESTS_PER_USER?.trim();
  return set && /^\d+$/.test(set) ? Number(set) : REQUESTS_PER_USER;
}

/**
 * THE VISITOR'S ADDRESS. The web app signs people in from its own server, so the API would see one address for everybody.
 * It says whose request it passes on in this header (apps/web/lib/visitor-address.ts), and is believed only when the
 * request comes from this very machine, where both run; from anywhere else the header is ignored, so nobody can choose
 * the address they are counted under.
 */
export const VISITOR_ADDRESS_HEADER = "x-visitor-address";
const plain = (address: string) => address.replace(/^::ffff:(?=\d+\.)/i, "");
const isThisMachine = (address: string) =>
  address === "::1" || address.startsWith("127.") || Object.values(networkInterfaces()).some((list) => list?.some((one) => one.address === address));

let warned = false;
export function visitorAddress(req: Request): string {
  const address = plain(req.ip ?? "");
  const passedOn = req.headers[VISITOR_ADDRESS_HEADER];
  if (typeof passedOn !== "string" || !isIP(passedOn)) return address;
  if (isThisMachine(address)) return plain(passedOn);
  if (!warned) {
    warned = true;
    logger.warn(`A request from ${address} named a visitor's address and was not believed. If that is the web app, it does not reach the API from this machine's own address, and everybody who signs in is counted together.`);
  }
  return address;
}

/** What the general limit leaves out: providers' webhooks and the settings screens. By the path only, never the query. */
export const notCounted = (req: Request) =>
  /^\/api\/v1\/(webhooks|admin\/settings|global\/settings)\//.test((req.originalUrl || "").split("?")[0]);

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
      return user ? `user:${user}` : visitorAddress(req);
    },
  };
}
