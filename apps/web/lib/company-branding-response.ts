/**
 * A FAILED REQUEST IS NOT A RECORD THAT SAYS NOTHING.
 *
 * `apiFetch` never throws (lib/api.ts): a 500, a 404 and a dropped connection all come back as
 * `{ success: false }`, the same shape as a perfectly good answer. So a query function that reads
 * the company off that response has to decide which of two completely different facts it is
 * holding, and the two must not be told apart by accident:
 *
 *   - the request FAILED - nothing is known, and the caller must keep whatever it had;
 *   - the request SUCCEEDED and the user has no company - which is a fact, and callers must act on it.
 *
 * WHY IT IS ITS OWN FUNCTION. hooks/useCompanyBranding.ts used to answer `null` for both, inside
 * the query function, where nothing could test it. `null` records a SUCCESS in React Query, so
 * `isSuccess` went true with no company, the colour pair read as absent, and
 * hooks/useCompanyTheme.ts took the three custom properties off the root element: ONE 500 on
 * /auth/profile repainted every themed company's dashboard to the default navy, mid-session, for
 * everybody, until some later refetch happened to succeed. A reviewer found it.
 *
 * The rule is three lines long and it is the difference between a hiccup and every client's
 * dashboard changing colour, so it lives where it can be tested without a browser, a server or a
 * session. Throwing is what makes React Query treat a failure as a failure: it retries, and the
 * read falls back to the sign-in session until it succeeds.
 */

export class CompanyBrandingUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompanyBrandingUnavailable";
  }
}

/** The shape of what apiFetch returns for `GET /api/v1/auth/profile`, as far as this rule cares. */
export type ProfileResponse<Company> = {
  success: boolean;
  error?: string;
  data?: { user?: { company?: Company | null } | null } | null;
};

/**
 * The company on a profile response, or null when the request succeeded and there is none.
 * Throws `CompanyBrandingUnavailable` when the request did not succeed.
 */
export function companyFromProfileResponse<Company>(res: ProfileResponse<Company>): Company | null {
  if (!res.success) {
    throw new CompanyBrandingUnavailable(res.error || "Could not load the company profile");
  }
  return res.data?.user?.company ?? null;
}

/* ------------------------------------------------------------------------------------------------
 * WHICH SOURCE ANSWERS - and what throwing NARROWED rather than closed.
 * ---------------------------------------------------------------------------------------------- */

export type SessionThemePair = { primary?: string; secondary?: string } | null | undefined;
export type ProfilePair = { primaryColor?: string; secondaryColor?: string } | null | undefined;

/**
 * The pair the dashboard should try to paint, from the two sources the hook has.
 *
 * `profileLoaded` is React Query's `isSuccess`, so there are two states and not three:
 *
 *  - **LOADED.** The live record answers, INCLUDING ITS SILENCES. A company that has just reset to
 *    the default says nothing, and that silence IS the answer; falling through to the session here
 *    is what used to keep every colleague on the old pair for the rest of their session.
 *
 *  - **NOT LOADED** - the first fetch has not returned, OR IT FAILED. The sign-in session answers.
 *
 * THE SECOND STATE IS A KNOWN NARROWING, NOT A CLOSED HOLE (a reviewer's finding, 19 November 2026).
 * Throwing on a failed request (companyFromProfileResponse, above) stopped a failure being recorded
 * as "this company has no colours", which is what stripped the three custom properties from the root
 * element. It did not make a sustained outage invisible:
 *
 *  - `status` becomes "error", so `profileLoaded` is FALSE and the hook stops reading the fetched
 *    company at all. It reads the session - here.
 *  - A session's `company.themeColors` is written at sign-in and merged again only on
 *    `trigger === "update"`, which is that person's own action
 *    (app/api/auth/[...nextauth]/AuthOptions.ts). **So a session older than the company's last
 *    colour change carries the old pair, or none at all.**
 *  - So in an outage that outlives React Query's retries, anyone whose sign-in predates the last
 *    colour change sees the default. The blast radius went from EVERYBODY, on a single 500, to
 *    everybody with a stale session, for as long as the API is down. That is an improvement, and it
 *    is not a fix.
 *
 * WHAT A DASHBOARD SHOULD WEAR IN THAT CASE IS A PRODUCT QUESTION - hold the last colour this tab
 * saw, keep the default, or say something - and it is with the owner. Nothing here guesses at it.
 * lib/company-theme-key.test.ts pins what this function does on the error path, so whichever way he
 * rules, the behaviour that changes is written down first.
 */
export function companyThemePairToPaint(input: {
  profileLoaded: boolean;
  profileCompany: ProfilePair;
  sessionThemePair: SessionThemePair;
}): { primaryColor: string | undefined; secondaryColor: string | undefined } {
  if (input.profileLoaded) {
    return {
      primaryColor: input.profileCompany?.primaryColor,
      secondaryColor: input.profileCompany?.secondaryColor,
    };
  }
  return {
    primaryColor: input.sessionThemePair?.primary,
    secondaryColor: input.sessionThemePair?.secondary,
  };
}
