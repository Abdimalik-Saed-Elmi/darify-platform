/**
 * THE PLATFORM END OF THE INVITATION (phase 6, the owner, 15 November 2026).
 *
 *   POST /api/v1/global/user/invite/:id   invite this login to set its own password
 *
 * Platform staff only: the whole `/global` router is behind `authenticate` and
 * `authorize(GLOBAL_ADMIN)`. It is the route the onboarding wizard's last step calls, and the route
 * staff use when an invitation has gone stale - issuing a new one closes the old one.
 *
 * THE ONE JUDGEMENT IN THIS FILE, and it is mine rather than a ruling, so it is written where it
 * happens. When the e-mail **was sent**, the response carries no token: the link exists only in that
 * inbox. When the e-mail **could not be sent** - platform e-mail not configured, or the provider
 * refused - the response carries the link, because the alternative is that nobody can onboard at
 * all. That is weaker than "the link only ever exists in an inbox" and far stronger than the
 * password we used to e-mail; platform staff see a link that sets one account's password, and only
 * in the case where they already have to carry it to the person by hand. Reported to the owner as
 * reversible in one line.
 */
import type { Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { issueInvitation } from "@/areas/platform/onboarding/user-invitation.service";
import { getInvitationUrl, sendInvitationEmail } from "@/services/integration/platform-email-template.service";
import { createAuditLog } from "@/lib/audit-log-writer";
import { answerRequestFault } from "@/lib/request-fault";

export const inviteUserToSetPassword = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findFirst({
      where: { id: String(req.params.id ?? ""), isDeleted: false },
      select: { id: true, name: true, email: true, companyId: true },
    });
    if (!user) return res.status(404).json({ success: false, error: "Login not found" });

    const company = user.companyId
      ? await prisma.company.findFirst({ where: { id: user.companyId }, select: { name: true } })
      : null;

    const invitation = await issueInvitation(prisma as never, {
      userId: user.id,
      companyId: user.companyId ?? null,
      email: user.email,
      createdById: req.user?.id ?? null,
    });

    const sent = await sendInvitationEmail({
      to: user.email,
      adminName: user.name,
      companyName: company?.name ?? "",
      token: invitation.token,
      expiresAt: invitation.expiresAt,
    });

    // The audit row says an invitation was issued. It never carries the token.
    await createAuditLog({
      action: "INVITE",
      entityType: "USER",
      entityId: user.id,
      description: `Invited ${user.email} to set their own password`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      metadata: { invitationId: invitation.invitationId, expiresAt: invitation.expiresAt.toISOString(), emailSent: sent },
    });

    logger.info(`[INVITATION] issued for user ${user.id} (emailSent=${sent})`);
    return res.status(200).json({
      success: true,
      message: sent
        ? "An invitation to set a password has been e-mailed."
        : "The invitation was created, but no e-mail could be sent. Give this link to them yourself - it sets their password and nothing else.",
      data: {
        emailSent: sent,
        expiresAt: invitation.expiresAt.toISOString(),
        // Only when the e-mail failed. See the judgement at the top of this file.
        link: sent ? undefined : getInvitationUrl(invitation.token),
      },
    });
  } catch (error) {
    await answerRequestFault(res, "POST /global/user/invite/:id", error);
    return;
  }
};
