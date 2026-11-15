/**
 * THE PUBLIC END OF THE INVITATION (phase 6, the owner, 15 November 2026).
 *
 * Two routes, both unauthenticated because the person holding the link has no login yet:
 *
 *   GET  /api/v1/auth/invitation/:token          is this link still good, and who is it for?
 *   POST /api/v1/auth/invitation/:token/accept   set the password and be done with it
 *
 * WHAT A STRANGER IS TOLD. A token that does not exist, one that has expired and one that was
 * already used are three different facts in the service, and **one sentence here**: "This invitation
 * link is no longer valid. Ask whoever invited you for a new one." Telling them apart would let
 * somebody with a list of guesses learn which of them were ever real.
 *
 * The e-mail address IS returned for a good token, because the person is about to set a password for
 * it and needs to see which account they are setting. Nothing else of the login is returned - no
 * name, no role, no company id.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { passwordConfirmationSchema } from "@/lib/password-rules";
import { blacklistAllUserTokens } from "@/lib/token-blacklist";
import { acceptInvitation, InvitationRuleError, readInvitation } from "@/areas/platform/onboarding/user-invitation.service";
import { answerRequestFault } from "@/lib/request-fault";

/** The one sentence, for every reason a link is no good. */
const NO_LONGER_VALID = "This invitation link is no longer valid. Ask whoever invited you for a new one.";

const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/, "Not an invitation token");

/** GET /api/v1/auth/invitation/:token */
export const checkInvitation = async (req: Request, res: Response) => {
  const token = tokenSchema.safeParse(req.params.token);
  if (!token.success) return res.status(404).json({ success: false, error: NO_LONGER_VALID, code: "INVITATION_NOT_VALID" });
  try {
    const invitation = await readInvitation(prisma as never, token.data);
    return res.status(200).json({
      success: true,
      data: { email: invitation.email, expiresAt: invitation.expiresAt.toISOString() },
    });
  } catch (error) {
    if (error instanceof InvitationRuleError) {
      // The reason is logged for us and never answered to them.
      logger.info(`[INVITATION] refused a check: ${error.code}`);
      return res.status(error.status).json({ success: false, error: NO_LONGER_VALID, code: "INVITATION_NOT_VALID" });
    }
    // Phase 4: a fault here must end the request and raise the alarm, not hang.
    await answerRequestFault(res, "GET /auth/invitation/:token", error);
    return;
  }
};

/** POST /api/v1/auth/invitation/:token/accept */
export const acceptInvitationRequest = async (req: Request, res: Response) => {
  const token = tokenSchema.safeParse(req.params.token);
  if (!token.success) return res.status(404).json({ success: false, error: NO_LONGER_VALID, code: "INVITATION_NOT_VALID" });

  const body = passwordConfirmationSchema.safeParse(req.body ?? {});
  if (!body.success) {
    return res.status(400).json({ success: false, error: "Invalid password", errors: body.error.flatten().fieldErrors });
  }

  try {
    const accepted = await acceptInvitation(prisma as never, { token: token.data, newPassword: body.data.newPassword });
    // The same belt as the password reset: anything issued for this login before now is dead.
    await blacklistAllUserTokens(accepted.userId).catch((err) => {
      logger.error("[INVITATION] failed to blacklist tokens after an accepted invitation", err);
    });
    logger.info(`[INVITATION] accepted for user ${accepted.userId}`);
    return res.status(200).json({
      success: true,
      message: "Your password is set. You can sign in now.",
      data: { email: accepted.email },
    });
  } catch (error) {
    if (error instanceof InvitationRuleError) {
      logger.info(`[INVITATION] refused an accept: ${error.code}`);
      return res.status(error.status).json({ success: false, error: NO_LONGER_VALID, code: "INVITATION_NOT_VALID" });
    }
    await answerRequestFault(res, "POST /auth/invitation/:token/accept", error);
    return;
  }
};
