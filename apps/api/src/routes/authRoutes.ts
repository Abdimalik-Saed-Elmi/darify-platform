import { Router } from 'express';
import { 
  login, 
  logout, 
  getProfile, 
  refreshToken,
  checkAuth,
  verifyOTP
} from '../controller/auth/AuthController';
import { authenticate, optionalAuth } from '../middlewares/auth';
// Phase 6 (the owner, 15 November 2026): the invitation by which a new login sets its own password.
import { acceptInvitationRequest, checkInvitation } from '../controller/auth/InvitationController';
import rateLimit from 'express-rate-limit';
import { getRedisClient, isRedisConnected } from '../lib/redis';
import RedisStore from 'rate-limit-redis';

const authRouter = Router();

// Get Redis client for rate limiting
const redisClient = getRedisClient();

// Rate limiting for auth endpoints with Redis store
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 10;

const authLimiter = rateLimit({
  store: redisClient && isRedisConnected()
    ? new RedisStore({
        // @ts-ignore - rate-limit-redis types may be outdated
        client: redisClient,
        prefix: 'rl:auth:',
      } as any)
    : undefined, // Falls back to memory store
  windowMs: WINDOW_MS,
  max: MAX_ATTEMPTS,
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
    return req.path === '/health';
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

// Less strict rate limit for profile endpoints
const profileLimiter = rateLimit({
  store: redisClient && isRedisConnected()
    ? new RedisStore({
        // @ts-ignore - rate-limit-redis types may be outdated
        client: redisClient,
        prefix: 'rl:profile:',
      } as any)
    : undefined, // Falls back to memory store
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requests per IP per 15 minutes
  message: {
    success: false,
    error: 'Too many requests. Please try again later.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

// Public routes (no authentication required)
authRouter.post('/login', authLimiter, login);
authRouter.post('/verify-otp', authLimiter, verifyOTP);
authRouter.post('/logout', logout); // Logout can be called without auth for client cleanup

// Phase 6: both are public - the person holding the link has no login yet - and both are behind the
// same rate limit as sign-in, because a token in a URL is exactly what a guesser would hammer.
authRouter.get('/invitation/:token', authLimiter, checkInvitation);
authRouter.post('/invitation/:token/accept', authLimiter, acceptInvitationRequest);

// Protected routes (authentication required)
authRouter.get('/profile', authenticate, profileLimiter, getProfile);
authRouter.post('/refresh', authenticate, refreshToken);

// Auth check endpoint - optional authentication
// Will validate the token if present but won't fail if not
authRouter.get('/check', optionalAuth, checkAuth);

export default authRouter;
