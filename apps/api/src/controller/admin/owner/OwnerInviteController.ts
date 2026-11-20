/**
 * A COMPANY'S OWN ADMINISTRATOR INVITES AN OWNER TO SET A PASSWORD (item Z ticket 06's remainder,
 * 20 Nov 2026).
 *
 *   POST /api/v1/admin/owners/:ownerId/invite
 *
 * WHY THIS ROUTE EXISTS. Ticket 06 built the owners sheet: upload a file, and the owners in it get
 * logins with `unguessablePassword()` - a value nobody is ever told. The way in is the invitation
 * phase 6 built, and issuing it was `POST /global/user/invite/:id`, behind platform staff. So an
 * office could import two hundred owners and not one of them could be let in without ringing the
 * platform. This is the same service, the same audit row and the same e-mail, scoped to the caller's
 * own company.
 *
 * WHAT IT WILL NOT DO
 *  - Another company's owner, a tenant, a colleague's admin login, a deleted row: all 404. The read
 *    is `companyId` + `role: PROPERTY_OWNER` + `isDeleted: false` and the route carries no other
 *    way of naming a login, so there is nothing here to scope wrongly. `/admin` is already
 *    `authorize(ADMIN)`, so a building manager never arrives.
 *  - A switched-off login. `isActive: false` is refused at sign-in (`AuthController.ts`), so an
 *    invitation to one is an e-mail inviting somebody to a door that will not open. Refused with the
 *    reason, rather than sent and silently useless.
 * AND ONE THING IT DOES NOT DO, THOUGH I BUILT IT FIRST. It does not withhold the link from an
 * administrator when the invited owner has signed in before. I had that rule, on the reasoning that
 * an administrator cannot otherwise set an owner's password - and that reasoning is FALSE here:
 * `PUT /api/v1/admin/users/:userId` writes a `password` for any `TENANT_ROLES` user, which includes
 * PROPERTY_OWNER, from behind this same `authorize(ADMIN)`. The full account is in
 * `invitation-dispatch.service.ts`, and the question it raises - may an administrator set an owner's
 * password at all? - is the owner's, about that screen, not this route.
 */
import type { Response } from "express";
import { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { dispatchInvitation } from "@/areas/platform/onboarding/invitation-dispatch.service";
import { createAuditLog } from "@/lib/audit-log-writer";
import { answerRequestFault } from "@/lib/request-fault";

export const inviteOwnerToSetPassword = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const ownerId = String(req.params.ownerId ?? "");
    if (!ownerId) {
      return res.status(400).json({ success: false, error: "Owner ID required" });
    }

    const owner = await prisma.user.findFirst({
      where: { id: ownerId, companyId, role: UserRole.PROPERTY_OWNER, isDeleted: false },
      select: { id: true, name: true, email: true, companyId: true, isActive: true },
    });
    if (!owner) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }
    if (!owner.isActive) {
      return res.status(409).json({
        success: false,
        error: "This owner's login is switched off, so an invitation would not let them in. Switch it back on first.",
        code: "OWNER_LOGIN_DISABLED",
      });
    }

    const company = await prisma.company.findFirst({ where: { id: companyId }, select: { name: true } });

    const dispatched = await dispatchInvitation(prisma as never, {
      login: owner,
      companyName: company?.name ?? "",
      createdById: req.user?.id ?? null,
    });

    // The audit row never carries the token. It does say whether the link was handed to the caller,
    // because that is the one case where somebody other than the owner could have used it.
    await createAuditLog({
      action: "INVITE",
      entityType: "USER",
      entityId: owner.id,
      description: `Invited ${owner.email} to set their own password`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      companyName: company?.name ?? undefined,
      metadata: {
        invitationId: dispatched.invitationId,
        expiresAt: dispatched.expiresAt.toISOString(),
        emailSent: dispatched.emailSent,
        linkHandedOver: dispatched.link !== null,
      },
    });

    logger.info(`[INVITATION] company ${companyId} invited owner ${owner.id} (emailSent=${dispatched.emailSent})`);

    return res.status(200).json({
      success: true,
      message: dispatched.emailSent
        ? `An invitation to set a password has been e-mailed to ${owner.email}.`
        : "The invitation was created, but no e-mail could be sent. Give this link to them yourself - it sets their password and nothing else.",
      data: {
        ownerId: owner.id,
        email: owner.email,
        emailSent: dispatched.emailSent,
        expiresAt: dispatched.expiresAt.toISOString(),
        link: dispatched.link ?? undefined,
      },
    });
  } catch (error) {
    await answerRequestFault(res, "POST /admin/owners/:ownerId/invite", error);
    return;
  }
};
