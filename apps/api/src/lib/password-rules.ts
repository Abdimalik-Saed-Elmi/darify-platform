/**
 * THE ONE PLACE THE PASSWORD RULES ARE WRITTEN (phase 6, 15 November 2026).
 *
 * They were written out in `PasswordResetOtp.Controller.ts` and nowhere else. The invitation by
 * which a new company's administrator sets their own password has to apply the same five rules, and
 * two copies of a security rule are two rules that drift. So the rules live here, and both paths
 * import them.
 *
 * The rules themselves are unchanged, character for character, from the reset path: at least eight
 * characters, an upper-case letter, a lower-case letter, a digit, a special character, at most 100.
 */
import { z } from "zod";

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 100;

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN, "Password must be at least 8 characters long")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character")
  .max(PASSWORD_MAX, "Password is too long");

/** The pair, with their equality, as both the reset and the invitation ask for it. */
export const passwordConfirmationSchema = z
  .object({
    newPassword: newPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New passwords do not match",
    path: ["confirmPassword"],
  });
