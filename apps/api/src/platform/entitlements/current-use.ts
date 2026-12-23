/**
 * Current Use (ADR-043; ADR-008 superseded 16 November 2026): what a Company can use of a capability
 * RIGHT NOW, as distinct from what it is entitled to (the status). Derived from the status, never
 * stored. This is the ONE function for it: every check, the route gate, the service checks, the
 * secondary surfaces and the admin views call it, so layer 1 "gives one answer" (Plan p.28).
 *
 * Pure: no database, no clock (the caller passes `at`).
 *
 * TWO STATES, AS FAR AS A COMPANY IS CONCERNED (the owner's ruling, PLATFORM.md section 4):
 *
 *   "Two states only, as far as a company is concerned: On and Off. Off means invisible. Sidebar,
 *    dashboard, search, reports, quick actions, everything. Off never deletes anything... Off is a
 *    curtain, not a fire. 'Read only' is withdrawn as a company-facing state. It was a reasonable
 *    idea - a wind-down after a contract ends - but as built it is a permanent half-state that costs
 *    the company clarity every day to serve a situation that happens once."
 *
 * | status      | Current Use                                                      |
 * |-------------|------------------------------------------------------------------|
 * | trial       | full - and it STAYS full when the trial end date passes           |
 * | active      | full - and it STAYS full when `endsOn` passes                     |
 * | past_due    | full, with a warning                                              |
 * | suspended   | none - a person decided, and the record says who                  |
 * | archived    | none - the same                                                   |
 * | read_only   | full, and listed for a decision (the withdrawn state; see below)  |
 *
 * NO DATE EVER REDUCES WHAT A COMPANY CAN DO (his ruling of 16 November 2026, 05:10):
 *
 *   "A company would arrive on Monday to a product that had taken itself away over the weekend, and
 *    the first they would know is a tenant asking why the invoice did not go out... Nothing in this
 *    system ever reduces what a paying company can do without a person deciding it and a record of
 *    who decided."
 *
 * Three branches used to lapse a trial, an active entitlement and a past-due one to read-only the
 * moment a date passed, with nobody touching anything. They are deleted. The dates still mean
 * something - the platform dashboard lists trials by end date, soonest first, so a person sees it
 * and decides - but they do not act.
 *
 * `startsOn` in the future is still `none`, because that is not a reduction: it is an entitlement
 * that has not begun. No Entitlement row at all is `none`: never entitled.
 *
 * THE WITHDRAWN STATE, for rows that already hold it. `read_only` can no longer be SET (it is out of
 * ENTITLEMENT_STATUSES, so the one writer refuses it), but a row may already say it. Such a row
 * reads as **full**, with the reason `READ_ONLY_WITHDRAWN`, for one reason: the alternative is to
 * read it as `none`, and that would take a module away from a paying company the moment this code
 * shipped - the exact thing the ruling above forbids. The reason is its own word so those companies
 * can be listed and given a decision, on or off, by a person.
 *
 * The "override" ADR-043 names is not a separate field: a platform-staff decision is an Entitlement
 * whose `source` is `manual_override`, with its own status and dates (SW-RD-3).
 */

export type EntitlementStatusValue = "trial" | "active" | "past_due" | "read_only" | "suspended" | "archived";
export type EntitlementSourceValue = "plan" | "add_on" | "trial" | "manual_override" | "grandfathered";

/**
 * The statuses that may be SET. `read_only` is deliberately absent: it is withdrawn as a
 * company-facing state, so the one writer (setEntitlement) refuses it, while the type below keeps it
 * because stored rows may still hold it.
 */
export const ENTITLEMENT_STATUSES: readonly EntitlementStatusValue[] = ["trial", "active", "past_due", "suspended", "archived"];
export const ENTITLEMENT_SOURCES: readonly EntitlementSourceValue[] = ["plan", "add_on", "trial", "manual_override", "grandfathered"];

/**
 * ON AND OFF, AND THOSE ARE THE TWO THINGS A PERSON MAY SET.
 *
 * ADR-043 allowed Phase 0 to write `active` and `read_only`. The half-state is withdrawn, so the
 * pair is now `active` (on) and `suspended` (off) - which is what the owner's "two states only, as
 * far as a company is concerned" means for the writer as well as for the reader. Off is a decision,
 * so it carries a reason and the name of whoever made it (ADR-043's change log).
 */
export const PHASE_0_WRITABLE_STATUSES: readonly EntitlementStatusValue[] = ["active", "suspended"];

/** Two states. There is no third (the owner, PLATFORM.md section 4). */
export type CurrentUseLevel = "full" | "none";

export interface CurrentUse {
  use: CurrentUseLevel;
  /** Why, in one machine-readable word. */
  reason: "NO_ENTITLEMENT" | "NOT_STARTED" | "ACTIVE" | "TRIAL" | "PAST_DUE" | "READ_ONLY_WITHDRAWN" | "SUSPENDED" | "ARCHIVED";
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

  switch (entitlement.status) {
    case "suspended":
      return { use: "none", reason: "SUSPENDED", warning: null };
    case "archived":
      return { use: "none", reason: "ARCHIVED", warning: null };
    case "read_only":
      // The withdrawn half-state, read as full so that shipping this code takes nothing away.
      return { use: "full", reason: "READ_ONLY_WITHDRAWN", warning: null };
    case "trial":
      // trialEndsOn is read by the platform dashboard, which lists trials soonest first. It does not
      // act here: "no automatic cut-off" (the owner, 16 November 2026).
      return { use: "full", reason: "TRIAL", warning: null };
    case "past_due":
      return { use: "full", reason: "PAST_DUE", warning: "PAST_DUE" };
    case "active":
      // endsOn likewise: a date that has passed is a conversation, not a switch.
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

/**
 * Does this Current Use allow this mode? With two states the answer no longer depends on the mode -
 * on is on and off is off - and the parameter stays so that every caller reads the same and the day
 * a mode matters again there is one place to put it.
 */
export function useAllows(use: CurrentUseLevel, mode: AccessMode): boolean {
  void mode;
  return use === "full";
}
