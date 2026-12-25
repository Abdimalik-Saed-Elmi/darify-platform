import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import type { Prisma } from "@prisma/client";
import { StaffRole, UserRole } from "@prisma/client";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { nextSession } from "@/lib/token-blacklist";
import { roleChangeEndsSessions } from "@/platform/authenticator-app/app-store";
import { EMAIL_ALREADY_REGISTERED, isLoginEmailTaken } from "@/lib/login-email";
import {
  promoteUserToTenantIfNeeded,
  validateUserForTenantProfile,
} from "@/services/lease.service";
import { getCompanyOtpChannelAvailability } from "@/services/otp-delivery.service";
import { z } from "zod";
import {
  denyIfManagerBuildingDenied,
  denyIfManagerOwnerLogin,
  denyIfManagerStaffLogin,
  denyIfManagerTenantDenied,
  managerVisibleUsersWhere,
} from "@/utils/manager-scope";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
import {
  mayResetPasswordFor,
  PASSWORD_RESET_REFUSED,
  passwordResetRefusal,
} from "@/platform/access/password-reset-roles";
import { answeredLastAdministrator, keepAnAdministrator } from "@/platform/access/last-administrator";
import { passwordProblem } from "@/lib/password-rules";
import { isLocked } from "@/lib/sign-in-lock";
import { RESET_OWN_APP, RESET_TARGET_SELECT, resetApp } from "@/platform/authenticator-app/app-reset";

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

/** On the manager mount, a staff role (administrator or manager) is neither given to a login nor made with one. */
function rejectManagerAdminRole(
  req: Request,
  res: Response,
  role: unknown,
): boolean {
  return denyIfManagerStaffLogin(req, res, role);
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

/** Exclude utility-company portal accounts (MongoDB may store field as unset). On PostgreSQL `isSet`
 *  does not exist and refused the whole query (500); the measured arm is `{ utilityCompanyId: null }`. */
const NOT_UTILITY_COMPANY_USER: Prisma.UserWhereInput = {
  OR: nullOrUnsetArms("utilityCompanyId", "User") as Prisma.UserWhereInput[],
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

/**
 * A login as the list and the one read answer it. To a manager, another login's Buildings are only those he manages himself; his
 * own are all there, and an administrator gets every one.
 */
function companyUserFor<T extends CompanyUserRecord & { id: string; staffAssignments: Array<{ buildingId: string }> }>(req: Request, user: T) {
  const answer = mapCompanyUser(user);
  const his = req.managerScope?.buildingIds;
  if (!his || user.id === req.user?.id) return answer;
  return { ...answer, staffAssignments: user.staffAssignments.filter((a) => his.includes(a.buildingId)) };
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
  /*
   * Find, then update or create - not an upsert. On PostgreSQL the (user, Building, role) rule is a PARTIAL unique index
   * (live rows only), which an upsert cannot name (PostgreSQL refuses one, 42P10). The row ended just above is brought back
   * where there is one, so a Building given back keeps its one row; otherwise a row is made. Inside the caller's
   * transaction, so a second request for the same login meets the index and is refused, never a second live row.
   */
  for (const buildingId of params.buildingIds) {
    const held = await tx.staffAssignment.findFirst({
      where: { userId: params.userId, buildingId, role: StaffRole.MANAGER },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (held) {
      await tx.staffAssignment.update({
        where: { id: held.id },
        data: { isActive: true, isDeleted: false, endedAt: null },
      });
    } else {
      await tx.staffAssignment.create({
        data: {
          companyId: params.companyId,
          userId: params.userId,
          buildingId,
          role: StaffRole.MANAGER,
          isActive: true,
          isDeleted: false,
        },
      });
    }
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
      data: users.map((user) => companyUserFor(req, user)),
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

    return res.status(200).json({ success: true, data: companyUserFor(req, user) });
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

    const { name, password, role, phone, assignments, tenantId } = req.body;
    // A login's address is stored as sign-in looks it up: lower case, no outer spaces.
    const email = String(req.body.email ?? "").trim().toLowerCase();

    if (!name || !email || !password || !role) {
      return res.status(400).json({
        success: false,
        error: "Name, email, password, and role are required",
      });
    }

    const userRole = role as UserRole;
    // A permission question first: a manager asking for a staff login is refused whatever else the body holds.
    if (rejectManagerAdminRole(req, res, userRole)) return;
    if (!rolesForRequest(req).includes(userRole)) {
      return res.status(400).json({
        success: false,
        error: `Invalid role. Must be one of: ${rolesForRequest(req).join(", ")}`,
      });
    }

    const assignmentIds: string[] = Array.isArray(assignments)
      ? [...new Set(assignments.map((id: unknown) => String(id).trim()).filter(Boolean))]
      : [];

    const passwordRefusal = passwordProblem(String(password));
    if (passwordRefusal) return res.status(400).json({ success: false, error: passwordRefusal });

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
      // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
      if (await denyIfManagerTenantDenied(req, res, linkTenantId)) return;
    }

    for (const bid of assignmentIds) {
      const building = await assertBuildingInCompany(bid, companyId, res);
      if (!building) return;
    }
    if (rejectAssignmentsOutsideScope(req, res, assignmentIds)) return;

    const existingUser = await prisma.user.findUnique({
      where: { email },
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
          planName: e.planName,
          requested: e.requested,
          });
        }
        throw e;
      }
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);

    let createdId: string;
    try {
    createdId = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: String(name),
          email,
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
        // On the transaction: the login made just above is not visible outside it yet.
        await validateUserForTenantProfile(user.id, companyId, tx);
        await promoteUserToTenantIfNeeded(user.id, companyId, tx);
        await linkUserToTenant(tx, {
          userId: user.id,
          tenantId: linkTenantId,
          companyId,
        });
      }
      return user.id;
    });
    } catch (e) {
      // Another request registered the address between the check above and this write.
      if (isLoginEmailTaken(e)) return res.status(400).json({ success: false, error: EMAIL_ALREADY_REGISTERED });
      throw e;
    }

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
    if (denyIfManagerOwnerLogin(req, res, user.role)) return;
    if (denyIfManagerStaffLogin(req, res, user.role)) return;

    /*
     * ITEM 4 (the owner, 23 November 2026, 22:35): an administrator may not set a password for a user
     * whose money this system holds. Closing the e-mail door removed the quiet takeover - move the
     * address, ask for an invitation; this closes the loud one - set the password and sign in. The
     * audit row said a password was reset. It did not say who then acted as that person.
     *
     * Checked against the STORED role, not the role in the body: a request that also changed the role
     * must not be able to buy itself the reset by renaming the user first.
     *
     * AND IT RUNS HERE, before the body-shape validation below, because a permission question is not
     * contingent on the rest of the request being well formed. Placed after them it was: a TENANT
     * with no tenant-profile link answered 400 "Tenant users must be linked to a tenant profile",
     * and a role change needing assignments answered 400 too - so the password refusal depended on
     * which other field happened to be wrong first.
     */
    if (password && !mayResetPasswordFor(user.role)) {
      return res.status(403).json({
        success: false,
        error: passwordResetRefusal(user.role),
        code: PASSWORD_RESET_REFUSED,
      });
    }

    if (role !== undefined && rejectManagerAdminRole(req, res, role)) return;

    // Only a real true or false switches a login on or off.
    if (isActive !== undefined && typeof isActive !== "boolean") {
      return res.status(400).json({ success: false, error: "isActive must be true or false" });
    }
    // And only a real true or false switches its second sign-in step on or off.
    if (twoFactorEnabled !== undefined && typeof twoFactorEnabled !== "boolean") {
      return res.status(400).json({ success: false, error: "twoFactorEnabled must be true or false" });
    }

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

    /*
     * THE ADDRESS IS THE LOGIN IDENTITY, SO NOBODY MOVES IT FROM HERE.
     *
     * THIS IS THE ROUTE THE OWNER ACTUALLY NAMED, and I told him on 23 November that it did not
     * exist. His item was "the owner's e-mail writable by an administrator - same family as the
     * invitation link: close it." I swept the API, concluded the owner's address was not writable,
     * closed the service-provider route instead, and wrote in a commit message that "exactly ONE"
     * route writes an address. A second reviewer found this one in minutes.
     *
     * It was reachable the whole time: PUT /api/v1/admin/users/:userId, behind
     * authorize(UserRole.ADMIN), scoped by companyUsersWhere to TENANT_ROLES - which INCLUDES
     * PROPERTY_OWNER. So a company administrator could move a property owner's login address in one
     * request. Through the manager mount the same handler serves MANAGER_CREATABLE_ROLES, which also
     * includes PROPERTY_OWNER, so a building manager could do it too.
     *
     * HOW THE SWEEP MISSED IT, because the method matters more than the apology. I searched the
     * `user.update` data blocks for an `email` key anchored at the start of a line. Here the write is
     * `...(email !== undefined && { email: ... })`, where `email:` sits mid-line after `&& {`, so the
     * anchor skipped it; and a sibling in the global controller passes a whole validated body object
     * as `data`, where no literal `email` appears at all. Then I reported the result as "all 34 call
     * sites". That is L-50 again, verbatim: "Four from memory out of 109 is not a check, it is a
     * sample - and I presented it as a check." A regex over source is a sample too.
     *
     * REFUSED ON THE CHANGE, NOT ON THE FIELD. The user edit screen pre-fills the form and sends
     * `email` on every edit, so refusing the field would 400 an administrator who only wanted to fix
     * a phone number. BOTH SIDES ARE LOWER-CASED: this comparison used to be `email !== user.email`
     * with no normalisation at all, and `User.email` is a plain `@unique` column that several live
     * routes write in whatever case was typed - so a stored `Ahmed@X` would otherwise have locked
     * that user out of every future edit, which is the same failure in a new place.
     *
     * The duplicate-address check that stood here is gone with the write it guarded; a changed
     * address no longer reaches the database, so there is nothing left to collide.
     */
    const sentEmail = email === undefined ? undefined : String(email).trim().toLowerCase();
    if (sentEmail !== undefined && sentEmail !== String(user.email).toLowerCase()) {
      return res.status(409).json({
        success: false,
        error:
          "This user's e-mail address is their login, and the address an invitation or a password reset is sent to, so it cannot be changed here. To move the account to a different address, deactivate this user and add the new address as a new user.",
        code: "EMAIL_IS_LOGIN_IDENTITY",
      });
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
      // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
      if (await denyIfManagerTenantDenied(req, res, linkTenantId)) return;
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

    let hashedPassword: string | undefined;
    if (password) {
      const problem = passwordProblem(String(password));
      if (problem) return res.status(400).json({ success: false, error: problem });
      hashedPassword = await bcrypt.hash(String(password), 10);
    }

    await prisma.$transaction(async (tx) => {
      await keepAnAdministrator(tx, userId, { role: role as string | undefined, isActive });
      await tx.user.update({
        // Only while the role is still the one read above, which decides below whether the sessions end.
        where: { id: userId, role: user.role },
        data: {
          ...(name !== undefined && { name: String(name) }),
          ...(phone !== undefined && {
            phone: phone === null ? null : String(phone),
          }),
          ...(role !== undefined && { role: role as UserRole }),
          ...(isActive !== undefined && { isActive }),
          ...(twoFactorEnabled !== undefined && { twoFactorEnabled }),
          // No `email`. The refusal above means a changed address never reaches this point, and an
          // unchanged one has nothing to write. Writing it anyway would tell the next reader the
          // address is editable here, which is how this route stayed open while I reported it shut.
          ...(hashedPassword && { password: hashedPassword, failedSignIns: 0, signInLockedUntil: null }),
          // A new password, the login switched off, or a role taken on or left that must use the authenticator app,
          // ends every session it had, in this same write.
          ...((hashedPassword || isActive === false || roleChangeEndsSessions(user.role, role === undefined ? undefined : String(role))) && {
            sessionVersion: await nextSession(tx, userId),
          }),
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
        await validateUserForTenantProfile(userId, companyId, tx);
        await promoteUserToTenantIfNeeded(userId, companyId, tx);
        if (linkTenantId) {
          await linkUserToTenant(tx, {
            userId,
            tenantId: linkTenantId,
            companyId,
          });
        }
      } else if (user.role === UserRole.TENANT) {
        await unlinkUserFromTenants(tx, userId, companyId);
      }
    });

    const updatedUser = await prisma.user.findFirst({
      where: { id: userId },
      select: companyUserSelect(companyId),
    });

    if (!updatedUser) {
      return res.status(404).json({ success: false, error: "User not found" });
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
    if (answeredLastAdministrator(error, res)) return;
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
        role: true,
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
    if (denyIfManagerOwnerLogin(req, res, user.role)) return;
    if (denyIfManagerStaffLogin(req, res, user.role)) return;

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
      select: { id: true, role: true, email: true, isActive: true },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }
    if (denyIfManagerOwnerLogin(req, res, user.role)) return;
    if (denyIfManagerStaffLogin(req, res, user.role)) return;

    const updated = await prisma.$transaction(async (tx) => {
      await keepAnAdministrator(tx, userId, { isActive: parsed.data.isActive });
      return tx.user.update({
        where: { id: userId },
        // Switched off, the login's sessions end: switching it on again does not bring them back.
        data: { isActive: parsed.data.isActive, ...(!parsed.data.isActive && { sessionVersion: await nextSession(tx, userId) }) },
        select: companyUserSelect(companyId),
      });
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
    if (answeredLastAdministrator(error, res)) return;
    logger.error("Error toggling user status:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update user status",
    });
  }
};

/**
 * PATCH /api/v1/admin/users/:userId/unlock
 * Ends the lock after wrong passwords (src/lib/sign-in-lock.ts) and the count of wrong tries, for a login this
 * administrator manages; on the manager mount, the same logins a manager may switch off. Its sessions are not touched.
 */
export const unlockCompanyUser = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { userId } = req.params;
    const user = await prisma.user.findFirst({
      where: companyUsersWhere(req, companyId, { id: userId }),
      select: { id: true, role: true, email: true, failedSignIns: true, signInLockedUntil: true },
    });
    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }
    if (denyIfManagerOwnerLogin(req, res, user.role)) return;
    if (denyIfManagerStaffLogin(req, res, user.role)) return;

    const wasLocked = isLocked(user);
    await prisma.user.update({ where: { id: userId }, data: { failedSignIns: 0, signInLockedUntil: null } });

    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: userId,
      oldData: { failedSignIns: user.failedSignIns ?? 0, signInLockedUntil: user.signInLockedUntil ?? null },
      newData: { failedSignIns: 0, signInLockedUntil: null },
      description: `Unlocked sign-in for ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { wasLocked },
    });

    return res.status(200).json({
      success: true,
      data: { id: userId, wasLocked },
      message: wasLocked ? "Sign-in unlocked" : "Sign-in was not locked; the count of wrong tries is cleared",
    });
  } catch (error) {
    logger.error("Error unlocking user sign-in:", error);
    return res.status(500).json({ success: false, error: "Failed to unlock sign-in" });
  }
};

/**
 * PATCH /api/v1/admin/users/:userId/reset-app
 * A lost phone: resets the authenticator app of a login of this Company, never one's own, and ends its sessions
 * (src/platform/authenticator-app/app-reset.ts). Never on the manager mount: a manager resets nobody's app.
 */
export const resetCompanyUserApp = async (req: Request, res: Response) => {
  try {
    if (req.managerScope) {
      return res.status(403).json({ success: false, error: "A manager does not reset anybody's authenticator app. An administrator of the Company does.", code: "INSUFFICIENT_PERMISSIONS" });
    }
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { userId } = req.params;
    if (userId === req.user?.id) return res.status(403).json({ success: false, error: RESET_OWN_APP, code: "RESET_OWN_APP" });
    const user = await prisma.user.findFirst({ where: companyUsersWhere(req, companyId, { id: userId }), select: RESET_TARGET_SELECT });
    if (!user) return res.status(404).json({ success: false, error: "User not found" });
    const done = await resetApp(req, user);
    return res.status(200).json({
      success: true,
      data: done,
      message: done.hadApp ? "The authenticator app is reset; the login sets up a new one at its next sign-in" : "The login had no authenticator app; its sessions are ended",
    });
  } catch (error) {
    logger.error("Error resetting a login's app:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ success: false, error: "Failed to reset the authenticator app" });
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
    if (denyIfManagerOwnerLogin(req, res, user.role)) return;
    if (denyIfManagerStaffLogin(req, res, user.role)) return;

    // The login and the Buildings it was given end together: a deleted login holds no live staff assignment.
    await prisma.$transaction(async (tx) => {
      await keepAnAdministrator(tx, userId, { isDeleted: true });
      await tx.user.update({
        where: { id: userId },
        data: { isDeleted: true },
      });
      await tx.staffAssignment.updateMany({
        where: { userId, companyId, isDeleted: false },
        data: { isDeleted: true, isActive: false, endedAt: new Date() },
      });
    });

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
    if (answeredLastAdministrator(error, res)) return;
    logger.error("Error deleting company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete user",
    });
  }
};
