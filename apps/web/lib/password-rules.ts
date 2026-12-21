/**
 * The shortest password a form accepts for a new password: the API's own rule (apps/api/src/lib/password-rules.ts),
 * which is the one that decides. lib/password-rules.test.ts keeps the two the same. Signing in never asks it: a shorter
 * password set before still signs in.
 */
export const PASSWORD_MIN = 10;
export const PASSWORD_TOO_SHORT = `Password must be at least ${PASSWORD_MIN} characters`;
