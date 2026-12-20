/**
 * HRM PEOPLE (issue #214, P2-17, plan 03 slice 6): the rules of designations and staff that need no database.
 *
 * The routes moved from Express unchanged in behaviour (Phase 2 preserves Express behaviour). DesignationController.ts
 * and EmployeeController.ts held these as module constants; they are written here once, word for word.
 */

/** A staff login signs in by email, so the email is required only for a login. */
export const LOGIN_EMAIL_REQUIRED = "Email is required when login access is enabled";

/** createEmployee's 400, and syncEmployeeUser's throw (answered 500 by the handler's catch). */
export const PASSWORD_REQUIRED_FOR_LOGIN = "Password is required when login access is enabled";

/** updateEmployee's 400: login turned on for a staff member who has none, with no password. */
export const PASSWORD_REQUIRED_TO_ENABLE = "Password is required when enabling login access";

/** The login role a staff member gets when the body names none. */
export const DEFAULT_STAFF_USER_ROLE = "MANAGER";

/**
 * A staff member's login address does not move on a staff edit (owner ruling of 18 December 2026): the same answer, in
 * the same words, as the Company Users edit gives (CompanyUsers.Controller.ts, updateCompanyUser).
 */
export const EMAIL_IS_LOGIN_IDENTITY = {
  error:
    "This user's e-mail address is their login, and the address an invitation or a password reset is sent to, so it cannot be changed here. To move the account to a different address, deactivate this user and add the new address as a new user.",
  code: "EMAIL_IS_LOGIN_IDENTITY",
} as const;

const asAddress = (email: string | null) => (email ?? "").trim().toLowerCase();

/**
 * Does the e-mail an edit sent ask for another login address? Case and outer spaces aside, it does not when it is the
 * login's own address, nor when it is the one the staff member already has: the form sends the e-mail on every edit, and
 * an older staff member's may differ from their login's. null (a cleared e-mail) is compared like any other value.
 */
export function asksForAnotherLoginEmail(sent: string | null, stored: string | null, login: string): boolean {
  return asAddress(sent) !== asAddress(login) && asAddress(sent) !== asAddress(stored);
}

/** The role of a staff member and of the login made for them (a UserRole value). */
export type StaffRole = string;

/** Who the staff member's login is, as syncEmployeeUser was given it. */
export type StaffLoginParams = {
  loginEnabled: boolean;
  email: string | null;
  fullName: string;
  role: StaffRole;
  password?: string;
  isActive: boolean;
  existingUserId?: string | null;
};
