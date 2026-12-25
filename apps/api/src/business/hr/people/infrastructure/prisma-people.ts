import { Injectable } from "@nestjs/common";
import type { UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import { nextSession } from "@/lib/token-blacklist";
import { roleChangeEndsSessions } from "@/platform/authenticator-app/app-store";
import { keepAnAdministrator } from "@/platform/access/last-administrator";
import { hasDuplicateCompanyCode, hasDuplicateEmployeeCode, hasDuplicateEmployeeEmail, hasDuplicateEmployeeUserId } from "@/utils/validators";
import { checkPlanLimit, needsStaffSeat, PlanLimitError } from "@/utils/plan-limits";
import type { DesignationRow, DesignationsPort, EmployeeRow, StaffPort, StaffSeatRefusal, StaffView } from "../application/people";

/**
 * EmployeeController.ts's employeeSelect, unchanged: what every staff read and write answers. The login is named by its
 * id, email, isActive and lastLogin - never its password (proven on PostgreSQL by prisma-people.postgres.test.ts).
 */
export const EMPLOYEE_SELECT = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
  employeeCode: true,
  joiningDate: true,
  dateOfBirth: true,
  gender: true,
  address: true,
  emergencyContactName: true,
  emergencyContactPhone: true,
  bankName: true,
  bankAccountNumber: true,
  bankAccountName: true,
  loginEnabled: true,
  username: true,
  twoFactorEnabled: true,
  isActive: true,
  isDeleted: true,
  createdAt: true,
  updatedAt: true,
  designationId: true,
  designation: { select: { id: true, name: true, code: true } },
  userId: true,
  user: { select: { id: true, email: true, isActive: true, lastLogin: true } },
} as const;

/** A Company's designations (issue #214): DesignationController.ts's Prisma calls, unchanged. */
@Injectable()
export class PrismaDesignations implements DesignationsPort {
  async list(companyId: string, includeInactive: boolean): Promise<DesignationRow[]> {
    return prisma.designation.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { name: "asc" },
    });
  }
  async findLive(companyId: string, designationId: string): Promise<DesignationRow | null> {
    return prisma.designation.findFirst({ where: { id: designationId, companyId, isDeleted: false } });
  }
  async codeTaken(companyId: string, code: string | undefined, excludeId?: string): Promise<boolean> {
    return hasDuplicateCompanyCode(prisma.designation, companyId, code, excludeId);
  }
  async create(data: Record<string, unknown>): Promise<DesignationRow> {
    return prisma.designation.create({ data: data as never });
  }
  async update(designationId: string, data: Record<string, unknown>): Promise<DesignationRow> {
    return prisma.designation.update({ where: { id: designationId }, data });
  }
  async markDeleted(designationId: string): Promise<void> {
    await prisma.designation.update({ where: { id: designationId }, data: { isDeleted: true, isActive: false } });
  }
}

/** A Company's staff and their logins (issue #214): EmployeeController.ts's Prisma calls, unchanged. */
@Injectable()
export class PrismaStaff implements StaffPort {
  async list(companyId: string, includeInactive: boolean): Promise<StaffView[]> {
    return prisma.employee.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      select: EMPLOYEE_SELECT,
      orderBy: { fullName: "asc" },
    });
  }
  async findView(companyId: string, employeeId: string): Promise<StaffView | null> {
    return prisma.employee.findFirst({ where: { id: employeeId, companyId, isDeleted: false }, select: EMPLOYEE_SELECT });
  }
  async findLive(companyId: string, employeeId: string): Promise<EmployeeRow | null> {
    return prisma.employee.findFirst({ where: { id: employeeId, companyId, isDeleted: false } });
  }
  async emailTaken(companyId: string, email: string | null | undefined, excludeId?: string): Promise<boolean> {
    return hasDuplicateEmployeeEmail(prisma.employee, companyId, email, excludeId);
  }
  async codeTaken(companyId: string, employeeCode: string | null | undefined, excludeId?: string): Promise<boolean> {
    return hasDuplicateEmployeeCode(prisma.employee, companyId, employeeCode, excludeId);
  }
  async loginLinkedElsewhere(userId: string, excludeId?: string): Promise<boolean> {
    return hasDuplicateEmployeeUserId(prisma.employee, userId, excludeId);
  }
  needsStaffSeat(next: { loginEnabled: boolean; role: string }, previous?: { loginEnabled: boolean; role: string; userId?: string | null } | null): boolean {
    return needsStaffSeat(next, previous);
  }
  async staffSeatRefusal(companyId: string): Promise<StaffSeatRefusal | null> {
    try {
      await checkPlanLimit(companyId, "staff");
      return null;
    } catch (e) {
      if (e instanceof PlanLimitError) {
        return { message: e.message, code: e.code, limit: e.limit, current: e.current, planName: e.planName, requested: e.requested };
      }
      throw e;
    }
  }
  async createLogin(data: { companyId: string; email: string; name: string; password: string; role: string; isActive: boolean }): Promise<string> {
    const hashed = await bcrypt.hash(data.password, 10);
    const user = await prisma.user.create({
      data: {
        companyId: data.companyId,
        // As sign-in looks it up; the staff member's own e-mail stays as typed.
        email: data.email.trim().toLowerCase(),
        name: data.name,
        password: hashed,
        role: data.role as UserRole,
        isActive: data.isActive,
      },
    });
    return user.id;
  }
  async loginEmail(userId: string): Promise<string | null> {
    const login = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    return login?.email ?? null;
  }
  async updateLogin(userId: string, data: { name: string; role: string; isActive: boolean }, password?: string): Promise<void> {
    const hashed = password ? await bcrypt.hash(password, 10) : undefined;
    // A new password, the login switched off, or a role taken on or left that must use the authenticator app, ends
    // every session it had, as on the Company's user routes.
    const held = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    const ended = hashed || !data.isActive || roleChangeEndsSessions(held?.role, data.role) ? await nextSession(prisma, userId) : undefined;
    // Written out key by key, so that src/architecture/user-email-write-sites.ts can read that no email is among them.
    // Only while the role is still the one read above: one changed in between would need its sessions ended too, so
    // nothing is written and the edit fails.
    await prisma.$transaction(async (tx) => {
      await keepAnAdministrator(tx, userId, { role: data.role, isActive: data.isActive });
      await tx.user.update({
        where: { id: userId, ...(held ? { role: held.role } : {}) },
        data: {
          name: data.name,
          role: data.role as UserRole,
          isActive: data.isActive,
          isDeleted: false,
          ...(ended !== undefined ? { sessionVersion: ended } : {}),
          // A new password also unlocks the login.
          ...(hashed ? { password: hashed, failedSignIns: 0, signInLockedUntil: null } : {}),
        },
      });
    });
  }
  async retireLogin(userId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await keepAnAdministrator(tx, userId, { isDeleted: true });
      // Retired, the login's sessions end with it.
      await tx.user.update({ where: { id: userId }, data: { isActive: false, isDeleted: true, sessionVersion: await nextSession(tx, userId) } });
    });
  }
  async create(data: Record<string, unknown>): Promise<StaffView> {
    return prisma.employee.create({ data: data as never, select: EMPLOYEE_SELECT });
  }
  async update(employeeId: string, data: Record<string, unknown>): Promise<StaffView> {
    return prisma.employee.update({ where: { id: employeeId }, data, select: EMPLOYEE_SELECT });
  }
  async unlinkLogin(employeeId: string): Promise<StaffView> {
    return prisma.employee.update({ where: { id: employeeId }, data: { user: { disconnect: true } }, select: EMPLOYEE_SELECT });
  }
  async markDeleted(employeeId: string): Promise<void> {
    await prisma.employee.update({ where: { id: employeeId }, data: { isDeleted: true, isActive: false, loginEnabled: false } });
  }
}
