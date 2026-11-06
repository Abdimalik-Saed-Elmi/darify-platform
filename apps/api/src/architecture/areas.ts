/**
 * The eleven areas and the directions in which one may depend on another.
 * This is the single place the dependency rules live (ADR-001, ADR-009,
 * ADR-011, ADR-019, ADR-020, ADR-041). The architecture test reads it for both
 * the schema check and the code check.
 */

export const AREAS = ["core", "platform", "pm", "assoc", "sales", "books", "billing", "utility", "shop", "stock", "hr"] as const;
export type Area = (typeof AREAS)[number];

export function isArea(value: string): value is Area {
  return (AREAS as readonly string[]).includes(value);
}

/** The three independently sellable Modules (CONTEXT.md "Module"). */
export const MODULES = ["pm", "assoc", "sales"] as const satisfies readonly Area[];
/** Shared Capabilities: used by any Module, not sold as one (CONTEXT.md, ADR-011). */
export const SHARED_CAPABILITIES = ["stock", "hr"] as const satisfies readonly Area[];
/** Existing lines outside the Modules (ADR-011). */
export const SEPARATE_LINES = ["utility", "shop"] as const satisfies readonly Area[];

/**
 * For each area, the OTHER areas it may read (store a link to, load records
 * of, or import code from). An area may always read itself.
 *
 * - platform reads nothing (ADR-019).
 * - core reads only platform (ADR-019; core holds nothing module-specific).
 * - books reads core and platform, and never a module's Source Documents:
 *   sourceModule/sourceId are opaque (ADR-009: modules -> books -> core).
 * - billing is the platform charging Companies for subscriptions (ADR-009).
 *   It reads platform only. It writes Entitlements, which live in platform
 *   (ADR-041(b)), so that needs no extra direction.
 * - the Modules pm, assoc and sales read platform, core and books, and the
 *   Shared Capabilities stock and hr (ADR-041(c), (d)). A Module never reads
 *   another Module (ADR-041(c)): assoc and sales do not read each other or pm,
 *   and pm does not read them.
 * - the separate lines utility and shop read platform, core, books, stock
 *   and hr (ADR-011, ADR-041(d)).
 * - stock and hr read platform, core and books. They may not read a Module,
 *   utility or shop (ADR-041(d)).
 *
 * NOT settled by any decision, so the most restrictive reading is encoded and
 * today's crossings are allowlisted (see known-violations.ts):
 * - stock <-> hr (ADR-041(d) leaves it as it is).
 * - shop <-> utility, Module <-> utility/shop.
 * - billing -> core/books.
 */
export const ALLOWED_READS: Readonly<Record<Area, readonly Area[]>> = {
  platform: [],
  core: ["platform"],
  books: ["platform", "core"],
  billing: ["platform"],
  pm: ["platform", "core", "books", "stock", "hr"],
  assoc: ["platform", "core", "books", "stock", "hr"],
  sales: ["platform", "core", "books", "stock", "hr"],
  utility: ["platform", "core", "books", "stock", "hr"],
  shop: ["platform", "core", "books", "stock", "hr"],
  stock: ["platform", "core", "books"],
  hr: ["platform", "core", "books"],
};

export function mayRead(from: Area, to: Area): boolean {
  return from === to || ALLOWED_READS[from].includes(to);
}

/**
 * The rule invariants every version of ALLOWED_READS must keep. The test runs
 * this over the real table, so editing the table to loosen an approved or
 * restrictive rule fails the build even before any schema or code crossing
 * exercises it. Returns one line per broken invariant.
 */
export function ruleInvariantFailures(reads: Readonly<Record<Area, readonly Area[]>> = ALLOWED_READS): string[] {
  const out: string[] = [];
  const may = (from: Area, to: Area) => from === to || reads[from].includes(to);
  const deny = (from: Area, to: Area, why: string) => {
    if (may(from, to)) out.push(`${from} may read ${to}, but ${why}`);
  };
  for (const to of AREAS) if (to !== "platform") deny("platform", to, "platform reads nothing (ADR-019).");
  for (const to of AREAS) if (to !== "core" && to !== "platform") deny("core", to, "core reads only platform (ADR-019).");
  for (const to of AREAS) if (!["books", "core", "platform"].includes(to)) deny("books", to, "books depends on no Module or Shared Capability (ADR-009, ADR-041(g), (h)).");
  for (const to of AREAS) if (to !== "billing" && to !== "platform") deny("billing", to, "billing reads platform only (ADR-009; nothing decided otherwise).");
  for (const a of MODULES) for (const b of MODULES) if (a !== b) deny(a, b, "a Module never reads another Module (ADR-041(c)).");
  for (const s of SHARED_CAPABILITIES) {
    for (const m of [...MODULES, ...SEPARATE_LINES]) deny(s, m, "a Shared Capability may not read a Module, utility or shop (ADR-041(d)).");
    for (const t of SHARED_CAPABILITIES) if (s !== t) deny(s, t, "stock <-> hr is not decided; the restrictive reading holds (ADR-041(d)).");
    deny(s, "billing", "nothing decides that a Shared Capability may read billing (plan limits become a platform port, ADR-041(b)).");
  }
  for (const m of [...MODULES, ...SEPARATE_LINES]) deny(m, "billing", "plan limits become a platform port; nothing reads billing (ADR-041(b)).");
  for (const m of MODULES) for (const l of SEPARATE_LINES) deny(m, l, "Module -> utility/shop is not decided (ADR-011).");
  for (const l of SEPARATE_LINES) for (const m of MODULES) deny(l, m, "utility/shop -> Module is not decided (ADR-011).");
  deny("utility", "shop", "line -> line is not decided (ADR-011).");
  deny("shop", "utility", "line -> line is not decided (ADR-011).");
  return out;
}
