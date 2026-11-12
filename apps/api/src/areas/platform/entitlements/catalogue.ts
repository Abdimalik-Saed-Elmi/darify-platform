/**
 * The module catalogue (Phase 0 step 12; Plan p.25 "The module catalogue: three rows today").
 * Platform (ADR-041(b)): this file imports nothing, and no Module's code. Capability keys are plain
 * string constants declared HERE, so the access layer never imports a Module to name one
 * (CONTRACT-REVIEW 3.7, condition 1). A capability is checked by key, never by plan name.
 *
 * pm is in the catalogue but is NOT switched: it is on for every Company (ADR-027), Phase 0 does not
 * gate it, and its Entitlement backfill is not built tonight (SW-RD-1). `isSwitchedCapability` is
 * the one question every check asks first.
 *
 * Each row also names the traces a Module leaves in platform-owned records (audit rows, SMS rows) and
 * in books (its Book reference prefix), so platform and books can hide them when the Company's
 * Current Use of the Module is `none` without reading the Module. These are strings the Module
 * writes; `catalogue.test.ts` scans the Module's code and fails if it writes one not listed here.
 */

export const CAPABILITY_KEYS = ["pm", "assoc", "sales"] as const;
export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

/** The capabilities a request can be refused on. pm is not one of them (ADR-027). */
export const SWITCHED_CAPABILITIES = ["assoc", "sales"] as const;
export type SwitchedCapability = (typeof SWITCHED_CAPABILITIES)[number];

export type CapabilityRole = "ADMIN" | "MANAGER";

export interface CatalogueEntry {
  key: CapabilityKey;
  /** What the user is told at layer 1: "This needs the <name> module" (Plan p.27). */
  name: string;
  switched: boolean;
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
