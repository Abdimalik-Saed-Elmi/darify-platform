/**
 * MAY THIS COMPANY HAVE THIS MANY MORE? (item Z, ticket 03.)
 *
 * A plan caps how many buildings a Company may have, and extra buildings can be granted as an
 * override - which is billing's arithmetic (`src/utils/plan-limits.ts`, mapped to billing). The
 * engine is platform's, and platform may not import billing, so the question is asked through a port
 * that the composition root wires, exactly as core is handed the Company's country
 * (`registerCompanyCountryReader`).
 *
 * IT FAILS CLOSED, and that is the whole reason this file is more than a convenience. Left
 * unregistered, the obvious default is to allow - and then a spreadsheet would be the one way into
 * this system that ignores a paid limit, silently, with every test still green. An unwired port
 * refuses instead: imports stop working, loudly, and somebody wires it. A limit that quietly stops
 * applying is a worse failure than an import that visibly does not run.
 */

/**
 * What a created record counts against in the plan.
 *
 * One member today, which a review fairly called speculative. It stays a union rather than becoming
 * the string "buildings" for one reason: `checkPlanLimit` takes exactly this kind of word, and the
 * next sheet that needs it - units, which your own ruling says are never counted, or plots, which
 * are not capped at all - must make a DECISION about its allowance rather than inherit a parameter
 * that happens to say buildings. A one-member union is the cheapest way to make that decision
 * visible at the type level.
 */
export type AllowanceResource = "buildings";

export interface AllowanceRefusal {
  code: string;
  message: string;
  limit?: number;
  current?: number;
  requested?: number;
  planName?: string | null;
}

/** Answers null when the Company may create that many, or the refusal to pass on. */
export type AllowanceChecker = (
  companyId: string,
  resource: AllowanceResource,
  increment: number,
) => Promise<AllowanceRefusal | null>;

let checker: AllowanceChecker | null = null;

/** Idempotent; the last one registered wins. Pass null to unregister (tests do). */
export function registerSheetAllowanceChecker(next: AllowanceChecker | null): void {
  checker = next;
}

export function sheetAllowanceCheckerIsRegistered(): boolean {
  return checker !== null;
}

export async function mayCreate(
  companyId: string,
  resource: AllowanceResource,
  increment: number,
): Promise<AllowanceRefusal | null> {
  if (increment <= 0) return null;
  if (!checker) {
    return {
      code: "ALLOWANCE_CHECK_NOT_WIRED",
      message:
        "This import cannot run because the server cannot check the plan's building allowance. " +
        "Nothing was created. Tell whoever runs the system: the sheet allowance checker is not registered.",
    };
  }
  return checker(companyId, resource, increment);
}
