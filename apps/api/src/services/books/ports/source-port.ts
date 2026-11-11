import type { Prisma } from "@prisma/client";

/**
 * The source-description port (P2-1 slice 7a, ADR-009, ADR-041(h)): what a
 * module says about the records behind its Journal Entries, for the accounting
 * screens only (the Ledger Account history and the Journal Entry detail): the
 * Tenant a record is about, the record a "View" link opens from, a stock
 * event's item kind. The books never read the module's records themselves.
 *
 * Each `JOURNAL_SOURCE` type has exactly one describer. A type nobody
 * describes gets no description (a bare link, as before the inversion for
 * sources the books never looked up). No money is read here.
 */

type Db = Prisma.TransactionClient;

export type SourceRef = { type: string; id: string };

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

/** Register (or replace) an area's describer. One describer per source type. */
export function registerSourceDescriber(describer: SourceDescriber): void {
  if (!describer.types.length) throw new Error(`source describer for ${describer.area} lists no types`);
  for (const [area, other] of describers) {
    if (area === describer.area) continue;
    const shared = describer.types.filter((t) => other.types.includes(t));
    if (shared.length) {
      throw new Error(`source describer for ${describer.area} lists ${shared.join(", ")}, already described by ${other.area}: one describer per type`);
    }
  }
  describers.set(describer.area, describer);
}

/** Each ref's description from the area that owns its type, in one map. */
export async function describeSources(db: Db, refs: SourceRef[]): Promise<Map<string, SourceDescription>> {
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
