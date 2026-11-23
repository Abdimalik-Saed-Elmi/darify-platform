import type { Prisma } from "@prisma/client";
import { HandoverRefused, type HandoverTarget, type OwnershipChangeListener } from "@/areas/core/unit-handover";
import { attachRentalUnit, listRentalUnitPeriods } from "@/areas/pm/rental-unit.service";
import { NO_MANDATE_YET, type ManagementMandatePort } from "@/areas/pm/management-mandate.port";
import { ownershipHandover } from "@/areas/core/unit-history.service";
import { businessDay, findActiveJournalEntry, getBooksStartDate } from "@/services/books/books.service";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { dayOwnerAcrossHandover, handoverAfterDay } from "@/areas/core/ownership-handover";
import { findActiveUnitOwnerId } from "@/services/owner-charge.service";
import { JournalRuleError } from "@/services/books/journal-rules";
import { syncUnitOccupancy } from "@/services/unit-occupancy.service";

/**
 * Property Management's side of the unit handover (brief 8 section I). pm reads only its own
 * records and core: never sales or assoc.
 *
 * Two roles:
 *   - TARGET: the Unit comes into PM. pm's role table (RentalUnit, section F's minimal
 *     pm.rental_unit) attaches from the transfer date through F's attachRentalUnit, or CONTINUES when
 *     the Unit was already in PM while it was for sale (section F's hard part: both roles at once).
 *   - LISTENER on every change of Owner, whatever the target, because a tenanted Unit has a pm Lease
 *     whether it goes to PM or to an association.
 *
 * THE LEASE IS NOT WRITTEN. Not here, not by anything this calls: syncUnitOccupancy writes only the
 * Occupancy caches (Unit.status, Ownership.occupancyType) and appends lease Unit Events if the
 * Lease changed (it did not, so it appends none). The tenant keeps the same Lease, invoices,
 * schedules and receipts; the new Owner inherits the Lease by inheriting the Unit.
 *
 * WHY THE GUARD (ADR-046 M6-Q1 and M6-Q2, with today's code). Today's collection code credits rent
 * to the Unit's ACTIVE Owner at the moment of payment (owner-ledger.service.ts
 * postOwnerRentCollection: known-bugs row 9, reproduced in Phase 0 and fixed in Phase 1). After a
 * change of Owner, rent for a period before the change, collected after it, would go to the buyer;
 * M6-Q1 says it goes to the seller, whose Ownership covers the period. So the handover REFUSES while
 * the Unit has an open Invoice for a period that starts before the transfer date. With that guard,
 * every payment collected after the handover is for a period the buyer owns, and today's code puts
 * it on the right Owner. Likewise a transfer dated before Invoices or Management Charges already
 * issued for later periods is a back-dated change of Owner, which M6-Q2 allows only as a correction
 * that reverses and re-posts; that correction is not built, so it is refused too.
 */
type Db = Prisma.TransactionClient;

/** Exported for the building attachment's end test (Brief 16), which asks the same question of an Invoice's balance. */
export const MONEY_EPSILON = 0.005;

/** Business days ("YYYY-MM-DD" in the business timezone; ledger review D6), from..to inclusive. */
function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00.000Z`); d.toISOString().slice(0, 10) <= to; d = new Date(d.getTime() + 86_400_000)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
const prevDay = (day: string) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() - 86_400_000).toISOString().slice(0, 10);

/**
 * What blocks a change of Owner on this Unit at `transferDate`, in pm's records. Empty: none.
 * Days are compared as BUSINESS days in the Company's zone (ledger review D6; Brief 15 A: the
 * Company's own zone, not BUSINESS_TZ). Invoice periods written by earlier code at local midnight
 * (21:00Z the day before, for Mogadishu) and the UTC-midnight labels written now read the same.
 */
export async function ownerChangeBlockers(db: Db, args: { companyId: string; unitId: string; transferDate: Date }) {
  const { companyId, unitId, transferDate } = args;
  const transferDay = transferDate.toISOString().slice(0, 10);
  const tz = await companyTimeZone(db, companyId);
  const invoices = await db.invoice.findMany({
    where: { companyId, unitId, isDeleted: false, status: { not: "CANCELLED" } },
    select: { id: true, leaseId: true, invoiceNumber: true, periodStartDate: true, periodEndDate: true, rentPeriods: true, balance: true, status: true, invoiceDate: true, totalAmount: true },
    orderBy: { periodStartDate: "asc" },
  });
  const view = (i: (typeof invoices)[number]) => ({
    invoiceNumber: i.invoiceNumber,
    periodStart: businessDay(i.periodStartDate, tz),
    periodEnd: businessDay(i.periodEndDate, tz),
    balance: i.balance,
    status: i.status,
  });
  const openBeforeTransfer = invoices.filter((i) => businessDay(i.periodStartDate, tz) < transferDay && i.balance > MONEY_EPSILON).map(view);
  const issuedForLaterPeriods = invoices.filter((i) => businessDay(i.periodStartDate, tz) >= transferDay).map(view);
  const chargeLines = await db.ownerInvoiceLine.findMany({
    where: { companyId, unitId, ownerInvoice: { status: { not: "CANCELLED" } } },
    select: { ownerInvoice: { select: { invoiceNumber: true, periodStart: true } } },
  });
  const managementChargesForLaterPeriods = chargeLines
    .filter((l) => businessDay(l.ownerInvoice.periodStart, tz) >= transferDay)
    .map((l) => ({ invoiceNumber: l.ownerInvoice.invoiceNumber, periodStart: businessDay(l.ownerInvoice.periodStart, tz) }));

  // Ledger review D1: rent days before the transfer that no Invoice covers yet. Invoiced later (back
  // rent, a manual Invoice), today's code would post them to the buyer. Every day of a rent-bearing
  // Lease before the transfer must be on some Invoice (its period, or a rentPeriods line).
  // One occupancy path (the owner, 23 November 2026, 17:00 section 1): the filter on occupantType TENANT is gone. Every
  // Lease is a tenant's Lease, and "rent-bearing" is the figure (rentAmount > 0), never the kind.
  const leases = await db.lease.findMany({
    where: { companyId, unitId, isDeleted: false, rentAmount: { gt: 0 }, status: { notIn: ["PENDING", "CANCELLED"] } },
    select: { id: true, startDate: true, endDate: true, terminatedAt: true },
  });
  const unbilledBeforeTransfer: Array<{ leaseId: string; fromDay: string; toDay: string; days: number }> = [];
  for (const l of leases) {
    const first = businessDay(l.startDate, tz);
    const ends = [prevDay(transferDay), ...(l.endDate ? [businessDay(l.endDate, tz)] : []), ...(l.terminatedAt ? [businessDay(l.terminatedAt, tz)] : [])];
    const last = ends.sort()[0];
    if (last < first) continue;
    const covered = new Set<string>();
    for (const i of invoices.filter((x) => x.leaseId === l.id)) {
      const spans: Array<{ s: string; e: string }> = [{ s: businessDay(i.periodStartDate, tz), e: businessDay(i.periodEndDate, tz) }];
      for (const rp of Array.isArray(i.rentPeriods) ? (i.rentPeriods as Array<{ periodStart?: string; periodEnd?: string }>) : []) {
        if (rp?.periodStart && rp?.periodEnd) spans.push({ s: businessDay(new Date(rp.periodStart), tz), e: businessDay(new Date(rp.periodEnd), tz) });
      }
      for (const sp of spans) for (const d of daysBetween(sp.s, sp.e)) covered.add(d);
    }
    const gap = daysBetween(first, last).filter((d) => !covered.has(d));
    if (gap.length) unbilledBeforeTransfer.push({ leaseId: l.id, fromDay: gap[0], toDay: gap[gap.length - 1], days: gap.length });
  }
  // Brief 9 B1, ledger review D7: a pre-transfer Invoice that never got its INVOICE Journal Entry
  // (a PostingFailure, or saved before the Books Start Date was set later in the past) would be posted
  // later by the catch-up or a heal. Those now resolve the Owner by period (core
  // ownership-handover.ts), but the handover still refuses: the books must be whole on the day the
  // Unit changes hands, so the seller's statement closes on posted entries. Only Invoices the books
  // would post count: dated on or after the Books Start Date, with something to post.
  const booksStart = await getBooksStartDate(db, companyId);
  const notPostedBeforeTransfer: ReturnType<typeof view>[] = [];
  if (booksStart) {
    for (const i of invoices) {
      if (businessDay(i.periodStartDate, tz) >= transferDay || i.invoiceDate.getTime() < booksStart.getTime() || !(i.totalAmount > MONEY_EPSILON)) continue;
      if (!(await findActiveJournalEntry(db, companyId, { type: JOURNAL_SOURCE.INVOICE, id: i.id }))) notPostedBeforeTransfer.push(view(i));
    }
  }
  /*
   * THE BUYER IS NOT HANDED A LEASE AT ZERO WITHOUT BEING TOLD. Added 23 November 2026, after an
   * independent review found the one money hole the one-occupancy-path ruling left.
   *
   * The guard that used to refuse a handover on an owner-occupied Lease is gone, and rightly: the
   * ruling withdrew that KIND of lease. But the harm it prevented was never a kind, it was a figure.
   * After the handover of a Unit the seller occupies at zero rent:
   *   - the seller stays, on the rent written on his Lease;
   *   - the buyer INHERITS that Lease and is billed the flat Management Charge every period, because
   *     the charge is billed by Ownership with no occupancy condition;
   *   - the buyer receives no rent;
   *   - and `readTenancyDisclosure` tells him a tenancy exists but NOT what it costs him, because
   *     ADR-012 withholds the rent on purpose.
   * So the buyer pays to hold a Unit that earns him nothing, and nothing in the system said so.
   *
   * IT IS A BLOCKER AND NOT A DISCLOSURE, deliberately: ADR-012 decides what a buyer may be told
   * about a tenant's money, and overriding an ADR is not mine to do. This is the mechanism built for
   * exactly this - "what blocks a change of Owner on this Unit" - and it names the Lease and its
   * figure to the people doing the handover, who already see the Unit's own money.
   *
   * THE TEST IS THE FIGURE, NOT THE KIND (`rentAmount <= 0`), which is the ruling's own preference:
   * "the distinction it carried is a figure, not a kind". A Lease at market rent transfers silently,
   * as it always has. A Lease at zero stops and asks.
   */
  /*
   * CORRECTED TWICE. Review 2 found this filter refusing sales on leases already over; review 3 found
   * my correction had overshot in both directions at once. The rule is now derived from what the
   * schema and this codebase's own helpers actually mean, and it needs BOTH halves - a status test
   * alone misses the date cases, and a date test alone misses the leases that carry no date.
   *
   * WHAT REVIEW 2 FOUND. `notIn: ["PENDING", "CANCELLED"]`. Terminating sets `terminatedAt` and
   * leaves `endDate` alone, and I selected neither - so a zero-rent lease terminated in June with a
   * contract to 2027 refused a September sale, telling the operator to end a lease that had ended.
   * And excluding PENDING - the SCHEMA DEFAULT - missed this refusal's own stated harm: a zero-rent
   * lease written for next month, left pending, sold.
   *
   * WHAT REVIEW 3 THEN FOUND IN MY FIX, and both were right:
   *
   *   RENEWED WAS EXCLUDED ON A PREMISE THIS CODEBASE CONTRADICTS. I wrote "superseded by the lease
   *   that renewed it". There is no successor lease. `unit-history-rules.ts` is explicit - a renewal
   *   moves the SAME row's contract end: "a lease that is not terminated has its contract end moved
   *   later, or made open-ended... **Only the end moves.**" So RENEWED means EXTENDED AND STILL
   *   RUNNING, the opposite of what I assumed. Nothing in `src/` writes it; the only writer is the
   *   operator, through the status dropdown on the lease screen. So the refusal could be evaded with
   *   one field and no record falsified: set Status to Renewed, sell, set it back. That is the PENDING
   *   fault again - a status word excluded on an assumption about what it means.
   *
   *   AND A LEASE WHOSE STATUS SAYS IT IS OVER WITH NO DATE TO SHOW IT STILL REFUSED THE SALE.
   *   `expireLease` writes `status: EXPIRED` and NO date, and an open-ended lease has no `endDate` to
   *   close it. So the ruling's own central case - an owner living in his own unit at zero rent,
   *   open-ended, who moves out and whose lease is marked Expired - refused the sale, with the remedy
   *   "end the lease" already done and no date to transfer after. That is review 2's harm restored
   *   under a different word: fixed for `terminatedAt`, left open for EXPIRED.
   *
   * SO: STATUS SAYS WHETHER IT CAN STILL RUN, DATES SAY WHETHER IT HAS STOPPED.
   *   - ACTIVE, PENDING, RENEWED  -> the buyer carries it, unless a date has closed it;
   *   - CANCELLED                 -> never ran;
   *   - TERMINATED, EXPIRED       -> the operator has said it is over, and that is true whether or
   *                                  not a date was written, which is the half I had missing.
   * The closing day is the EARLIEST of `terminatedAt` and pm's own `moveOutDate ?? endDate`
   * (`leaseLastDay`, R10-R1(a)) - I had ignored `moveOutDate` entirely, so a tenant who had moved out
   * with a future contract end still blocked the sale.
   *
   * I did not take review 3's own suggested fix (`status: { in: ["ACTIVE","PENDING"] }` plus the
   * dates): it drops RENEWED, so the evasion it had just found would have survived its own remedy.
   *
   * ONE EVASION REMAINS AND IT IS NOW SETTLED FROM THE OTHER SIDE: a rent of 0.01 passes, because
   * MONEY_EPSILON is 0.005. The owner ruled (22:35) that no floor is named and that the buyer is told
   * the rent instead - his ADR-012 amendment. Block the nothing; disclose the rest.
   */
  const INHERITABLE_STATUSES = ["ACTIVE", "PENDING", "RENEWED"] as const;

  const zeroRentInherited = (
    await db.lease.findMany({
      where: {
        companyId,
        unitId,
        isDeleted: false,
        rentAmount: { lte: MONEY_EPSILON },
        status: { in: [...INHERITABLE_STATUSES] },
      },
      select: {
        id: true,
        startDate: true,
        endDate: true,
        moveOutDate: true,
        terminatedAt: true,
        rentAmount: true,
      },
    })
  )
    .filter((l) => {
      // pm's own rule for a lease's last day, plus the early-termination date. The earliest wins:
      // a tenant who has moved out has stopped, whatever the contract end still says.
      const lastDay = l.moveOutDate ?? l.endDate ?? null;
      const closers = [lastDay, l.terminatedAt].filter((d): d is Date => !!d).map((d) => businessDay(d, tz));
      return closers.length === 0 || closers.sort()[0]! >= transferDay;
    })
    .map((l) => ({
      leaseId: l.id,
      rentAmount: l.rentAmount,
      startDay: businessDay(l.startDate, tz),
      endDay: l.endDate ? businessDay(l.endDate, tz) : null,
      movedOutOn: l.moveOutDate ? businessDay(l.moveOutDate, tz) : null,
      terminatedOn: l.terminatedAt ? businessDay(l.terminatedAt, tz) : null,
    }));

  return {
    openBeforeTransfer,
    issuedForLaterPeriods,
    managementChargesForLaterPeriods,
    unbilledBeforeTransfer,
    notPostedBeforeTransfer,
    zeroRentInherited,
  };
}

/**
 * Ledger review D2: re-splitting a Payment must not move rent already credited to one Owner onto
 * another. Today's re-split re-posts to the Unit's LIVE Owner (known-bugs row 9). On a Unit whose
 * current Ownership began by a handover, that would take a seller's rent and give it to the buyer,
 * so it is refused. Units whose Owner changed the old way keep today's behaviour (Phase 0).
 */
export async function assertResplitKeepsOwner(db: Db, args: { companyId: string; unitId: string; paymentId: string }): Promise<void> {
  const posted = await db.ownerLedgerTransaction.findFirst({
    where: { companyId: args.companyId, referenceId: args.paymentId, type: "RENT_INCOME", isDeleted: false },
    select: { ownerId: true },
  });
  const tz = await companyTimeZone(db, args.companyId);
  if (!posted) {
    // Brief 9 B1, ledger review D7: a Payment with NO Owner Ledger row yet (its rent share was 0, or
    // it never posted) has no Owner to keep, so the check above saw nothing and the re-split put the
    // rent on the live Owner. Use the Owner of the Invoice's period instead, when a handover lies
    // after that period's first day (core ownership-handover.ts; WHOLE_PERIOD, ADR-046 M6-Q3).
    const pay = await db.financialPayment.findFirst({ where: { id: args.paymentId, companyId: args.companyId }, select: { invoiceId: true } });
    const inv = pay?.invoiceId ? await db.invoice.findFirst({ where: { id: pay.invoiceId, companyId: args.companyId }, select: { periodStartDate: true } }) : null;
    if (!inv) return;
    const across = await dayOwnerAcrossHandover(db, { companyId: args.companyId, unitId: args.unitId, day: businessDay(inv.periodStartDate, tz) });
    if (!across) return;
    if (across.ownerId && across.ownerId === (await findActiveUnitOwnerId(db, args.companyId, args.unitId))) return;
    throw new JournalRuleError(
      `This Payment is for a period before the Unit was sold (handover on ${across.handover.transferDate.slice(0, 10)}). Re-splitting it now would credit its rent to the new Owner, so it is refused. Record a correction instead.`,
    );
  }
  const active = await db.ownership.findFirst({
    where: { companyId: args.companyId, unitId: args.unitId, isDeleted: false, isActive: true },
    orderBy: { startDate: "desc" },
    select: { id: true, ownerId: true },
  });
  if (!active || active.ownerId === posted.ownerId) return;
  // Brief 8: the current Ownership came from a handover.
  const h = await ownershipHandover(db, active.id);
  // Brief 9 B1, ledger re-review N2: or a handover lies after the Payment's period (or the day it was
  // paid), even when an old-way change of Owner came later: the rent was credited before that sale.
  const across = h ? null : await handoverAfterPaymentDays(db, args);
  const transferDate = h?.transferDate ?? across?.transferDate;
  if (!transferDate) return;
  throw new JournalRuleError(
    `This Payment's rent was credited to the Owner before the Unit was sold (handover on ${transferDate.slice(0, 10)}). Re-splitting it now would move that rent to the new Owner, so it is refused. Record a correction instead.`,
  );
}

/** Brief 9 B1, N2: the first handover after the Payment's period start or its paid day, if any. */
async function handoverAfterPaymentDays(db: Db, args: { companyId: string; unitId: string; paymentId: string }) {
  const pay = await db.financialPayment.findFirst({ where: { id: args.paymentId, companyId: args.companyId }, select: { invoiceId: true, paymentMonth: true, paidAt: true } });
  if (!pay) return null;
  const tz = await companyTimeZone(db, args.companyId);
  const inv = pay.invoiceId ? await db.invoice.findFirst({ where: { id: pay.invoiceId, companyId: args.companyId }, select: { periodStartDate: true } }) : null;
  const month = /^(\d{4})-(0[1-9]|1[0-2])(?!\d)/.exec(pay.paymentMonth ?? "");
  const days = [inv ? businessDay(inv.periodStartDate, tz) : month ? `${month[1]}-${month[2]}-01` : null, businessDay(pay.paidAt, tz)].filter((d): d is string => !!d).sort();
  return handoverAfterDay(db, { companyId: args.companyId, unitId: args.unitId, day: days[0] });
}

export function makePmHandover(mandate: ManagementMandatePort = NO_MANDATE_YET): { target: HandoverTarget; listener: OwnershipChangeListener } {
  const target: HandoverTarget = {
    module: "pm",
    acceptsJointOwnership: false,
    async check() {
      // Nothing beyond the Unit itself, which the caller has checked: any live Unit can be managed.
    },
    async attach(db, { companyId, unitId, on, context }) {
      const open = (await listRentalUnitPeriods(db, companyId, unitId)).find((p) => p.effectiveTo === null);
      if (open) return { module: "pm", roleKind: "PM_RENTAL_UNIT", ref: open.id, outcome: "CONTINUED" };
      // Section F's role service: its rules, its row, and the ROLE_ATTACHED Unit Event through core.
      const row = await attachRentalUnit(db, { companyId, unitId, effectiveFrom: on, context });
      return { module: "pm", roleKind: "PM_RENTAL_UNIT", ref: row.id, outcome: "ATTACHED" };
    },
  };

  const listener: OwnershipChangeListener = {
    module: "pm",
    async beforeOwnershipChange(db, { companyId, unitId, transferDate, buyerCount }) {
      // Ledger review D5: joint buyers into a Unit pm still manages (its RentalUnit or a running Lease),
      // whatever the target. pm has no Representative Owner yet, and its rent lookup would credit one
      // co-owner with everything.
      if (buyerCount > 1) {
        const inPm = (await listRentalUnitPeriods(db, companyId, unitId)).some((p) => p.effectiveTo === null);
        const leased = await db.lease.count({ where: { companyId, unitId, isDeleted: false, status: { in: ["ACTIVE", "PENDING"] } } });
        if (inPm || leased) {
          throw new HandoverRefused(
            "JOINT_OWNERSHIP_WHILE_IN_PM",
            "Property Management still manages this Unit (a rental role or a Lease) and deals with one Representative Owner (ADR-004). Hand it over to one buyer, or end PM's role first.",
            { buyers: buyerCount, rentalRoleOpen: inPm, leases: leased },
          );
        }
      }
      // Ledger review D4 stood here: a seller living in the Unit on an owner-occupier Lease refused
      // the handover (OWNER_OCCUPIED_LEASE_OPEN), because the buyer's Ownership would have been cached
      // owner-occupied and the seller would have stayed rent-free. One occupancy path
      // (the owner, 23 November 2026, 17:00 section 1) withdraws the kind of Lease that guard looked
      // for: the seller's Lease is a tenant's Lease, and the buyer inherits it with the Unit like any
      // other, at the rent written on it.
      //
      // AND IT IS DECIDED NOW, 23 November 2026, after an independent review named it as the one
      // money hole this ruling left. A Lease the buyer inherits at ZERO rent refuses the handover
      // until somebody deals with it (RENT_FREE_LEASE_INHERITED below). THE TEST IS THE FIGURE, NOT
      // THE KIND - which is the ruling's own preference, "the distinction it carried is a figure, not
      // a kind" - so it is `rentAmount <= 0` and NOT "is the seller the tenant". A Lease at market
      // rent transfers silently as it always has.
      const b = await ownerChangeBlockers(db, { companyId, unitId, transferDate });
      if (b.openBeforeTransfer.length) {
        throw new HandoverRefused(
          "RENT_OPEN_BEFORE_TRANSFER",
          "The Unit has unpaid Invoices for periods that start before the transfer date. Rent for those periods belongs to the seller (ADR-046 M6-Q1), but a payment recorded after the handover would be credited to the buyer. Settle or cancel them before the handover.",
          { invoices: b.openBeforeTransfer },
        );
      }
      if (b.unbilledBeforeTransfer.length) {
        throw new HandoverRefused(
          "RENT_UNBILLED_BEFORE_TRANSFER",
          "Rent for days before the transfer date has not been invoiced. It belongs to the seller (ADR-046 M6-Q1), but an Invoice raised after the handover would be posted to the buyer. Invoice and settle it before the handover.",
          { unbilled: b.unbilledBeforeTransfer },
        );
      }
      if (b.notPostedBeforeTransfer.length) {
        throw new HandoverRefused(
          "RENT_NOT_POSTED_BEFORE_TRANSFER",
          "Invoices for periods before the transfer date have no Journal Entry yet (a posting failed, or they were saved before the Books Start Date was set). Post them first (run the books catch-up), so the seller's books are complete on the day the Unit changes hands.",
          { invoices: b.notPostedBeforeTransfer },
        );
      }
      if (b.issuedForLaterPeriods.length || b.managementChargesForLaterPeriods.length) {
        throw new HandoverRefused(
          "BACKDATED_TRANSFER_NEEDS_CORRECTION",
          "Invoices or Management Charges were already issued for periods from the transfer date onward, under the seller. A back-dated change of Owner is allowed only as a correction that reverses and re-posts them (ADR-046 M6-Q2), which is not built yet.",
          { invoices: b.issuedForLaterPeriods, managementCharges: b.managementChargesForLaterPeriods },
        );
      }
      if (b.zeroRentInherited.length) {
        /*
         * LAST OF THE FIVE, AND NOW ACTUALLY LAST. It sat fourth until a reviewer pointed out that
         * the comment claiming it was last was simply false, and that the order cost an operator a
         * round trip: he was told to re-price the lease, did so, retried, and only then met
         * BACKDATED_TRANSFER_NEEDS_CORRECTION - the one refusal with no remedy built. The answerable
         * question was hiding the unanswerable one.
         *
         * The four above are about money already in the books or already issued, which has to be
         * settled whatever anybody decides about this lease. This one is a judgement about a cost the
         * buyer would carry forward: the flat Management Charge every period on a unit that earns him
         * nothing, with ADR-012 stopping the disclosure from telling him the rent.
         */
        throw new HandoverRefused(
          "RENT_FREE_LEASE_INHERITED",
          "The buyer would inherit a lease with no rent on it, and would still be billed the management charge for the unit every period. End or re-price the lease before the handover, or transfer the unit on a date after it ends.",
          { leases: b.zeroRentInherited },
        );
      }
    },
    async afterOwnershipChange(db, { companyId, unitId, transferDate, transfer }) {
      // The new Ownership carries the Occupancy cache's default (VACANT); pm's single cache writer
      // fills it from the Unit's Lease, exactly as createOwnershipRecord does after openOwnership.
      const occupancy = await syncUnitOccupancy(unitId, db);
      const m = await mandate.ownerChanged(db, {
        companyId,
        unitId,
        transferDate,
        endedOwnershipIds: transfer.ended.map((o) => o.ownershipId),
        newOwnerships: transfer.began.map((o) => ({ ownershipId: o.ownershipId, personId: o.personId, ownerShare: o.ownerShare })),
        arrearsAssignedToBuyer: [],
      });
      return { occupancy, mandateImplemented: mandate.implemented, mandate: m };
    },
  };

  return { target, listener };
}
