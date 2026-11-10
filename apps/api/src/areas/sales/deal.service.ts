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
import { uploadFile } from "@/lib/digitalocean-spaces";
import { NotFoundError } from "@/utils/errors";
import { companyCurrency } from "@/services/company-currency";
import { postCashAndBank, withCashAndBankTransaction, type TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE } from "@/services/financial/cash-and-bank-rules";
import { assertBooksOpenFor, postJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { ensureSalesDepositAccounts } from "@/services/books/sales-deposit-accounts";
import type { DoubleSaleHold as DoubleSaleHoldRecord } from "@prisma/client";
import { assertNoDoubleSale, DoubleSaleBlocked } from "./double-sale";
import { transitionListing } from "./listing.service";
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
  planDealDepositForfeit,
  planDealDepositReceipt,
  planDealDepositRefund,
} from "./deal-posting-plans";

type Db = Prisma.TransactionClient;
/** The Prisma client (or a test stand-in): queries plus `$transaction`. */
export type SalesDb = Db & TransactionRunner;

const defaultDb = () => prisma as unknown as SalesDb;

/** The Deal moved between being read and being written: another change got there first (409). */
export class DealStateChanged extends Error {
  readonly statusCode = 409;
  constructor() {
    super("The deal was changed by someone else; reload it and try again");
    this.name = "DealStateChanged";
  }
}

/** Who and when, on every request that changes a Deal. */
export type Attribution = { companyId: string; byUserId?: string | null; occurredAt?: Date | string | null; note?: string | null; now?: Date };

export type DealView = Deal & { events: DealEvent[]; documents: DealDocument[] };

const DEPOSIT_OUTCOME: Partial<Record<DepositEffect, string>> = {
  REFUND: "REFUNDED",
  FORFEIT: "FORFEITED",
  APPLY: "APPLIED_TO_PRICE",
};

async function loadDeal(db: Db, companyId: string, dealId: string): Promise<Deal> {
  const deal = await db.deal.findFirst({ where: { id: dealId, companyId } });
  if (!deal) throw new NotFoundError("Deal not found");
  return deal;
}

async function findPerson(db: Db, companyId: string, personId: unknown, who: string): Promise<string> {
  if (typeof personId !== "string" || !/^[0-9a-f]{24}$/i.test(personId)) throw new DealRuleError(`Choose the ${who}`);
  const person = await db.person.findFirst({ where: { id: personId, companyId, isDeleted: false }, select: { id: true } });
  if (!person) throw new DealRuleError(`The ${who} was not found`);
  return person.id;
}

/**
 * The seller: named on the offer, or the one Person who owns the Unit now (core Ownership). Joint
 * owners, or an owner with no Person yet, must be named explicitly.
 */
async function resolveSeller(db: Db, companyId: string, unitId: string, sellerPersonId: unknown): Promise<string> {
  if (sellerPersonId !== undefined && sellerPersonId !== null && sellerPersonId !== "") {
    return findPerson(db, companyId, sellerPersonId, "seller");
  }
  const owners = await db.ownership.findMany({
    where: { companyId, unitId, isActive: true, isDeleted: false },
    select: { personId: true },
  });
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
  if (typeof input.listingId !== "string" || !/^[0-9a-f]{24}$/i.test(input.listingId)) throw new DealRuleError("Choose the listing");
  const listing = await db.listing.findFirst({ where: { id: input.listingId, companyId } });
  if (!listing) throw new NotFoundError("Listing not found");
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
  const deal = await loadDeal(db, input.companyId, input.dealId);
  const from = deal.state as DealState;
  const effect = assertTransition(from, input.to);
  const at = transitionDate({ occurredAt: input.occurredAt, lastChangedAt: deal.stateChangedAt, now });

  return withCashAndBankTransaction(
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

/** RESERVATION or CLOSING -> FORFEITED. The held deposit is forfeited: owed to the seller. */
export function forfeit(input: Attribution & { dealId: string }, db: SalesDb = defaultDb()) {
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
  const deal = await loadDeal(db, input.companyId, input.dealId);
  assertTransition(deal.state as DealState, "CLOSED");
  try {
    await assertNoDoubleSale(db, { companyId: deal.companyId, dealId: deal.id });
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
  const closed = await transition(db, { ...input, to: "CLOSED" }, settleDeposit(input));
  return { closed: true, deal: closed };
}

// ------------------------------------------------------------- reads

export async function getDeal(input: { companyId: string; dealId: string }, db: SalesDb = defaultDb()): Promise<DealView> {
  const deal = await loadDeal(db, input.companyId, input.dealId);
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
  input: { companyId: string; dealId: string; kind: unknown; file: Express.Multer.File; uploadedById: string; name?: string | null },
  db: SalesDb = defaultDb(),
): Promise<DealDocument> {
  const deal = await loadDeal(db, input.companyId, input.dealId);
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
  });
  if (!upload.success || !upload.document) throw new DealRuleError(upload.error || "The upload failed");
  const fileUrl = upload.document.fileUrl;
  return db.$transaction(async (tx) => {
    const document = await tx.document.create({
      data: {
        name,
        fileName: input.file.originalname,
        description: `Signed ${kind} for a sale`,
        type: `SALES_${kind}`,
        url: fileUrl,
        fileSize: input.file.size,
        fileType: input.file.mimetype,
        status: "APPROVED",
        isRequired: false,
        uploadedById: input.uploadedById,
        companyId: deal.companyId,
        buildingId: unit?.buildingId ?? null,
        unitId: deal.unitId,
      },
      select: { id: true },
    });
    return tx.dealDocument.create({
      data: { companyId: deal.companyId, dealId: deal.id, documentId: document.id, kind, byUserId: input.uploadedById },
    });
  });
}
