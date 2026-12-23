import type { Prisma } from "@prisma/client";
import { ConflictError } from "@/utils/errors";
import { businessDateOf, isKnownTimeZone, resolveCompanyTimeZone } from "@/utils/business-timezone";
import { OWNER_SHARE_WHOLE, transferOwnership, type OwnershipTransferResult, type TransferBuyer } from "@/business/core/ownership.service";
import type { UnitRoleKind } from "@/business/core/unit-roles";

/**
 * The unit handover (brief 8 section I): a sale closes, and the Unit moves from sales to
 * Property Management or to an association. Core, because it is the one place two Modules may meet
 * without reading each other (ADR-041(c)): this file imports no Module. Each Module implements a
 * port below in its own area; the composition root (src/routes/admin/unit/UnitHandover.Routes.ts)
 * hands the implementations in.
 *
 * What a handover is, in order, inside ONE transaction (all or nothing):
 *   1. the sale is closed, for this Unit, to this buyer (sales port);
 *   2. the target can take the Unit (pm or assoc port), and every Module with a stake in the change of
 *      Owner agrees to it (listeners; pm refuses while rent from before the transfer is open, so the
 *      ADR-046 M6-Q1 rule holds with today's collection code);
 *   3. sales' role DETACHES: the SalesInventoryItem gets effectiveTo = the transfer date (F's detach);
 *   4. the Ownership changes, through the core Ownership service, the only writer: the seller's ends
 *      on the transfer date and the buyer's Person gets a new one (ownerShare 10000, or split);
 *   5. listeners follow the change (pm refreshes its Occupancy cache on the new Ownership and tells
 *      the Mandate port; the Lease is not written);
 *   6. the target role ATTACHES (a new RentalUnit / AssocUnit from the transfer date), or CONTINUES
 *      when the Unit already holds it (a let Unit that was also for sale; a flat already in the
 *      association).
 * Brief 16 P3-A adds two things, both for the Company selling Units it owns itself:
 *   - the target may be NONE (`to: "none"`): steps 2 (the target's check) and 6 are left out, so the
 *     sales role ends, the buyer's Ownership begins, and the Unit enters no other business. A later
 *     Association or Property Management tick takes it as any Unit with an Owner and no role;
 *   - the seller may be the Company's own Person with no Ownership on record: step 4 then ends
 *     nothing and only opens the buyer's (ownership.service.ts decides, on core's own Person).
 * unit_id never changes and no row is deleted: roles and Ownerships are ended by date. Each step is a
 * Unit Event (ADR-012), labelled with the Module that wrote it, and each carries the same
 * `context.handover` so the one history read can show them as one handover.
 */

type Db = Prisma.TransactionClient;

export type HandoverModule = "pm" | "assoc";
/** Where a handover may go: a Module, or (brief 16 P3-A) "none", no business at all. */
export const HANDOVER_TO_NONE = "none";
export type HandoverDestination = HandoverModule | typeof HANDOVER_TO_NONE;
export type RoleModule = "pm" | "assoc" | "sales";

/** Written into every Unit Event of one handover (summary.context), so they read as one. */
export type HandoverContext = {
  handover: { saleRef: string; from: "sales"; to: HandoverDestination; transferDate: string };
  /** Brief 9 B1 (round 6 R6-LR-I-1): what was disclosed to both parties about a running tenancy. */
  disclosure?: HandoverDisclosure;
};

/**
 * Brief 9 B1, round 6 R6-LR-I-1: at the handover, an active lease with a held deposit is disclosed to
 * BOTH parties, so the Unit's condition (and the move-out deduction, which stays with the Owner at
 * move-out) is priced into the sale rather than argued about afterwards. The tenancy facts are pm's
 * (ADR-005: only pm may say whether a Unit is occupied), handed in by the composition root as plain
 * values; they carry no tenant identity, rent or arrears (ADR-012 visibility).
 */
export type TenancyDisclosureFacts = { subjectToTenancy: boolean; depositHeld: boolean; leaseEndsOn: string | null };
export type HandoverDisclosure = {
  tenancy: TenancyDisclosureFacts;
  /** The core Persons it was disclosed to: the Owners ending on the transfer date, and the buyers. */
  disclosedTo: { sellers: string[]; buyers: string[] };
};
/** pm's reader, injected (src/routes/admin/unit/UnitHandover.Routes.ts); core imports no Module. */
export type TenancyDisclosureReader = (db: Db, unit: { companyId: string; unitId: string }) => Promise<TenancyDisclosureFacts>;

/** Why a handover was refused. Nothing has been written when this is thrown (the transaction rolls back). */
export class HandoverRefused extends ConflictError {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "HandoverRefused";
  }
}

export type RoleChange = {
  module: RoleModule;
  roleKind: UnitRoleKind;
  /** The role row's id (opaque to core). */
  ref: string;
  outcome: "DETACHED" | "ATTACHED" | "CONTINUED";
};

/** sales' side. Implemented in src/business/sales/unit-handover-source.ts. */
export interface HandoverSource {
  readonly module: "sales";
  /**
   * The closed sale of this Unit and its buyer. Refuses (HandoverRefused) unless the sale exists in
   * this Company, is for this Unit, is closed, and the Unit still holds an open sales role.
   */
  closedSale(
    db: Db,
    args: { companyId: string; unitId: string; saleRef: string },
  ): Promise<{ buyerPersonId: string; /** brief 16 P3-A: the sale's seller, when it names one. */ sellerPersonId?: string | null }>;
  /** Ends the open sales role on the Unit on `on` (effectiveTo), and records it as a Unit Event. */
  detach(db: Db, args: { companyId: string; unitId: string; on: Date; context: HandoverContext }): Promise<RoleChange>;
}

/** pm's or assoc's side. Implemented in src/business/pm/unit-handover.ts and src/business/assoc/unit-handover-target.ts. */
export interface HandoverTarget {
  readonly module: HandoverModule;
  /** ADR-004: PM deals with one Representative Owner and has not switched joint ownership on. */
  readonly acceptsJointOwnership: boolean;
  /** Refuses before anything is written when the target cannot take the Unit. */
  check(db: Db, args: { companyId: string; unitId: string; target: HandoverTargetRef; on: Date }): Promise<void>;
  attach(db: Db, args: { companyId: string; unitId: string; target: HandoverTargetRef; on: Date; context: HandoverContext }): Promise<RoleChange>;
}

/** Target-specific parameters, opaque to core (assoc: which Association, and the new quota schedule when the Unit is new to it). */
export type HandoverTargetRef = { associationId?: string; quotas?: Array<{ unitId: string; basisPoints: number }> };

export type OwnershipChangeFacts = {
  companyId: string;
  unitId: string;
  transferDate: Date;
  context: HandoverContext;
  /** How many buyers take the Unit (ledger review D5: a listener may refuse joint buyers whatever the target). */
  buyerCount: number;
};

/**
 * A Module with a stake in a Unit's change of Owner, whatever the target (a tenanted Unit sold into
 * an association still has its pm Lease). Implemented by pm in src/business/pm/unit-handover.ts.
 */
export interface OwnershipChangeListener {
  readonly module: RoleModule;
  /** Refuses (HandoverRefused) when the change would break this Module's money or records. */
  beforeOwnershipChange(db: Db, facts: OwnershipChangeFacts): Promise<void>;
  /** Follows the change in this Module's own records. Returns what it did, for the response. */
  afterOwnershipChange(db: Db, facts: OwnershipChangeFacts & { transfer: OwnershipTransferResult }): Promise<Record<string, unknown>>;
}

export type HandoverPorts = {
  source: HandoverSource;
  targets: Partial<Record<HandoverModule, HandoverTarget>>;
  listeners: readonly OwnershipChangeListener[];
  /** Brief 9 B1 (R6-LR-I-1). When absent, the handover records a disclosure of "nothing known". */
  tenancyDisclosure?: TenancyDisclosureReader;
  /**
   * Brief 14 G8 (R9-32c): reads `Company.timezone`, the stored text, for the business-day check. Core
   * may not read platform's Company, so platform implements it (src/platform/company-time-zone.ts)
   * and the composition root hands it in. When absent and no `timeZone` is given, the day is read in
   * Africa/Mogadishu (R10-G2 default), never the UTC day.
   */
  companyTimeZone?: CompanyTimeZoneReader;
};

/** Platform's reader of the Company's zone, injected (src/routes/admin/unit/UnitHandover.Routes.ts); core imports no Module. */
export type CompanyTimeZoneReader = (db: Db, companyId: string) => Promise<string | null | undefined>;

export type HandoverInput = {
  companyId: string;
  unitId: string;
  /** The closed sale (a Deal id), opaque to core. */
  saleRef: string;
  /** A Module, or "none" (brief 16 P3-A): the buyer becomes the Owner and the Unit enters no other business. */
  to: HandoverDestination;
  target?: HandoverTargetRef;
  /** The day the buyer's Ownership starts and every role change takes effect. */
  transferDate: Date;
  /** Joint buyers with their Owner's Shares; default: the sale's buyer at 10000. */
  buyers?: TransferBuyer[];
  /** Joint buyers (brief 9 B1, D8): the designated residual holder, one of the buyers' Persons. */
  residualShareHolder?: string | null;
  /** ADR-044: who authorised the crossing, when known (no staff User has a Person in Phase 0). */
  authorisedByPersonId?: string | null;
  /** The clock (the frozen "now" under the harness). */
  now?: Date;
  /**
   * The Company's zone (`Company.timezone`), when the caller already holds it (tests, the harness);
   * otherwise it is read through `ports.companyTimeZone`. Missing or unknown reads as Africa/Mogadishu
   * (R10-G2 default).
   */
  timeZone?: string | null;
};

export type HandoverResult = {
  unitId: string;
  saleRef: string;
  to: HandoverDestination;
  transferDate: string;
  detached: RoleChange;
  ownership: OwnershipTransferResult;
  /** The target's role; null when the Unit was handed over into no business (`to: "none"`). */
  attached: RoleChange | null;
  listeners: Record<string, Record<string, unknown>>;
  /** Brief 9 B1 (R6-LR-I-1): the tenancy disclosure made to both parties, as recorded on the Unit Events. */
  disclosure: HandoverDisclosure;
};

/** Used when no reader is wired: nothing known is disclosed as nothing (never guessed). */
const NO_TENANCY: TenancyDisclosureFacts = { subjectToTenancy: false, depositHeld: false, leaseEndsOn: null };

const DAY = 86_400_000;
const startOfUtcDay = (d: Date) => new Date(Math.floor(d.getTime() / DAY) * DAY);

export async function handOverUnit(db: Db, ports: HandoverPorts, input: HandoverInput): Promise<HandoverResult> {
  // Brief 16 P3-A: "none" has no target port; every step that asks the target is left out below.
  const target = input.to === HANDOVER_TO_NONE ? null : ports.targets[input.to];
  if (target === undefined) throw new HandoverRefused("UNKNOWN_TARGET", `A Unit can be handed over to pm, to assoc or to none, not "${input.to}".`);
  const transferDate = startOfUtcDay(input.transferDate);
  const now = input.now ?? new Date();
  // Opening the buyer's Ownership makes it the active one at once, so collections from now on credit
  // the buyer. A future date would credit them with rent for days the seller still owns.
  // "Today" is the Company's business day, not the UTC day (R9-32c, Brief 14 G8): between 00:00 and
  // 03:00 in Mogadishu the UTC day is still yesterday, and a handover recorded on the day the Unit
  // changes hands was refused as "in the future". Tomorrow, by the Company's clock, still is.
  const zone = input.timeZone ?? (ports.companyTimeZone ? await ports.companyTimeZone(db, input.companyId) : null);
  // A "not in the future" check refuses rather than guesses (ledger review F3): an unknown zone name
  // is refused with its own code. A missing zone reads as Africa/Mogadishu (R10-R8(a)). Brief 15 A:
  // the zone is locked from the first posting (R10-R9(a)), so the sentence sends the user to support.
  if (zone?.trim() && !isKnownTimeZone(zone)) {
    throw new HandoverRefused(
      "COMPANY_TIMEZONE_INVALID",
      `The Company's time zone "${zone}" is not on the time zone list, so today's date cannot be decided. Contact support to correct it, then record the handover.`,
      { timeZone: zone },
    );
  }
  const today = businessDateOf(now, resolveCompanyTimeZone(zone));
  if (transferDate.getTime() > today.getTime()) {
    throw new HandoverRefused("FUTURE_TRANSFER", "The transfer date is in the future. Record the handover on or after the day the Unit changes hands.", {
      transferDate: transferDate.toISOString(),
    });
  }

  const sale = await ports.source.closedSale(db, { companyId: input.companyId, unitId: input.unitId, saleRef: input.saleRef });
  const buyers = input.buyers?.length ? input.buyers : [{ personId: sale.buyerPersonId, ownerShare: OWNER_SHARE_WHOLE }];
  if (!buyers.some((b) => b.personId === sale.buyerPersonId)) {
    throw new HandoverRefused("BUYER_NOT_ON_SALE", "The sale's buyer must be among the new Owners.", { buyerPersonId: sale.buyerPersonId });
  }
  if (buyers.length > 1 && target && !target.acceptsJointOwnership) {
    throw new HandoverRefused(
      "JOINT_OWNERSHIP_NOT_IN_PM",
      "Property Management deals with one Representative Owner per Unit and joint ownership is not switched on (ADR-004). Hand the Unit over to one buyer.",
      { buyers: buyers.length },
    );
  }

  const ref = input.target ?? {};
  if (target) await target.check(db, { companyId: input.companyId, unitId: input.unitId, target: ref, on: transferDate });
  // Brief 9 B1 (R6-LR-I-1): read before anything changes, so the sellers are the Owners being replaced.
  const sellers = await db.ownership.findMany({
    where: { companyId: input.companyId, unitId: input.unitId, isDeleted: false, isActive: true },
    select: { personId: true },
    orderBy: { id: "asc" },
  });
  const tenancy = ports.tenancyDisclosure ? await ports.tenancyDisclosure(db, { companyId: input.companyId, unitId: input.unitId }) : NO_TENANCY;
  const disclosure: HandoverDisclosure = {
    tenancy: { subjectToTenancy: tenancy.subjectToTenancy, depositHeld: tenancy.depositHeld, leaseEndsOn: tenancy.leaseEndsOn },
    disclosedTo: { sellers: sellers.map((s) => s.personId).filter((p): p is string => !!p), buyers: buyers.map((b) => b.personId) },
  };
  // Brief 16 P3-A: with no Owner on record the seller is the sale's own (the Company itself, or the
  // Ownership service refuses below); the disclosure names that seller rather than nobody.
  if (!sellers.length && sale.sellerPersonId) disclosure.disclosedTo.sellers = [sale.sellerPersonId];
  const context: HandoverContext = {
    handover: { saleRef: input.saleRef, from: "sales", to: input.to, transferDate: transferDate.toISOString() },
    disclosure,
  };
  const facts: OwnershipChangeFacts = { companyId: input.companyId, unitId: input.unitId, transferDate, context, buyerCount: buyers.length };
  for (const l of ports.listeners) await l.beforeOwnershipChange(db, facts);

  const detached = await ports.source.detach(db, { companyId: input.companyId, unitId: input.unitId, on: transferDate, context });
  const ownership = await transferOwnership(db, {
    companyId: input.companyId,
    unitId: input.unitId,
    transferDate,
    buyers,
    residualShareHolder: input.residualShareHolder ?? null,
    authorisedByPersonId: input.authorisedByPersonId ?? null,
    context,
    sellerPersonId: sale.sellerPersonId ?? null,
  });
  const listeners: Record<string, Record<string, unknown>> = {};
  for (const l of ports.listeners) listeners[l.module] = await l.afterOwnershipChange(db, { ...facts, transfer: ownership });
  const attached = target ? await target.attach(db, { companyId: input.companyId, unitId: input.unitId, target: ref, on: transferDate, context }) : null;

  return {
    unitId: input.unitId,
    saleRef: input.saleRef,
    to: input.to,
    transferDate: transferDate.toISOString(),
    detached,
    ownership,
    attached,
    listeners,
    disclosure,
  };
}
