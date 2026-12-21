/**
 * THE ONE PLACE THE PASSWORD RULES ARE WRITTEN. Every route, form and script that sets a password reads them here.
 *
 * Two schemas, one length (the owner, 21 December 2026: at least 10 characters):
 *   passwordSchema      the length only: a password an administrator types for somebody else's new login;
 *   newPasswordSchema   the length, and an upper-case letter, a lower-case letter, a digit and a special character: a
 *                       password a person sets for their own login (change, reset, invitation, the first administrator).
 *
 * They are asked when a password is SET. Signing in asks only whether it is the right one, so a shorter password set
 * before still signs in. apps/web/lib/password-rules.ts holds the same length for the forms.
 */
import { z } from "zod";

export const PASSWORD_MIN = 10;
/** Also the longest password sign-in takes. */
export const PASSWORD_MAX = 100;
export const PASSWORD_TOO_SHORT = `Password must be at least ${PASSWORD_MIN} characters`;

export const passwordSchema = z.string().min(PASSWORD_MIN, PASSWORD_TOO_SHORT).max(PASSWORD_MAX, "Password is too long");

export const newPasswordSchema = passwordSchema
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character");

/** What `passwordSchema` says against a password outside a zod body; null when it may be set. */
export function passwordProblem(password: unknown): string | null {
  const parsed = passwordSchema.safeParse(password);
  return parsed.success ? null : parsed.error.issues[0].message;
}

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
