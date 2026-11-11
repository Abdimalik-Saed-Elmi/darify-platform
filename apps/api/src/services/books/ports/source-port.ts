import type { Prisma } from "@prisma/client";

/**
 * The source-description port (P2-1 slice 7a, ADR-009, ADR-041(h)): what a
 * module says about the records behind its Journal Entries, for the accounting
 * screens only (the Ledger Account history and the Journal Entry detail): the
 * Tenant a record is about, the record a "View" link opens from, a stock
 * event's item kind. The books never read the module's records themselves.
 *
 * Each of the `DESCRIBED_SOURCE_TYPES` has exactly one describer; the books
 * refuse to describe anything while one of them has none (slice 7a review F1),
 * as the catch-up port refuses to scan with a kind unowned. A type outside the
 * list (Opening Balances, Manual Journals, Transfers, the books' own) is never
 * described: a bare link, as before the inversion. No money is read here.
 */

type Db = Prisma.TransactionClient;

/**
 * A Journal Entry's source. `companyId` (brief 15 C, ledger review F6) is the entry's Company, so a
 * describer can scope its reads; a describer that requires it describes nothing without it.
 */
export type SourceRef = { type: string; id: string; companyId?: string };

/** The source types a module describes for the accounting screens: the 16 the books looked up themselves before the inversion. */
export const DESCRIBED_SOURCE_TYPES = [
  // pm
  "INVOICE",
  "PAYMENT",
  "PAYMENT_REFUND_KEPT",
  "DEPOSIT_SETTLEMENT",
  "SECURITY_DEPOSIT_REFUND",
  "OWNER_PAYOUT",
  "OWNER_TOP_UP",
  "OWNER_INVOICE_PAYMENT",
  // brief 14 D (ledger review F3): a holding deposit's Reservation; its "View" opens from the Unit.
  "HOLDING_DEPOSIT_RECEIVED",
  "HOLDING_DEPOSIT_REFUND",
  // brief 15 C (R10-R6 (a)): a forfeited holding deposit; its "View" opens from the Unit too.
  "HOLDING_DEPOSIT_FORFEIT",
  // hr
  "PAYROLL_LINE",
  "ADVANCE_RECOVERY",
  // stock
  "STOCK_IN",
  "STOCK_OPENING",
  "SUPPLY_USAGE",
  "STOCK_ADJUSTMENT",
  // shop
  "SHOP_ACCOUNT_PAYMENT",
  // utility
  "BULK_UTILITY_BILL_PAYMENT",
] as const;
export type DescribedSourceType = (typeof DESCRIBED_SOURCE_TYPES)[number];

export type SourceDescription = {
  /** The Tenant the record is about (an Invoice's, a Payment's, a Lease's first Tenant). */
  tenantId?: string | null;
  /**
   * The record its "View" link opens from: the Payroll of a salary line, the
   * Owner of Owner money, the Owner Invoice of its payment, the Bulk Utility
   * Bill of its payment, the item of a stock event, the Tenant of a Shop
   * Account payment.
   */
  parentId?: string | null;
  /** A stock event's item kind: SUPPLY or SHOP_PRODUCT. */
  itemKind?: string | null;
};

export type SourceDescriber = {
  /** The area (code-area-map) whose records these are. Diagnostics only. */
  area: string;
  /** The `JOURNAL_SOURCE` types it describes. */
  types: readonly string[];
  /** Descriptions keyed by `sourceKey(ref)`, for the refs of its own types; a ref it cannot find is left out. */
  describe(db: Db, refs: SourceRef[]): Promise<Map<string, SourceDescription>>;
};

export const sourceKey = (ref: SourceRef) => `${ref.type}:${ref.id}`;

const describers = new Map<string, SourceDescriber>();

/** Register (or replace) an area's describer. One describer per source type, and only the listed types. */
export function registerSourceDescriber(describer: SourceDescriber): void {
  if (!describer.types.length) throw new Error(`source describer for ${describer.area} lists no types`);
  const unknown = describer.types.filter((t) => !(DESCRIBED_SOURCE_TYPES as readonly string[]).includes(t));
  if (unknown.length) {
    throw new Error(`source describer for ${describer.area} lists ${unknown.join(", ")}, not among DESCRIBED_SOURCE_TYPES`);
  }
  for (const [area, other] of describers) {
    if (area === describer.area) continue;
    const shared = describer.types.filter((t) => other.types.includes(t));
    if (shared.length) {
      throw new Error(`source describer for ${describer.area} lists ${shared.join(", ")}, already described by ${other.area}: one describer per type`);
    }
  }
  describers.set(describer.area, describer);
}

/** Refuse to describe anything while one of the listed types has no describer: a missing module must be loud, not a bare link. */
export function assertSourceTypesDescribed(): void {
  const covered = new Set<string>();
  for (const d of describers.values()) for (const t of d.types) covered.add(t);
  const missing = DESCRIBED_SOURCE_TYPES.filter((t) => !covered.has(t));
  if (missing.length) {
    throw new Error(
      `Books: no source describer registered for ${missing.join(", ")}. ` +
        "Register the module ports (src/routes/books-module-ports.ts) before reading the accounting screens.",
    );
  }
}

/** Each ref's description from the area that owns its type, in one map. */
export async function describeSources(db: Db, refs: SourceRef[]): Promise<Map<string, SourceDescription>> {
  assertSourceTypesDescribed();
  const out = new Map<string, SourceDescription>();
  for (const describer of describers.values()) {
    const mine = refs.filter((r) => describer.types.includes(r.type));
    if (!mine.length) continue;
    for (const [key, description] of await describer.describe(db, mine)) {
      if (!describer.types.includes(key.split(":")[0])) {
        throw new Error(`Books: the ${describer.area} source describer described ${key}, a type it did not register for`);
      }
      out.set(key, description);
    }
  }
  return out;
}

/** Tests only: forget every describer. */
export function resetSourceDescribersForTests(): void {
  describers.clear();
}
