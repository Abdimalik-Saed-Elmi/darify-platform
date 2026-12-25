import { LOGIN_EMAIL_REQUIRED, PASSWORD_REQUIRED_FOR_LOGIN, type StaffLoginParams, type StaffRole } from "../domain/people";

/**
 * THE APPLICATION PORTS OF HRM PEOPLE ON NESTJS (issue #214, P2-17): a Company's designations and its staff - the
 * ports the controller calls, which the module binds to its Prisma infrastructure.
 *
 * Phase 2 preserves Express behaviour: each handler's checks, in their order, are the presentation layer's (it is where
 * the Express handlers made them); every database call they made is one call of these ports. The one piece of logic
 * the handlers shared - syncEmployeeUser, which makes, edits or retires a staff member's login - is syncStaffLogin
 * below, branch for branch, its database calls the port's.
 *
 * NO TRANSACTION (plan 03 section 4 row 6, ruling 3 "two-row writes preserved"): a staff member with a login is two
 * rows written by two separate calls - the User (createLogin) and then the Employee (create) - exactly as
 * EmployeeController.ts wrote them. A failure between the two leaves the User; the comparator's partial-failure
 * scenario pins it.
 */

/** A Designation as the handlers answered it: the row's own columns. */
export type DesignationRow = { id: string } & Record<string, unknown>;

/** An Employee's own columns, as the edit and the delete read them back before they write. */
export type EmployeeRow = {
  id: string;
  fullName: string;
  email: string | null;
  loginEnabled: boolean;
  role: StaffRole;
  isActive: boolean;
  userId: string | null;
} & Record<string, unknown>;

/** A staff member as the handlers answered one: EmployeeController's employeeSelect (the login's id, email, isActive and lastLogin, never its password). */
export type StaffView = { id: string } & Record<string, unknown>;

/** checkPlanLimit's PlanLimitError, as the 403 names it (ADR-018). */
export type StaffSeatRefusal = {
  message: string;
  code: string;
  limit: number;
  current: number;
  planName: string | null;
  requested: number;
};

export interface DesignationsPort {
  /** findMany: the Company's live designations, active ones unless asked, by name. */
  list(companyId: string, includeInactive: boolean): Promise<DesignationRow[]>;
  /** findFirst: a live designation of the Company, or null. */
  findLive(companyId: string, designationId: string): Promise<DesignationRow | null>;
  /** hasDuplicateCompanyCode: a non-blank code another live designation of the Company holds. */
  codeTaken(companyId: string, code: string | undefined, excludeId?: string): Promise<boolean>;
  create(data: Record<string, unknown>): Promise<DesignationRow>;
  update(designationId: string, data: Record<string, unknown>): Promise<DesignationRow>;
  /** isDeleted true, isActive false: a designation is never removed. */
  markDeleted(designationId: string): Promise<void>;
}

export interface StaffPort {
  /** findMany with employeeSelect: the Company's live staff, active ones unless asked, by full name. */
  list(companyId: string, includeInactive: boolean): Promise<StaffView[]>;
  /** findFirst with employeeSelect, or null. */
  findView(companyId: string, employeeId: string): Promise<StaffView | null>;
  /** findFirst with no select: the row an edit or a delete starts from, or null. */
  findLive(companyId: string, employeeId: string): Promise<EmployeeRow | null>;
  /** hasDuplicateEmployeeEmail: a non-blank email another live staff member of the Company holds. */
  emailTaken(companyId: string, email: string | null | undefined, excludeId?: string): Promise<boolean>;
  /** hasDuplicateEmployeeCode: a non-blank employee code another live staff member of the Company holds. */
  codeTaken(companyId: string, employeeCode: string | null | undefined, excludeId?: string): Promise<boolean>;
  /** hasDuplicateEmployeeUserId: another live staff member (any Company) holds this login. */
  loginLinkedElsewhere(userId: string, excludeId?: string): Promise<boolean>;
  /**
   * needsStaffSeat (plan-limit-rules.ts, billing's): whether this login takes a NEW staff seat - a seat role (ADMIN,
   * MANAGER, PROPERTY_OWNER) with login access, that did not hold one before. Behind the port because hr may not read
   * billing (ADR-041(b): the plan-limit check becomes a platform port); EmployeeController.ts called it directly.
   */
  needsStaffSeat(next: { loginEnabled: boolean; role: string }, previous?: { loginEnabled: boolean; role: string; userId?: string | null } | null): boolean;
  /** checkPlanLimit(companyId, "staff"): null when a seat is free, the refusal when the Plan has none. Any other error throws. */
  staffSeatRefusal(companyId: string): Promise<StaffSeatRefusal | null>;
  /** bcrypt (10 rounds) of the password, then user.create: the new login's id. */
  createLogin(data: { companyId: string; email: string; name: string; password: string; role: StaffRole; isActive: boolean }): Promise<string>;
  /** The address the login signs in with, or null when there is no such User. */
  loginEmail(userId: string): Promise<string | null>;
  /** user.update of an existing login: name, role, isActive, isDeleted false, and a new bcrypt hash when a password is given. Never its email.
   *  Throws LastAdministratorRefused when its Company would have no active administrator left; so does retireLogin. */
  updateLogin(userId: string, data: { name: string; role: StaffRole; isActive: boolean }, password?: string): Promise<void>;
  /** user.update: isActive false, isDeleted true. The login is never removed. */
  retireLogin(userId: string): Promise<void>;
  /** employee.create with employeeSelect. */
  create(data: Record<string, unknown>): Promise<StaffView>;
  /** employee.update with employeeSelect. */
  update(employeeId: string, data: Record<string, unknown>): Promise<StaffView>;
  /** employee.update { user: { disconnect: true } } with employeeSelect. */
  unlinkLogin(employeeId: string): Promise<StaffView>;
  /** isDeleted true, isActive false, loginEnabled false: a staff member is never removed. */
  markDeleted(employeeId: string): Promise<void>;
}

export const DESIGNATIONS = Symbol("HR_DESIGNATIONS");
export const STAFF = Symbol("HR_STAFF");

/**
 * EmployeeController's syncEmployeeUser: no login -> retire the one there was (if any), null; an existing login -> edit
 * it (a new hash only with a password), its id; a new login with no password or no email -> throw (the handler's catch
 * answers 500 with the message); else -> a new login, its id.
 * The address is set when the login is made and an edit never writes it (owner ruling of 18 December 2026; the handler
 * refuses an edit that asks for another one).
 */
export async function syncStaffLogin(store: StaffPort, companyId: string, params: StaffLoginParams): Promise<string | null> {
  if (!params.loginEnabled) {
    if (params.existingUserId) {
      await store.retireLogin(params.existingUserId);
    }
    return null;
  }

  if (params.existingUserId) {
    await store.updateLogin(params.existingUserId, { name: params.fullName, role: params.role, isActive: params.isActive }, params.password);
    return params.existingUserId;
  }

  if (!params.password) {
    throw new Error(PASSWORD_REQUIRED_FOR_LOGIN);
  }
  if (!params.email) {
    throw new Error(LOGIN_EMAIL_REQUIRED);
  }

  return store.createLogin({ companyId, email: params.email, name: params.fullName, password: params.password, role: params.role, isActive: params.isActive });
}
