/**
 * The PM Reservation service (brief 14 D; round 10 R10-D1 (a), D2 to D5, D8; brief 15 C, R10-R1 to
 * R10-R6). The only writer of Reservation and ReservationEvent. By pattern of the sales Deal service
 * (src/business/sales/deal.service.ts), never by import: pm does not read sales (ADR-041(c)).
 *
 * - A Reservation is made with its holding deposit in one transaction: the record (HELD), the cash
 *   into a Cash & Bank Account, the Journal Entry (Dr Cash & Bank / Cr Holding Deposits Held) and the
 *   first ReservationEvent. Every later change is requested by name, dated, attributed, and written
 *   as a ReservationEvent in the same transaction as the state change and its money.
 * - It holds the Unit from `holdFrom` (the intended move-in date) to `holdUntil`, both inclusive
 *   (R10-R1 (a)). It is refused when those days overlap an ACTIVE Lease on the Unit (to
 *   `moveOutDate ?? endDate`; open-ended always overlaps); PENDING Leases stay outside (D1 (a)).
 * - The state change is a compare-and-set on the state the record was read in (the WaafiPay pattern):
 *   a second writer finds nothing to move and is refused.
 * - Money goes through the books' existing rails exactly as the Deal's does: `withCashAndBankTransaction`
 *   + `postCashAndBank` for the cash, `postJournalEntry` for the entry, both in that transaction. The
 *   deposit is a LIABILITY while held (reservation-posting-plans.ts); it is never posted as income.
 * - Three exits, each terminal: refund (cash back); convert (R10-R4/R5: one non-cash Payment onto the
 *   reserving Person's Lease's deposit Invoice, Dr 2070 / Cr Rent Receivable, any excess refunded in
 *   the same transaction; never refunded and re-taken); forfeit (R10-R6: Dr 2070 / Cr 2080, the
 *   pooled "Forfeited Holding Deposits, owed to owners", with the Owner on the date in the facts).
 * - The hold is derived, never stored (R10-D3 (b)): HELD and hold-until not yet passed, read against
 *   the Company's own calendar day (round 10 item G). Nothing here expires, converts or refunds on its own.
 * - Races: one HELD per Unit is a native partial unique index (R10-R2); a reservation against a Lease
 *   is closed by the per-Unit letting guard (R10-R3, unit-letting-guard.ts), written inside the
 *   transaction by both sides.
 * - Layer 4 (record scope) is pm's own check (src/business/pm/record-scope.ts), on every read and change,
 *   so jobs, exports and imports that bypass the route are refused the same way.
 *
 * Not built, by decision: a change of the dates of a live reservation (refund and re-make), the
 * deposit Invoice issued by the conversion itself (it must exist first), and daily letting (R10-D9).
 */
import type { Prisma, Reservation, ReservationEvent } from "@prisma/client";
import prisma from "@/lib/prisma";
import { NotFoundError } from "@/utils/errors";
import { companyCurrency } from "@/services/company-currency";
import { postCashAndBank, withCashAndBankTransaction, type TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE, isRetryableWriteConflict } from "@/services/financial/cash-and-bank-rules";
import { allocatePaymentsChronologically, chargesToPaymentFields, emptyCharges, invoiceChargeAmounts } from "@/services/financial/charges";
import { generateReceiptNumber } from "@/services/financial/account-ledger.service";
import { recordPaymentInBooks } from "@/services/financial/rent-postings.service";
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import { companyTimeZone } from "@/platform/company-time-zone";
import { ownershipsHeldOn } from "@/business/core/ownership-period";
import { assertBooksOpenFor, postJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { ensureForfeitedHoldingDepositAccount, ensureHoldingDepositAccount } from "@/services/books/holding-deposit-accounts";
import { assertPmRecordInScope, type PmRecordScope } from "../record-scope";
import { assertUnitsInPm } from "../pm-unit-scope";
import {
  assertTransition,
  companyToday,
  daysOverlap,
  holdRefusesLease,
  isHoldLive,
  isReservationState,
  leaseLastDay,
  majorToMinor,
  minorToMajor,
  parseHoldDates,
  planConversion,
  positiveMinor,
  ReservationRuleError,
  transitionDate,
  UnitHasHeldDeposit,
  UnitHeldByReservation,
  UnitLetOnHoldDates,
  type DepositEffect,
  type ReservationState,
} from "./reservation-rules";
import { planHoldingDepositForfeit, planHoldingDepositReceipt, planHoldingDepositRefund } from "./reservation-posting-plans";
import { claimUnitLetting, ensureUnitLettingGuard } from "./unit-letting-guard";
import { consumeReservationLink, quotedByReservationLink } from "./reservation-link.service";
import { recordIdPattern } from "@/utils/record-id";

type Db = Prisma.TransactionClient;
/** The Prisma client (or a test stand-in): queries plus `$transaction`. */
export type PmDb = Db & TransactionRunner;

const defaultDb = () => prisma as unknown as PmDb;

/** The Reservation moved between being read and being written: another change got there first (409). */
export class ReservationStateChanged extends Error {
  readonly statusCode = 409;
  constructor() {
    super("The reservation was changed by someone else; reload it and try again");
    this.name = "ReservationStateChanged";
  }
}

/**
 * Who and when, on every request that changes a Reservation. `scope` is the caller's record scope;
 * the controllers always pass it, and an internal caller that omits it acts for the whole Company.
 */
export type Attribution = { companyId: string; byUserId?: string | null; occurredAt?: Date | string | null; note?: string | null; now?: Date; scope?: PmRecordScope };

/** A Reservation as the API shows it: the record plus whether it holds the Unit today (derived). */
export type ReservationView = Reservation & { holdLive: boolean };
export type ReservationDetail = ReservationView & { events: ReservationEvent[] };

const OBJECT_ID = recordIdPattern(/^[0-9a-f]{24}$/i);

/** The Lease statuses a conversion may name: the Lease is being made or is running, not ended. */
const CONVERTIBLE_LEASE_STATUSES = new Set(["PENDING", "ACTIVE"]);

/** The PaymentMethod a transferred holding deposit is recorded under (as move-out's "Security deposit"). */
const HOLDING_DEPOSIT_PAYMENT_METHOD = "Holding deposit";

async function companyTodayFor(db: Db, companyId: string, now: Date): Promise<Date> {
  const company = await db.company.findUnique({ where: { id: companyId }, select: { timezone: true } });
  return companyToday(now, company?.timezone);
}

async function loadReservation(db: Db, companyId: string, reservationId: string, scope?: PmRecordScope): Promise<Reservation> {
  const reservation = await db.reservation.findFirst({ where: { id: reservationId, companyId } });
  if (!reservation) throw new NotFoundError("Reservation not found");
  if (scope) await assertPmRecordInScope(db, scope, { unitId: reservation.unitId, what: `reservation ${reservation.id}` });
  return reservation;
}

/**
 * One transaction on a Reservation (withCashAndBankTransaction, which retries write conflicts). A
 * write conflict that survives the retries means the record changed under this call, which is
 * `ReservationStateChanged` (409), not a raw database error.
 */
async function reservationTransaction<T>(work: (tx: Db) => Promise<T>, options: { client: PmDb }): Promise<T> {
  try {
    return await withCashAndBankTransaction(work, options);
  } catch (err) {
    if (isRetryableWriteConflict(err)) throw new ReservationStateChanged();
    throw err;
  }
}

async function findPerson(db: Db, companyId: string, personId: unknown): Promise<string> {
  if (typeof personId !== "string" || !OBJECT_ID.test(personId)) throw new ReservationRuleError("Choose the prospective tenant");
  const person = await db.person.findFirst({ where: { id: personId, companyId, isDeleted: false }, select: { id: true, isCompanySelf: true } });
  if (!person) throw new ReservationRuleError("The prospective tenant was not found");
  // brief 16 P3-A (ledger review F3): the Company's own Person is never a tenant.
  if (person.isCompanySelf === true) throw new ReservationRuleError("The company itself cannot be the prospective tenant");
  return person.id;
}

/**
 * Post one deposit Journal Entry; strict, so a deposit can never move without its entry. A plan that
 * yields nothing is an error here, not a skip (ledger review F5): the cash row is written in the
 * same transaction, so a null plan would be cash moving with no entry. The guards upstream
 * (positiveMinor, heldMinor > 0) make it unreachable; this holds even if one is removed.
 */
async function postReservationJournal(
  tx: Db,
  reservation: { id: string; companyId: string },
  input: { type: string; date: Date; memo: string; lines: ReturnType<typeof planHoldingDepositReceipt>; byUserId?: string | null },
): Promise<string | null> {
  if (!input.lines) throw new ReservationRuleError("The holding deposit has no amount to post");
  const result = await postJournalEntry(
    tx,
    { companyId: reservation.companyId, date: input.date, source: { type: input.type, id: reservation.id }, memo: input.memo, lines: input.lines, createdById: input.byUserId },
    { strict: true },
  );
  return result.status === "SKIPPED" ? null : result.entry.id;
}

/**
 * Refuses a new reservation while the Unit carries a HELD one (R10-D2, and ledger review F2). A live
 * hold refuses as a hold; a lapsed one refuses until its deposit is refunded, which is what the native
 * partial unique index (src/lib/partial-unique-indexes.ts, pm_reservations {companyId, unitId} where
 * state = HELD) enforces under concurrency. The service and the index say the same thing. CONVERTED,
 * FORFEITED and REFUNDED records are outside both.
 */
async function assertNoHeldReservation(db: Db, companyId: string, unitId: string, today: Date): Promise<void> {
  const held = await db.reservation.findMany({ where: { companyId, unitId, state: "HELD" }, orderBy: [{ holdUntil: "desc" }, { id: "asc" }] });
  if (!held.length) return;
  const live = held.find((r) => isHoldLive(r, today));
  if (live) throw new UnitHeldByReservation(live.id, live.holdFrom, live.holdUntil);
  throw new UnitHasHeldDeposit(held[0].id, held[0].holdUntil);
}

/**
 * R10-R1 (a), the owner's R10-D2 ruling: a Unit with an ACTIVE Lease MAY be reserved, but not for days
 * that Lease covers. The Lease runs from its start to `moveOutDate ?? endDate`, and an open-ended one
 * always overlaps. PENDING Leases stay outside (D1 (a)): they hold nothing.
 */
async function assertNoActiveLeaseOnHoldDates(db: Db, companyId: string, unitId: string, held: { holdFrom: Date; holdUntil: Date }): Promise<void> {
  const leases = await db.lease.findMany({
    where: { companyId, unitId, isDeleted: false, status: "ACTIVE" },
    select: { id: true, startDate: true, endDate: true, moveOutDate: true },
    orderBy: [{ startDate: "asc" }, { id: "asc" }],
  });
  for (const lease of leases) {
    const lastDay = leaseLastDay(lease);
    if (daysOverlap({ from: lease.startDate, to: lastDay }, { from: held.holdFrom, to: held.holdUntil })) throw new UnitLetOnHoldDates(lease.id, lastDay);
  }
}

/** MongoDB's duplicate key through Prisma: the index refused a second HELD reservation on the Unit. */
const isDuplicateKey = (err: unknown): boolean => !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

// ------------------------------------------------------------------ create

/**
 * A prospective tenant reserves a Unit from a move-in date to a hold-until date, paying the holding
 * deposit into a Cash & Bank Account. One transaction: the guard, the record, the cash, the entry and
 * the event.
 */
export async function createReservation(
  input: Attribution & { unitId: string; personId: unknown; holdFrom: unknown; holdUntil: unknown; depositMinor: unknown; moneyAccountId: unknown; paymentMethodId?: unknown; reservationLinkId?: unknown },
  db: PmDb = defaultDb(),
): Promise<ReservationView> {
  const now = input.now ?? new Date();
  const { companyId } = input;
  if (typeof input.unitId !== "string" || !OBJECT_ID.test(input.unitId)) throw new ReservationRuleError("Choose the unit");
  const unit = await db.unit.findFirst({ where: { id: input.unitId, companyId, isDeleted: false }, select: { id: true, buildingId: true } });
  if (!unit) throw new NotFoundError("Unit not found");
  if (input.scope) await assertPmRecordInScope(db, input.scope, { unitId: unit.id, what: `unit ${unit.id}` });
  if (typeof input.moneyAccountId !== "string" || !input.moneyAccountId) {
    throw new ReservationRuleError("Choose the Cash & Bank Account the holding deposit is paid into");
  }
  const accountId = input.moneyAccountId;
  const personId = await findPerson(db, companyId, input.personId);
  const today = await companyTodayFor(db, companyId, now);
  const { holdFrom, holdUntil } = parseHoldDates({ holdFrom: input.holdFrom, holdUntil: input.holdUntil }, today);
  // Brief 17 (the owner's ruling of 13 November 2026): a reservation is the beginning of a letting, and
  // it takes a holding deposit. In a Building with a Property Management period, a Unit is refused by
  // name before any money is taken (409, UNIT_NOT_IN_PROPERTY_MANAGEMENT) unless its role covers the
  // hold's OWN days, the move-in date to the hold-until date (ledger review F3), not today. A Building
  // with no period reserves exactly as before. Refunding, forfeiting or converting an existing
  // reservation settles money already held and is not refused.
  await assertUnitsInPm(db, {
    companyId,
    unitIds: [unit.id],
    on: holdFrom,
    through: holdUntil,
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management for the days of this hold, so it cannot be reserved for a tenant. ` +
      `Add the unit to Property Management on its building's page for those days first. No deposit was taken.`,
  });
  const depositMinor = positiveMinor(input.depositMinor, "The holding deposit");
  const at = transitionDate({ occurredAt: input.occurredAt, now });
  const currency = await companyCurrency(companyId, db);
  await assertNoHeldReservation(db, companyId, unit.id, today);
  await assertNoActiveLeaseOnHoldDates(db, companyId, unit.id, { holdFrom, holdUntil });
  await ensureUnitLettingGuard(db, companyId, unit.id);

  let created: Reservation;
  try {
    created = await reservationTransaction(
      async (tx) => {
        // R10-R3: the Unit's guard first, so a Lease written for this Unit at the same moment conflicts
        // with this transaction; then both rules again on this transaction's snapshot. The index is the
        // last word on two reservations.
        await claimUnitLetting(tx, companyId, unit.id);
        await assertNoHeldReservation(tx, companyId, unit.id, today);
        await assertNoActiveLeaseOnHoldDates(tx, companyId, unit.id, { holdFrom, holdUntil });
        let paymentMethodId: string | null = null;
        if (input.paymentMethodId) {
          const method = await tx.paymentMethod.findFirst({
            where: { id: String(input.paymentMethodId), companyId, isDeleted: false, isActive: true },
            select: { id: true },
          });
          if (!method) throw new ReservationRuleError("Payment method not found");
          paymentMethodId = method.id;
        }
        const reservation = await tx.reservation.create({
          data: {
            companyId,
            unitId: unit.id,
            personId,
            state: "HELD",
            holdFrom,
            holdUntil,
            depositMinor,
            currency,
            depositAccountId: accountId,
            depositPaymentMethodId: paymentMethodId,
            depositReceivedAt: at,
            depositOutcome: null,
            depositSettledAt: null,
            depositSettledAccountId: null,
            convertedLeaseId: null,
            transferredMinor: null,
            note: input.note ?? null,
            stateChangedAt: at,
            version: 0,
            createdById: input.byUserId ?? null,
          },
        });
        await assertBooksOpenFor(tx, companyId, at, "The holding deposit");
        const ledger = await ensureHoldingDepositAccount(tx, { companyId });
        const [cash] = await postCashAndBank(tx, {
          companyId,
          entries: [{ accountId, type: "CREDIT", amount: minorToMajor(depositMinor) }],
          referenceType: CASH_AND_BANK_REFERENCE.HOLDING_DEPOSIT,
          referenceId: reservation.id,
          description: "Holding deposit received, held for the prospective tenant",
          requireActive: true,
        });
        const journalEntryId = await postReservationJournal(tx, reservation, {
          type: JOURNAL_SOURCE.HOLDING_DEPOSIT_RECEIVED,
          date: at,
          memo: "Holding deposit received, held for the prospective tenant",
          lines: planHoldingDepositReceipt({ ledger, amountMinor: depositMinor, unitId: unit.id, buildingId: unit.buildingId, accountId }),
          byUserId: input.byUserId,
        });
        // The owner, 18 November 2026, 20:15 section 2.3: what the link quoted is copied onto the event,
        // beside what was taken. A read; it compares nothing and refuses nothing.
        const quoted = input.reservationLinkId != null ? await quotedByReservationLink(tx, { companyId, linkId: input.reservationLinkId }) : null;
        await tx.reservationEvent.create({
          data: {
            companyId,
            reservationId: reservation.id,
            kind: "TRANSITION",
            fromState: "HELD",
            toState: "HELD",
            occurredAt: at,
            byUserId: input.byUserId ?? null,
            note: input.note ?? null,
            facts: {
              effect: "RECEIVE",
              amountMinor: depositMinor,
              holdFrom: holdFrom.toISOString(),
              holdUntil: holdUntil.toISOString(),
              accountId,
              accountTransactionId: cash.transactionId,
              journalEntryId,
              ...(quoted ? { reservationLink: quoted } : {}),
            } as Prisma.InputJsonValue,
          },
        });
        // The owner, 18 November 2026, 15:25 section 1: a named link is consumed by the deposit recorded
        // against it. A compare-and-set in this transaction; a refusal rolls all of the above back.
        if (input.reservationLinkId != null) {
          await consumeReservationLink(tx, { companyId, linkId: input.reservationLinkId, reservationId: reservation.id, unitId: unit.id, personId, now });
        }
        return reservation;
      },
      { client: db },
    );
  } catch (err) {
    // Two reservations of one Unit at the same instant: the index lets one in; the other is answered
    // as the rule it broke, not as a database error (ledger review F2).
    if (isDuplicateKey(err)) throw new UnitHasHeldDeposit(null, null);
    // R10-R3: a Lease (or a reservation) on this Unit committed under this one and every retry lost.
    if (err instanceof ReservationStateChanged) {
      await assertNoHeldReservation(db, companyId, unit.id, today);
      await assertNoActiveLeaseOnHoldDates(db, companyId, unit.id, { holdFrom, holdUntil });
    }
    throw err;
  }
  return { ...created, holdLive: isHoldLive(created, today) };
}

// ------------------------------------------------------------ transitions

type MoneyResult = { data: Prisma.ReservationUpdateManyMutationInput; facts: Record<string, unknown> };

/**
 * One transition: refuse it unless the state machine allows it, then, in one transaction,
 * compare-and-set the state, do its money, and append its ReservationEvent.
 */
async function transition(
  db: PmDb,
  input: Attribution & { reservationId: string; to: ReservationState },
  money: (tx: Db, reservation: Reservation, at: Date, effect: DepositEffect) => Promise<MoneyResult>,
): Promise<Reservation> {
  const now = input.now ?? new Date();
  const reservation = await loadReservation(db, input.companyId, input.reservationId, input.scope);
  const from = reservation.state as ReservationState;
  const effect = assertTransition(from, input.to);
  const at = transitionDate({ occurredAt: input.occurredAt, lastChangedAt: reservation.stateChangedAt, now });

  return reservationTransaction(
    async (tx) => {
      const moved = await tx.reservation.updateMany({
        where: { id: reservation.id, companyId: reservation.companyId, state: reservation.state, version: reservation.version },
        data: { state: input.to, stateChangedAt: at, version: { increment: 1 } },
      });
      if (moved.count !== 1) throw new ReservationStateChanged();
      const { data, facts } = await money(tx, reservation, at, effect);
      if (Object.keys(data).length > 0) await tx.reservation.updateMany({ where: { id: reservation.id, companyId: reservation.companyId }, data });
      await tx.reservationEvent.create({
        data: {
          companyId: reservation.companyId,
          reservationId: reservation.id,
          kind: "TRANSITION",
          fromState: from,
          toState: input.to,
          occurredAt: at,
          byUserId: input.byUserId ?? null,
          note: input.note ?? null,
          facts: { effect, ...facts } as Prisma.InputJsonValue,
        },
      });
      return tx.reservation.findFirstOrThrow({ where: { id: reservation.id, companyId: reservation.companyId } });
    },
    { client: db },
  );
}

/**
 * Cash back out of a Cash & Bank Account, Dr Holding Deposits Held / Cr Cash & Bank, in the caller's
 * transaction: a refund, or a conversion's excess. The Account must cover it (requireFunds).
 */
async function refundHeld(
  tx: Db,
  reservation: Reservation,
  input: { amountMinor: number; refundAccountId?: unknown; at: Date; byUserId?: string | null; description: string },
): Promise<{ accountId: string; accountTransactionId: string; journalEntryId: string | null }> {
  const ledger = await ensureHoldingDepositAccount(tx, { companyId: reservation.companyId });
  const accountId = input.refundAccountId ?? reservation.depositAccountId;
  if (typeof accountId !== "string" || !accountId) throw new ReservationRuleError("Choose the Cash & Bank Account the holding deposit is refunded from");
  const unit = await tx.unit.findFirst({ where: { id: reservation.unitId, companyId: reservation.companyId }, select: { buildingId: true } });
  const [cash] = await postCashAndBank(tx, {
    companyId: reservation.companyId,
    entries: [{ accountId, type: "DEBIT", amount: minorToMajor(input.amountMinor) }],
    referenceType: CASH_AND_BANK_REFERENCE.HOLDING_DEPOSIT_REFUND,
    referenceId: reservation.id,
    description: input.description,
    requireFunds: true,
  });
  const journalEntryId = await postReservationJournal(tx, reservation, {
    type: JOURNAL_SOURCE.HOLDING_DEPOSIT_REFUND,
    date: input.at,
    memo: input.description,
    lines: planHoldingDepositRefund({ ledger, amountMinor: input.amountMinor, unitId: reservation.unitId, buildingId: unit?.buildingId, accountId }),
    byUserId: input.byUserId,
  });
  return { accountId, accountTransactionId: cash.transactionId, journalEntryId };
}

/** HELD -> REFUNDED: the holding deposit is paid back. Allowed before or after the hold-until day. */
export async function refundReservation(input: Attribution & { reservationId: string; refundAccountId?: unknown }, db: PmDb = defaultDb()): Promise<ReservationView> {
  const refunded = await transition(db, { ...input, to: "REFUNDED" }, async (tx, reservation, at, effect) => {
    if (effect !== "REFUND" || reservation.depositOutcome || reservation.depositMinor <= 0) return { data: {}, facts: {} };
    await assertBooksOpenFor(tx, reservation.companyId, at, "This change to the holding deposit");
    const out = await refundHeld(tx, reservation, {
      amountMinor: reservation.depositMinor,
      refundAccountId: input.refundAccountId,
      at,
      byUserId: input.byUserId,
      description: "Holding deposit refunded to the prospective tenant",
    });
    return {
      data: { depositOutcome: "REFUNDED", depositSettledAt: at, depositSettledAccountId: out.accountId },
      facts: { amountMinor: reservation.depositMinor, accountId: out.accountId, accountTransactionId: out.accountTransactionId, journalEntryId: out.journalEntryId },
    };
  });
  return { ...refunded, holdLive: false };
}

// ------------------------------------------------------------- conversion

async function getOrCreateHoldingDepositPaymentMethod(tx: Db, companyId: string): Promise<string> {
  const existing = await tx.paymentMethod.findFirst({
    where: { companyId, isDeleted: false, name: { equals: HOLDING_DEPOSIT_PAYMENT_METHOD, mode: "insensitive" } },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await tx.paymentMethod.create({
    data: { companyId, name: HOLDING_DEPOSIT_PAYMENT_METHOD, description: "A reservation's holding deposit transferred to the lease's security deposit", isActive: true },
    select: { id: true },
  });
  return created.id;
}

/**
 * The reserving Person's Lease the conversion names (R10-R5 (a)): on the reservation's Unit, in this
 * Company, not ended, and with that Person among its current Tenants. Anything else is refused.
 */
async function convertibleLease(tx: Db, reservation: Reservation, leaseId: unknown) {
  if (typeof leaseId !== "string" || !OBJECT_ID.test(leaseId)) throw new ReservationRuleError("Choose the lease the reservation becomes");
  const lease = await tx.lease.findFirst({
    where: { id: leaseId, companyId: reservation.companyId, isDeleted: false },
    select: { id: true, unitId: true, status: true, securityDeposit: true },
  });
  if (!lease) throw new ReservationRuleError("The lease was not found");
  if (lease.unitId !== reservation.unitId) throw new ReservationRuleError("The lease is for another unit; a reservation converts only into a lease on the unit it holds");
  if (!CONVERTIBLE_LEASE_STATUSES.has(lease.status)) throw new ReservationRuleError("The lease has ended; a reservation converts only into a pending or active lease");
  const parties = await tx.leaseTenant.findMany({ where: { leaseId: lease.id, isDeleted: false }, select: { tenantId: true } });
  const personIds = await personIdsOfTenants(tx, reservation.companyId, parties.map((p) => p.tenantId));
  if (!personIds.includes(reservation.personId)) {
    throw new ReservationRuleError("The lease is not the reserving person's; the holding deposit transfers only to that person's own lease");
  }
  return lease;
}

/**
 * HELD -> CONVERTED (R10-R4 (a), R10-R5 (a), D6): an explicit action naming the reserving Person's Lease
 * on the same Unit. In one transaction:
 * - the part of the holding deposit the Lease's deposit Invoice still needs (up to the deposit due) is
 *   transferred as ONE non-cash Payment on that Invoice, flagged `fromHoldingDeposit`, posted
 *   Dr Holding Deposits Held / Cr Rent Receivable by the rent books, the mirror of `fromSecurityDeposit`.
 *   It moves no cash: the cash arrived with the reservation. The Lease's deposit then reads as paid
 *   (deposit-settlement's `securityDepositHeld`, the rent run's "covered" test), so nothing is billed twice.
 * - any excess is refunded from a Cash & Bank Account (default: the one it was paid into).
 * - a shortfall stays due on the deposit Invoice.
 * The transferred part is never refunded and re-taken. A Lease with a deposit but no deposit Invoice is
 * refused ("issue it first"); a Lease with no deposit takes no transfer, so the whole amount is refunded.
 */
export async function convertReservation(
  input: Attribution & { reservationId: string; leaseId: unknown; refundAccountId?: unknown },
  db: PmDb = defaultDb(),
): Promise<ReservationView> {
  // Ledger review F2: the conversion writes the Unit's letting guard, so make sure it exists first.
  const before = await loadReservation(db, input.companyId, input.reservationId, input.scope);
  await ensureUnitLettingGuard(db, input.companyId, before.unitId);
  const converted = await transition(db, { ...input, to: "CONVERTED" }, async (tx, reservation, at, effect) => {
    if (effect !== "TRANSFER" || reservation.depositOutcome) throw new ReservationStateChanged();
    const companyId = reservation.companyId;
    await assertBooksOpenFor(tx, companyId, at, "This change to the holding deposit");
    // Ledger review F2: under the Unit's guard, and with a write to the Lease itself, so a termination
    // (or any other writer of this Lease) in flight conflicts with this transaction; the Lease's state
    // is re-read on this transaction's snapshot and must still be PENDING or ACTIVE.
    await claimUnitLetting(tx, companyId, reservation.unitId);
    const lease = await convertibleLease(tx, reservation, input.leaseId);
    const stillOpen = await tx.lease.updateMany({
      where: { id: lease.id, companyId, isDeleted: false, status: { in: [...CONVERTIBLE_LEASE_STATUSES] as ("PENDING" | "ACTIVE")[] } },
      data: { updatedAt: new Date() },
    });
    if (stillOpen.count !== 1) throw new ReservationRuleError("The lease has ended; a reservation converts only into a pending or active lease");

    // The deposit due on the Lease's deposit Invoice: billed less what its Payments already put on it.
    const leaseDepositMinor = majorToMinor(lease.securityDeposit);
    const invoice =
      leaseDepositMinor > 0
        ? await tx.invoice.findFirst({
            where: { companyId, leaseId: lease.id, isDeleted: false, includesSecurityDeposit: true, status: { not: "CANCELLED" } },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          })
        : null;
    if (leaseDepositMinor > 0 && !invoice) {
      throw new ReservationRuleError("Issue the lease's deposit invoice first, then convert.");
    }
    let depositDueMinor = 0;
    if (invoice) {
      const paid = (
        await tx.financialPayment.findMany({ where: { companyId, invoiceId: invoice.id, isDeleted: false, status: { not: "REFUNDED" } } })
      ).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
      const charges = invoiceChargeAmounts(invoice);
      let depositPaid = 0;
      for (const split of allocatePaymentsChronologically(charges, paid).values()) depositPaid += split.SECURITY_DEPOSIT;
      depositDueMinor = Math.max(0, majorToMinor(charges.SECURITY_DEPOSIT) - majorToMinor(depositPaid));
    }
    const plan = planConversion({ depositMinor: reservation.depositMinor, depositDueMinor });

    const facts: Record<string, unknown> = {
      leaseId: lease.id,
      invoiceId: invoice?.id ?? null,
      depositMinor: reservation.depositMinor,
      transferredMinor: plan.transferMinor,
      excessMinor: plan.excessMinor,
      shortfallMinor: plan.shortfallMinor,
    };

    if (plan.transferMinor > 0 && invoice) {
      const amount = minorToMajor(plan.transferMinor);
      const allocation = { ...emptyCharges(), SECURITY_DEPOSIT: amount };
      const receiptNumber = await generateReceiptNumber(companyId, tx);
      const paymentMethodId = await getOrCreateHoldingDepositPaymentMethod(tx, companyId);
      const payment = await tx.financialPayment.create({
        data: {
          companyId,
          invoiceId: invoice.id,
          tenantId: invoice.tenantId,
          unitId: invoice.unitId,
          leaseId: lease.id,
          amount,
          billedAmount: invoice.totalAmount,
          ...chargesToPaymentFields(allocation),
          fromHoldingDeposit: true,
          paymentMethodId,
          // The Cash & Bank Account that received the holding deposit's cash; this Payment moves none.
          accountId: reservation.depositAccountId,
          paymentMonth: calendarMonthKey(invoice.periodStartDate, await companyTimeZone(tx, companyId)),
          paidAt: at,
          status: amount + 1e-9 >= (invoice.balance ?? 0) ? "PAID" : "PARTIAL",
          receiptNumber,
          notes: "Holding deposit transferred from the reservation to the lease's security deposit",
          recordedById: input.byUserId ?? undefined,
        },
      });
      await recordPaymentInBooks(tx, {
        companyId,
        payment: { ...payment, fromHoldingDeposit: true },
        allocation,
        recordedById: input.byUserId,
      });
      const entry = await tx.journalEntry.findFirst({ where: { companyId, sourceType: JOURNAL_SOURCE.PAYMENT, sourceId: payment.id }, select: { id: true } });
      Object.assign(facts, { paymentId: payment.id, receiptNumber, journalEntryId: entry?.id ?? null });
    }

    let settledAccountId: string | null = null;
    if (plan.excessMinor > 0) {
      const out = await refundHeld(tx, reservation, {
        amountMinor: plan.excessMinor,
        refundAccountId: input.refundAccountId,
        at,
        byUserId: input.byUserId,
        description: "Holding deposit above the lease's security deposit, refunded to the tenant",
      });
      settledAccountId = out.accountId;
      Object.assign(facts, { refundAccountId: out.accountId, refundAccountTransactionId: out.accountTransactionId, refundJournalEntryId: out.journalEntryId });
    }

    return {
      data: {
        depositOutcome: plan.transferMinor > 0 ? "TRANSFERRED" : "REFUNDED",
        depositSettledAt: at,
        depositSettledAccountId: settledAccountId,
        convertedLeaseId: lease.id,
        transferredMinor: plan.transferMinor,
      },
      facts,
    };
  });
  return { ...converted, holdLive: false };
}

// ---------------------------------------------------------------- forfeit

/**
 * The Owner(s) holding the Unit on a date, for the forfeit's facts (R10-R6 (a)). Read from core
 * Ownership with the fields named (the frozen-response omit hides personId and ownerShare otherwise).
 * None is a real answer: a Unit with no Ownership still forfeits to the pooled account.
 */
async function ownersOnDate(tx: Db, companyId: string, unitId: string, day: Date) {
  const rows = await tx.ownership.findMany({
    where: { companyId, unitId, isDeleted: false },
    select: { id: true, ownerId: true, personId: true, ownerShare: true, startDate: true, endDate: true, isActive: true, isDeleted: true },
  });
  return ownershipsHeldOn(rows, day).map((o) => ({ ownershipId: o.id, ownerId: o.ownerId, personId: o.personId ?? null, ownerShare: o.ownerShare ?? null }));
}

/**
 * HELD -> FORFEITED (R10-R6 (a), D7): the prospective tenant loses the holding deposit. No cash moves:
 * Dr Holding Deposits Held / Cr Forfeited Holding Deposits, owed to owners (2080), a pooled liability
 * created on first use, with the Unit (and Building) on the line. It is never income. The Owner holding
 * the Unit on the forfeit date is named in the event's facts only; it reaches the Owner Ledger when
 * item A settles who the owner is (one transfer journal, 2080 -> 2100).
 */
export async function forfeitReservation(input: Attribution & { reservationId: string }, db: PmDb = defaultDb()): Promise<ReservationView> {
  const forfeited = await transition(db, { ...input, to: "FORFEITED" }, async (tx, reservation, at, effect) => {
    if (effect !== "FORFEIT" || reservation.depositOutcome || reservation.depositMinor <= 0) throw new ReservationStateChanged();
    const companyId = reservation.companyId;
    await assertBooksOpenFor(tx, companyId, at, "This change to the holding deposit");
    const ledger = await ensureHoldingDepositAccount(tx, { companyId });
    const owed = await ensureForfeitedHoldingDepositAccount(tx, { companyId });
    const unit = await tx.unit.findFirst({ where: { id: reservation.unitId, companyId }, select: { buildingId: true } });
    const journalEntryId = await postReservationJournal(tx, reservation, {
      type: JOURNAL_SOURCE.HOLDING_DEPOSIT_FORFEIT,
      date: at,
      memo: "Holding deposit forfeited, owed to the unit's owners",
      lines: planHoldingDepositForfeit({ ledger, forfeited: owed, amountMinor: reservation.depositMinor, unitId: reservation.unitId, buildingId: unit?.buildingId }),
      byUserId: input.byUserId,
    });
    const owners = await ownersOnDate(tx, companyId, reservation.unitId, at);
    return {
      data: { depositOutcome: "FORFEITED", depositSettledAt: at, depositSettledAccountId: null },
      facts: { amountMinor: reservation.depositMinor, journalEntryId, owedToOwnersOn: at.toISOString().slice(0, 10), owners },
    };
  });
  return { ...forfeited, holdLive: false };
}

// ------------------------------------------------------------------- reads

export async function getReservation(input: { companyId: string; reservationId: string; scope?: PmRecordScope; now?: Date }, db: PmDb = defaultDb()): Promise<ReservationDetail> {
  const reservation = await loadReservation(db, input.companyId, input.reservationId, input.scope);
  const [events, today] = await Promise.all([
    db.reservationEvent.findMany({ where: { reservationId: reservation.id, companyId: reservation.companyId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    companyTodayFor(db, input.companyId, input.now ?? new Date()),
  ]);
  return { ...reservation, holdLive: isHoldLive(reservation, today), events };
}

/**
 * The Company's Reservations, newest first. `live` narrows to the ones holding their Unit today (or,
 * when false, to the ones that are not). A scoped caller sees only Units in their Buildings.
 */
export async function listReservations(
  input: { companyId: string; unitId?: unknown; personId?: unknown; state?: unknown; live?: unknown; scope?: PmRecordScope; now?: Date },
  db: PmDb = defaultDb(),
): Promise<ReservationView[]> {
  const where: Prisma.ReservationWhereInput = { companyId: input.companyId };
  if (typeof input.unitId === "string" && input.unitId) where.unitId = input.unitId;
  if (typeof input.personId === "string" && input.personId) where.personId = input.personId;
  if (isReservationState(input.state)) where.state = input.state;
  if (input.scope && input.scope.buildingIds !== null) {
    const units = await db.unit.findMany({ where: { companyId: input.companyId, buildingId: { in: input.scope.buildingIds } }, select: { id: true } });
    const ids = units.map((u) => u.id);
    where.unitId = typeof where.unitId === "string" ? (ids.includes(where.unitId) ? where.unitId : { in: [] }) : { in: ids };
  }
  const [rows, today] = await Promise.all([
    db.reservation.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
    companyTodayFor(db, input.companyId, input.now ?? new Date()),
  ]);
  const views = rows.map((r) => ({ ...r, holdLive: isHoldLive(r, today) }));
  const live = input.live === true || input.live === "true" ? true : input.live === false || input.live === "false" ? false : null;
  return live === null ? views : views.filter((v) => v.holdLive === live);
}

// ------------------------------------------------------ the hold, for Leases

/**
 * R10-D2 and R10-R1 (a), for the Lease writers (src/services/lease.service.ts, LeaseController's update):
 * refuses a Lease on a Unit that a live Reservation holds for someone else, when the Lease's days (start
 * to `lastDay`, null = open-ended) share a day with the held range. The Lease's parties are given as
 * Person ids (a Tenant's `personId`, which may be missing: then it is someone else). It reads the
 * Company's zone and the Unit's HELD Reservations only.
 */
export async function assertUnitNotHeldForOthers(
  db: Db,
  input: { companyId: string; unitId: string; startDate: Date; lastDay: Date | null; personIds: readonly (string | null | undefined)[]; now?: Date },
): Promise<void> {
  const today = await companyTodayFor(db, input.companyId, input.now ?? new Date());
  const held = await db.reservation.findMany({ where: { companyId: input.companyId, unitId: input.unitId, state: "HELD" }, orderBy: [{ holdUntil: "desc" }, { id: "asc" }] });
  const blocking = held.find((r) => holdRefusesLease(r, { startDate: input.startDate, lastDay: input.lastDay, personIds: input.personIds }, today));
  if (blocking) throw new UnitHeldByReservation(blocking.id, blocking.holdFrom, blocking.holdUntil);
}

/** The Person ids behind a set of Tenant profiles, for the hold check. Missing Persons stay missing. */
export async function personIdsOfTenants(db: Db, companyId: string, tenantIds: readonly string[]): Promise<(string | null)[]> {
  if (!tenantIds.length) return [];
  const tenants = await db.tenant.findMany({ where: { id: { in: [...new Set(tenantIds)] }, companyId }, select: { personId: true } });
  return tenants.map((t) => t.personId ?? null);
}
