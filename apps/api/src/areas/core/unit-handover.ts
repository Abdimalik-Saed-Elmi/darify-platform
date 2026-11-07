import type { Prisma } from "@prisma/client";
import { ConflictError } from "@/utils/errors";
import { OWNER_SHARE_WHOLE, transferOwnership, type OwnershipTransferResult, type TransferBuyer } from "@/areas/core/ownership.service";
import type { UnitRoleKind } from "@/areas/core/unit-roles";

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
 * unit_id never changes and no row is deleted: roles and Ownerships are ended by date. Each step is a
 * Unit Event (ADR-012), labelled with the Module that wrote it, and each carries the same
 * `context.handover` so the one history read can show them as one handover.
 */

type Db = Prisma.TransactionClient;

export type HandoverModule = "pm" | "assoc";
export type RoleModule = "pm" | "assoc" | "sales";

/** Written into every Unit Event of one handover (summary.context), so they read as one. */
export type HandoverContext = {
  handover: { saleRef: string; from: "sales"; to: HandoverModule; transferDate: string };
};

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

/** sales' side. Implemented in src/areas/sales/unit-handover-source.ts. */
export interface HandoverSource {
  readonly module: "sales";
  /**
   * The closed sale of this Unit and its buyer. Refuses (HandoverRefused) unless the sale exists in
   * this Company, is for this Unit, is closed, and the Unit still holds an open sales role.
   */
  closedSale(db: Db, args: { companyId: string; unitId: string; saleRef: string }): Promise<{ buyerPersonId: string }>;
  /** Ends the open sales role on the Unit on `on` (effectiveTo), and records it as a Unit Event. */
  detach(db: Db, args: { companyId: string; unitId: string; on: Date; context: HandoverContext }): Promise<RoleChange>;
}

/** pm's or assoc's side. Implemented in src/areas/pm/unit-handover.ts and src/areas/assoc/unit-handover-target.ts. */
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
 * an association still has its pm Lease). Implemented by pm in src/areas/pm/unit-handover.ts.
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
};

export type HandoverInput = {
  companyId: string;
  unitId: string;
  /** The closed sale (a Deal id), opaque to core. */
  saleRef: string;
  to: HandoverModule;
  target?: HandoverTargetRef;
  /** The day the buyer's Ownership starts and every role change takes effect. */
  transferDate: Date;
  /** Joint buyers with their Owner's Shares; default: the sale's buyer at 10000. */
  buyers?: TransferBuyer[];
  /** ADR-044: who authorised the crossing, when known (no staff User has a Person in Phase 0). */
  authorisedByPersonId?: string | null;
  /** The clock (the frozen "now" under the harness). */
  now?: Date;
};

export type HandoverResult = {
  unitId: string;
  saleRef: string;
  to: HandoverModule;
  transferDate: string;
  detached: RoleChange;
  ownership: OwnershipTransferResult;
  attached: RoleChange;
  listeners: Record<string, Record<string, unknown>>;
};

const DAY = 86_400_000;
const startOfUtcDay = (d: Date) => new Date(Math.floor(d.getTime() / DAY) * DAY);

export async function handOverUnit(db: Db, ports: HandoverPorts, input: HandoverInput): Promise<HandoverResult> {
  const target = ports.targets[input.to];
  if (!target) throw new HandoverRefused("UNKNOWN_TARGET", `A Unit can be handed over to pm or assoc, not "${input.to}".`);
  const transferDate = startOfUtcDay(input.transferDate);
  const now = input.now ?? new Date();
  // Opening the buyer's Ownership makes it the active one at once, so collections from now on credit
  // the buyer. A future date would credit them with rent for days the seller still owns.
  if (transferDate.getTime() > now.getTime()) {
    throw new HandoverRefused("FUTURE_TRANSFER", "The transfer date is in the future. Record the handover on or after the day the Unit changes hands.", {
      transferDate: transferDate.toISOString(),
    });
  }

  const sale = await ports.source.closedSale(db, { companyId: input.companyId, unitId: input.unitId, saleRef: input.saleRef });
  const buyers = input.buyers?.length ? input.buyers : [{ personId: sale.buyerPersonId, ownerShare: OWNER_SHARE_WHOLE }];
  if (!buyers.some((b) => b.personId === sale.buyerPersonId)) {
    throw new HandoverRefused("BUYER_NOT_ON_SALE", "The sale's buyer must be among the new Owners.", { buyerPersonId: sale.buyerPersonId });
  }
  if (buyers.length > 1 && !target.acceptsJointOwnership) {
    throw new HandoverRefused(
      "JOINT_OWNERSHIP_NOT_IN_PM",
      "Property Management deals with one Representative Owner per Unit and joint ownership is not switched on (ADR-004). Hand the Unit over to one buyer.",
      { buyers: buyers.length },
    );
  }

  const ref = input.target ?? {};
  await target.check(db, { companyId: input.companyId, unitId: input.unitId, target: ref, on: transferDate });
  const context: HandoverContext = {
    handover: { saleRef: input.saleRef, from: "sales", to: input.to, transferDate: transferDate.toISOString() },
  };
  const facts: OwnershipChangeFacts = { companyId: input.companyId, unitId: input.unitId, transferDate, context, buyerCount: buyers.length };
  for (const l of ports.listeners) await l.beforeOwnershipChange(db, facts);

  const detached = await ports.source.detach(db, { companyId: input.companyId, unitId: input.unitId, on: transferDate, context });
  const ownership = await transferOwnership(db, {
    companyId: input.companyId,
    unitId: input.unitId,
    transferDate,
    buyers,
    authorisedByPersonId: input.authorisedByPersonId ?? null,
    context,
  });
  const listeners: Record<string, Record<string, unknown>> = {};
  for (const l of ports.listeners) listeners[l.module] = await l.afterOwnershipChange(db, { ...facts, transfer: ownership });
  const attached = await target.attach(db, { companyId: input.companyId, unitId: input.unitId, target: ref, on: transferDate, context });

  return {
    unitId: input.unitId,
    saleRef: input.saleRef,
    to: input.to,
    transferDate: transferDate.toISOString(),
    detached,
    ownership,
    attached,
    listeners,
  };
}
