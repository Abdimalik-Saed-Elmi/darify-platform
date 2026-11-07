/**
 * Current Use (ADR-043): what a Company can use of a capability RIGHT NOW, as distinct from what it
 * is entitled to (the status). It is derived from the status and the dates, and never stored. This
 * is the ONE function for it: every check, the route gate, the service checks, the secondary
 * surfaces and the admin views, calls it, so layer 1 "gives one answer" (Plan p.28).
 *
 * Pure: no database, no clock (the caller passes `at`).
 *
 * | status      | Current Use                    |
 * |-------------|--------------------------------|
 * | trial       | full until trialEndsOn, then read_only (lapsed) |
 * | active      | full                           |
 * | past_due    | full, with a warning           |
 * | read_only   | read_only (ADR-008)            |
 * | suspended   | none (shown locked, not hidden; ADR-008) |
 * | archived    | none                           |
 *
 * Dates narrow it further: before `startsOn` it is none (not yet entitled); on or after `endsOn` a
 * full use lapses to read_only ("Wind-down or lapsed: data visible, nothing written").
 * No Entitlement row at all is none: never entitled.
 *
 * The "override" ADR-043 names is not a separate field: a platform-staff decision is an Entitlement
 * whose `source` is `manual_override`, with its own status and dates (SW-RD-3).
 */

export type EntitlementStatusValue = "trial" | "active" | "past_due" | "read_only" | "suspended" | "archived";
export type EntitlementSourceValue = "plan" | "add_on" | "trial" | "manual_override" | "grandfathered";

export const ENTITLEMENT_STATUSES: readonly EntitlementStatusValue[] = ["trial", "active", "past_due", "read_only", "suspended", "archived"];
export const ENTITLEMENT_SOURCES: readonly EntitlementSourceValue[] = ["plan", "add_on", "trial", "manual_override", "grandfathered"];

/** ADR-043: Phase 0 writes only these two. The other four are defined, readable, and fixture-only. */
export const PHASE_0_WRITABLE_STATUSES: readonly EntitlementStatusValue[] = ["active", "read_only"];

export type CurrentUseLevel = "full" | "read_only" | "none";

export interface CurrentUse {
  use: CurrentUseLevel;
  /** Why, in one machine-readable word. */
  reason: "NO_ENTITLEMENT" | "NOT_STARTED" | "ACTIVE" | "TRIAL" | "TRIAL_LAPSED" | "PAST_DUE" | "READ_ONLY" | "LAPSED" | "SUSPENDED" | "ARCHIVED";
  /** past_due keeps full use, with a warning (Plan p.26: do not cut a customer off on day one). */
  warning: "PAST_DUE" | null;
}

export interface EntitlementFacts {
  status: EntitlementStatusValue;
  startsOn: Date;
  endsOn?: Date | null;
  trialEndsOn?: Date | null;
}

export function currentUse(entitlement: EntitlementFacts | null | undefined, at: Date): CurrentUse {
  if (!entitlement) return { use: "none", reason: "NO_ENTITLEMENT", warning: null };
  const t = at.getTime();
  if (t < entitlement.startsOn.getTime()) return { use: "none", reason: "NOT_STARTED", warning: null };

  const lapsed = !!entitlement.endsOn && t >= entitlement.endsOn.getTime();
  switch (entitlement.status) {
    case "suspended":
      return { use: "none", reason: "SUSPENDED", warning: null };
    case "archived":
      return { use: "none", reason: "ARCHIVED", warning: null };
    case "read_only":
      return { use: "read_only", reason: "READ_ONLY", warning: null };
    case "trial":
      if (lapsed || (!!entitlement.trialEndsOn && t >= entitlement.trialEndsOn.getTime())) return { use: "read_only", reason: "TRIAL_LAPSED", warning: null };
      return { use: "full", reason: "TRIAL", warning: null };
    case "past_due":
      if (lapsed) return { use: "read_only", reason: "LAPSED", warning: null };
      return { use: "full", reason: "PAST_DUE", warning: "PAST_DUE" };
    case "active":
      if (lapsed) return { use: "read_only", reason: "LAPSED", warning: null };
      return { use: "full", reason: "ACTIVE", warning: null };
    default: {
      // An unknown status fails closed.
      const never: never = entitlement.status;
      void never;
      return { use: "none", reason: "NO_ENTITLEMENT", warning: null };
    }
  }
}

export type AccessMode = "read" | "write";

/** Does this Current Use allow this mode? read_only allows reads only (ADR-008). */
export function useAllows(use: CurrentUseLevel, mode: AccessMode): boolean {
  if (use === "full") return true;
  if (use === "read_only") return mode === "read";
  return false;
}
