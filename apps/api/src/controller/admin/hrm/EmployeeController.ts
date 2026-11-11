import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  employeeCreateSchema,
  employeeUpdateSchema,
} from "@/validation/admin/hrm/HrmValidation";
import { UserRole } from "@prisma/client";
import {
  employeeUniqueViolationMessage,
  hasDuplicateEmployeeCode,
  hasDuplicateEmployeeEmail,
  hasDuplicateEmployeeUserId,
  normalizeOptionalCode,
} from "@/utils/validators";
import {
  checkPlanLimit,
  needsStaffSeat,
  PlanLimitError,
} from "@/utils/plan-limits";

const DEFAULT_STAFF_USER_ROLE: UserRole = "MANAGER";

/** Staff logins sign in by email, so email is required only for a login. */
const LOGIN_EMAIL_REQUIRED = "Email is required when login access is enabled";

/**
 * An Employee with a staff login uses one of the Plan's staff-login seats,
 * exactly like a user created from Company Users. Responds 403 and returns
 * false when the Plan has no seat left.
 */
async function ensureStaffSeatAvailable(
  companyId: string,
  res: Response,
): Promise<boolean> {
  try {
    await checkPlanLimit(companyId, "staff");
    return true;
  } catch (e) {
    if (e instanceof PlanLimitError) {
      res.status(403).json({
        success: false,
        error: e.message,
        code: e.code,
        limit: e.limit,
        current: e.current,
      planName: e.planName,
      requested: e.requested,
      });
      return false;
    }
    throw e;
  }
}

const employeeSelect = {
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

async function syncEmployeeUser(
  companyId: string,
  employeeId: string,
  params: {
    loginEnabled: boolean;
    email: string | null;
    fullName: string;
    role: UserRole;
    password?: string;
    isActive: boolean;
    existingUserId?: string | null;
  },
): Promise<string | null> {
  if (!params.loginEnabled) {
    if (params.existingUserId) {
      await prisma.user.update({
        where: { id: params.existingUserId },
        data: { isActive: false, isDeleted: true },
      });
    }
    return null;
  }

  if (!params.password && !params.existingUserId) {
    throw new Error("Password is required when login access is enabled");
  }
  if (!params.email) {
    throw new Error(LOGIN_EMAIL_REQUIRED);
  }
  const email = params.email;

  if (params.existingUserId) {
    const data: Record<string, unknown> = {
      name: params.fullName,
      email,
      role: params.role,
      isActive: params.isActive,
      isDeleted: false,
    };
    if (params.password) {
      data.password = await bcrypt.hash(params.password, 10);
    }
    await prisma.user.update({
      where: { id: params.existingUserId },
      data,
    });
    return params.existingUserId;
  }

  const hashed = await bcrypt.hash(params.password!, 10);
  const user = await prisma.user.create({
    data: {
      companyId,
      email,
      name: params.fullName,
      password: hashed,
      role: params.role,
      isActive: params.isActive,
    },
  });
  return user.id;
}

export const listEmployees = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const includeInactive = req.query.includeInactive === "true";
    const rows = await prisma.employee.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      select: employeeSelect,
      orderBy: { fullName: "asc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing employees:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list staff" });
  }
};

export const getEmployeeById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.employee.findFirst({
      where: { id: req.params.employeeId, companyId, isDeleted: false },
      select: employeeSelect,
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Staff member not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching employee:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch staff member" });
  }
};

export const createEmployee = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = employeeCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const loginEnabled = parsed.data.loginEnabled ?? false;
    if (loginEnabled && !parsed.data.password) {
      return res.status(400).json({
        success: false,
        error: "Password is required when login access is enabled",
      });
    }

    const email = parsed.data.email ?? null;
    if (loginEnabled && !email) {
      return res
        .status(400)
        .json({ success: false, error: LOGIN_EMAIL_REQUIRED });
    }

    const employeeCode = normalizeOptionalCode(parsed.data.employeeCode);

    if (await hasDuplicateEmployeeEmail(prisma.employee, companyId, email)) {
      return res.status(409).json({
        success: false,
        error: "A staff member with this email already exists",
      });
    }

    if (
      await hasDuplicateEmployeeCode(
        prisma.employee,
        companyId,
        employeeCode,
      )
    ) {
      return res.status(409).json({
        success: false,
        error: "A staff member with this employee code already exists",
      });
    }

    let userId: string | undefined;
    const staffRole = (parsed.data.role ?? DEFAULT_STAFF_USER_ROLE) as UserRole;
    if (
      needsStaffSeat({ loginEnabled, role: staffRole }) &&
      !(await ensureStaffSeatAvailable(companyId, res))
    ) {
      return;
    }
    if (loginEnabled) {
      userId = await syncEmployeeUser(companyId, "", {
        loginEnabled: true,
        email,
        fullName: parsed.data.fullName,
        role: staffRole,
        password: parsed.data.password,
        isActive: parsed.data.isActive ?? true,
      }) ?? undefined;

      if (
        userId &&
        (await hasDuplicateEmployeeUserId(prisma.employee, userId))
      ) {
        return res.status(409).json({
          success: false,
          error: "This user account is already linked to another staff member",
        });
      }
    }

    const created = await prisma.employee.create({
      data: {
        companyId,
        fullName: parsed.data.fullName,
        email,
        phone: parsed.data.phone,
        ...(employeeCode !== undefined ? { employeeCode } : {}),
        role: staffRole,
        designationId: parsed.data.designationId ?? null,
        joiningDate: parsed.data.joiningDate ?? null,
        dateOfBirth: parsed.data.dateOfBirth ?? null,
        gender: parsed.data.gender ?? null,
        address: parsed.data.address,
        emergencyContactName: parsed.data.emergencyContactName,
        emergencyContactPhone: parsed.data.emergencyContactPhone,
        bankName: parsed.data.bankName,
        bankAccountNumber: parsed.data.bankAccountNumber,
        bankAccountName: parsed.data.bankAccountName,
        loginEnabled,
        username: parsed.data.username,
        twoFactorEnabled: parsed.data.twoFactorEnabled ?? false,
        isActive: parsed.data.isActive ?? true,
        ...(userId ? { userId } : {}),
      },
      select: employeeSelect,
    });

    return res
      .status(201)
      .json({ success: true, data: created, message: "Staff member created" });
  } catch (error) {
    logger.error("Error creating employee:", error);
    const uniqueMessage = employeeUniqueViolationMessage(error);
    if (uniqueMessage) {
      return res.status(409).json({ success: false, error: uniqueMessage });
    }
    const message =
      error instanceof Error ? error.message : "Failed to create staff member";
    return res.status(500).json({ success: false, error: message });
  }
};

export const updateEmployee = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = employeeUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.employee.findFirst({
      where: { id: req.params.employeeId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Staff member not found" });
    }

    const loginEnabled = parsed.data.loginEnabled ?? existing.loginEnabled;
    const password =
      parsed.data.password && parsed.data.password.length > 0
        ? parsed.data.password
        : undefined;

    if (loginEnabled && !password && !existing.userId) {
      return res.status(400).json({
        success: false,
        error: "Password is required when enabling login access",
      });
    }

    // undefined = not sent (keep current); null = cleared.
    const email =
      parsed.data.email !== undefined ? parsed.data.email : existing.email;
    if (loginEnabled && !email) {
      return res
        .status(400)
        .json({ success: false, error: LOGIN_EMAIL_REQUIRED });
    }
    if (
      await hasDuplicateEmployeeEmail(
        prisma.employee,
        companyId,
        email,
        existing.id,
      )
    ) {
      return res.status(409).json({
        success: false,
        error: "A staff member with this email already exists",
      });
    }

    let normalizedEmployeeCode: string | undefined;
    if (parsed.data.employeeCode !== undefined) {
      normalizedEmployeeCode = normalizeOptionalCode(parsed.data.employeeCode);
      if (
        await hasDuplicateEmployeeCode(
          prisma.employee,
          companyId,
          normalizedEmployeeCode,
          existing.id,
        )
      ) {
        return res.status(409).json({
          success: false,
          error: "A staff member with this employee code already exists",
        });
      }
    }

    const staffRole = (parsed.data.role ?? existing.role) as UserRole;
    if (
      needsStaffSeat(
        { loginEnabled, role: staffRole },
        {
          loginEnabled: existing.loginEnabled,
          role: existing.role,
          userId: existing.userId,
        },
      ) &&
      !(await ensureStaffSeatAvailable(companyId, res))
    ) {
      return;
    }
    const userId = await syncEmployeeUser(companyId, existing.id, {
      loginEnabled,
      email,
      fullName: parsed.data.fullName ?? existing.fullName,
      role: staffRole,
      password,
      isActive: parsed.data.isActive ?? existing.isActive,
      existingUserId: existing.userId,
    });

    if (
      userId &&
      (await hasDuplicateEmployeeUserId(prisma.employee, userId, existing.id))
    ) {
      return res.status(409).json({
        success: false,
        error: "This user account is already linked to another staff member",
      });
    }

    let updated = await prisma.employee.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.fullName !== undefined
          ? { fullName: parsed.data.fullName }
          : {}),
        ...(parsed.data.email !== undefined ? { email: parsed.data.email } : {}),
        ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
        ...(parsed.data.employeeCode !== undefined
          ? normalizedEmployeeCode !== undefined
            ? { employeeCode: normalizedEmployeeCode }
            : { employeeCode: null }
          : {}),
        ...(parsed.data.role !== undefined
          ? { role: parsed.data.role as UserRole }
          : {}),
        ...(parsed.data.designationId !== undefined
          ? { designationId: parsed.data.designationId }
          : {}),
        ...(parsed.data.joiningDate !== undefined
          ? { joiningDate: parsed.data.joiningDate }
          : {}),
        ...(parsed.data.dateOfBirth !== undefined
          ? { dateOfBirth: parsed.data.dateOfBirth }
          : {}),
        ...(parsed.data.gender !== undefined
          ? { gender: parsed.data.gender }
          : {}),
        ...(parsed.data.address !== undefined
          ? { address: parsed.data.address }
          : {}),
        ...(parsed.data.emergencyContactName !== undefined
          ? { emergencyContactName: parsed.data.emergencyContactName }
          : {}),
        ...(parsed.data.emergencyContactPhone !== undefined
          ? { emergencyContactPhone: parsed.data.emergencyContactPhone }
          : {}),
        ...(parsed.data.bankName !== undefined
          ? { bankName: parsed.data.bankName }
          : {}),
        ...(parsed.data.bankAccountNumber !== undefined
          ? { bankAccountNumber: parsed.data.bankAccountNumber }
          : {}),
        ...(parsed.data.bankAccountName !== undefined
          ? { bankAccountName: parsed.data.bankAccountName }
          : {}),
        loginEnabled,
        ...(userId ? { userId } : {}),
        ...(parsed.data.username !== undefined
          ? { username: parsed.data.username }
          : {}),
        ...(parsed.data.twoFactorEnabled !== undefined
          ? { twoFactorEnabled: parsed.data.twoFactorEnabled }
          : {}),
        ...(parsed.data.isActive !== undefined
          ? { isActive: parsed.data.isActive }
          : {}),
      },
      select: employeeSelect,
    });

    if (!userId && existing.userId) {
      updated = await prisma.employee.update({
        where: { id: existing.id },
        data: { user: { disconnect: true } },
        select: employeeSelect,
      });
    }

    return res
      .status(200)
      .json({ success: true, data: updated, message: "Staff member updated" });
  } catch (error) {
    logger.error("Error updating employee:", error);
    const uniqueMessage = employeeUniqueViolationMessage(error);
    if (uniqueMessage) {
      return res.status(409).json({ success: false, error: uniqueMessage });
    }
    const message =
      error instanceof Error ? error.message : "Failed to update staff member";
    return res.status(500).json({ success: false, error: message });
  }
};

export const deleteEmployee = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.employee.findFirst({
      where: { id: req.params.employeeId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Staff member not found" });
    }

    if (existing.userId) {
      await prisma.user.update({
        where: { id: existing.userId },
        data: { isActive: false, isDeleted: true },
      });
    }

    await prisma.employee.update({
      where: { id: existing.id },
      data: { isDeleted: true, isActive: false, loginEnabled: false },
    });

    return res.status(200).json({ success: true, message: "Staff member deleted" });
  } catch (error) {
    logger.error("Error deleting employee:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete staff member" });
  }
};
