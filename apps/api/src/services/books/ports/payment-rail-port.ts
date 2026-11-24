import type { Prisma } from "@prisma/client";
import type { WaafiPayResponse } from "@/services/waafipay.service";
import type { WaafiPayWebhookPayload } from "@/services/waafipay-webhook.service";

/**
 * The payment-rail port (P2-1 slice 7, R9-25 (a); ADR-009): how a provider's
 * answer on the books' payment rail (WaafiPay) reaches the module whose
 * document the transaction pays for. The rail is the books'; the document it
 * pays (a rent Invoice) and the Payment recorded for it are the module's. The
 * webhook controller never imports a module: it resolves the kind of the
 * transaction and hands the event to the handler registered for that kind.
 *
 * What the rail keeps for itself, in the controller, before anything is handed
 * over: which Company the call is for (the token or the merchant), the signing
 * secret and the signature of a signed event, the legacy callback's token, and
 * the duplicate-event check. What the handler keeps: everything about its own
 * document, including the refusals that depend on it (an approval for another
 * amount than the transaction asked for, an approval after the transaction
 * ended). Those sit in the module's handler today exactly where they sat before
 * this port; the port moves no check.
 *
 * A kind with no handler throws: a webhook that arrives before the modules are
 * registered must be an error the provider sees (and re-delivers), never a
 * payment dropped with a 200.
 */

/**
 * The kinds of transaction the rail carries. Today there is one: a rent
 * Invoice's (pm). A second client (an association's levies, a sales deposit)
 * adds its kind here and registers a handler; the controller does not change.
 */
export const PAYMENT_RAIL_KIND = {
  RENT_INVOICE: "RENT_INVOICE",
} as const;
export type PaymentRailKind = (typeof PAYMENT_RAIL_KIND)[keyof typeof PAYMENT_RAIL_KIND];
export const PAYMENT_RAIL_KINDS: readonly PaymentRailKind[] = Object.values(PAYMENT_RAIL_KIND);

/** A rail transaction as far as a handler needs it to record an approval. */
export type RailTransaction = { companyId: string; referenceId: string; amount: number; currency: string };

/** Where an approval came from; it is written into the row staff read when the approval could not be recorded. */
export type RailApprovalOrigin = "the synchronous pay call" | "the signed webhook" | "the legacy callback";

export type PaymentRailHandler = {
  /** The area (code-area-map) whose documents these transactions pay for. Diagnostics only. */
  area: string;
  kind: PaymentRailKind;
  /**
   * The unsigned legacy callback reported this answer for the transaction: record the Payment if it
   * is an approval the module accepts, or end the transaction. Throws what the module throws.
   */
  finalizeApproval(tx: RailTransaction, response: WaafiPayResponse, origin: RailApprovalOrigin): Promise<unknown>;
  /**
   * A signed event (the controller has verified the signature and that it is not a duplicate):
   * an authorization or a refund. The module finds its own transaction and document.
   */
  handleSignedEvent(input: {
    companyId: string;
    payload: WaafiPayWebhookPayload;
    rawPayload: Prisma.InputJsonValue;
  }): Promise<{ handled: boolean; referenceId?: string }>;
  /**
   * True for an error the module raised on purpose while handling the legacy callback (its document
   * cannot take the payment, and the like): the rail logs it and still answers the provider 200.
   * Anything else is rethrown and answered 500, so the provider delivers again.
   */
  isExpectedRefusal(error: unknown): error is Error;
};

const handlers = new Map<PaymentRailKind, PaymentRailHandler>();

/** Register (or replace) the handler of one kind. One handler per kind; an unknown kind is refused. */
export function registerPaymentRailHandler(handler: PaymentRailHandler): void {
  if (!PAYMENT_RAIL_KINDS.includes(handler.kind)) {
    throw new Error(`payment-rail handler for ${handler.area} names ${String(handler.kind)}, not among PAYMENT_RAIL_KINDS`);
  }
  const other = handlers.get(handler.kind);
  if (other && other.area !== handler.area) {
    throw new Error(`payment-rail handler for ${handler.area} takes ${handler.kind}, already handled by ${other.area}: one handler per kind`);
  }
  handlers.set(handler.kind, handler);
}

/** The handler of a kind. Throws when none is registered: never a silent drop. */
export function paymentRailHandler(kind: PaymentRailKind): PaymentRailHandler {
  const handler = handlers.get(kind);
  if (!handler) {
    throw new Error(
      `Books: no payment-rail handler registered for ${kind}. ` +
        "Register the module ports (src/routes/books-module-ports.ts) before the payment webhook is served.",
    );
  }
  return handler;
}

/** Refuse to serve while a kind has no handler (the app's registration is checked by the ports test). */
export function assertPaymentRailKindsHandled(): void {
  const missing = PAYMENT_RAIL_KINDS.filter((k) => !handlers.has(k));
  if (missing.length) {
    throw new Error(
      `Books: no payment-rail handler registered for ${missing.join(", ")}. ` +
        "Register the module ports (src/routes/books-module-ports.ts) before the payment webhook is served.",
    );
  }
}

/**
 * The kind of a rail transaction. The `WaafiPayTransaction` row stores no kind:
 * every transaction this rail has started is a rent Invoice's (the row's
 * `invoiceId` is required), so every row, and every event that names no row
 * the rail knows (an unknown reference, a refund the provider reports by its
 * own transaction id), is RENT_INVOICE. When a second kind is registered the
 * row must carry its kind and this function must read it; until then a second
 * kind in PAYMENT_RAIL_KINDS makes this throw rather than guess.
 */
export function paymentRailKindOf(_tx?: { referenceId: string } | null): PaymentRailKind {
  if (PAYMENT_RAIL_KINDS.length !== 1) {
    throw new Error(
      "Books: the payment rail carries more than one kind of transaction, and the transaction row stores none. " +
        "Store the kind on the row and read it in paymentRailKindOf before registering a second kind.",
    );
  }
  return PAYMENT_RAIL_KINDS[0];
}

/** Tests only: forget every handler. */
export function resetPaymentRailHandlersForTests(): void {
  handlers.clear();
}
