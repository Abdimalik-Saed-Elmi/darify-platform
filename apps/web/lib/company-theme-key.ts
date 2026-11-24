/**
 * THE CACHE KEY FOR A COMPANY'S OWN DASHBOARD COLOURS (the owner, 18 November 2026, 21:10 §3).
 *
 *   "Cache key = companyId + the theme's updatedAt - a key that is only the company id is a key
 *    that never notices a change."
 *
 * WHAT WAS THERE BEFORE. hooks/useCompanyBranding.ts cached /api/v1/auth/profile under a CONSTANT
 * key, ["auth-profile-branding"], with a five-minute stale window. It was not even a key that is
 * only the company id: nothing in it could move, so a colleague's tab held the old pair until the
 * stale window happened to expire, and the fetched updatedAt was spent only on busting the logo
 * URL (withImageCacheBust) - the one artifact that did notice a change.
 *
 * WHAT THE KEY IS NOW, and where each half comes from. Both halves are read from the sign-in
 * session (session.user.company), because a cache key has to exist BEFORE the fetch it keys:
 *   - companyId:  session.user.company.id
 *   - updatedAt:  session.user.company.updatedAt - Company.updatedAt, the @updatedAt column, which
 *                 every write to the company record moves. Storage is "two hex values +
 *                 updatedAt on the company record" (§3) and this is that updatedAt; there is no
 *                 second theme timestamp to keep in step with it.
 *
 * WHY Company.updatedAt AND NOT A THEME-ONLY STAMP. It moves when the name or the phone number
 * changes too, so the key sometimes moves when the colours did not. That direction is a refetch
 * nobody needed; the other direction - a stamp that fails to move when the colours did - is the
 * bug the ruling names. A key may be too eager. It may not be blind.
 *
 * WHAT MAKES A SAVE VISIBLE IN ANOTHER TAB, WITH NO RELOAD AND NO NEW MECHANISM. The settings
 * panel's save already calls NextAuth's `update()` with the saved company. next-auth posts the
 * merged session to its own BroadcastChannel("next-auth") (node_modules/next-auth/react.js), every
 * other tab's SessionProvider refetches the session from the shared cookie, and the panel now
 * folds the response's `updatedAt` into that update. So the other tab's session carries the new
 * updatedAt, this key moves there too, the old entry can no longer answer, and the colour changes
 * where that tab stands. Nothing was invented for it: the broadcast is next-auth's, the session
 * update was already in the panel, and the key is the owner's.
 *
 * THE ONE CASE THE KEY CANNOT SEE, stated rather than papered over. A colleague signed in on a
 * DIFFERENT session holds their own JWT, and its company.updatedAt is frozen at their sign-in
 * (app/api/auth/[...nextauth]/AuthOptions.ts merges into the token only on trigger === "update",
 * which is their own action). Their key therefore does not move when somebody else saves, and what
 * reaches them is the ordinary refetch of the profile under the SAME key - the five-minute stale
 * window and React Query's refetch on focus and on mount. That window is the backstop, not the
 * mechanism, and the same is true of a record with no updatedAt at all (NO_UPDATED_AT below).
 */

/** The first element of the key: the query is still the auth profile read it always was. */
export const COMPANY_THEME_QUERY_PREFIX = "auth-profile-branding";

/** Stands where a company id would be, so a signed-out read can never share a cache entry with a company. */
export const NO_COMPANY = "no-company";
/**
 * Stands where the stamp would be when the record carries none. It is honest and it is inert: a key
 * holding it cannot notice a change, and only the stale window is left. Every Company row has an
 * `updatedAt` (`@updatedAt`), so this is for a session written before the field was carried.
 */
export const NO_UPDATED_AT = "no-updated-at";

export type CompanyThemeIdentity = {
  /** session.user.company.id */
  companyId?: string | null;
  /** session.user.company.updatedAt: Company.updatedAt, as an ISO string or a Date. */
  updatedAt?: string | Date | null;
};

const text = (value: unknown): string | null => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * The company theme's React Query key: the prefix, the company, and the theme's updatedAt.
 *
 * The prefix is kept first and unchanged so that the existing prefix invalidation in
 * lib/admin-query-invalidation.ts (COMPANY_BRANDING_QUERY_KEYS) still reaches this key. TanStack
 * matches a key by prefix, so `["auth-profile-branding"]` invalidates every company and every
 * stamp under it, which is what a logo upload or a profile save wants.
 */
export function companyThemeQueryKey(
  identity: CompanyThemeIdentity | null | undefined,
): readonly [typeof COMPANY_THEME_QUERY_PREFIX, string, string] {
  return [
    COMPANY_THEME_QUERY_PREFIX,
    text(identity?.companyId) ?? NO_COMPANY,
    text(identity?.updatedAt) ?? NO_UPDATED_AT,
  ] as const;
}

/**
 * Is the colour a save announced in THIS tab still the newest thing we know?
 *
 * The save paints immediately from an in-memory override (hooks/useCompanyTheme.ts), because the
 * person who pressed Save should not wait for a round trip. That override is a BRIDGE until the
 * fetch catches up, and it used to be permanent: once set it won outright for the life of the page,
 * so a tab that had saved could never again see a save made anywhere else. It is a value that never
 * notices a change - the same fault as the constant key, one layer up.
 *
 * So the override is kept only while the branding that has arrived is OLDER than the save it
 * announced. Equal stamps end it: that is the save itself, arriving back.
 */
export function companyThemeOverrideHolds(
  announcedUpdatedAt: string | Date | null | undefined,
  fetchedUpdatedAt: string | Date | null | undefined,
): boolean {
  const announced = text(announcedUpdatedAt);
  // A save that reported no stamp cannot be compared, so it holds until the page is left. The
  // alternative - dropping it at once - would flash the old colour back at whoever just saved.
  if (announced === null) return true;
  const fetched = text(fetchedUpdatedAt);
  if (fetched === null) return true;
  const a = Date.parse(announced);
  const f = Date.parse(fetched);
  if (Number.isNaN(a) || Number.isNaN(f)) return true;
  return f < a;
}
