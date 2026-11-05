"use client";

import { useCompanyBranding } from "@/hooks/useCompanyBranding";
import type { CompanyPdfInfo } from "./types";

export function useCompanyPdfInfo(): CompanyPdfInfo {
  const { companyName, logoUrl, email, phone, address, primaryColor } =
    useCompanyBranding();

  return {
    name: companyName,
    logoUrl,
    email,
    phone,
    address,
    primaryColor,
  };
}
