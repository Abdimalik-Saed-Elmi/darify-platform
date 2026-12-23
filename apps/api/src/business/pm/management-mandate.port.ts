import type { Prisma } from "@prisma/client";
import type { PeriodApportionmentMode } from "@/business/core/ownership-period";

/**
 * The Management Mandate as a unit handover needs it. Implemented by business/pm/mandate/mandate-handover.ts
 * (MANAGEMENT_MANDATE), wired in src/routes/admin/unit/UnitHandover.Routes.ts (#210). What a change of Owner
 * requires of the Mandate:
 *
 *   - ADR-025: a change of Owner ENDS the current Mandate and OPENS a new one, copying the fees.
 *     One Mandate surviving a sale was rejected, because a payout must stay traceable to the Owner.
 *   - ADR-007: the Mandate holds the Representative Owner, the Service Fee and recurring fees
 *     (UnitFeeSettings moves under it), and the Management Charge rate.
 *   - ADR-046 M6-Q1/Q3: rent for a period goes to the Owner whose Ownership covers it, at THAT
 *     Mandate's Service Fee; a split period follows the Mandate's `periodApportionment`
 *     (WHOLE_PERIOD default, PRO_RATA allowed). The new Mandate inherits the old one's setting.
 *   - ADR-046 M6-Q1: arrears a sale assigns to the buyer are recorded explicitly on the new Mandate,
 *     never inferred. The handover assigns none (it refuses while pre-transfer rent is open), so
 *     `arrearsAssignedToBuyer` is always empty today.
 *   - Which Owner a split period belongs to is core's ownersForPeriod (section B,
 *     src/business/core/ownership-period.ts) under the Mandate's setting: one function for pm and assoc.
 *   - The Lease is not the Mandate's: the tenant's Lease runs on, unchanged, across the change.
 *
 * JOINT BUYERS are the exception: their handover leaves the seller's Mandate open (#228, not decided).
 */

type Db = Prisma.TransactionClient;

export type MandateOwnerChange = {
  companyId: string;
  unitId: string;
  /** The day the buyer's Ownership starts and the seller's ends (exclusive end). */
  transferDate: Date;
  endedOwnershipIds: string[];
  newOwnerships: Array<{ ownershipId: string; personId: string; ownerShare: number }>;
  /** ADR-046 M6-Q1: explicit, never inferred. Empty unless a sale says otherwise. */
  arrearsAssignedToBuyer: string[];
};

export type MandateChangeResult = {
  endedMandateIds: string[];
  openedMandateId: string | null;
  /** Copied from the ended Mandate (ADR-046: a setting, not a constant). */
  periodApportionment: PeriodApportionmentMode;
};

export interface ManagementMandatePort {
  /** Recorded in the handover's answer and audit row as `mandateImplemented`; handovers before #210 recorded false. */
  readonly implemented: boolean;
  /**
   * The Unit's Mandate after the change of Owner: the one ended on `transferDate` and the one opened for the buyer,
   * with the fees and periodApportionment copied (ADR-025). Runs inside the handover's transaction and writes no Lease.
   */
  ownerChanged(db: Db, change: MandateOwnerChange): Promise<MandateChangeResult>;
}
