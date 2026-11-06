import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { Prisma } from "@prisma/client";
import { StaffRole, UserRole } from "@prisma/client";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { blacklistAllUserTokens } from "@/lib/token-blacklist";
import {
  promoteUserToTenantIfNeeded,
  validateUserForTenantProfile,
} from "@/services/lease.service";
import { getCompanyOtpChannelAvailability } from "@/services/otp-delivery.service";
import { z } from "zod";
import {
  denyIfManagerBuildingDenied,
  managerVisibleUsersWhere,
} from "@/utils/manager-scope";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
// The one named platform -> core edge (Q4-14; ADR-019, ADR-041 amendments).
import {
  loginIdentityChanged,
  loginProfilesChanged,
  loginReleased,
} from "@/areas/core/person-identity.port";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/** Roles managed under company admin user CRUD (includes renters). */
const TENANT_ROLES: UserRole[] = [
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.PROPERTY_OWNER,
  UserRole.TENANT,
];

const MANAGER_CREATABLE_ROLES: UserRole[] = [
  UserRole.MANAGER,
  UserRole.PROPERTY_OWNER,
  UserRole.TENANT,
];

function rolesForRequest(req: Request): UserRole[] {
  return req.managerScope ? MANAGER_CREATABLE_ROLES : TENANT_ROLES;
}

function rejectManagerAdminRole(
  req: Request,
  res: Response,
  role: unknown,
): boolean {
  if (!req.managerScope) return false;
  if (role === UserRole.ADMIN || role === UserRole.GLOBAL_ADMIN) {
    res.status(403).json({
      success: false,
      error: "Building managers cannot create or assign Admin roles",
      code: "MANAGER_ADMIN_ROLE_FORBIDDEN",
    });
    return true;
  }
  return false;
}

function rejectAssignmentsOutsideScope(
  req: Request,
  res: Response,
  assignmentIds: string[],
): boolean {
  if (!req.managerScope) return false;
  const extra = assignmentIds.find(
    (id) => !req.managerScope!.buildingIds.includes(id),
  );
  if (extra) {
    denyIfManagerBuildingDenied(req, res, extra);
    return true;
  }
  return false;
}

function companyUsersWhere(
  req: Request,
  companyId: string,
  extra?: Prisma.UserWhereInput,
): Prisma.UserWhereInput {
  return {
    companyId,
    isDeleted: false,
    role: { in: rolesForRequest(req) },
    ...NOT_UTILITY_COMPANY_USER,
    ...(managerVisibleUsersWhere(req) ?? {}),
    ...(extra ?? {}),
  };
}

/** Exclude utility-company portal accounts (MongoDB may store field as unset). */
const NOT_UTILITY_COMPANY_USER: Prisma.UserWhereInput = {
  OR: [{ utilityCompanyId: { isSet: false } }, { utilityCompanyId: null }],
};

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = req.user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

async function assertBuildingInCompany(
  buildingId: string,
  companyId: string,
  res: Response,
): Promise<{ id: string; name: string } | null> {
  const building = await prisma.building.findFirst({
    where: { id: buildingId, companyId, isDeleted: false },
    select: { id: true, name: true },
  });
  if (!building) {
    res.status(404).json({ success: false, error: "Building not found" });
    return null;
  }
  return building;
}

const staffAssignmentListSelect = {
  where: {
    isDeleted: false,
    isActive: true,
    role: StaffRole.MANAGER,
  },
  select: {
    id: true,
    buildingId: true,
    role: true,
    building: { select: { id: true, name: true } },
  },
} as const;

function companyUserSelect(companyId: string) {
  return {
    id: true,
    name: true,
    email: true,
    role: true,
    phone: true,
    isActive: true,
    twoFactorEnabled: true,
    lastLogin: true,
    staffAssignments: staffAssignmentListSelect,
    createdAt: true,
    updatedAt: true,
    tenantProfiles: {
      where: { companyId, isDeleted: false },
      take: 1,
      select: {
        id: true,
        displayName: true,
        contactEmail: true,
        contactPhone: true,
      },
    },
  } as const;
}

type CompanyUserRecord = {
  tenantProfiles: Array<{
    id: string;
    displayName: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
  }>;
};

function mapCompanyUser<T extends CompanyUserRecord>(user: T) {
  const { tenantProfiles, ...rest } = user;
  return {
    ...rest,
    tenant: tenantProfiles[0] ?? null,
  };
}

async function assertTenantLinkable(
  tenantId: string,
  companyId: string,
  res: Response,
  currentUserId?: string,
): Promise<{ id: string; displayName: string | null } | null> {
  const tenant = await prisma.tenant.findFirst({
    where: { id: tenantId, companyId, isDeleted: false },
    select: { id: true, displayName: true, userId: true },
  });
  if (!tenant) {
    res.status(404).json({ success: false, error: "Tenant not found" });
    return null;
  }
  if (tenant.userId && tenant.userId !== currentUserId) {
    res.status(400).json({
      success: false,
      error: "This tenant is already linked to another user account",
    });
    return null;
  }
  return tenant;
}

async function linkUserToTenant(
  tx: Prisma.TransactionClient,
  params: { userId: string; tenantId: string; companyId: string },
): Promise<void> {
  await tx.tenant.updateMany({
    where: {
      companyId: params.companyId,
      userId: params.userId,
      id: { not: params.tenantId },
      isDeleted: false,
    },
    data: { userId: null },
  });
  await tx.tenant.update({
    where: { id: params.tenantId },
    data: { userId: params.userId },
  });
}

async function unlinkUserFromTenants(
  tx: Prisma.TransactionClient,
  userId: string,
  companyId: string,
): Promise<void> {
  await tx.tenant.updateMany({
    where: { companyId, userId, isDeleted: false },
    data: { userId: null },
  });
}

/** The Persons of every tenant profile that holds the login, deleted ones included (ADR-024, ADR-030). */
async function tenantProfilePersonIds(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<(string | null)[]> {
  const profiles = await tx.tenant.findMany({
    where: { userId },
    select: { personId: true },
  });
  return profiles.map((p) => p.personId);
}

async function syncManagerStaffAssignments(
  tx: Prisma.TransactionClient,
  params: { userId: string; companyId: string; buildingIds: string[] },
): Promise<void> {
  await tx.staffAssignment.updateMany({
    where: {
      userId: params.userId,
      companyId: params.companyId,
      role: StaffRole.MANAGER,
    },
    data: {
      isDeleted: true,
      isActive: false,
      endedAt: new Date(),
    },
  });
  for (const buildingId of params.buildingIds) {
    await tx.staffAssignment.upsert({
      where: {
        userId_buildingId_role: {
          userId: params.userId,
          buildingId,
          role: StaffRole.MANAGER,
        },
      },
      create: {
        companyId: params.companyId,
        userId: params.userId,
        buildingId,
        role: StaffRole.MANAGER,
        isActive: true,
        isDeleted: false,
      },
      update: {
        isActive: true,
        isDeleted: false,
        endedAt: null,
      },
    });
  }
}

async function deactivateManagerStaffAssignments(
  tx: Prisma.TransactionClient,
  userId: string,
  companyId: string,
): Promise<void> {
  await tx.staffAssignment.updateMany({
    where: {
      userId,
      companyId,
      role: StaffRole.MANAGER,
    },
    data: {
      isDeleted: true,
      isActive: false,
      endedAt: new Date(),
    },
  });
}

export const getCompanyUsers = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const users = await prisma.user.findMany({
      where: companyUsersWhere(req, companyId),
      select: companyUserSelect(companyId),
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({
      success: true,
      data: users.map(mapCompanyUser),
    });
  } catch (error) {
    logger.error("Error fetching company users:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch users",
    });
  }
};

export const getCompanyUserById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { userId } = req.params;

    const user = await prisma.user.findFirst({
      where: companyUsersWhere(req, companyId, { id: userId }),
      select: companyUserSelect(companyId),
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    return res.status(200).json({ success: true, data: mapCompanyUser(user) });
  } catch (error) {
    logger.error("Error fetching company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch user",
    });
  }
};

export const createCompanyUser = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { name, email, password, role, phone, assignments, tenantId } = req.body;

    if (!name || !email || !password || !role) {
      return res.status(400).json({
        success: false,
        error: "Name, email, password, and role are required",
      });
    }

    const userRole = role as UserRole;
    if (!rolesForRequest(req).includes(userRole)) {
      return res.status(400).json({
        success: false,
        error: `Invalid role. Must be one of: ${rolesForRequest(req).join(", ")}`,
      });
    }
    if (rejectManagerAdminRole(req, res, userRole)) return;

    const assignmentIds: string[] = Array.isArray(assignments)
      ? [...new Set(assignments.map((id: unknown) => String(id).trim()).filter(Boolean))]
      : [];

    if (userRole === UserRole.MANAGER && assignmentIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Managers require at least one building id in assignments[]",
      });
    }

    if (userRole !== UserRole.MANAGER && assignmentIds.length > 0) {
      return res.status(400).json({
        success: false,
        error: "assignments[] only applies to MANAGER users",
      });
    }

    const linkTenantId =
      tenantId !== undefined && tenantId !== null && String(tenantId).trim() !== ""
        ? String(tenantId).trim()
        : undefined;

    if (userRole === UserRole.TENANT && !linkTenantId) {
      return res.status(400).json({
        success: false,
        error: "Tenant users must be linked to a tenant profile (tenantId)",
      });
    }

    if (linkTenantId && userRole !== UserRole.TENANT) {
      return res.status(400).json({
        success: false,
        error: "tenantId only applies to TENANT users",
      });
    }

    if (linkTenantId) {
      const tenant = await assertTenantLinkable(linkTenantId, companyId, res);
      if (!tenant) return;
    }

    for (const bid of assignmentIds) {
      const building = await assertBuildingInCompany(bid, companyId, res);
      if (!building) return;
    }
    if (rejectAssignmentsOutsideScope(req, res, assignmentIds)) return;

    const existingUser = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase() },
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: "Email already registered",
      });
    }

    const staffRoles: UserRole[] = [
      UserRole.ADMIN,
      UserRole.MANAGER,
      UserRole.PROPERTY_OWNER,
    ];
    if (staffRoles.includes(userRole)) {
      try {
        await checkPlanLimit(companyId, "staff");
      } catch (e) {
        if (e instanceof PlanLimitError) {
          return res.status(403).json({
            success: false,
            error: e.message,
            code: e.code,
            limit: e.limit,
            current: e.current,
          });
        }
        throw e;
      }
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);

    const createdId = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: String(name),
          email: String(email).toLowerCase(),
          password: hashedPassword,
          role: userRole,
          phone: phone ? String(phone) : null,
          isActive: true,
          companyId,
          utilityCompanyId: null,
        },
        select: { id: true },
      });
      if (userRole === UserRole.MANAGER) {
        await syncManagerStaffAssignments(tx, {
          userId: user.id,
          companyId,
          buildingIds: assignmentIds,
        });
      }
      if (userRole === UserRole.TENANT && linkTenantId) {
        await validateUserForTenantProfile(user.id, companyId);
        await promoteUserToTenantIfNeeded(user.id, companyId, tx);
        await linkUserToTenant(tx, {
          userId: user.id,
          tenantId: linkTenantId,
          companyId,
        });
        await loginProfilesChanged(tx, user.id, await tenantProfilePersonIds(tx, user.id));
      }
      await loginIdentityChanged(tx, user.id);
      return user.id;
    });

    const user = await prisma.user.findFirst({
      where: { id: createdId },
      select: companyUserSelect(companyId),
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "USER",
      entityId: createdId,
      newData: {
        id: user!.id,
        name: user!.name,
        email: user!.email,
        role: user!.role,
        companyId,
        assignments: assignmentIds,
      },
      description: `Created ${user!.role} user for company`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: {
        assignments: assignmentIds,
        newUserRole: user!.role,
        tenantId: linkTenantId,
      },
    });

    return res.status(201).json({
      success: true,
      data: mapCompanyUser(user!),
      message: "User created successfully",
    });
  } catch (error) {
    logger.error("Error creating company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create user",
    });
  }
};

export const updateCompanyUser = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { userId } = req.params;
    const {
      name,
      phone,
      role,
      isActive,
      twoFactorEnabled,
      assignments,
      password,
      email,
      tenantId,
    } = req.body;

    if (userId === req.user?.id && (isActive === false || role)) {
      return res.status(400).json({
        success: false,
        error: "You cannot deactivate yourself or change your own role here",
      });
    }

    const user = await prisma.user.findFirst({
      where: companyUsersWhere(req, companyId, { id: userId }),
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    if (role !== undefined && rejectManagerAdminRole(req, res, role)) return;

    if (role !== undefined && !rolesForRequest(req).includes(role as UserRole)) {
      return res.status(400).json({
        success: false,
        error: `Invalid role. Must be one of: ${rolesForRequest(req).join(", ")}`,
      });
    }

    const assignmentIds: string[] | undefined =
      assignments !== undefined
        ? [
            ...new Set(
              Array.isArray(assignments)
                ? assignments.map((id: unknown) => String(id).trim()).filter(Boolean)
                : [],
            ),
          ]
        : undefined;

    const nextRole =
      role !== undefined ? (role as UserRole) : user.role;

    if (assignmentIds !== undefined && nextRole !== UserRole.MANAGER) {
      return res.status(400).json({
        success: false,
        error: "assignments[] only applies to MANAGER users",
      });
    }

    if (
      assignmentIds !== undefined &&
      nextRole === UserRole.MANAGER &&
      assignmentIds.length === 0
    ) {
      return res.status(400).json({
        success: false,
        error: "MANAGER users must have at least one building in assignments[]",
      });
    }

    if (
      role !== undefined &&
      role === UserRole.MANAGER &&
      user.role !== UserRole.MANAGER
    ) {
      if (!assignmentIds?.length) {
        return res.status(400).json({
          success: false,
          error:
            "When changing role to MANAGER, provide assignments[] with at least one building id",
        });
      }
    }

    if (assignmentIds !== undefined) {
      for (const bid of assignmentIds) {
        const b = await assertBuildingInCompany(String(bid), companyId, res);
        if (!b) return;
      }
      if (rejectAssignmentsOutsideScope(req, res, assignmentIds)) return;
      if (req.managerScope) {
        const existingAssignments = await prisma.staffAssignment.findMany({
          where: {
            userId,
            companyId,
            isDeleted: false,
            isActive: true,
            role: StaffRole.MANAGER,
          },
          select: { buildingId: true },
        });
        const outside = existingAssignments
          .map((a) => a.buildingId)
          .filter((id) => !req.managerScope!.buildingIds.includes(id));
        assignmentIds.push(...outside);
        assignmentIds.splice(
          0,
          assignmentIds.length,
          ...new Set(assignmentIds),
        );
      }
    }

    if (email !== undefined && email !== user.email) {
      const nextEmail = String(email).toLowerCase();
      const taken = await prisma.user.findFirst({
        where: { email: nextEmail, id: { not: userId } },
      });
      if (taken) {
        return res.status(400).json({
          success: false,
          error: "Email already in use",
        });
      }
    }

    const linkTenantId =
      tenantId !== undefined && tenantId !== null && String(tenantId).trim() !== ""
        ? String(tenantId).trim()
        : tenantId === null || tenantId === ""
          ? null
          : undefined;

    const existingTenantLink = await prisma.tenant.findFirst({
      where: { companyId, userId, isDeleted: false },
      select: { id: true },
    });

    if (nextRole === UserRole.TENANT && !linkTenantId && !existingTenantLink) {
      return res.status(400).json({
        success: false,
        error: "Tenant users must be linked to a tenant profile (tenantId)",
      });
    }

    if (linkTenantId && nextRole !== UserRole.TENANT) {
      return res.status(400).json({
        success: false,
        error: "tenantId only applies to TENANT users",
      });
    }

    if (linkTenantId) {
      const tenant = await assertTenantLinkable(
        linkTenantId,
        companyId,
        res,
        userId,
      );
      if (!tenant) return;
    }

    if (twoFactorEnabled === true) {
      const channels = await getCompanyOtpChannelAvailability(companyId);
      if (!channels.canEnable2FA) {
        return res.status(400).json({
          success: false,
          error:
            "Cannot enable two-factor authentication. Configure company email (Resend) or connect WhatsApp under Settings → Integrations first.",
          code: "OTP_CHANNEL_REQUIRED",
          data: channels,
        });
      }
      if (
        !channels.emailConfigured &&
        channels.whatsappConfigured &&
        !(phone !== undefined ? phone : user.phone)?.toString().trim()
      ) {
        return res.status(400).json({
          success: false,
          error:
            "WhatsApp is the only OTP channel configured, but this user has no phone number. Add a phone number or configure company email.",
          code: "OTP_PHONE_REQUIRED",
        });
      }
    }

    const isPasswordChange = !!password;
    let hashedPassword: string | undefined;
    if (password) {
      if (String(password).length < 8) {
        return res.status(400).json({
          success: false,
          error: "Password must be at least 8 characters",
        });
      }
      hashedPassword = await bcrypt.hash(String(password), 10);
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(name !== undefined && { name: String(name) }),
          ...(phone !== undefined && {
            phone: phone === null ? null : String(phone),
          }),
          ...(role !== undefined && { role: role as UserRole }),
          ...(isActive !== undefined && { isActive: Boolean(isActive) }),
          ...(twoFactorEnabled !== undefined && {
            twoFactorEnabled: Boolean(twoFactorEnabled),
          }),
          ...(email !== undefined && { email: String(email).toLowerCase() }),
          ...(hashedPassword && { password: hashedPassword }),
        },
      });

      const effectiveRole =
        role !== undefined ? (role as UserRole) : user.role;

      if (effectiveRole === UserRole.MANAGER && assignmentIds !== undefined) {
        await syncManagerStaffAssignments(tx, {
          userId,
          companyId,
          buildingIds: assignmentIds,
        });
      } else if (
        effectiveRole !== UserRole.MANAGER &&
        user.role === UserRole.MANAGER
      ) {
        await deactivateManagerStaffAssignments(tx, userId, companyId);
      } else if (
        effectiveRole === UserRole.MANAGER &&
        user.role === UserRole.MANAGER &&
        assignmentIds === undefined
      ) {
        /* keep existing assignments */
      }

      if (effectiveRole === UserRole.TENANT) {
        await validateUserForTenantProfile(userId, companyId);
        await promoteUserToTenantIfNeeded(userId, companyId, tx);
        if (linkTenantId) {
          await linkUserToTenant(tx, {
            userId,
            tenantId: linkTenantId,
            companyId,
          });
        }
        await loginProfilesChanged(tx, userId, await tenantProfilePersonIds(tx, userId));
      } else if (user.role === UserRole.TENANT) {
        await unlinkUserFromTenants(tx, userId, companyId);
        await loginReleased(tx, userId);
      }
      await loginIdentityChanged(tx, userId);
    });

    const updatedUser = await prisma.user.findFirst({
      where: { id: userId },
      select: companyUserSelect(companyId),
    });

    if (!updatedUser) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    if (isPasswordChange) {
      await blacklistAllUserTokens(userId);
    }

    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: userId,
      oldData: user,
      newData: updatedUser,
      description: `Updated user: ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { updatedFields: Object.keys(req.body) },
    });

    return res.status(200).json({
      success: true,
      data: mapCompanyUser(updatedUser!),
      message: "User updated successfully",
    });
  } catch (error) {
    logger.error("Error updating company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update user",
    });
  }
};

const toggleTwoFactorSchema = z.object({
  enabled: z.boolean(),
});

/**
 * PATCH /api/v1/admin/users/:userId/two-factor
 * Enable/disable 2FA for a company user.
 */
export const toggleCompanyUserTwoFactor = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { userId } = req.params;
    const parsed = toggleTwoFactorSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Body must include { enabled: boolean }",
        code: "VALIDATION_ERROR",
      });
    }

    const user = await prisma.user.findFirst({
      where: companyUsersWhere(req, companyId, { id: userId }),
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        twoFactorEnabled: true,
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    if (parsed.data.enabled) {
      const channels = await getCompanyOtpChannelAvailability(companyId);
      if (!channels.canEnable2FA) {
        return res.status(400).json({
          success: false,
          error:
            "Cannot enable two-factor authentication. Configure company email (Resend) or connect WhatsApp under Settings → Integrations first.",
          code: "OTP_CHANNEL_REQUIRED",
          data: channels,
        });
      }
      if (
        !channels.emailConfigured &&
        channels.whatsappConfigured &&
        !user.phone?.trim()
      ) {
        return res.status(400).json({
          success: false,
          error:
            "WhatsApp is the only OTP channel configured, but this user has no phone number. Add a phone number or configure company email.",
          code: "OTP_PHONE_REQUIRED",
        });
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { twoFactorEnabled: parsed.data.enabled },
      select: companyUserSelect(companyId),
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: userId,
      oldData: { twoFactorEnabled: user.twoFactorEnabled },
      newData: { twoFactorEnabled: parsed.data.enabled },
      description: `${parsed.data.enabled ? "Enabled" : "Disabled"} 2FA for ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { twoFactorEnabled: parsed.data.enabled },
    });

    return res.status(200).json({
      success: true,
      data: mapCompanyUser(updated),
      message: parsed.data.enabled
        ? "Two-factor authentication enabled"
        : "Two-factor authentication disabled",
    });
  } catch (error) {
    logger.error("Error toggling user 2FA:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update two-factor authentication",
    });
  }
};

const toggleStatusSchema = z.object({
  isActive: z.boolean(),
});

/**
 * PATCH /api/v1/admin/users/:userId/status
 * Toggle active/inactive for a company user.
 */
export const toggleCompanyUserStatus = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { userId } = req.params;
    const parsed = toggleStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Body must include { isActive: boolean }",
        code: "VALIDATION_ERROR",
      });
    }

    if (userId === req.user?.id && parsed.data.isActive === false) {
      return res.status(400).json({
        success: false,
        error: "You cannot deactivate your own account",
      });
    }

    const user = await prisma.user.findFirst({
      where: companyUsersWhere(req, companyId, { id: userId }),
      select: { id: true, email: true, isActive: true },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { isActive: parsed.data.isActive },
      select: companyUserSelect(companyId),
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: userId,
      oldData: { isActive: user.isActive },
      newData: { isActive: parsed.data.isActive },
      description: `${parsed.data.isActive ? "Activated" : "Deactivated"} user ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { isActive: parsed.data.isActive },
    });

    return res.status(200).json({
      success: true,
      data: mapCompanyUser(updated),
      message: parsed.data.isActive ? "User activated" : "User deactivated",
    });
  } catch (error) {
    logger.error("Error toggling user status:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update user status",
    });
  }
};

export const deleteCompanyUser = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { userId } = req.params;

    if (userId === req.user?.id) {
      return res.status(400).json({
        success: false,
        error: "You cannot delete your own account",
      });
    }

    const user = await prisma.user.findFirst({
      where: companyUsersWhere(req, companyId, { id: userId }),
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    await prisma.user.update({
      where: { id: userId },
      data: { isDeleted: true },
    });
    await loginIdentityChanged(prisma, userId);

    await createAuditLog({
      action: "DELETE",
      entityType: "USER",
      entityId: userId,
      oldData: user,
      description: `Deleted user: ${user.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { deletedUserEmail: user.email, deletedUserRole: user.role },
    });

    return res.status(200).json({
      success: true,
      message: "User deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete user",
    });
  }
};
