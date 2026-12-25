import type { Request } from 'express';
import rateLimit from 'express-rate-limit';
import { getRedisClient, isRedisConnected } from './redis';
import RedisStore from 'rate-limit-redis';
import { REFUSED_SIGN_INS_PER_ADDRESS, REQUEST_WINDOW_MS, visitorAddress } from './request-limit';

/*
 * THE LIMITERS THAT BELONG TO SINGLE ROUTES: sign-in's, the profile's, a login's own password's and the reservation link's. The API's general limit,
 * which counts every request, is src/lib/request-limit.ts's.
 *
 * ADR-060: each limiter here is the only one of its kind. The routes that share it stand behind this same instance
 * (src/routes/nest/binders/sign-in.ts and reservations.ts): a second one would keep a second count.
 */

// Get Redis client for rate limiting
const redisClient = getRedisClient();

// Rate limiting for auth endpoints with Redis store
const WINDOW_MS = REQUEST_WINDOW_MS;
const MAX_ATTEMPTS = REFUSED_SIGN_INS_PER_ADDRESS;

// Sign-in, its codes and an invitation share it. The two routes of an invitation are public - the person holding the link has no
// login yet - and stand behind the same limit as sign-in, because a token in a URL is exactly what a guesser would hammer.
export const authLimiter = rateLimit({
  store: redisClient && isRedisConnected()
    ? new RedisStore({
        // @ts-ignore - rate-limit-redis types may be outdated
        client: redisClient,
        prefix: 'rl:auth:',
      } as any)
    : undefined, // Falls back to memory store
  windowMs: WINDOW_MS,
  max: MAX_ATTEMPTS,
  skipSuccessfulRequests: true,
  keyGenerator: visitorAddress,
  message: (req, res) => {
    // Calculate retry after in seconds based on window
    // The reset time is typically current time + window duration
    const retryAfter = Math.ceil(WINDOW_MS / 1000); // Convert to seconds
    
    return {
      success: false,
      error: 'Too many authentication attempts. Please try again later.',
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfter: retryAfter, // in seconds
      retryAfterFormatted: formatRetryAfter(retryAfter),
      maxAttempts: MAX_ATTEMPTS,
      windowMinutes: Math.floor(WINDOW_MS / 60000)
    };
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Don't count health checks
    return req.path === '/health' || req.path === '/health/ready';
  },
});

// Helper function to format retry after time
function formatRetryAfter(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} second${seconds !== 1 ? 's' : ''}`;
  } else if (seconds < 3600) {
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
  } else {
    const hours = Math.ceil(seconds / 3600);
    return `${hours} hour${hours !== 1 ? 's' : ''}`;
  }
}

// Whose count a limiter that stands after `authenticate` uses: the login's. The web app asks from its own server, so one address
// is every user of every Company. A request with no login is refused before it, so the address is only what is left if that ever changes.
const loginOrAddress = (req: Request): string => {
  const login = (req as { user?: { id?: string } }).user?.id;
  return login ? `user:${login}` : req.ip ?? '';
};

// GET /auth/profile, counted per login.
export const profileLimiter = rateLimit({
  store: redisClient && isRedisConnected()
    ? new RedisStore({
        // @ts-ignore - rate-limit-redis types may be outdated
        client: redisClient,
        prefix: 'rl:profile:',
      } as any)
    : undefined, // Falls back to memory store
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300, // 300 requests per login per 15 minutes
  keyGenerator: loginOrAddress,
  message: {
    success: false,
    error: 'Too many requests. Please try again later.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

/** One count for the three routes of a login's own password (src/routes/nest/binders/sign-in.ts), for each login. */
export const passwordOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20, // 20 requests per login per 15 minutes
  keyGenerator: loginOrAddress,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: "Too many password requests. Please try again later.",
    code: "RATE_LIMIT_EXCEEDED",
  },
});

/*
 * THE NAMED RESERVATION LINK'S PUBLIC PAGE (the owner, 18 November 2026, 15:25 section 1).
 * One GET, unauthenticated - the person holding the link is a prospect with no login - and a read:
 * there is no payment on the link and no public write of anything.
 *
 * ITS OWN LIMITER, AND WHY NOT `authLimiter`. `authLimiter` is 50 refused requests per 15 minutes per IP and
 * is shared with sign-in and OTP: a prospect refreshing this page would spend the budget that lets
 * the Company's own staff, behind the same office or carrier address, sign in. This one keeps its own
 * counter (`rl:reslink:`), so it can never cost anybody a sign-in, and sign-in attempts never cost a
 * prospect their page.
 *
 * THE NUMBER: 60 per 15 minutes per IP.
 *  - It is not what stops guessing. A token is 256 random bits; no request rate reaches it. The
 *    limiter is here so an unauthenticated route that reads four collections cannot be hammered.
 *  - Prospects on one mobile carrier commonly share an address (carrier-grade NAT), so the number has
 *    to carry several people at once, each opening the link and coming back to it: 60 is a dozen
 *    people looking five times each in a quarter of an hour.
 *  - It sits UNDER the global limiter (100 per 15 minutes per IP, src/index.ts), which counts these
 *    requests as well and stays the real ceiling for a shared address. So this page alone can never
 *    exhaust the global budget of an address - 40 of the 100 are always left for everything else
 *    behind it - and this limiter, with its own plain sentence, is the one a prospect meets first.
 */
export const RESERVATION_LINK_LIMIT = { windowMs: 15 * 60 * 1000, max: 60, prefix: 'rl:reslink:' } as const;

export const reservationLinkLimiter = rateLimit({
  store: redisClient && isRedisConnected()
    ? new RedisStore({
        // @ts-ignore - rate-limit-redis types may be outdated
        client: redisClient,
        prefix: RESERVATION_LINK_LIMIT.prefix,
      } as any)
    : undefined, // Falls back to memory store
  windowMs: RESERVATION_LINK_LIMIT.windowMs,
  max: RESERVATION_LINK_LIMIT.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many requests. Please wait a few minutes and open the link again.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});
