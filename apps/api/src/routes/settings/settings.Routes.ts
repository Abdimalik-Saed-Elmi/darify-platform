import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import rateLimit from "express-rate-limit";

const router = Router();

/** One count for the three password routes. ADR-060: NestJS serves them, behind this same limiter (src/routes/nest/binders/sign-in.ts). */
export const passwordOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: "Too many password requests. Please try again later.",
    code: "RATE_LIMIT_EXCEEDED",
  },
});

/** Nobody signed in is refused before a path that does not exist is answered 404. */
router.use(authenticate);

// ADR-060: every route of this mount is served by NestJS (src/platform/sign-in).

export default router;
