/**
 * The module catalogue (Phase 0 step 12; Plan p.25 "The module catalogue: three rows today").
 * Platform (ADR-041(b)): this file imports nothing, and no Module's code. Capability keys are plain
 * string constants declared HERE, so the access layer never imports a Module to name one
 * (CONTRACT-REVIEW 3.7, condition 1). A capability is checked by key, never by plan name.
 *
 * THERE ARE NOW TWO KINDS OF SWITCH, and the difference is the whole of the owner's ruling of
 * 16 November 2026, 20:30, which bought the 22-hour cut after refusing 48h15 and 36h:
 *
 *   `SWITCHED_CAPABILITIES` (assoc, sales) - switched through all FOUR layers by `requireModule`:
 *   the deployment's release list, the Company's Entitlement, the user's module access, the role.
 *   Off means gone, reads included.
 *
 *   `WRITE_GATED_CAPABILITIES` (pm) - switched on layer 1 ALONE, and only for writes. His ruling:
 *   "gating only PM's write routes. The read routes are invisible to an association-only company
 *    anyway; the navigation, dashboard and reports already drop them under 'off means gone'."
 *
 * WHY PM MUST NOT GO THROUGH THE OTHER THREE LAYERS, which is not a preference but an outage:
 * layer 0 asks whether the module is named in `ENABLED_MODULES`, and no deployment names `pm`;
 * layer 2 asks whether the Company's administrator has let this user into the module, and no user
 * holds a `pm` grant. Both are unset for pm EVERYWHERE, so putting pm behind them takes Property
 * Management away from every company on the first request after the deploy - the same landmine as
 * the missing Entitlement row that the backfill was bought to defuse (18:45). Layer 3's role check
 * is already done by the routes themselves, and asking it twice can only narrow what works today.
 *
 * Layer 1 is the only layer that answers the question the owner is buying: has this Company been
 * sold Property Management? So that is the only layer pm's gate asks.
 *
 * ADR-027 said pm is not switched in Phase 0. Ruling 2 of 16 November 2026, 20:30 amends it: "A line
 * I invented does not get to beat a measurement." `setEntitlement` therefore accepts `pm` now - it
 * has to, or PM can never be switched off and the gate could never fire in production.
 *
 * Each row also names the traces a Module leaves in platform-owned records (audit rows, SMS rows) and
 * in books (its Book reference prefix), so platform and books can hide them when the Company's
 * Current Use of the Module is `none` without reading the Module. These are strings the Module
 * writes; `catalogue.test.ts` scans the Module's code and fails if it writes one not listed here.
 */

export const CAPABILITY_KEYS = ["pm", "assoc", "sales"] as const;
export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

/** The capabilities every request is refused on, reads included, through all four layers. */
export const SWITCHED_CAPABILITIES = ["assoc", "sales"] as const;
export type SwitchedCapability = (typeof SWITCHED_CAPABILITIES)[number];

/**
 * The capabilities whose WRITES are refused on layer 1 alone, with reads untouched (the owner,
 * 16 November 2026, 20:30, ruling 2). Deliberately a separate list from `SWITCHED_CAPABILITIES`:
 * the two are asked by different gates, answer different questions, and widening the switched list
 * to hold pm would drag pm through layers 0, 2 and 3 - see this file's note above for why that is an
 * outage rather than a stricter check.
 */
export const WRITE_GATED_CAPABILITIES = ["pm"] as const;
export type WriteGatedCapability = (typeof WRITE_GATED_CAPABILITIES)[number];

export type CapabilityRole = "ADMIN" | "MANAGER";

export interface CatalogueEntry {
  key: CapabilityKey;
  /** What the user is told at layer 1: "This needs the <name> module" (Plan p.27). */
  name: string;
  /** Refused on every request, reads included, through all four layers (`requireModule`). */
  switched: boolean;
  /** Refused on WRITES only, on layer 1 alone (`requirePmForWrites`). True for pm since 20:30. */
  writeGated: boolean;
  /** ADR-008: the Wind-down Period, set in the module catalogue (Phase 1 builds the Wind-down itself). */
  windDownDays: number;
  /** Layer 3: the roles that may read, and write, inside the Module (ADR-031: admins by login type). */
  roles: { read: readonly CapabilityRole[]; write: readonly CapabilityRole[] };
  /** AuditLog.entityType values the Module writes. */
  auditEntityTypes: readonly string[];
  /** SmsMessage.relatedEntityType values the Module writes. */
  smsRelatedEntityTypes: readonly string[];
  /** The prefix of the Module's Book references in books (`bookRef`, ADR-009), if it keeps a Book. */
  bookRefPrefix: string | null;
}

export const MODULE_CATALOGUE: Readonly<Record<CapabilityKey, CatalogueEntry>> = {
  pm: {
    key: "pm",
    name: "Property Management",
    switched: false,
    writeGated: true,
    windDownDays: 60,
    roles: { read: ["ADMIN", "MANAGER"], write: ["ADMIN", "MANAGER"] },
    auditEntityTypes: [],
    smsRelatedEntityTypes: [],
    bookRefPrefix: null,
  },
  assoc: {
    key: "assoc",
    name: "Association Management",
    switched: true,
    writeGated: false,
    windDownDays: 60,
    roles: { read: ["ADMIN"], write: ["ADMIN"] },
    // ASSOC_BUILDING_ATTACHMENT: Brief 16 item 4 (the building-level attachment and its children).
    auditEntityTypes: ["ASSOCIATION", "ASSOC_BUILDING_ATTACHMENT"],
    smsRelatedEntityTypes: ["ASSOC_ASSOCIATION"],
    bookRefPrefix: "assoc:",
  },
  sales: {
    key: "sales",
    name: "Real Estate",
    switched: true,
    writeGated: false,
    windDownDays: 60,
    roles: { read: ["ADMIN"], write: ["ADMIN"] },
    // SALES_BUILDING_ATTACHMENT: Brief 16 item 4 (the building-level attachment).
    auditEntityTypes: ["SALES_INVENTORY_ITEM", "SALES_LISTING", "SALES_BUILDING_ATTACHMENT"],
    smsRelatedEntityTypes: [],
    bookRefPrefix: null,
  },
};

export function isCapabilityKey(value: unknown): value is CapabilityKey {
  return typeof value === "string" && (CAPABILITY_KEYS as readonly string[]).includes(value);
}

export function isSwitchedCapability(value: unknown): value is SwitchedCapability {
  return typeof value === "string" && (SWITCHED_CAPABILITIES as readonly string[]).includes(value);
}

/** Is this capability gated on its writes only, on layer 1 alone? (pm, since 20:30.) */
export function isWriteGatedCapability(value: unknown): value is WriteGatedCapability {
  return typeof value === "string" && (WRITE_GATED_CAPABILITIES as readonly string[]).includes(value);
}

/**
 * The switched capability whose Book a `bookRef` belongs to; null for the Company's own Book (no
 * `bookRef`); "unknown" for a Book reference no catalogue row claims, which callers refuse (fail closed).
 */
export function capabilityOfBookRef(bookRef: string | null | undefined): SwitchedCapability | "unknown" | null {
  if (!bookRef) return null;
  for (const key of SWITCHED_CAPABILITIES) {
    const prefix = MODULE_CATALOGUE[key].bookRefPrefix;
    if (prefix && bookRef.startsWith(prefix)) return key;
  }
  return "unknown";
}
