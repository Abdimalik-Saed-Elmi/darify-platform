/**
 * The nine areas and the directions in which one may depend on another.
 * This is the single place the dependency rules live (ADR-001, ADR-009,
 * ADR-011, ADR-019, ADR-020). The architecture test reads it for both the
 * schema check and the code check.
 */

export const AREAS = ["core", "platform", "pm", "books", "billing", "utility", "shop", "stock", "hr"] as const;
export type Area = (typeof AREAS)[number];

export function isArea(value: string): value is Area {
  return (AREAS as readonly string[]).includes(value);
}

/**
 * For each area, the OTHER areas it may read (store a link to, load records
 * of, or import code from). An area may always read itself.
 *
 * - platform reads nothing (ADR-019).
 * - core reads only platform (ADR-019; core holds nothing module-specific).
 * - books reads core and platform, and never a module's Source Documents:
 *   sourceModule/sourceId are opaque (ADR-009: modules -> books -> core).
 * - billing is the platform charging Companies for subscriptions (ADR-009).
 *   It reads platform only. Sukaan's own subscription money is not a
 *   Company's Book, so billing does not read books.
 * - the Module pm, the separate lines utility and shop, and the shared
 *   capabilities stock and hr read core, books and platform (ADR-009, ADR-011).
 *
 * NOT settled by any ADR, so the most restrictive reading is encoded and
 * today's crossings are allowlisted (see known-violations.ts):
 * - pm/utility/shop -> stock or hr. CONTEXT.md calls stock and HR a "Shared
 *   Capability ... that any Module may use", which may mean these should be
 *   allowed. Until that is decided, they are denied.
 * - stock <-> hr, shop <-> utility, and any module -> another module.
 */
export const ALLOWED_READS: Readonly<Record<Area, readonly Area[]>> = {
  platform: [],
  core: ["platform"],
  books: ["platform", "core"],
  billing: ["platform"],
  pm: ["platform", "core", "books"],
  utility: ["platform", "core", "books"],
  shop: ["platform", "core", "books"],
  stock: ["platform", "core", "books"],
  hr: ["platform", "core", "books"],
};

export function mayRead(from: Area, to: Area): boolean {
  return from === to || ALLOWED_READS[from].includes(to);
}
