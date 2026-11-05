"use client";

import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { safeImageSrc } from "@/lib/decode-html-entities";
import { withImageCacheBust } from "@/lib/image-cache-bust";

export const AUTH_PROFILE_BRANDING_QUERY_KEY = [
  "auth-profile-branding",
] as const;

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
    queryKey: AUTH_PROFILE_BRANDING_QUERY_KEY,
    queryFn: async () => {
      const res = await apiFetch<{ user: { company?: CompanyBranding } }>(
        "/api/v1/auth/profile"
      );
      if (!res.success || !res.data?.user?.company) return null;
      return res.data.user.company;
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

  const primaryColor =
    branding?.primaryColor || sessionCompany?.themeColors?.primary;
  const secondaryColor =
    branding?.secondaryColor || sessionCompany?.themeColors?.secondary;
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
