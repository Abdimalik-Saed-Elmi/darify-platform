import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { confirmPasswordResetWithOtp } from "@/controller/settings/PasswordResetOtp.Controller";
import rateLimit from "express-rate-limit";

const router = Router();

/** One count for the three password routes. ADR-060: NestJS serves two of them, behind this same limiter (src/routes/nest/binders/sign-in.ts). */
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

/** Authenticated account settings */
router.use(authenticate);

// ADR-060: POST /reset-password and POST /password/request-otp are served by NestJS (src/platform/sign-in).
/** OTP-based password change (preferred) */
router.post("/password/confirm", passwordOtpLimiter, confirmPasswordResetWithOtp);

export default router;
