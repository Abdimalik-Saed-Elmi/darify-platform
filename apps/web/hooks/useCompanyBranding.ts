"use client";

import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { safeImageSrc } from "@/lib/decode-html-entities";
import { withImageCacheBust } from "@/lib/image-cache-bust";
import { companyThemeQueryKey } from "@/lib/company-theme-key";
import {
  companyFromProfileResponse,
  companyThemePairToPaint,
} from "@/lib/company-branding-response";

/**
 * THE CACHE KEY IS companyId + THE THEME'S updatedAt (the owner, 18 November 2026, 21:10 §3: "a key
 * that is only the company id is a key that never notices a change").
 *
 * It was the constant ["auth-profile-branding"] with a five-minute stale window - not even a key
 * that is only the company id - so a colleague's tab held the old colour until that window happened
 * to expire, and the fetched updatedAt was spent only on busting the logo URL. The key now moves
 * whenever the company record does. lib/company-theme-key.ts holds it, says where each half comes
 * from, and says plainly the one case a session-derived key cannot see.
 *
 * The prefix is first and unchanged, so the existing prefix invalidation in
 * lib/admin-query-invalidation.ts (COMPANY_BRANDING_QUERY_KEYS) still reaches this query.
 */

type CompanyBranding = {
  companyName?: string;
  name?: string;
  logo?: string;
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  email?: string;
  phone?: string;
  address?: string;
  updatedAt?: string;
};

export function useCompanyBranding() {
  const { data: session } = useSession();
  const sessionCompany = session?.user?.company;

  const { data: profileCompany, isSuccess: profileLoaded } = useQuery({
    queryKey: companyThemeQueryKey({
      companyId: sessionCompany?.id,
      updatedAt: sessionCompany?.updatedAt,
    }),
    queryFn: async () => {
      const res = await apiFetch<{ user: { company?: CompanyBranding } }>(
        "/api/v1/auth/profile"
      );
      /*
       * A FAILED REQUEST IS NOT A RECORD THAT SAYS NOTHING. This used to be
       * `if (!res.success || !res.data?.user?.company) return null;` - one answer for two opposite
       * facts. apiFetch never throws, so a 500 and a dropped connection arrive as
       * { success: false }, and returning null recorded a SUCCESS with no company: profileLoaded
       * went true, the pair read as absent, and hooks/useCompanyTheme.ts took the three custom
       * properties off the root element. ONE 500 on /auth/profile repainted every themed company's
       * dashboard to the default navy, mid-session, for everybody. A reviewer found it.
       *
       * The rule is in lib/company-branding-response.ts, where it can be tested without a browser.
       * It throws on a failure, so React Query retries and the read falls back to the sign-in
       * session until it succeeds - which is what carried the colour through a hiccup before. The
       * logo below is the same read and gets the same protection; a missing logo was survivable,
       * which is why this was never caught.
       */
      return companyFromProfileResponse<CompanyBranding>(res);
    },
    staleTime: 5 * 60 * 1000,
    enabled: !!session?.user,
  });

  // Live profile wins once loaded so a stale NextAuth session logo is not reused.
  const branding = (
    profileLoaded ? profileCompany : sessionCompany
  ) as CompanyBranding | null | undefined;

  const companyName =
    branding?.companyName ||
    branding?.name ||
    session?.user?.company?.companyName ||
    "Property Suite";

  const rawLogo = profileLoaded
    ? branding?.logoUrl || branding?.logo
    : branding?.logoUrl ||
      branding?.logo ||
      session?.user?.company?.logoUrl ||
      session?.user?.company?.logo;

  const logoUrl =
    withImageCacheBust(
      safeImageSrc(rawLogo),
      branding?.updatedAt,
    ) || undefined;

  /*
   * WHICH SOURCE ANSWERS, in one branch, in one place: lib/company-branding-response.ts.
   *
   * The live record once it has loaded, INCLUDING ITS SILENCES - with `||` straight through, a
   * company that had just reset to the default kept its old pair for the rest of every colleague's
   * session. The sign-in session before that, AND ON THE ERROR PATH, which is the narrowing this
   * fix left rather than closed: `profileLoaded` is false while the query is in error, so a session
   * older than the company's last colour change paints the default for as long as the API is down.
   * That function's header says so, a test pins it, and what should happen instead is a product
   * question with the owner, not something guessed at here.
   */
  const { primaryColor, secondaryColor } = companyThemePairToPaint({
    profileLoaded,
    profileCompany,
    sessionThemePair: sessionCompany?.themeColors,
  });
  const email = branding?.email;
  const phone = branding?.phone;
  const address = branding?.address;

  return {
    companyName,
    logoUrl,
    primaryColor,
    secondaryColor,
    email,
    phone,
    address,
    updatedAt: branding?.updatedAt,
  };
}
