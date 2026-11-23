/**
 * THE PLATFORM END OF THE INVITATION (phase 6, the owner, 15 November 2026).
 *
 *   POST /api/v1/global/user/invite/:id   invite this login to set its own password
 *
 * Platform staff only: the whole `/global` router is behind `authenticate` and
 * `authorize(GLOBAL_ADMIN)`. It is the route the onboarding wizard's last step calls, and the route
 * staff use when an invitation has gone stale - issuing a new one closes the old one.
 *
 * THE LINK IS NEVER HANDED BACK. THE OWNER REVERSED MY JUDGEMENT, and it was offered to him as
 * reversible in one line, so here is the line (decision 4, 23 November 2026 16:50):
 *
 *   "No. The link is never handed to an administrator. Stop returning the invitation link in the
 *    response. When platform e-mail cannot send, the invitation fails loudly and says platform
 *    e-mail is not configured. An invitation link is a credential. Handing an owner's login to a
 *    company administrator in two calls destroys the one thing we are actually selling - that the
 *    record says who did it. We spent five money-lane items making the audit trail true; we will
 *    not hand away the key to save a configuration."
 *
 * WHAT THIS FILE USED TO DO, so the change is legible: when the e-mail could not be sent it answered
 * 200 and put the link in `data.link` with the message "Give this link to them yourself". My reason
 * was that otherwise nobody can onboard at all. His answer is that this is the correct state and the
 * blocker is his: "I owe you Resend and the CREDENTIALS template. Until I supply it, nobody can be
 * invited, and that is the correct state - an invitation that cannot be sent should fail, not find
 * another way out."
 *
 * AND IT IS ASKED BEFORE ANYTHING IS ISSUED. Issuing an invitation CLOSES the previous one, so
 * "issue, then find there is no e-mail" would destroy a link that might have been working and
 * replace it with one nobody can deliver. The readiness question comes first and nothing is written
 * when the answer is no.
 */
import type { Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { issueInvitation } from "@/areas/platform/onboarding/user-invitation.service";
import {
  platformInvitationReadiness,
  sendInvitationEmail,
} from "@/services/integration/platform-email-template.service";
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

    /*
     * FAIL LOUDLY, AND BEFORE ISSUING ANYTHING. 503 rather than 400 because nothing about the
     * request is wrong - the platform is not ready, which is a different thing and a different
     * person's job. Nothing is written: no invitation row, no audit row, and in particular the
     * caller's existing invitation is left alone, because issuing would have closed it.
     */
    const readiness = await platformInvitationReadiness();
    if (!readiness.ready) {
      logger.warn(`[INVITATION] refused for user ${user.id}: ${readiness.reason}`);
      return res.status(503).json({
        success: false,
        code: "PLATFORM_EMAIL_NOT_CONFIGURED",
        error: readiness.reason,
      });
    }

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

    /*
     * THE PROVIDER REFUSED AFTER THE READINESS CHECK PASSED. Rare, and reported as a failure rather
     * than dressed up as a success: the invitation row exists and the previous one is already
     * closed, so the honest answer is "this person now has no usable invitation and here is why",
     * not 200 with a link. There is still NO LINK in this response - that is the whole ruling.
     */
    if (!sent) {
      return res.status(502).json({
        success: false,
        code: "INVITATION_EMAIL_FAILED",
        error:
          "The invitation was issued but the e-mail could not be sent, so it has not reached " +
          "anyone. An invitation link is a credential and is never handed back through this API. " +
          "Check the platform e-mail provider and invite again.",
        data: { expiresAt: invitation.expiresAt.toISOString() },
      });
    }

    return res.status(200).json({
      success: true,
      message: "An invitation to set a password has been e-mailed.",
      data: {
        emailSent: true,
        expiresAt: invitation.expiresAt.toISOString(),
      },
    });
  } catch (error) {
    await answerRequestFault(res, "POST /global/user/invite/:id", error);
    return;
  }
};
