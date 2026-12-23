import { UserRole } from "@prisma/client";

/**
 * WHOSE PASSWORD AN ADMINISTRATOR MAY SET, AND WHOSE HE MAY NOT.
 *
 * The owner, 23 November 2026, 22:35, item 3:
 *
 *   "Narrow it by role, now, and that part needs no e-mail. *'It leaves a record'* is too weak here:
 *    the record says an administrator reset a password. **It does not say he then signed in as the
 *    owner and approved a payout.**
 *      - Staff logins the administrator's own company created: unchanged. A designed capability.
 *      - `PROPERTY_OWNER`, and any role whose money this system holds: refused. Not an
 *        administrator's to reset."
 *
 * WHY THE E-MAIL DOOR WAS NOT ENOUGH. Closing the address route removed the quiet variant of the
 * takeover - move the login address, ask for an invitation, receive someone else's account. It left
 * the loud one: set the password directly and sign in. One request, no e-mail, and the audit row
 * says only that a password was reset.
 *
 * THE TEST IS "DOES THIS SYSTEM HOLD THEIR MONEY", not seniority, because that is what the harm
 * turns on - signing in as them lets you move it:
 *   PROPERTY_OWNER  the Owner Ledger holds their balance and their payouts.
 *   TENANT          their security deposit is held, and their rent credit sits against their name.
 *   UTILITY_ADMIN   the supplier's share of a kept utility payment is money owed OUT to them.
 * ADMIN and MANAGER are staff of the company doing the resetting; the system holds no money on their
 * behalf, so resetting those stays what it has always been.
 *
 * WHAT THIS COSTS UNTIL THE OWNER SUPPLIES PLATFORM E-MAIL, said plainly because it is a real cost
 * and he has accepted it: an owner, tenant or service-provider admin who is locked out CANNOT be let
 * back in by an administrator. The destination he ruled for is (b) - the user sets their own password
 * from a link - and that is blocked on Resend. So this half lands now and the remedy lands with the
 * e-mail. Refusing with no remedy is worse than it sounds, which is why the refusal says what is
 * coming rather than only saying no.
 */
export const ROLES_WHOSE_MONEY_WE_HOLD: readonly UserRole[] = [
  UserRole.PROPERTY_OWNER,
  UserRole.TENANT,
  UserRole.UTILITY_ADMIN,
];

export const PASSWORD_RESET_REFUSED = "PASSWORD_RESET_NOT_PERMITTED_FOR_ROLE";

/** Whether an administrator may set a password for a user in this role. */
export function mayResetPasswordFor(role: UserRole | null | undefined): boolean {
  return !!role && !ROLES_WHOSE_MONEY_WE_HOLD.includes(role);
}

/**
 * The sentence the refusal carries. It names the role, because an administrator looking at a user
 * list cannot otherwise tell why one row refuses and another does not.
 */
export function passwordResetRefusal(role: UserRole): string {
  return (
    `A password cannot be set for a ${role.toLowerCase().split("_").join(" ")} here. ` +
    "This system holds money for them - a balance, a deposit, or a share owed out - so signing in as " +
    "them is signing in to their money, and an administrator resetting the password leaves a record " +
    "that says a password was reset, not that somebody then acted as them. " +
    "They will be able to set their own password from a link once company e-mail is configured. " +
    "Until then, a locked-out account is deactivated and re-created rather than taken over."
  );
}
