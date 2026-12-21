import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { UserRole } from "@prisma/client";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { nextSession } from "@/lib/token-blacklist";
import {
  mayResetPasswordFor,
  PASSWORD_RESET_REFUSED,
  passwordResetRefusal,
} from "@/areas/platform/access/password-reset-roles";
import {
  utilityUserCreateSchema,
  utilityUserUpdateSchema,
} from "@/validation/admin/utility/UtilityValidation";
import {
  assertUtilityCompanyInParent,
  assignUserToUtilityCompany,
  formatUtilityUser,
  listUsersAssignedToUtility,
  resolveUtilityUserLoginEnabled,
  unassignUserFromUtilityCompany,
  usersAssignedToUtilityWhere,
  utilityUserListSelect,
} from "./utility-company.helpers";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/** GET /admin/utility-companies/:utilityCompanyId/users */
export const listUtilityCompanyUsers = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId } = req.params;
    const utilityCompany = await assertUtilityCompanyInParent(
      utilityCompanyId,
      parentCompanyId,
      res,
    );
    if (!utilityCompany) return;

    const users = await listUsersAssignedToUtility(
      utilityCompanyId,
      parentCompanyId,
    );

    return res.status(200).json({
      success: true,
      data: users.map(formatUtilityUser),
    });
  } catch (error) {
    logger.error("Error listing utility company users:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list service provider users",
    });
  }
};

/** POST /admin/utility-companies/:utilityCompanyId/users */
export const createUtilityCompanyUser = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId } = req.params;
    const utilityCompany = await assertUtilityCompanyInParent(
      utilityCompanyId,
      parentCompanyId,
      res,
    );
    if (!utilityCompany) return;

    const parsed = utilityUserCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    // Multi-assign existing utility admin to this company
    if (parsed.data.assignExistingUserId) {
      const existing = await prisma.user.findFirst({
        where: {
          id: parsed.data.assignExistingUserId,
          companyId: parentCompanyId,
          role: UserRole.UTILITY_ADMIN,
          isDeleted: false,
        },
        select: utilityUserListSelect,
      });
      if (!existing) {
        return res.status(400).json({
          success: false,
          error: "Selected user is not an active service provider admin in this company",
        });
      }

      const alreadyAssigned =
        existing.utilityCompanyId === utilityCompanyId ||
        (existing.utilityCompanyIds ?? []).includes(utilityCompanyId);
      if (alreadyAssigned) {
        return res.status(400).json({
          success: false,
          error: "User is already assigned to this service provider",
        });
      }

      const updated = await assignUserToUtilityCompany(
        existing.id,
        utilityCompanyId,
      );
      if (!updated) {
        return res.status(400).json({
          success: false,
          error: "Failed to assign user",
        });
      }

      const formattedUser = formatUtilityUser(updated);

      await createAuditLog({
        action: "UPDATE",
        entityType: "USER",
        entityId: updated.id,
        newData: {
          ...formattedUser,
          utilityCompanyId,
          utilityCompanyName: utilityCompany.name,
        },
        description: `Assigned utility admin ${updated.email} to ${utilityCompany.name}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId: parentCompanyId,
        metadata: {
          utilityCompanyId,
          utilityType: utilityCompany.type,
          multiAssign: true,
        },
      });

      return res.status(200).json({
        success: true,
        data: formattedUser,
        message: "Service provider admin assigned to this company",
      });
    }

    const { name, email, password, phone } = parsed.data;
    const loginEnabled = parsed.data.loginEnabled ?? true;
    const normalizedEmail = email!.toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        role: true,
        companyId: true,
        isDeleted: true,
        utilityCompanyId: true,
        utilityCompanyIds: true,
      },
    });

    if (existingUser) {
      // Same parent UTILITY_ADMIN → multi-assign rather than reject
      if (
        existingUser.role === UserRole.UTILITY_ADMIN &&
        existingUser.companyId === parentCompanyId &&
        !existingUser.isDeleted
      ) {
        const alreadyAssigned =
          existingUser.utilityCompanyId === utilityCompanyId ||
          (existingUser.utilityCompanyIds ?? []).includes(utilityCompanyId);
        if (alreadyAssigned) {
          return res.status(400).json({
            success: false,
            error: "User is already assigned to this service provider",
          });
        }

        const updated = await assignUserToUtilityCompany(
          existingUser.id,
          utilityCompanyId,
        );
        return res.status(200).json({
          success: true,
          data: formatUtilityUser(updated!),
          message: "Existing service provider admin assigned to this company",
        });
      }

      return res.status(400).json({
        success: false,
        error: "Email already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(password!, 10);

    const user = await prisma.user.create({
      data: {
        name: name!,
        email: normalizedEmail,
        password: hashedPassword,
        role: UserRole.UTILITY_ADMIN,
        phone: phone?.trim() || null,
        isActive: loginEnabled,
        companyId: parentCompanyId,
        utilityCompanyId,
        utilityCompanyIds: [utilityCompanyId],
      },
      select: utilityUserListSelect,
    });

    const formattedUser = formatUtilityUser(user);

    await createAuditLog({
      action: "CREATE",
      entityType: "USER",
      entityId: user.id,
      newData: {
        ...formattedUser,
        utilityCompanyId,
        utilityCompanyName: utilityCompany.name,
      },
      description: `Created utility admin for ${utilityCompany.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
      metadata: {
        utilityCompanyId,
        utilityType: utilityCompany.type,
        newUserRole: UserRole.UTILITY_ADMIN,
      },
    });

    return res.status(201).json({
      success: true,
      data: formattedUser,
      message: "Service provider user created successfully",
    });
  } catch (error) {
    logger.error("Error creating utility company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create service provider user",
    });
  }
};

/** PUT /admin/utility-companies/:utilityCompanyId/users/:userId */
export const updateUtilityCompanyUser = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId, userId } = req.params;
    const utilityCompany = await assertUtilityCompanyInParent(
      utilityCompanyId,
      parentCompanyId,
      res,
    );
    if (!utilityCompany) return;

    const parsed = utilityUserUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        ...usersAssignedToUtilityWhere(utilityCompanyId, parentCompanyId),
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    const body = parsed.data;

    /*
     * THE ADDRESS IS THE LOGIN IDENTITY, SO AN ADMINISTRATOR MAY NOT MOVE IT.
     *
     * The owner, 23 November 2026: "same family as the invitation link: close it. An administrator
     * who can change the address can redirect the invitation." That is the whole attack, and it is
     * short: a parent-company administrator edits this user's address to one he controls, asks for an
     * invitation or a reset, and receives the link for somebody else's account. Nothing else about
     * the account has to be touched. The sister ruling made the invitation refuse rather than hand
     * back a link; this closes the other end, where the link's DESTINATION was editable.
     *
     * A PASSWORD CHANGE ALREADY BLACKLISTS EVERY TOKEN HERE AND AN E-MAIL CHANGE DID NOT, which is
     * the asymmetry that gives it away: the file already treats one of the two credentials as
     * security-bearing and the other as a contact detail. They are the same credential.
     *
     * REFUSED ON THE CHANGE, NOT ON THE FIELD - and that distinction is the whole care in this fix.
     * The utility-users screen (web: utilities/_components/users/List.tsx) PRE-FILLS the form with
     * the stored address and sends `email` on EVERY edit, so refusing the field by name would 400 an
     * administrator who only wanted to fix a phone number. Exactly that mistake was made this week in
     * the occupancy work, on a 500-unit batch, by refusing a word the live web still sends. So an
     * address equal to the stored one passes untouched, and only a real move is refused.
     *
     * The legitimate case this costs: correcting a typo in an address. It is not silently absorbed -
     * the message says what to do instead, and the right answer is a new account, because an account
     * reachable only at a mistyped address has no proven owner to protect.
     */
    /*
     * BOTH SIDES LOWER-CASED, corrected 23 November 2026. This normalised only the SENT address and
     * compared it to the stored one raw, and the commit message justified that by asserting the
     * column is stored lower-cased. It is not: `User.email` is a plain `@unique` column, and several
     * live routes write whatever case was typed. A stored `Ahmed@WaterCo.test` would therefore have
     * failed this comparison against its own pre-filled self and answered 409 - locking that user out
     * of every future edit, not just the address. Which is the exact failure this refusal was shaped
     * to avoid, reintroduced through the stored side instead of the sent side.
     */
    if (body.email !== undefined && body.email.toLowerCase() !== String(user.email).toLowerCase()) {
      return res.status(409).json({
        success: false,
        error:
          "This user's e-mail address is their login, and the address an invitation or a password reset is sent to, so it cannot be changed here. To move the account to a different address, disable this user and add the new address as a new user.",
        code: "EMAIL_IS_LOGIN_IDENTITY",
      });
    }

    /*
     * ITEM 4 (the owner, 22:35). Every user this route edits is a UTILITY_ADMIN, and the supplier's
     * share of a kept utility payment is money owed OUT to them - so every password reset here is
     * refused, not some of them. That is the ruling and it is a real cost: until platform e-mail
     * exists there is no way for an administrator to let a locked-out service-provider admin back in,
     * and the account has to be deactivated and re-made instead of taken over. The owner named that
     * trade and accepted it; the remedy he chose (the user sets their own password from a link) is
     * blocked on Resend.
     */
    if (body.password && !mayResetPasswordFor(user.role)) {
      return res.status(403).json({
        success: false,
        error: passwordResetRefusal(user.role),
        code: PASSWORD_RESET_REFUSED,
      });
    }

    let hashedPassword: string | undefined;
    if (body.password) {
      hashedPassword = await bcrypt.hash(body.password, 10);
    }

    const loginEnabled = resolveUtilityUserLoginEnabled(body);

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(body.name !== undefined && { name: body.name }),
        // No `email` here. The refusal above means a changed address never reaches this point, and
        // an unchanged one has nothing to write. Writing it anyway would tell the next reader the
        // address is editable.
        ...(body.phone !== undefined && {
          phone: body.phone?.trim() || null,
        }),
        ...(loginEnabled !== undefined && { isActive: loginEnabled }),
        // A new password, or the login switched off, ends every session it had.
        ...(hashedPassword && { password: hashedPassword, failedSignIns: 0, signInLockedUntil: null }),
        ...((hashedPassword || loginEnabled === false) && { sessionVersion: await nextSession(prisma, userId) }),
      },
      select: utilityUserListSelect,
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: userId,
      oldData: user,
      newData: formatUtilityUser(updatedUser),
      description: `Updated utility user: ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
      metadata: { utilityCompanyId },
    });

    return res.status(200).json({
      success: true,
      data: formatUtilityUser(updatedUser),
      message: "Service provider user updated successfully",
    });
  } catch (error) {
    logger.error("Error updating utility company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update service provider user",
    });
  }
};

/** DELETE /admin/utility-companies/:utilityCompanyId/users/:userId */
export const deleteUtilityCompanyUser = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId, userId } = req.params;
    const utilityCompany = await assertUtilityCompanyInParent(
      utilityCompanyId,
      parentCompanyId,
      res,
    );
    if (!utilityCompany) return;

    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        ...usersAssignedToUtilityWhere(utilityCompanyId, parentCompanyId),
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    await unassignUserFromUtilityCompany(userId, utilityCompanyId);

    await createAuditLog({
      action: "DELETE",
      entityType: "USER",
      entityId: userId,
      oldData: user,
      description: `Removed utility user ${user.name} from ${utilityCompany.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
      metadata: { utilityCompanyId },
    });

    return res.status(200).json({
      success: true,
      message: "Service provider user removed successfully",
    });
  } catch (error) {
    logger.error("Error deleting utility company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to remove service provider user",
    });
  }
};
