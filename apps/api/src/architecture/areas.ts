/**
 * The twelve areas and the directions in which one may depend on another.
 * This is the single place the dependency rules live (ADR-001, ADR-009,
 * ADR-011, ADR-019, ADR-020, ADR-041). The architecture test reads it for both
 * the schema check and the code check.
 */

export const AREAS = ["kernel", "core", "platform", "pm", "assoc", "sales", "books", "billing", "utility", "shop", "stock", "hr"] as const;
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
 * The kernel split (round 5 R5-B-6; docs/plans/KERNEL-SPLIT-design.md):
 *
 *   kernel   -> nothing                    the machinery with no business meaning: the Prisma
 *                                          client, the logger, the error types, company context,
 *                                          the audit writer, the storage client, money
 *   core     -> kernel                     the things being managed (ADR-019)
 *   platform -> kernel + core              who manages: Company, User, settings, messaging
 *   modules  -> kernel + core + platform   (and books, stock, hr as before)
 *
 * - kernel reads nothing. Every area may read kernel.
 * - core reads only kernel (it no longer reads platform: the machinery it
 *   needed is kernel now, and Company is reached only through the tenancy key).
 * - platform reads kernel and core. This replaces "platform reads nothing" and
 *   the Q4-14 port: platform's user screens may call core's Person service directly.
 * - books reads kernel, core and platform, and never a module's Source Documents:
 *   sourceModule/sourceId are opaque (ADR-009: modules -> books -> core).
 * - billing is the platform charging Companies for subscriptions (ADR-009).
 *   It reads kernel and platform only. It writes Entitlements, which live in
 *   platform (ADR-041(b)), so that needs no extra direction.
 * - the Modules pm, assoc and sales read kernel, platform, core and books, and the
 *   Shared Capabilities stock and hr (ADR-041(c), (d)). A Module never reads
 *   another Module (ADR-041(c)): assoc and sales do not read each other or pm,
 *   and pm does not read them.
 * - the separate lines utility and shop read kernel, platform, core, books, stock
 *   and hr (ADR-011, ADR-041(d)).
 * - stock and hr read kernel, platform, core and books. They may not read a Module,
 *   utility or shop (ADR-041(d)).
 *
 * NOT settled by any decision, so the most restrictive reading is encoded and
 * today's crossings are allowlisted (see known-violations.ts):
 * - stock <-> hr (ADR-041(d) leaves it as it is).
 * - shop <-> utility, Module <-> utility/shop.
 * - billing -> core/books.
 */
export const ALLOWED_READS: Readonly<Record<Area, readonly Area[]>> = {
  kernel: [],
  core: ["kernel"],
  platform: ["kernel", "core"],
  books: ["kernel", "platform", "core"],
  billing: ["kernel", "platform"],
  pm: ["kernel", "platform", "core", "books", "stock", "hr"],
  assoc: ["kernel", "platform", "core", "books", "stock", "hr"],
  sales: ["kernel", "platform", "core", "books", "stock", "hr"],
  utility: ["kernel", "platform", "core", "books", "stock", "hr"],
  shop: ["kernel", "platform", "core", "books", "stock", "hr"],
  stock: ["kernel", "platform", "core", "books"],
  hr: ["kernel", "platform", "core", "books"],
};

/**
 * The tenancy key (kernel split, design §4). Every record carries the Company it
 * belongs to as `companyId`, a plain `@db.ObjectId` with no declared relation.
 * It is the kernel's company context written down, not a read of platform's
 * Company record, so the implied-link rule (ADR-041(j)) does not treat this one
 * field name as a link to Company. This is the audit-log pattern (ADR-019) applied
 * to every area. A declared relation (`company Company @relation(...)`) is still
 * a stored link and is checked as one, and any other field naming Company
 * (`parentCompanyId`, `companyIds`) is still an implied link.
 *
 * It changes the outcome only for kernel and core, the two areas that may not
 * read platform; every other area may read Company anyway.
 */
export const TENANCY_KEY = { field: "companyId", model: "Company" } as const;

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
  for (const to of AREAS) if (to !== "kernel") deny("kernel", to, "kernel reads nothing (kernel split, R5-B-6).");
  for (const from of AREAS) if (from !== "kernel" && !may(from, "kernel")) out.push(`${from} may not read kernel, but every area reads the kernel's machinery (kernel split, R5-B-6).`);
  for (const to of AREAS) if (to !== "core" && to !== "kernel") deny("core", to, "core reads only kernel (kernel split, R5-B-6; ADR-019).");
  for (const to of AREAS) if (!["platform", "kernel", "core"].includes(to)) deny("platform", to, "platform reads only kernel and core (kernel split, R5-B-6).");
  for (const to of AREAS) if (!["books", "kernel", "core", "platform"].includes(to)) deny("books", to, "books depends on no Module or Shared Capability (ADR-009, ADR-041(g), (h)).");
  for (const to of AREAS) if (!["billing", "kernel", "platform"].includes(to)) deny("billing", to, "billing reads kernel and platform only (ADR-009; nothing decided otherwise).");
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
