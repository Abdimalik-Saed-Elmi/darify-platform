import type { Prisma } from "@prisma/client";
import type { PeriodApportionmentMode } from "@/areas/core/ownership-period";

/**
 * The Management Mandate as a unit handover needs it: the interface plan step 8 must satisfy.
 *
 * The Mandate does not exist yet (BRIEF-8-contracts.md section 1, fact 2). This file states what a
 * change of Owner requires of it, so step 8 builds against a written contract instead of
 * rediscovering it, and the handover calls it today through NO_MANDATE_YET:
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
 *     src/areas/core/ownership-period.ts) under the Mandate's setting: one function for pm and assoc.
 *   - The Lease is not the Mandate's: the tenant's Lease runs on, unchanged, across the change.
 *
 * Step 8 replaces NO_MANDATE_YET with the real implementation and wires it in
 * src/routes/admin/unit/UnitHandover.Routes.ts. Nothing else changes.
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
  /** True once step 8 has built the Mandate. The handover records which one ran. */
  readonly implemented: boolean;
  /**
   * Ends the Unit's active Mandate on `transferDate` and opens one for the new Representative Owner
   * (ADR-004 follow-up: one per jointly owned Unit), copying fees and periodApportionment
   * (ADR-025). Must run inside the handover's transaction and must not write any Lease row.
   */
  ownerChanged(db: Db, change: MandateOwnerChange): Promise<MandateChangeResult>;
  /** The setting that decides a split period on this Unit at `on` (ADR-046 M6-Q3). */
  periodApportionmentFor(db: Db, args: { companyId: string; unitId: string; on: Date }): Promise<PeriodApportionmentMode>;
}

/**
 * Today's behaviour, stated as an implementation of the port: there is no Mandate, the fees stay on
 * the Unit (UnitFeeSettings, one row per Unit), and every split period is WHOLE_PERIOD, which is
 * what PM does today and what step 8 backfills (ADR-046).
 */
export const NO_MANDATE_YET: ManagementMandatePort = {
  implemented: false,
  async ownerChanged() {
    return { endedMandateIds: [], openedMandateId: null, periodApportionment: "WHOLE_PERIOD" };
  },
  async periodApportionmentFor() {
    return "WHOLE_PERIOD";
  },
};
