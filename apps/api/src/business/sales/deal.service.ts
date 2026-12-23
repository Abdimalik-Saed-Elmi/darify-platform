/**
 * The Deal service (brief 8 G): offer -> reservation (with a deposit) -> closing -> closed, and the
 * withdrawn / fallen-through / forfeited exits. The only writer of Deal and DealEvent.
 *
 * - Every transition is requested by name, dated, attributed, and written as a DealEvent in the same
 *   transaction as the state change and its money. Nothing here infers a transition from another
 *   record's state.
 * - The state change is a compare-and-set on the state the Deal was read in (the WaafiPay pattern,
 *   waafi-invoice-payment.service.ts `writeIfStillInFlight`): a second writer finds nothing to move
 *   and is refused, so one Deal can never take two transitions from one state.
 * - Money goes through the books money rails as PM's does: `withCashAndBankTransaction` +
 *   `postCashAndBank` for the cash, `postJournalEntry` for the entry, both in that transaction. The
 *   deposit is a LIABILITY while held (deal-posting-plans.ts); it is never posted as income.
 * - Signed papers are core Documents, uploaded through the existing Spaces storage
 *   (src/lib/digitalocean-spaces.ts), and attached to the Deal by a sales link row (ADR-014).
 * - Closing calls H's `assertNoDoubleSale` first; on DoubleSaleBlocked the Deal stays in CLOSING,
 *   the refusal is recorded, and the hold record is returned.
 */
import type { Deal, DealDocument, DealEvent, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
// brief 9 integration: AC's private upload (ADR-047(b)). Deal papers are stored private (AC-report
// "Deal papers": a transfer deed becomes title evidence on the next resale); SA's stub of this
// interface is gone, and attachSignedPaper below calls AC's real `uploadFile({ visibility })` and
// `recordDocument({ visibility })`.
import { uploadFile } from "@/lib/digitalocean-spaces";
import { DOCUMENT_PRIVATE, recordDocument } from "@/business/core/document/document.service";
import { NotFoundError } from "@/utils/errors";
import { companyCurrency } from "@/services/company-currency";
import { postCashAndBank, withCashAndBankTransaction, type TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE, isRetryableWriteConflict } from "@/services/financial/cash-and-bank-rules";
import { assertBooksOpenFor, postJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { ensureSalesDepositAccounts } from "@/services/books/sales-deposit-accounts";
import { logPostingFailure, POSTING_FAILURE_OPERATION, writePostingFailure, type PostingFailureInput } from "@/services/books/posting-failure.service"; // brief 11 S11 (R7-SA-4; ledger D6)
import type { DoubleSaleHold as DoubleSaleHoldRecord } from "@prisma/client";
import { assertNoDoubleSale, blockingHolds, DoubleSaleBlocked, type DoubleSaleMatchKind } from "./double-sale";
// ----- brief 9 SA -----
import { findPersonIdByLogin, isCompanySelfPerson } from "@/business/core/person.service"; // isCompanySelfPerson: brief 16 P3-A
import { recordSaleOnTitleChain } from "./title/title-chain.service";
import { assertSalesRecordInScope, type SalesRecordScope } from "./record-scope";
// ----- end brief 9 SA -----
import { transitionListing } from "./listing.service";
import { recordIdPattern } from "@/utils/record-id";
import {
  assertTransition,
  dealPaperKind,
  listingMoveFor,
  DealRuleError,
  minorToMajor,
  planReservation,
  positiveMinor,
  transitionDate,
  type DealState,
  type DepositEffect,
} from "./deal-rules";
import {
  planDealDepositApplied,
  planDealDepositCorrection,
  planDealDepositForfeit,
  planDealDepositReceipt,
  planDealDepositRefund,
} from "./deal-posting-plans";

type Db = Prisma.TransactionClient;
/** The Prisma client (or a test stand-in): queries plus `$transaction`. */
export type SalesDb = Db & TransactionRunner;

const defaultDb = () => prisma as unknown as SalesDb;
// The id shape of THIS process's database (utils/record-id.ts): this file's own regex on MongoDB, cuid() on PostgreSQL.
const OBJECT_ID = recordIdPattern(/^[0-9a-f]{24}$/i);

/** The Deal moved between being read and being written: another change got there first (409). */
export class DealStateChanged extends Error {
  readonly statusCode = 409;
  constructor() {
    super("The deal was changed by someone else; reload it and try again");
    this.name = "DealStateChanged";
  }
}

/**
 * Who and when, on every request that changes a Deal. `scope` (brief 9 SA, layer 4) is the
 * caller's record scope; the controllers always pass it, and an internal caller that omits it acts
 * for the whole Company.
 */
export type Attribution = { companyId: string; byUserId?: string | null; occurredAt?: Date | string | null; note?: string | null; now?: Date; scope?: SalesRecordScope };

export type DealView = Deal & { events: DealEvent[]; documents: DealDocument[] };

const DEPOSIT_OUTCOME: Partial<Record<DepositEffect, string>> = {
  REFUND: "REFUNDED",
  FORFEIT: "FORFEITED",
  APPLY: "APPLIED_TO_PRICE",
};

async function loadDeal(db: Db, companyId: string, dealId: string, scope?: SalesRecordScope): Promise<Deal> {
  const deal = await db.deal.findFirst({ where: { id: dealId, companyId } });
  if (!deal) throw new NotFoundError("Deal not found");
  // brief 9 SA: layer 4, the record scope, on every read and change of a Deal.
  if (scope) await assertSalesRecordInScope(db, scope, { unitId: deal.unitId, what: `deal ${deal.id}` });
  return deal;
}

// ----- brief 9 SA (ledger review SA-1; ledger Q4) -----
/** The DealEvent kinds that move the deal or its money, and so carry a business date a later move may not precede. */
const DATED_MOVES = ["TRANSITION", "DEPOSIT_CORRECTED"] as const;

/**
 * The business date of a move on the Deal, dated against its last move: the later of
 * `stateChangedAt` (the last transition) and the latest dated move in its DealEvents (a deposit
 * correction does not change the state, so `stateChangedAt` alone let a later correction, or an exit,
 * be dated before one already posted, and the dated books showed a negative held deposit in between).
 * One helper for `transition` and `correctDeposit`, so no move is ever dated before an earlier one.
 */
async function dateMove(db: Db, deal: Deal, input: { occurredAt?: Date | string | null; now: Date }): Promise<Date> {
  const latest = await db.dealEvent.findFirst({
    where: { dealId: deal.id, companyId: deal.companyId, kind: { in: [...DATED_MOVES] } },
    orderBy: { occurredAt: "desc" },
    select: { occurredAt: true },
  });
  const lastChangedAt = latest && latest.occurredAt.getTime() > deal.stateChangedAt.getTime() ? latest.occurredAt : deal.stateChangedAt;
  return transitionDate({ occurredAt: input.occurredAt, lastChangedAt, now: input.now });
}

/**
 * One transaction on a Deal (withCashAndBankTransaction, which retries write conflicts). A write
 * conflict that survives the retries (the Deal document was written concurrently) means the Deal
 * changed under this call, which is `DealStateChanged` (409), not a raw database error.
 */
async function dealTransaction<T>(work: (tx: Db) => Promise<T>, options: { client: SalesDb }): Promise<T> {
  try {
    return await withCashAndBankTransaction(work, options);
  } catch (err) {
    if (isRetryableWriteConflict(err)) throw new DealStateChanged();
    throw err;
  }
}
// ----- end brief 9 SA -----

async function findPerson(db: Db, companyId: string, personId: unknown, who: string): Promise<string> {
  if (typeof personId !== "string" || !OBJECT_ID.test(personId)) throw new DealRuleError(`Choose the ${who}`);
  const person = await db.person.findFirst({ where: { id: personId, companyId, isDeleted: false }, select: { id: true, isCompanySelf: true } });
  if (!person) throw new DealRuleError(`The ${who} was not found`);
  // brief 16 P3-A (ledger review F3): the Company's own Person may be a seller, never a buyer.
  if (who === "buyer" && person.isCompanySelf === true) throw new DealRuleError("The company itself cannot be the buyer");
  return person.id;
}

/**
 * brief 16 P3-A: the Company's own Person, when it is the current holder of the Unit's title (the
 * last link of the Unit's chain, with no date of giving the title up); otherwise null. sales' own
 * tables and core's Person only.
 */
async function companySelfTitleHolder(db: Db, companyId: string, unitId: string): Promise<string | null> {
  const chain = await db.titleChain.findFirst({ where: { companyId, unitId }, select: { id: true } });
  if (!chain) return null;
  const last = await db.titleLink.findFirst({ where: { titleChainId: chain.id }, orderBy: { sequence: "desc" }, select: { ownerPersonId: true, relinquishedOn: true } });
  if (!last || last.relinquishedOn) return null;
  return (await isCompanySelfPerson(db, companyId, last.ownerPersonId)) ? last.ownerPersonId : null;
}

/**
 * The seller: named on the offer; or (brief 16 P3-A) the Company's own Person when the Company holds
 * the Unit's title AND the Unit has no Owner on record; or the one Person who owns the Unit now (core Ownership). Joint owners, or an
 * owner with no Person yet, must be named explicitly.
 */
const COMPANY_SELLER_ON_OWNED_UNIT = "The company itself cannot be the seller: this unit has an owner on record. Name that owner as the seller, or correct the owner on record first.";

async function resolveSeller(db: Db, companyId: string, unitId: string, sellerPersonId: unknown): Promise<string> {
  if (sellerPersonId !== undefined && sellerPersonId !== null && sellerPersonId !== "") {
    const named = await findPerson(db, companyId, sellerPersonId, "seller");
    // Ledger review F11: the Company itself, NAMED as the seller of a Unit that has an Owner on record,
    // is refused here, at the offer. Otherwise the close would pass (the deposit applied, the buyer
    // written onto the chain) and only the handover would refuse (SELLER_NOT_RECORDED_OWNER).
    if (await isCompanySelfPerson(db, companyId, named)) {
      const recorded = await db.ownership.count({ where: { companyId, unitId, isActive: true, isDeleted: false } });
      if (recorded) throw new DealRuleError(COMPANY_SELLER_ON_OWNED_UNIT);
    }
    return named;
  }
  // brief 16 P3-A: a Unit the Company itself holds the title of. The Company has no owner login and
  // so no Ownership row; the seller is its own Person, read from the Unit's title chain (the same
  // "current owner" the close checks the seller against: the last link, title not given up).
  const owners = await db.ownership.findMany({
    where: { companyId, unitId, isActive: true, isDeleted: false },
    select: { personId: true },
  });
  // Ledger review F2: ONLY when the Unit has no Owner on record. A Unit with a recorded Owner keeps
  // the owner rule below, so a chain that says "the Company" against an Ownership that says someone
  // else shows up at the close as SELLER_NOT_TITLE_HOLDER, instead of silently selling their Unit.
  if (!owners.length) {
    const companySelf = await companySelfTitleHolder(db, companyId, unitId);
    if (companySelf) return companySelf;
  }
  const persons = [...new Set(owners.map((o) => o.personId).filter((p): p is string => !!p))];
  if (persons.length !== 1 || owners.length !== persons.length) {
    throw new DealRuleError("Name the seller: the unit does not have exactly one owner on record");
  }
  return persons[0];
}

// ----------------------------------------------------------------- offer

/** LISTED -> OFFER: a buyer's offer on a Listing opens the Deal. */
export async function openOffer(
  input: Attribution & { listingId: unknown; buyerPersonId: unknown; sellerPersonId?: unknown; offerPriceMinor: unknown },
  db: SalesDb = defaultDb(),
): Promise<Deal> {
  const now = input.now ?? new Date();
  const { companyId } = input;
  if (typeof input.listingId !== "string" || !OBJECT_ID.test(input.listingId)) throw new DealRuleError("Choose the listing");
  const listing = await db.listing.findFirst({ where: { id: input.listingId, companyId } });
  if (!listing) throw new NotFoundError("Listing not found");
  if (input.scope) await assertSalesRecordInScope(db, input.scope, { unitId: listing.unitId, what: `listing ${listing.id}` });
  const offerPriceMinor = positiveMinor(input.offerPriceMinor, "The offer price");
  const buyerPersonId = await findPerson(db, companyId, input.buyerPersonId, "buyer");
  const sellerPersonId = await resolveSeller(db, companyId, listing.unitId, input.sellerPersonId);
  if (buyerPersonId === sellerPersonId) throw new DealRuleError("The buyer and the seller cannot be the same person");
  const effect = assertTransition("LISTED", "OFFER");
  const at = transitionDate({ occurredAt: input.occurredAt, now });
  const currency = await companyCurrency(companyId, db);

  return db.$transaction(async (tx) => {
    const deal = await tx.deal.create({
      data: {
        companyId,
        listingId: listing.id,
        unitId: listing.unitId,
        buyerPersonId,
        sellerPersonId,
        state: "OFFER",
        offerPriceMinor,
        currency,
        depositMinor: 0,
        agreedPriceMinor: null,
        depositAccountId: null,
        depositPaymentMethodId: null,
        depositReceivedAt: null,
        depositOutcome: null,
        depositSettledAt: null,
        depositSettledAccountId: null,
        stateChangedAt: at,
        version: 0,
        createdById: input.byUserId ?? null,
      },
    });
    await tx.dealEvent.create({
      data: {
        companyId,
        dealId: deal.id,
        kind: "TRANSITION",
        fromState: "LISTED",
        toState: "OFFER",
        occurredAt: at,
        byUserId: input.byUserId ?? null,
        note: input.note ?? null,
        facts: { effect, offerPriceMinor, askingPriceMinor: listing.askingPriceMinor } as Prisma.InputJsonValue,
      },
    });
    return deal;
  });
}

// ------------------------------------------------------------ transitions

type MoneyResult = { data: Prisma.DealUpdateManyMutationInput; facts: Record<string, unknown> };

/**
 * One transition: refuse it unless the state machine allows it, then, in one transaction,
 * compare-and-set the state, do its money, and append its DealEvent.
 */
async function transition(
  db: SalesDb,
  input: Attribution & { dealId: string; to: DealState },
  money: (tx: Db, deal: Deal, at: Date, effect: DepositEffect) => Promise<MoneyResult>,
): Promise<Deal> {
  const now = input.now ?? new Date();
  const deal = await loadDeal(db, input.companyId, input.dealId, input.scope);
  const from = deal.state as DealState;
  const effect = assertTransition(from, input.to);
  const at = await dateMove(db, deal, { occurredAt: input.occurredAt, now });

  return dealTransaction(
    async (tx) => {
      const moved = await tx.deal.updateMany({
        where: { id: deal.id, companyId: deal.companyId, state: deal.state, version: deal.version },
        data: { state: input.to, stateChangedAt: at, version: { increment: 1 } },
      });
      if (moved.count !== 1) throw new DealStateChanged();
      const { data, facts } = await money(tx, deal, at, effect);
      if (Object.keys(data).length > 0) await tx.deal.updateMany({ where: { id: deal.id }, data });
      const listingMove = listingMoveFor(from, input.to);
      if (listingMove) {
        await transitionListing(tx, { companyId: deal.companyId, listingId: deal.listingId, to: listingMove, by: "DEAL", now: at });
        facts.listingMove = listingMove;
      }
      await tx.dealEvent.create({
        data: {
          companyId: deal.companyId,
          dealId: deal.id,
          kind: "TRANSITION",
          fromState: from,
          toState: input.to,
          occurredAt: at,
          byUserId: input.byUserId ?? null,
          note: input.note ?? null,
          facts: { effect, ...facts } as Prisma.InputJsonValue,
        },
      });
      return tx.deal.findFirstOrThrow({ where: { id: deal.id } });
    },
    { client: db },
  );
}

const noMoney = async (): Promise<MoneyResult> => ({ data: {}, facts: {} });

/** Post one deposit Journal Entry; strict, so a deposit can never move without its entry. */
async function postDealJournal(
  tx: Db,
  deal: Deal,
  input: { type: string; date: Date; memo: string; lines: Prisma.JsonValue | unknown; byUserId?: string | null },
): Promise<string | null> {
  const lines = input.lines as Parameters<typeof postJournalEntry>[1]["lines"] | null;
  if (!lines) return null;
  const result = await postJournalEntry(
    tx,
    { companyId: deal.companyId, date: input.date, source: { type: input.type, id: deal.id }, memo: input.memo, lines, createdById: input.byUserId },
    { strict: true },
  );
  return result.status === "SKIPPED" ? null : result.entry.id;
}

/** Settle a held deposit on leaving RESERVATION / CLOSING: refund, forfeit or apply it. */
function settleDeposit(input: Attribution & { refundAccountId?: unknown }) {
  return async (tx: Db, deal: Deal, at: Date, effect: DepositEffect): Promise<MoneyResult> => {
    const heldMinor = deal.depositOutcome ? 0 : deal.depositMinor;
    if (effect === "NONE" || heldMinor <= 0) return { data: {}, facts: {} };
    await assertBooksOpenFor(tx, deal.companyId, at, "This change to the deposit");
    const ledger = await ensureSalesDepositAccounts(tx, { companyId: deal.companyId });
    const common = { ledger, amountMinor: heldMinor, unitId: deal.unitId };
    const facts: Record<string, unknown> = { amountMinor: heldMinor };
    const data: Prisma.DealUpdateManyMutationInput = { depositOutcome: DEPOSIT_OUTCOME[effect], depositSettledAt: at };

    if (effect === "REFUND") {
      const accountId = input.refundAccountId ?? deal.depositAccountId;
      if (typeof accountId !== "string" || !accountId) throw new DealRuleError("Choose the Cash & Bank Account the deposit is refunded from");
      const [cash] = await postCashAndBank(tx, {
        companyId: deal.companyId,
        entries: [{ accountId, type: "DEBIT", amount: minorToMajor(heldMinor) }],
        referenceType: CASH_AND_BANK_REFERENCE.SALES_DEPOSIT_REFUND,
        referenceId: deal.id,
        description: "Reservation deposit refunded to the buyer",
        requireFunds: true,
      });
      facts.accountId = accountId;
      facts.accountTransactionId = cash.transactionId;
      facts.journalEntryId = await postDealJournal(tx, deal, {
        type: JOURNAL_SOURCE.SALES_DEPOSIT_REFUND,
        date: at,
        memo: "Reservation deposit refunded to the buyer",
        lines: planDealDepositRefund({ ...common, accountId }),
        byUserId: input.byUserId,
      });
      data.depositSettledAccountId = accountId;
    } else if (effect === "FORFEIT") {
      facts.journalEntryId = await postDealJournal(tx, deal, {
        type: JOURNAL_SOURCE.SALES_DEPOSIT_FORFEIT,
        date: at,
        memo: "Reservation deposit forfeited by the buyer, owed to the seller",
        lines: planDealDepositForfeit(common),
        byUserId: input.byUserId,
      });
      facts.to = "OWED_TO_SELLERS";
    } else if (effect === "APPLY") {
      facts.journalEntryId = await postDealJournal(tx, deal, {
        type: JOURNAL_SOURCE.SALES_DEPOSIT_APPLIED,
        date: at,
        memo: "Reservation deposit applied to the price, owed to the seller",
        lines: planDealDepositApplied(common),
        byUserId: input.byUserId,
      });
      facts.to = "OWED_TO_SELLERS";
    }
    return { data, facts };
  };
}

/** OFFER -> RESERVATION: the buyer's deposit is received into a Cash & Bank Account and held. */
export async function reserve(
  input: Attribution & { dealId: string; depositMinor: unknown; moneyAccountId: unknown; paymentMethodId?: unknown; agreedPriceMinor?: unknown },
  db: SalesDb = defaultDb(),
): Promise<Deal> {
  if (typeof input.moneyAccountId !== "string" || !input.moneyAccountId) {
    throw new DealRuleError("Choose the Cash & Bank Account the deposit is paid into");
  }
  const accountId = input.moneyAccountId;
  return transition(db, { ...input, to: "RESERVATION" }, async (tx, deal, at) => {
    const { depositMinor, agreedPriceMinor } = planReservation({
      depositMinor: input.depositMinor,
      agreedPriceMinor: input.agreedPriceMinor,
      offerPriceMinor: deal.offerPriceMinor,
    });
    let paymentMethodId: string | null = null;
    if (input.paymentMethodId) {
      const method = await tx.paymentMethod.findFirst({
        where: { id: String(input.paymentMethodId), companyId: deal.companyId, isDeleted: false, isActive: true },
        select: { id: true },
      });
      if (!method) throw new DealRuleError("Payment method not found");
      paymentMethodId = method.id;
    }
    await assertBooksOpenFor(tx, deal.companyId, at, "The deposit");
    const ledger = await ensureSalesDepositAccounts(tx, { companyId: deal.companyId });
    const [cash] = await postCashAndBank(tx, {
      companyId: deal.companyId,
      entries: [{ accountId, type: "CREDIT", amount: minorToMajor(depositMinor) }],
      referenceType: CASH_AND_BANK_REFERENCE.SALES_DEPOSIT,
      referenceId: deal.id,
      description: "Reservation deposit received, held for the buyer",
      requireActive: true,
    });
    const journalEntryId = await postDealJournal(tx, deal, {
      type: JOURNAL_SOURCE.SALES_DEPOSIT_RECEIVED,
      date: at,
      memo: "Reservation deposit received, held for the buyer",
      lines: planDealDepositReceipt({ ledger, amountMinor: depositMinor, unitId: deal.unitId, accountId }),
      byUserId: input.byUserId,
    });
    return {
      data: { depositMinor, agreedPriceMinor, depositAccountId: accountId, depositPaymentMethodId: paymentMethodId, depositReceivedAt: at },
      facts: { amountMinor: depositMinor, agreedPriceMinor, accountId, accountTransactionId: cash.transactionId, journalEntryId },
    };
  });
}

/** OFFER or RESERVATION -> WITHDRAWN. A held deposit is refunded. */
export function withdraw(input: Attribution & { dealId: string; refundAccountId?: unknown }, db: SalesDb = defaultDb()) {
  return transition(db, { ...input, to: "WITHDRAWN" }, settleDeposit(input));
}

/** RESERVATION or CLOSING -> FALLEN_THROUGH. A held deposit is refunded. */
export function fallThrough(input: Attribution & { dealId: string; refundAccountId?: unknown }, db: SalesDb = defaultDb()) {
  return transition(db, { ...input, to: "FALLEN_THROUGH" }, settleDeposit(input));
}

/**
 * RESERVATION or CLOSING -> FORFEITED. The held deposit is forfeited: owed to the seller.
 *
 * Brief 9 SA (review A3 H-4): forfeiture pays the buyer's deposit to the seller, so a deal held as
 * a possible double sale cannot be forfeited: otherwise a defrauded buyer's deposit would become a
 * payable to the double seller. The refusal is recorded (FORFEIT_BLOCKED) and the hold returned in
 * the error. The exit for such a deal is FALLEN_THROUGH, which refunds the buyer.
 *
 * Brief 11 S11 (round 7, R7-SA-7; ledger review D1): forfeiture moves money and transfers no title,
 * so a MISSING title chain must not freeze a defaulting buyer's deposit (a missing chain refuses the
 * CLOSE, where title moves, not this). But positive double-sale evidence must: a seller who does not
 * hold title (SELLER_NOT_TITLE_HOLDER), a Unit already sold by another deal (SAME_UNIT), a matched
 * plot. Then the system does not know who the seller is, and paying a forfeited deposit to the wrong
 * "seller" is a real loss. So the double-sale check runs here as at the close, with only the
 * NO_TITLE_CHAIN kind (no chain, or an EMPTY one) left out: positive evidence raises a hold and
 * blocks, and an uncleared hold already on the deal (OPEN, or UPHELD) blocks as before.
 */
const FORFEIT_IGNORED_MATCHES: ReadonlySet<DoubleSaleMatchKind> = new Set<DoubleSaleMatchKind>(["NO_TITLE_CHAIN"]);

export async function forfeit(input: Attribution & { dealId: string }, db: SalesDb = defaultDb()) {
  const now = input.now ?? new Date();
  const deal = await loadDeal(db, input.companyId, input.dealId, input.scope);
  assertTransition(deal.state as DealState, "FORFEITED");
  const byPersonId = input.byUserId ? await findPersonIdByLogin(db, input.byUserId) : null;
  try {
    await assertNoDoubleSale(db, { companyId: deal.companyId, dealId: deal.id }, { byUserId: input.byUserId ?? null, byPersonId, ignoreKinds: FORFEIT_IGNORED_MATCHES });
  } catch (err) {
    if (!(err instanceof DoubleSaleBlocked)) throw err;
    await db.dealEvent.create({
      data: {
        companyId: deal.companyId,
        dealId: deal.id,
        kind: "FORFEIT_BLOCKED",
        fromState: deal.state,
        toState: deal.state,
        occurredAt: now,
        byUserId: input.byUserId ?? null,
        note: `${err.message} A deal held as a possible double sale cannot be forfeited; if it ends, it falls through and the deposit is refunded.`,
        facts: { holdId: err.hold.id } as Prisma.InputJsonValue,
      },
    });
    throw err;
  }
  return transition(db, { ...input, to: "FORFEITED" }, settleDeposit(input));
}

/** RESERVATION -> CLOSING. No money moves. */
export function startClosing(input: Attribution & { dealId: string }, db: SalesDb = defaultDb()) {
  return transition(db, { ...input, to: "CLOSING" }, noMoney);
}

export type CloseResult = { closed: true; deal: Deal } | { closed: false; deal: Deal; hold: DoubleSaleHoldRecord; reason: string };

/**
 * CLOSING -> CLOSED, only if H's double-sale check passes. The check runs before, and outside, the
 * closing transaction, so a hold record H writes is kept when the close is refused. On a block the
 * Deal stays in CLOSING, a CLOSE_BLOCKED DealEvent records the refusal, and the hold is returned.
 */
export async function close(input: Attribution & { dealId: string }, db: SalesDb = defaultDb()): Promise<CloseResult> {
  const now = input.now ?? new Date();
  const deal = await loadDeal(db, input.companyId, input.dealId, input.scope);
  assertTransition(deal.state as DealState, "CLOSED");
  // Brief 9 SA (review A3 H-13): the hold a refused close raises names who raised it.
  const byPersonId = input.byUserId ? await findPersonIdByLogin(db, input.byUserId) : null;
  try {
    await assertNoDoubleSale(db, { companyId: deal.companyId, dealId: deal.id }, { byUserId: input.byUserId ?? null, byPersonId });
  } catch (err) {
    if (!(err instanceof DoubleSaleBlocked)) throw err;
    await db.dealEvent.create({
      data: {
        companyId: deal.companyId,
        dealId: deal.id,
        kind: "CLOSE_BLOCKED",
        fromState: "CLOSING",
        toState: "CLOSING",
        occurredAt: now,
        byUserId: input.byUserId ?? null,
        note: err.message,
        facts: { holdId: err.hold.id } as Prisma.InputJsonValue,
      },
    });
    const still = await loadDeal(db, deal.companyId, deal.id);
    return { closed: false, deal: still, hold: err.hold, reason: err.message };
  }
  // Brief 9 B (R6-H-3): in the closing transaction, the deposit is applied AND the buyer is
  // written onto the Unit's title chain as its new current owner, so a resale by that buyer closes
  // without a hold, and a second sale by the previous owner is refused (SELLER_NOT_TITLE_HOLDER).
  const settle = settleDeposit(input);
  const closed = await transition(db, { ...input, to: "CLOSED" }, async (tx, d, at, effect) => {
    const money = await settle(tx, d, at, effect);
    const link = await recordSaleOnTitleChain(tx, {
      companyId: d.companyId,
      unitId: d.unitId,
      dealId: d.id,
      buyerPersonId: d.buyerPersonId,
      closedOn: at,
      byUserId: input.byUserId ?? null,
      byPersonId,
    });
    money.facts.titleLinkId = link.id;
    return money;
  });
  return { closed: true, deal: closed };
}

// ----- brief 9 SA (Brief 9 B: G's deposit correction) -----

/** Deal states in which a deposit is held and may be corrected. */
const CORRECTABLE_STATES: ReadonlySet<DealState> = new Set(["RESERVATION", "CLOSING"]);

/** Shortest reason a correction must give: it says what was wrong. */
export const MIN_CORRECTION_REASON = 10;

/**
 * Corrects the recorded amount of a held deposit (a typing mistake at reservation), so staff do not
 * withdraw and re-create the deal, which would destroy the history the state machine keeps.
 *
 * - Attributed and dated: the user, the business date (not in the future, not before the deal's
 *   last change) and a reason, written as a DealEvent of its own kind, DEPOSIT_CORRECTED, with the
 *   amounts before and after and the entries it posted. The state does not change.
 * - The cash and the held liability move together, by the difference, in one transaction with the
 *   compare-and-set on the deal's version (src/services/books/deposit-correction-posting-plans.ts),
 *   to the account the deposit was paid into. The deposit stays a liability; nothing is income.
 * - Refused once the deal is CLOSED (and in every other state with no held deposit), and refused
 *   while a double-sale hold blocks the deal.
 * - Brief 11 S11 (round 7, R7-SA-4): a correction DOWN that the Account cannot cover is refused by
 *   default (the Cash & Bank row requires funds). With `acknowledgeShortfall` it is allowed: the
 *   money being removed never existed, so a refusal keeps books that are already wrong. The
 *   acknowledgement is recorded on the DealEvent (who, when, the shortfall), and a durable alarm row
 *   in the PostingFailure pattern (SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED) says the Account is short
 *   and must be reconciled. The Account's balance may then be negative until it is.
 */
export async function correctDeposit(
  input: Attribution & { dealId: string; depositMinor: unknown; acknowledgeShortfall?: boolean },
  db: SalesDb = defaultDb(),
): Promise<Deal> {
  const now = input.now ?? new Date();
  if (!input.byUserId) throw new DealRuleError("A deposit correction must be made by a signed-in user");
  const reason = typeof input.note === "string" ? input.note.trim() : "";
  if (reason.length < MIN_CORRECTION_REASON) throw new DealRuleError(`Say why the deposit is corrected (at least ${MIN_CORRECTION_REASON} characters)`);
  const deal = await loadDeal(db, input.companyId, input.dealId, input.scope);
  const state = deal.state as DealState;
  if (state === "CLOSED") throw new DealRuleError("The deal is closed: its deposit can no longer be corrected");
  if (!CORRECTABLE_STATES.has(state) || deal.depositOutcome || deal.depositMinor <= 0 || !deal.depositAccountId) {
    throw new DealRuleError(`The deal is ${state.toLowerCase().replace(/_/g, " ")} and holds no deposit to correct`);
  }
  const holds = await blockingHolds(db, { companyId: deal.companyId, dealId: deal.id });
  if (holds.length) {
    throw new DealRuleError(`The deal is held as a possible double sale (hold ${holds[holds.length - 1].id}): its deposit cannot be corrected until the hold is cleared`);
  }
  const toMinor = planReservation({ depositMinor: input.depositMinor, agreedPriceMinor: deal.agreedPriceMinor, offerPriceMinor: deal.offerPriceMinor }).depositMinor;
  const fromMinor = deal.depositMinor;
  if (toMinor === fromMinor) throw new DealRuleError("The corrected deposit is the amount already recorded");
  const at = await dateMove(db, deal, { occurredAt: input.occurredAt, now });
  const accountId = deal.depositAccountId;
  const up = toMinor > fromMinor;
  const differenceMinor = Math.abs(toMinor - fromMinor);
  const acknowledge = !up && input.acknowledgeShortfall === true; // brief 11 S11 (R7-SA-4)
  // Ledger review D6: the alarm is logged only once the transaction it belongs to has committed.
  let alarm: Omit<PostingFailureInput, "db"> | null = null;

  const corrected = await dealTransaction(
    async (tx) => {
      alarm = null;
      const moved = await tx.deal.updateMany({
        where: { id: deal.id, companyId: deal.companyId, state: deal.state, version: deal.version, depositMinor: fromMinor },
        data: { depositMinor: toMinor, version: { increment: 1 } },
      });
      if (moved.count !== 1) throw new DealStateChanged();
      await assertBooksOpenFor(tx, deal.companyId, at, "The deposit correction");
      const ledger = await ensureSalesDepositAccounts(tx, { companyId: deal.companyId });
      const [cash] = await postCashAndBank(tx, {
        companyId: deal.companyId,
        entries: [{ accountId, type: up ? "CREDIT" : "DEBIT", amount: minorToMajor(differenceMinor) }],
        referenceType: CASH_AND_BANK_REFERENCE.SALES_DEPOSIT_CORRECTION,
        referenceId: deal.id,
        description: `Reservation deposit corrected from ${minorToMajor(fromMinor)} to ${minorToMajor(toMinor)}`,
        ...(up ? { requireActive: true } : { requireFunds: !acknowledge }),
      });
      // brief 11 S11 (round 7, R7-SA-4): the acknowledged shortfall, and its alarm row, written in
      // the correction's own transaction so neither can exist without the other (ledger D6: the
      // write throws, so a failed alarm aborts the correction with it).
      // Ledger review D5: `shortfallMinor` is THIS correction's uncovered amount, the part of the
      // cash removed that the Account could not cover, never more than was removed. The Account's
      // whole negative balance is `accountShortMinor`; an earlier shortfall is not re-acknowledged.
      const balanceAfterMinor = Math.round(cash.balanceAfter * 100);
      const accountShortMinor = acknowledge && balanceAfterMinor < 0 ? -balanceAfterMinor : 0;
      const shortfallMinor = Math.min(differenceMinor, accountShortMinor);
      const acknowledged = acknowledge ? { byUserId: input.byUserId, at: at.toISOString(), accountId, balanceAfterMinor, shortfallMinor, accountShortMinor } : null;
      if (shortfallMinor > 0) {
        const before = accountShortMinor - shortfallMinor;
        const short = new Error(
          `Cash & Bank Account ${accountId} is short by ${minorToMajor(accountShortMinor)} (balance ${minorToMajor(balanceAfterMinor)}) after the deposit on deal ${deal.id} was corrected from ${minorToMajor(fromMinor)} to ${minorToMajor(toMinor)}: of the ${minorToMajor(differenceMinor)} removed, ${minorToMajor(shortfallMinor)} was cash never received` +
            (before > 0 ? ` (the Account was already short by ${minorToMajor(before)} before this correction)` : "") +
            `, and the shortfall was acknowledged by user ${input.byUserId}. Reconcile the Account.`,
        );
        short.name = "ACCOUNT_SHORT";
        alarm = {
          companyId: deal.companyId,
          operation: POSTING_FAILURE_OPERATION.SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED,
          sourceType: JOURNAL_SOURCE.SALES_DEPOSIT_CORRECTION,
          sourceId: deal.id,
          error: short,
        };
        await writePostingFailure(tx, alarm);
      }
      const journalEntryId = await postJournalEntry(
        tx,
        {
          companyId: deal.companyId,
          date: at,
          source: { type: JOURNAL_SOURCE.SALES_DEPOSIT_CORRECTION, id: `${deal.id}:correction:${deal.version + 1}` },
          memo: `Reservation deposit corrected from ${minorToMajor(fromMinor)} to ${minorToMajor(toMinor)}: ${reason}`,
          lines: planDealDepositCorrection({ ledger, fromMinor, toMinor, unitId: deal.unitId, accountId })!,
          createdById: input.byUserId,
        },
        { strict: true },
      ).then((r) => (r.status === "SKIPPED" ? null : r.entry.id));
      await tx.dealEvent.create({
        data: {
          companyId: deal.companyId,
          dealId: deal.id,
          kind: "DEPOSIT_CORRECTED",
          fromState: deal.state,
          toState: deal.state,
          occurredAt: at,
          byUserId: input.byUserId,
          note: reason,
          facts: {
            effect: up ? "CORRECT_UP" : "CORRECT_DOWN",
            fromMinor,
            toMinor,
            differenceMinor,
            accountId,
            accountTransactionId: cash.transactionId,
            journalEntryId,
            ...(acknowledged ? { acknowledgeShortfall: acknowledged } : {}),
          } as Prisma.InputJsonValue,
        },
      });
      return tx.deal.findFirstOrThrow({ where: { id: deal.id } });
    },
    { client: db },
  );
  if (alarm) logPostingFailure(alarm);
  return corrected;
}
// ----- end brief 9 SA -----

// ------------------------------------------------------------- reads

export async function getDeal(input: { companyId: string; dealId: string; scope?: SalesRecordScope }, db: SalesDb = defaultDb()): Promise<DealView> {
  const deal = await loadDeal(db, input.companyId, input.dealId, input.scope);
  const [events, documents] = await Promise.all([
    db.dealEvent.findMany({ where: { dealId: deal.id, companyId: deal.companyId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.dealDocument.findMany({ where: { dealId: deal.id, companyId: deal.companyId }, orderBy: [{ attachedAt: "asc" }, { id: "asc" }] }),
  ]);
  return { ...deal, events, documents };
}

export async function listDeals(
  input: { companyId: string; state?: unknown; listingId?: unknown; unitId?: unknown },
  db: SalesDb = defaultDb(),
): Promise<Deal[]> {
  const where: Prisma.DealWhereInput = { companyId: input.companyId };
  if (typeof input.state === "string" && input.state) where.state = input.state as Deal["state"];
  if (typeof input.listingId === "string" && input.listingId) where.listingId = input.listingId;
  if (typeof input.unitId === "string" && input.unitId) where.unitId = input.unitId;
  return db.deal.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
}

// ---------------------------------------------------------- signed papers

/**
 * A signed paper for the Deal: uploaded through the existing Spaces storage, stored as a core
 * Document on the Unit (ADR-014: the Document is only the file), and attached to the Deal by a
 * DealDocument link row. Allowed in any state, closed deals included (a transfer deed arrives late).
 */
export async function attachSignedPaper(
  input: { companyId: string; dealId: string; kind: unknown; file: Express.Multer.File; uploadedById: string; name?: string | null; scope?: SalesRecordScope },
  db: SalesDb = defaultDb(),
): Promise<DealDocument> {
  const deal = await loadDeal(db, input.companyId, input.dealId, input.scope);
  const kind = dealPaperKind(input.kind);
  if (!input.file) throw new DealRuleError("Attach the signed paper");
  const unit = await db.unit.findFirst({ where: { id: deal.unitId, companyId: deal.companyId }, select: { buildingId: true, unitNumber: true } });
  const name = input.name?.trim() || `${kind.replace(/_/g, " ").toLowerCase()} (unit ${unit?.unitNumber ?? deal.unitId})`;
  const upload = await uploadFile(input.file, deal.companyId, "OTHER", {
    name,
    description: `Signed ${kind} for a sale`,
    uploadedBy: input.uploadedById,
    context: "unit",
    companyId: deal.companyId,
    // brief 9 SA, AC's interface: deal papers are stored private (AC-report "Deal papers").
    visibility: "private",
  });
  if (!upload.success || !upload.document) throw new DealRuleError(upload.error || "The upload failed");
  const uploaded = upload.document;
  return db.$transaction(async (tx) => {
    // brief 9 SA: recorded through the core Document service (AC's interface), with its visibility.
    const document = await recordDocument(tx, {
      companyId: deal.companyId,
      uploadedById: input.uploadedById,
      name,
      fileName: input.file.originalname,
      description: `Signed ${kind} for a sale`,
      type: `SALES_${kind}`,
      url: uploaded.fileUrl,
      fileSize: input.file.size,
      fileType: input.file.mimetype,
      buildingId: unit?.buildingId ?? null,
      unitId: deal.unitId,
      visibility: uploaded.visibility === "private" ? DOCUMENT_PRIVATE : null,
    });
    return tx.dealDocument.create({
      data: { companyId: deal.companyId, dealId: deal.id, documentId: document.id, kind, byUserId: input.uploadedById },
    });
  });
}
