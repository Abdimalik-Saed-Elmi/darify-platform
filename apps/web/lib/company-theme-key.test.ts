import fs from "node:fs";
import path from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { COMPANY_BRANDING_QUERY_KEYS } from "./admin-query-invalidation";
import {
  CompanyBrandingUnavailable,
  companyFromProfileResponse,
  companyThemePairToPaint,
} from "./company-branding-response";
import { chosenCompanyColours } from "./company-colours";
import {
  COMPANY_THEME_QUERY_PREFIX,
  NO_COMPANY,
  NO_UPDATED_AT,
  companyThemeOverrideHolds,
  companyThemeQueryKey,
} from "./company-theme-key";

/**
 * ITEM P, PROVED RATHER THAN DESCRIBED (the owner, 18 November 2026, 21:10 §3, and his test for it:
 * "a key that is only the company id is a key that never notices a change").
 *
 * A test that asserts the key's SHAPE is not proof that it notices a change, so these run the real
 * key through a real QueryClient with the real stale window the hook uses, and ask the only two
 * questions that matter: does a save arrive without a reload, and is the old entry demonstrably
 * stale?
 *
 * WHAT GUARDS THE PRODUCTION CODE, AND WHAT MERELY DEMONSTRATES - corrected 19 November 2026, on a
 * reviewer's finding, because the first version of this header claimed the wrong thing:
 *  - The cases in "a save is visible without a reload" and "the stale entry is demonstrably stale"
 *    test THE KEY FUNCTION. They build their own cache and their own server. They are proof that
 *    the key notices a change, and they are NOT protection against the key being removed from the
 *    hook: the constant-key case at the end builds its own literal and never calls
 *    companyThemeQueryKey, so no production change can redden it. The header used to credit it as
 *    "a red test of its own" for the defect. It is an ILLUSTRATION of the defect, not a guard.
 *  - The protection is "the wiring that makes the key move", three files read as text. A reviewer
 *    reverted the hook to the constant and got exactly one failure - there.
 *
 * No DOM and no React: the cache is the thing under test, and QueryClient needs neither.
 */

/** hooks/useCompanyBranding.ts's own stale window. The key is the mechanism; this is the backstop. */
const FIVE_MINUTES = 5 * 60 * 1000;

const C1 = "665f0000000000000000c001";
const C2 = "665f0000000000000000c002";

const T1 = "2026-11-19T09:00:00.000Z";
const T2 = "2026-11-19T09:05:00.000Z";

type Record_ = { id: string; primaryColor: string | null; secondaryColor: string | null; updatedAt: string };

/** What apiFetch hands back for GET /auth/profile, as far as these cases care. */
type ProfileLike = {
  success: boolean;
  error?: string;
  data?: { user?: { company?: { primaryColor?: string; secondaryColor?: string } | null } | null } | null;
};

/** The company record as /api/v1/auth/profile returns it, and a count of every time it was asked for. */
function server(initial: Record<string, Record_>) {
  const rows = { ...initial };
  let fetches = 0;
  return {
    get fetches() {
      return fetches;
    },
    save(companyId: string, primaryColor: string | null, secondaryColor: string | null, updatedAt: string) {
      rows[companyId] = { id: companyId, primaryColor, secondaryColor, updatedAt };
    },
    /** What the hook's queryFn does, minus the transport. */
    fetch(companyId: string) {
      fetches += 1;
      return Promise.resolve(rows[companyId] ?? null);
    },
  };
}

/** The pair a person actually sees, read the one way the dashboard reads it. */
const painted = (row: Record_ | null) => {
  const choice = chosenCompanyColours(row?.primaryColor, row?.secondaryColor);
  return choice ? [choice.primary, choice.secondary] : null;
};

describe("the company theme's cache key", () => {
  it("is the prefix, the company and the theme's updatedAt - and nothing else", () => {
    expect(companyThemeQueryKey({ companyId: C1, updatedAt: T1 })).toEqual([
      "auth-profile-branding",
      C1,
      T1,
    ]);
    // A Date is the same key as its ISO string: the session carries a string, a record a Date.
    expect(companyThemeQueryKey({ companyId: C1, updatedAt: new Date(T1) })).toEqual(
      companyThemeQueryKey({ companyId: C1, updatedAt: T1 }),
    );
    // Nothing known yet: two sentinels, so a signed-out read cannot share an entry with a company.
    expect(companyThemeQueryKey(null)).toEqual([COMPANY_THEME_QUERY_PREFIX, NO_COMPANY, NO_UPDATED_AT]);
    expect(companyThemeQueryKey({ companyId: "  ", updatedAt: "" })).toEqual([
      COMPANY_THEME_QUERY_PREFIX,
      NO_COMPANY,
      NO_UPDATED_AT,
    ]);
  });

  it("keeps the prefix the existing branding invalidation matches on", () => {
    // lib/admin-query-invalidation.ts invalidates by prefix after a logo upload or a profile save.
    // If the prefix moved, that invalidation would silently reach nothing.
    expect(COMPANY_BRANDING_QUERY_KEYS.map((k) => k[0])).toContain(COMPANY_THEME_QUERY_PREFIX);
  });
});

describe("a save is visible without a reload", () => {
  it("the colour changes under the new key, and the server is asked exactly once more", async () => {
    const api = server({ [C1]: { id: C1, primaryColor: "#0e7490", secondaryColor: "#fbbf24", updatedAt: T1 } });
    const client = new QueryClient();
    const read = (key: readonly unknown[]) =>
      client.fetchQuery({ queryKey: key, queryFn: () => api.fetch(C1), staleTime: FIVE_MINUTES });

    const before = companyThemeQueryKey({ companyId: C1, updatedAt: T1 });
    expect(painted(await read(before))).toEqual(["#0e7490", "#fbbf24"]);
    expect(api.fetches).toBe(1);

    // Somebody saves. The record's two hex values and its updatedAt move together (one record, one
    // stamp: there is no second theme timestamp to forget).
    api.save(C1, "#7a1f3d", "#2a9d8f", T2);

    // The tab learns the new updatedAt - its own save, or the session next-auth broadcast refreshes
    // in another tab - so the key it asks under is a different key.
    const after = companyThemeQueryKey({ companyId: C1, updatedAt: T2 });
    expect(painted(await read(after))).toEqual(["#7a1f3d", "#2a9d8f"]);
    expect(api.fetches).toBe(2);
  });

  it("a reset is visible the same way: the record falls silent and the dashboard goes back to the default", async () => {
    const api = server({ [C1]: { id: C1, primaryColor: "#7a1f3d", secondaryColor: "#2a9d8f", updatedAt: T1 } });
    const client = new QueryClient();
    const read = (key: readonly unknown[]) =>
      client.fetchQuery({ queryKey: key, queryFn: () => api.fetch(C1), staleTime: FIVE_MINUTES });

    expect(painted(await read(companyThemeQueryKey({ companyId: C1, updatedAt: T1 })))).toEqual([
      "#7a1f3d",
      "#2a9d8f",
    ]);
    api.save(C1, null, null, T2);
    expect(painted(await read(companyThemeQueryKey({ companyId: C1, updatedAt: T2 })))).toBeNull();
  });
});

describe("the stale entry is demonstrably stale", () => {
  it("still holds the old colour, is still served under the old key, and is never asked for again", async () => {
    const api = server({ [C1]: { id: C1, primaryColor: "#0e7490", secondaryColor: "#fbbf24", updatedAt: T1 } });
    const client = new QueryClient();
    const read = (key: readonly unknown[]) =>
      client.fetchQuery({ queryKey: key, queryFn: () => api.fetch(C1), staleTime: FIVE_MINUTES });

    const before = companyThemeQueryKey({ companyId: C1, updatedAt: T1 });
    await read(before);
    api.save(C1, "#7a1f3d", "#2a9d8f", T2);
    await read(companyThemeQueryKey({ companyId: C1, updatedAt: T2 }));

    // The old entry was not corrected and was not evicted: it is exactly as stale as it was.
    expect(painted(client.getQueryData(before) as Record_)).toEqual(["#0e7490", "#fbbf24"]);
    // And it is what a reader under the old key would get, inside the stale window, without a
    // single further call - which is why the key, and not the window, has to notice the change.
    const asked = api.fetches;
    expect(painted(await read(before))).toEqual(["#0e7490", "#fbbf24"]);
    expect(api.fetches).toBe(asked);
  });

  // ILLUSTRATION, NOT A GUARD. This case builds its own literal key, so reverting the hook cannot
  // redden it; what reddens then is the wiring assertion below. It is kept because it shows what the
  // defect DID, in the cache, which no text assertion can show.
  it("shows what a key that cannot move does: the constant key this replaced serves the old colour", async () => {
    const api = server({ [C1]: { id: C1, primaryColor: "#0e7490", secondaryColor: "#fbbf24", updatedAt: T1 } });
    const client = new QueryClient();
    // hooks/useCompanyBranding.ts before 19 November 2026: AUTH_PROFILE_BRANDING_QUERY_KEY, a
    // constant, with this same five-minute window.
    const constant = ["auth-profile-branding"] as const;
    const read = () =>
      client.fetchQuery({ queryKey: constant, queryFn: () => api.fetch(C1), staleTime: FIVE_MINUTES });

    expect(painted(await read())).toEqual(["#0e7490", "#fbbf24"]);
    api.save(C1, "#7a1f3d", "#2a9d8f", T2);
    // The save happened. The key did not change, so nothing asks, and the colleague's tab keeps
    // painting the old pair until the stale window expires.
    expect(painted(await read())).toEqual(["#0e7490", "#fbbf24"]);
    expect(api.fetches).toBe(1);
  });

  it("two companies never answer for each other, whatever their stamps", async () => {
    const api = server({
      [C1]: { id: C1, primaryColor: "#0e7490", secondaryColor: "#fbbf24", updatedAt: T1 },
      [C2]: { id: C2, primaryColor: "#7a1f3d", secondaryColor: "#2a9d8f", updatedAt: T1 },
    });
    const client = new QueryClient();
    const read = (companyId: string) =>
      client.fetchQuery({
        queryKey: companyThemeQueryKey({ companyId, updatedAt: T1 }),
        queryFn: () => api.fetch(companyId),
        staleTime: FIVE_MINUTES,
      });

    expect(painted(await read(C1))).toEqual(["#0e7490", "#fbbf24"]);
    expect(painted(await read(C2))).toEqual(["#7a1f3d", "#2a9d8f"]);
    expect(api.fetches).toBe(2);
  });

  it("the branding invalidation still reaches the key by prefix", async () => {
    const api = server({ [C1]: { id: C1, primaryColor: "#0e7490", secondaryColor: "#fbbf24", updatedAt: T1 } });
    const client = new QueryClient();
    const key = companyThemeQueryKey({ companyId: C1, updatedAt: T1 });
    const read = () => client.fetchQuery({ queryKey: key, queryFn: () => api.fetch(C1), staleTime: FIVE_MINUTES });

    await read();
    expect(api.fetches).toBe(1);
    // A logo upload: the stamp the key holds has not reached this tab yet, so the prefix is what
    // has to do the work. It must still match a key that is three elements long.
    api.save(C1, "#7a1f3d", "#2a9d8f", T2);
    await client.invalidateQueries({ queryKey: [COMPANY_THEME_QUERY_PREFIX] });
    expect(painted(await read())).toEqual(["#7a1f3d", "#2a9d8f"]);
    expect(api.fetches).toBe(2);
  });
});

/**
 * A FAILED FETCH MUST NOT LOOK LIKE A COMPANY WITH NO COLOURS (a reviewer's finding, 19 November
 * 2026). These run through a real QueryClient, because what went wrong was not the value returned
 * but what React Query RECORDED about it: `null` is a success, and a success with no company strips
 * a company's theme from the root element.
 */
describe("a hiccup does not repaint a dashboard", () => {
  const theme = (company: { primaryColor?: string; secondaryColor?: string } | null) =>
    chosenCompanyColours(company?.primaryColor, company?.secondaryColor);

  const CHOSEN = { primaryColor: "#0e7490", secondaryColor: "#fbbf24" };

  it("a 500 and a dropped connection are failures, not an answer", () => {
    // apiFetch returns this shape for a 500 ...
    expect(() => companyFromProfileResponse({ success: false, error: "Internal Server Error", status: 500 } as never)).toThrow(
      CompanyBrandingUnavailable,
    );
    // ... and this one when fetch itself rejected.
    expect(() => companyFromProfileResponse({ success: false, error: "Request failed: fetch failed" })).toThrow(
      CompanyBrandingUnavailable,
    );
  });

  it("a success with no company is an answer, and it says there is none", () => {
    expect(companyFromProfileResponse({ success: true, data: { user: { company: null } } })).toBeNull();
    expect(companyFromProfileResponse({ success: true, data: { user: {} } })).toBeNull();
    expect(companyFromProfileResponse({ success: true, data: null })).toBeNull();
  });

  it("a success with a company returns it", () => {
    expect(companyFromProfileResponse({ success: true, data: { user: { company: CHOSEN } } })).toEqual(CHOSEN);
  });

  it("THE QUERY KEEPS THE LAST GOOD COLOUR THROUGH A 500, instead of reporting no company", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = companyThemeQueryKey({ companyId: C1, updatedAt: T1 });
    let answer: ProfileLike = { success: true, data: { user: { company: CHOSEN } } };
    const read = () =>
      client.fetchQuery({
        queryKey: key,
        queryFn: () => Promise.resolve(companyFromProfileResponse(answer)),
        staleTime: 0,
      });

    expect(theme(await read())).toMatchObject({ primary: "#0e7490", secondary: "#fbbf24" });

    // The API has a bad minute.
    answer = { success: false, error: "Internal Server Error" };
    await expect(read()).rejects.toThrow(CompanyBrandingUnavailable);

    /*
     * WHAT THIS CASE PROVES - CORRECTED 19 NOVEMBER 2026, ON A REVIEWER'S FINDING. It used to say
     * "what the dashboard reads is the cache, and the cache still holds the company's colours", and
     * that was wrong about the hook. While the query is in error, `isSuccess` is false, so the hook
     * does NOT read the fetched company at all - and the `status` assertion on the next line is
     * itself what establishes that. The claim it can carry is narrower, and still worth having:
     *
     *   the failure is recorded AS a failure, so React Query retries, and the company it already had
     *   is not overwritten with "no company" - which is what used to strip the three custom
     *   properties from the root element on a single 500.
     *
     * What the hook reads INSTEAD on this path is the sign-in session. That is the next describe
     * block, which tests the real branch rather than the cache.
     */
    const state = client.getQueryState(key)!;
    expect(state.status).toBe("error");
    expect(theme(client.getQueryData(key) as typeof CHOSEN)).toMatchObject({ primary: "#0e7490" });

    // And when the API comes back, the colour is still the company's.
    answer = { success: true, data: { user: { company: CHOSEN } } };
    expect(theme(await read())).toMatchObject({ primary: "#0e7490" });
  });

  it("the same scenario with the fault put back: null records a success and the colour is gone", async () => {
    // ILLUSTRATION, not a guard (the function is the guard, above). This is the old queryFn.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = companyThemeQueryKey({ companyId: C1, updatedAt: T1 });
    const answer: ProfileLike = { success: false, error: "Internal Server Error" };
    const asBefore = (res: ProfileLike) => (!res.success || !res.data?.user?.company ? null : res.data.user.company);
    const got = await client.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve(asBefore(answer)), staleTime: 0 });
    void answer;
    expect(client.getQueryState(key)!.status).toBe("success");
    expect(got).toBeNull();
    expect(theme(got)).toBeNull(); // the dashboard goes back to the default navy on one 500
  });
});

/**
 * WHAT THE HOOK ACTUALLY READS, ON EACH PATH - the real branch, not the cache (a reviewer's finding,
 * 19 November 2026: the case above was credited with proving something it cannot see).
 *
 * The branch is companyThemePairToPaint in lib/company-branding-response.ts, extracted so that the
 * error path can be tested at all. The last case here is the KNOWN NARROWING this fix left, pinned
 * so that it is a decision and not a surprise: it is the owner's product question.
 */
describe("which source answers, and what the error path really shows", () => {
  const CHOSEN = { primaryColor: "#0e7490", secondaryColor: "#fbbf24" };
  const paint = (
    profileLoaded: boolean,
    profileCompany: Parameters<typeof companyThemePairToPaint>[0]["profileCompany"],
    sessionThemePair: Parameters<typeof companyThemePairToPaint>[0]["sessionThemePair"],
  ) => {
    const pair = companyThemePairToPaint({ profileLoaded, profileCompany, sessionThemePair });
    return chosenCompanyColours(pair.primaryColor, pair.secondaryColor);
  };

  const FRESH_SESSION = { primary: "#0e7490", secondary: "#fbbf24" };
  /** A session signed in before the company last changed its colours: the JWT never carried them. */
  const STALE_SESSION = undefined;

  it("loaded: the record answers, and its silence is an answer", () => {
    expect(paint(true, CHOSEN, STALE_SESSION)).toMatchObject({ primary: "#0e7490" });
    // A company that has just reset. The session must not answer over this, or the reset never
    // reaches a colleague.
    expect(paint(true, { primaryColor: undefined, secondaryColor: undefined }, FRESH_SESSION)).toBeNull();
    expect(paint(true, null, FRESH_SESSION)).toBeNull();
  });

  it("not loaded, with a session that knows the pair: the colour survives the outage", () => {
    expect(paint(false, null, FRESH_SESSION)).toMatchObject({ primary: "#0e7490", secondary: "#fbbf24" });
  });

  it("THE KNOWN NARROWING: not loaded, with a STALE session, paints the default", () => {
    /*
     * This is what a sustained outage does to anyone whose sign-in predates the company's last
     * colour change - their JWT's themeColors was never merged, because that merge happens only on
     * trigger === "update", their own action. React Query's retries carry a transient 500; they do
     * not carry an outage.
     *
     * IT IS PINNED, NOT ENDORSED. The question "what should a dashboard wear then - hold the last
     * colour this tab saw, keep the default, or say something" is with the owner. When he rules,
     * THIS CASE IS THE ONE THAT CHANGES, and it will change visibly.
     */
    expect(paint(false, CHOSEN, STALE_SESSION)).toBeNull();
    expect(paint(false, CHOSEN, null)).toBeNull();
    expect(paint(false, CHOSEN, { primary: "#0e7490" })).toBeNull(); // half a pair is no pair
  });

  it("a session carrying a pair the dashboard would refuse still paints nothing unreadable", () => {
    // The outage path cannot smuggle past the contrast rule either: it goes through the same reading.
    expect(paint(false, null, { primary: "#facc15", secondary: "#1e293b" })).toBeNull();
  });
});

/**
 * THE WIRING, PINNED, because the cases above would all stay green if the key were put back.
 *
 * Everything above tests the key. None of it can see whether the hook USES it, or whether the save
 * still moves it - and a check that passes while the thing it checks has been removed is the fault
 * this project keeps finding. Three files read as text, as lib/company-colours.test.ts reads
 * app/globals.css: the claim is about what the file does, so the file is the evidence.
 */
describe("the wiring that makes the key move", () => {
  const source = (relative: string) =>
    fs
      .readFileSync(path.resolve(__dirname, "..", relative), "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");

  it("the branding hook keys on companyThemeQueryKey, built from the session's company and stamp", () => {
    const hook = source("hooks/useCompanyBranding.ts");
    expect(hook).toContain("queryKey: companyThemeQueryKey({");
    expect(hook).toContain("companyId: sessionCompany?.id");
    expect(hook).toContain("updatedAt: sessionCompany?.updatedAt");
    // And no key written as a literal array, which is how the constant got there.
    expect(hook).not.toMatch(/queryKey:\s*\[/);
    // The query function decides nothing for itself: a failed request must not be answered with
    // null, which is how one 500 repainted every themed dashboard.
    expect(hook).toContain("companyFromProfileResponse<CompanyBranding>(res)");
    expect(hook).not.toMatch(/return null/);
    // ... and it does not keep its own copy of the which-source-answers branch, whose error path is
    // the narrowing the owner has been asked about.
    expect(hook).toContain("companyThemePairToPaint({");
    /*
     * The session's pair is HANDED IN, once, and never consulted here: one mention, and it is the
     * argument. If the hook grows a second reading of it - a `||`, a ternary - the branch is back in
     * two places and the error path can diverge from what the test above pins.
     *
     * (The `profileLoaded ? … : sessionCompany` branch for the NAME and the LOGO stays in the hook,
     * on purpose: a stale name or logo is survivable, which is the asymmetry that let the colour bug
     * live for so long, and it is not this change's to move.)
     */
    expect(hook).toContain("sessionThemePair: sessionCompany?.themeColors,");
    expect(hook.match(/themeColors/g) ?? []).toHaveLength(1);
  });

  it("the save folds the record's new updatedAt into the session, which is what moves the key in another tab", () => {
    const panel = source("app/dashboard/admin/settings/_components/DashboardColoursPanel.tsx");
    const call = panel.slice(panel.indexOf("updateSession({"));
    expect(call.slice(0, call.indexOf("});")) ).toContain("updatedAt");
    // and the in-tab paint carries it too, so its override ends when the fetch catches up
    expect(panel).toContain("announceCompanyColours(primary, secondary, updatedAt)");
  });

  it("the theme hook asks whether the override still holds, rather than letting it stand for ever", () => {
    const theme = source("hooks/useCompanyTheme.ts");
    expect(theme).toContain("companyThemeOverrideHolds(");
  });

  it("reset to the default takes the properties off the root element: one object on, one object off", () => {
    // "Reset to default in one click" (21:10 §3). The click writes two nulls; what makes the
    // dashboard look as it did is that the three custom properties are REMOVED, so app/globals.css's
    // own values at :root answer again. A reset that merely stopped writing would leave the last
    // theme painted on the root element for the life of the tab.
    const theme = source("hooks/useCompanyTheme.ts");
    expect(theme).toContain("COMPANY_PROPERTIES.forEach(name => style.removeProperty(name))");
    const panel = source("app/dashboard/admin/settings/_components/DashboardColoursPanel.tsx");
    expect(panel).toContain('body: JSON.stringify({ primaryColor: null, secondaryColor: null })');
  });
});

describe("the override a save paints with is a bridge, not a standing opinion", () => {
  it("holds until branding as new as the save arrives, and then lets go", () => {
    // The save has been announced; the fetch is still carrying what the record said before it.
    expect(companyThemeOverrideHolds(T2, T1)).toBe(true);
    // Its own save, come back: equal stamps end it.
    expect(companyThemeOverrideHolds(T2, T2)).toBe(false);
    // Somebody else's later save: the record wins, so a tab that had saved can see it.
    expect(companyThemeOverrideHolds(T1, T2)).toBe(false);
  });

  it("holds when it cannot be compared, rather than flashing the old colour back at whoever saved", () => {
    expect(companyThemeOverrideHolds(null, T2)).toBe(true);
    expect(companyThemeOverrideHolds(T2, null)).toBe(true);
    expect(companyThemeOverrideHolds(T2, "not a date")).toBe(true);
  });
});
