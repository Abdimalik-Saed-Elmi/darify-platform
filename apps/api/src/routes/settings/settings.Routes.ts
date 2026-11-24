import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { resetPassword } from "@/controller/settings/ResetPassword.Controller";
import {
  requestPasswordResetOtp,
  confirmPasswordResetWithOtp,
} from "@/controller/settings/PasswordResetOtp.Controller";
import rateLimit from "express-rate-limit";

const router = Router();

const passwordOtpLimiter = rateLimit({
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

/** Legacy: current password → new password (no OTP) */
router.post("/reset-password", passwordOtpLimiter, resetPassword);

/** OTP-based password change (preferred) */
router.post("/password/request-otp", passwordOtpLimiter, requestPasswordResetOtp);
router.post("/password/confirm", passwordOtpLimiter, confirmPasswordResetWithOtp);

export default router;
