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
