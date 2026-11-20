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

/*
 * AN OWNER'S PASSWORD IS NOT TYPED BY AN ADMINISTRATOR (the owner, 21 November 2026: "narrow that
 * PUT off owner passwords", answering question 5 in TO-OWNER.md).
 *
 * `TENANT_ROLES` above is the list this screen manages, and it includes PROPERTY_OWNER - so until
 * now `updateCompanyUser` wrote a password for an owner as readily as for a colleague. A company
 * administrator could set any owner's password, sign in as that owner, and leave behind an audit
 * row reading "Updated user". That is what the owner read in question 5 and ruled off.
 *
 * The capability is redirected, not withdrawn: `POST /api/v1/admin/owners/:ownerId/invite` sends
 * the owner a link and the owner chooses their own password. An administrator who needs to help an
 * owner who cannot get in still has something to click.
 *
 * BOTH ROLES ARE READ - the one the login has, and the one the request is giving it - because
 * either alone leaves the rule with a one-call exception: `{ role: ADMIN, password }` on an owner,
 * or `{ role: PROPERTY_OWNER, password }` on a tenant.
 *
 * WHAT THIS DOES NOT CLOSE. Written down because a guard whose limits are not stated gets believed
 * further than it reaches, which is the mistake this ticket already made once. Two reviews found
 * most of this list; the first draft of this comment claimed there was one door and named two gaps.
 *
 *   1. THE INVITATION LINK ITSELF, and this is the one that decides whether the rule means anything.
 *      `dispatchInvitation` hands the link back to the CALLER whenever the e-mail could not be sent,
 *      and platform e-mail is unconfigured in this system today - so an administrator can invite an
 *      owner, read the link out of the response, and accept it with a password of their choosing.
 *      Two calls, no e-mail edit. The audit row says `linkHandedOver: true`, so it is recorded
 *      rather than silent, but it is not refused. I removed a rule about exactly this on 20 November
 *      BECAUSE an administrator could set an owner's password anyway - see the account in
 *      `invitation-dispatch.service.ts`. That premise was true then. **This ruling is what makes it
 *      false**, and withholding the link has its own cost (an owner whose company has no working
 *      e-mail could never sign in at all), so it goes back to the owner rather than being decided
 *      here a second time. TO-OWNER.md question 6.
 *   2. THE E-MAIL ADDRESS. This same handler still writes `email` for an owner, and the invitation
 *      route e-mails the link to whatever address is on the row (verified: `OwnerInviteController`
 *      selects `email` fresh and hands it to `sendInvitationEmail`). So: change the address, invite,
 *      set the password, change it back. Four steps, all audited, no notice to the owner. Refusing
 *      the change would leave nothing in the product that can fix an address mis-typed at import,
 *      so it is a real decision either way. TO-OWNER.md question 6.
 *   3. ROLE LAUNDERING ACROSS THREE CALLS. `{ role: ADMIN }`, then `{ password }`, then
 *      `{ role: PROPERTY_OWNER }`. Each call is lawful on its own. What catches it is the audit
 *      log: three rows on one login, two of them naming a role change. Closing it would mean
 *      deciding whether an administrator may change an owner's role at all, which nobody has asked.
 *   4. HRM. `PUT /api/v1/admin/hrm/staff/:employeeId` (`syncEmployeeUser`) writes a password onto an
 *      EXISTING login and takes a role whose enum includes PROPERTY_OWNER, behind the same
 *      `authorize(ADMIN)`. It reaches only a login HRM itself created - `existingUserId` is the
 *      employee's own `userId`, and an imported owner cannot be adopted because `User.email` is
 *      unique - so no owner from the owners sheet, the owners screen or the unit bootstrap is
 *      reachable through it. An administrator who creates owner-roled staff in HRM already chose
 *      that password, which is the same power as creating an owner (see below). Named because the
 *      first draft of this comment said this handler was the only door, and that was wrong.
 *
 * CREATION IS UNTOUCHED, deliberately. `POST /admin/users`, `POST /admin/owners`, the unit bootstrap
 * and the branch-users screen all still let an administrator type the password of a new owner login.
 * So the rule this change makes is "an administrator may choose an owner's password at birth, never
 * after". Nobody has said that in so many words, which is why it is said here.
 *
 * WHO THIS BINDS. `CompanyUsers.Routes` is mounted TWICE, and the rule has to hold on both:
 * `/api/v1/admin/users` behind `authorize(UserRole.ADMIN)`, and `/api/v1/manager/users` behind
 * `checkRole([UserRole.MANAGER])` and `requireManagerScope`. A building manager could set an owner's
 * password as readily as an administrator could - `MANAGER_CREATABLE_ROLES` also includes
 * PROPERTY_OWNER - so a guard written for one mount and not the other would be half a guard. It sits
 * in the handler, which is the one thing both mounts share, and the route test drives both.
 *
 * There is no platform-staff exemption to make here, and none to miss: `authorize` has no superuser
 * case, so a GLOBAL_ADMIN cannot reach either mount. Platform staff have their own route and it is
 * unchanged.
 *
 * Every `password:` write under `src/` was read before this was written, because three claims of the
 * form "this is the only place" have already been wrong in this ticket. `OwnerController`,
 * `BranchUsers`, `TenantController`, `owner-login.service` and `CompanyController` all CREATE a
 * login and refuse an e-mail that already exists; `ownerUpdateSchema` carries neither a password nor
 * an e-mail; the utility screen's target lookup pins `role: UTILITY_ADMIN`; `/settings/reset-password`
 * and the OTP pair both act on `req.user.id` and the first demands the current password. Of the
 * routes that overwrite an EXISTING login's password, two can reach a PROPERTY_OWNER: this one, for
 * every owner, and HRM's, for owner-roled staff it created itself (item 4 above).
 */
const OWNER_PASSWORD_FORBIDDEN = {
  success: false,
  error:
    "A property owner chooses their own password. Send this owner an invitation instead and they set it themselves.",
  code: "OWNER_PASSWORD_FORBIDDEN",
} as const;

async function rejectOwnerPasswordSet(
  req: Request,
  res: Response,
  target: { id: string; email: string; role: UserRole },
  nextRole: UserRole,
  password: unknown,
): Promise<boolean> {
  if (!password) return false;
  if (target.role !== UserRole.PROPERTY_OWNER && nextRole !== UserRole.PROPERTY_OWNER) return false;
  /*
   * The owner's objection to the old behaviour was that it was silent, so a refused attempt is
   * written down twice: once in the log, and once in the audit log, which is the one the owner
   * actually reads. A review pointed out that a `logger.warn` nobody opens is not the answer to
   * "no notice to the owner and an audit row reading as an ordinary user update".
   *
   * The password itself is in neither. An administrator may well have typed one they use elsewhere,
   * and a log line is a worse home for it than the database was.
   *
   * The audit write cannot be allowed to turn the refusal into a 500: `createAuditLog` rethrows, so
   * a failed record would answer the caller with an error that reads like a server fault and tells
   * them nothing about the rule. The refusal is the answer; the record is best-effort and says so.
   */
  logger.warn("Refused a password write on a property owner", {
    ownerId: target.id,
    byUserId: req.user?.id,
    byUserEmail: req.user?.email,
    companyId: req.user?.companyId,
  });
  await createAuditLog({
    action: "REFUSED",
    entityType: "USER",
    entityId: target.id,
    description: `Refused to set the password of property owner ${target.email}`,
    ipAddress: req.ip,
    userAgent: req.get("User-Agent"),
    userId: req.user?.id,
    userName: req.user?.name,
    userEmail: req.user?.email,
    userRole: req.user?.role,
    companyId: req.user?.companyId,
    metadata: { rule: "OWNER_PASSWORD_FORBIDDEN", roleNow: target.role, roleRequested: nextRole },
  }).catch((e) => logger.error("Could not record a refused owner-password write:", e));
  res.status(403).json(OWNER_PASSWORD_FORBIDDEN);
  return true;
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
          planName: e.planName,
          requested: e.requested,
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
      }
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

    /*
     * Here, with the file's other `reject*` guards, and not down beside the password hashing where I
     * first put it. Both reviews said the same thing: from there, `{ email: <taken>, password }` on
     * an owner answered "Email already in use", so the handler's first word about an owner-password
     * request was sometimes not the rule at all - and three database round-trips ran for a request
     * that could never succeed. A guard belongs before the work.
     */
    if (await rejectOwnerPasswordSet(req, res, user, nextRole, password)) return;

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
