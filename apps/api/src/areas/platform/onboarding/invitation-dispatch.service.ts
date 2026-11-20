/**
 * ISSUING AN INVITATION AND GETTING IT TO THE PERSON (item Z ticket 06's remainder, 20 Nov 2026).
 *
 * `user-invitation.service.ts` makes an invitation. This file is the step after it: send the e-mail,
 * and hand back the link when the e-mail could not be sent. It exists because there are now two
 * callers of that step, and neither should hold a copy of it:
 *
 *   POST /api/v1/global/user/invite/:id          platform staff, any login
 *   POST /api/v1/admin/owners/:ownerId/invite    a company's own administrator, their own owners
 *
 * WHEN THE E-MAIL WENT, NOBODY IS HANDED ANYTHING - the link exists in that inbox and nowhere else.
 * When it could NOT be sent (platform e-mail unconfigured, or the provider refused) the link comes
 * back, because the alternative is that the person can never sign in at all: every password-reset
 * route in this codebase is behind `authenticate`, and an imported owner's password is
 * `unguessablePassword()` - a value nobody has ever been told. Both callers get the same answer.
 *
 * ----------------------------------------------------------------------------------------------
 * A RULE I BUILT HERE AND TOOK BACK OUT THE SAME DAY. It is written down because the next person to
 * have the idea should not have to pay for it twice.
 *
 * I had this file withhold the link from a COMPANY administrator whenever the invited owner had
 * signed in before (`lastLogin !== null`), reasoning that platform staff can already reach every
 * account so the link grants them nothing, while a company administrator "cannot otherwise set an
 * owner's password, so handing them the link is a power the role does not have anywhere else".
 *
 * **That last clause is false in this codebase.** `PUT /api/v1/admin/users/:userId`
 * (`CompanyUsers.Controller.ts`) takes a `password` and writes it for any user matched by
 * `companyUsersWhere`, and its role filter `TENANT_ROLES` includes `PROPERTY_OWNER`. It sits behind
 * the same `authorize(UserRole.ADMIN)` as the invite route. That same handler also writes `email`,
 * so an administrator could point an owner's address at their own and let the invitation e-mail
 * SUCCEED, which never reaches a withholding branch at all.
 *
 * So the rule restrained a caller who had two simpler ways round it. It stopped nobody, and it cost
 * an honest office the one case it would ever have been used in - an owner who has signed in, lost
 * their password, and whose platform e-mail is down. A guard that cannot bind is worse than no
 * guard, because the next reader believes it.
 *
 * The real question it uncovered - may a company administrator set an owner's password at all? - is
 * about an existing screen rather than this route, and it is in TO-OWNER.md for the owner to answer.
 * If the answer is no, this is where the narrower rule goes, and **`lastLogin` is not the predicate
 * to use**: accepting an invitation writes the password without stamping `lastLogin`, so "never
 * signed in" silently includes "has already chosen their own password".
 * ----------------------------------------------------------------------------------------------
 */
import type { Prisma } from "@prisma/client";
import { getInvitationUrl, sendInvitationEmail } from "@/services/integration/platform-email-template.service";
import { issueInvitation } from "./user-invitation.service";

/** As in `user-invitation.service.ts`, whose `issueInvitation` this hands off to. */
type Db = Prisma.TransactionClient;

/** What dispatching needs to know about the login being invited. */
export interface InvitedLogin {
  id: string;
  name: string;
  email: string;
  companyId: string | null;
}

export interface DispatchedInvitation {
  invitationId: string;
  expiresAt: Date;
  emailSent: boolean;
  /**
   * The link, or `null` when the e-mail carried it. The token appears in this object only as part
   * of this string, and never when `emailSent` is true.
   */
  link: string | null;
}

/**
 * Issue one and try to e-mail it. Never throws for a failed e-mail: an invitation that exists and
 * was not e-mailed is a usable state (re-issue when the provider is back), and a caller that treated
 * a mail failure as a failed request would re-issue blindly and close the invitation it just made.
 */
export async function dispatchInvitation(
  db: Db,
  input: {
    login: InvitedLogin;
    companyName: string;
    createdById?: string | null;
    /** Only the tests pass this; `issueInvitation` takes it for the same reason (TTL arithmetic). */
    now?: Date;
  },
): Promise<DispatchedInvitation> {
  const invitation = await issueInvitation(db, {
    userId: input.login.id,
    companyId: input.login.companyId ?? null,
    email: input.login.email,
    createdById: input.createdById ?? null,
    now: input.now,
  });

  const emailSent = await sendInvitationEmail({
    to: input.login.email,
    adminName: input.login.name,
    companyName: input.companyName,
    token: invitation.token,
    expiresAt: invitation.expiresAt,
  });

  return {
    invitationId: invitation.invitationId,
    expiresAt: invitation.expiresAt,
    emailSent,
    link: emailSent ? null : getInvitationUrl(invitation.token),
  };
}
