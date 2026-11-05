"use client";

import { useEffect, useMemo, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  FileText,
  Loader2,
  Palette,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";

import {
  COMPANY_PDF_CONTEXT_QUERY_KEY,
  UTILITY_PDF_CONTEXT_QUERY_KEY,
  type CompanyPdfContext,
  DEFAULT_PDF_CONTEXT,
  PdfBrandingEditorColumn,
  PdfSettingsStudioPanel,
  clampPdfLogoPx,
  DEFAULT_PDF_LOGO_HEIGHT,
  DEFAULT_PDF_LOGO_WIDTH,
} from "@/components/pdf-html";
import { PREVIEW_INVOICE, PREVIEW_PAYMENT } from "./preview-fixtures";
import { safeImageSrc } from "@/lib/decode-html-entities";

type PdfSettingsApi = {
  pdfBrandColor: string | null;
  pdfAccentColor: string | null;
  pdfHeaderLogoUrl: string | null;
  pdfCompanyName: string | null;
  pdfContactPhone: string | null;
  pdfContactPhoneAlt: string | null;
  pdfContactEmail: string | null;
  pdfContactAddress: string | null;
  pdfWebsite: string | null;
  pdfTaxId: string | null;
  pdfFooterText: string | null;
  pdfBankDetails: string | null;
  pdfSubtitle: string | null;
  pdfShowLogo: boolean;
  pdfShowQrCode: boolean;
  pdfShowBankDetails: boolean;
  pdfShowFooterContact: boolean;
  pdfShowTaxId: boolean;
  pdfShowWebsite: boolean;
  pdfShowPaidStamp: boolean;
  pdfShowSubtitle: boolean;
  pdfLogoWidth: number;
  pdfLogoHeight: number;
};

type PdfSettingsResponse = {
  settings: PdfSettingsApi;
  effective: CompanyPdfContext;
  usesParentDefaults?: boolean;
  isOwnCompanyUtility?: boolean;
};

const PDF_SETTINGS_QUERY_KEY = ["utility", "pdf-settings"] as const;

const STRING_KEYS = [
  "pdfBrandColor",
  "pdfAccentColor",
  "pdfHeaderLogoUrl",
  "pdfCompanyName",
  "pdfContactPhone",
  "pdfContactPhoneAlt",
  "pdfContactEmail",
  "pdfContactAddress",
  "pdfWebsite",
  "pdfTaxId",
  "pdfFooterText",
  "pdfBankDetails",
  "pdfSubtitle",
] as const satisfies ReadonlyArray<keyof PdfSettingsApi>;

const BOOLEAN_KEYS = [
  "pdfShowLogo",
  "pdfShowFooterContact",
  "pdfShowBankDetails",
  "pdfShowTaxId",
  "pdfShowWebsite",
  "pdfShowPaidStamp",
  "pdfShowQrCode",
  "pdfShowSubtitle",
] as const satisfies ReadonlyArray<keyof PdfSettingsApi>;

const NUMBER_KEYS = [
  "pdfLogoWidth",
  "pdfLogoHeight",
] as const satisfies ReadonlyArray<keyof PdfSettingsApi>;

const EMPTY_FORM: PdfSettingsApi = {
  pdfBrandColor: "#2563eb",
  pdfAccentColor: "#7c3aed",
  pdfHeaderLogoUrl: null,
  pdfCompanyName: null,
  pdfContactPhone: null,
  pdfContactPhoneAlt: null,
  pdfContactEmail: null,
  pdfContactAddress: null,
  pdfWebsite: null,
  pdfTaxId: null,
  pdfFooterText: null,
  pdfBankDetails: null,
  pdfSubtitle: null,
  pdfShowLogo: true,
  pdfShowQrCode: false,
  pdfShowBankDetails: false,
  pdfShowFooterContact: true,
  pdfShowTaxId: false,
  pdfShowWebsite: true,
  pdfShowPaidStamp: true,
  pdfShowSubtitle: true,
  pdfLogoWidth: DEFAULT_PDF_LOGO_WIDTH,
  pdfLogoHeight: DEFAULT_PDF_LOGO_HEIGHT,
};

const DEFAULT_RESET_PAYLOAD: PdfSettingsApi = {
  ...EMPTY_FORM,
};

async function fetchPdfSettings(): Promise<PdfSettingsResponse> {
  const res = await apiFetch<PdfSettingsResponse>("/api/v1/utility/settings/pdf");
  if (!res.success || !res.data) {
    throw new Error(formatApiError(res.error) || "Failed to load PDF settings");
  }
  return res.data;
}

function toApiPayload(form: PdfSettingsApi): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of STRING_KEYS) {
    const raw = form[key];
    out[key] = raw == null ? "" : raw;
  }
  for (const key of BOOLEAN_KEYS) {
    out[key] = Boolean(form[key]);
  }
  for (const key of NUMBER_KEYS) {
    out[key] = clampPdfLogoPx(form[key]);
  }
  return out;
}

/**
 * Build a *preview* CompanyPdfContext that immediately reflects unsaved form
 * edits. Falls back to the last server-resolved effective context for any
 * field the user hasn't customized.
 */
function buildPreviewContext(
  form: PdfSettingsApi,
  effective: CompanyPdfContext | null,
): CompanyPdfContext {
  const base = effective ?? DEFAULT_PDF_CONTEXT;

  const pick = (
    override: string | null,
    fallback: string | null | undefined,
  ): string | null => {
    const o = (override ?? "").trim();
    if (o.length > 0) return o;
    return fallback ?? null;
  };

  return {
    companyName: pick(form.pdfCompanyName, base.companyName) ?? base.companyName,
    logoUrl: safeImageSrc(pick(form.pdfHeaderLogoUrl, base.logoUrl)) || null,
    brandColor: pick(form.pdfBrandColor, base.brandColor) ?? base.brandColor,
    accentColor: pick(form.pdfAccentColor, base.accentColor) ?? base.accentColor,
    contact: {
      phone: pick(form.pdfContactPhone, base.contact.phone),
      phoneAlt: pick(form.pdfContactPhoneAlt, base.contact.phoneAlt),
      email: pick(form.pdfContactEmail, base.contact.email),
      address: pick(form.pdfContactAddress, base.contact.address),
      website: pick(form.pdfWebsite, base.contact.website),
    },
    taxId: pick(form.pdfTaxId, base.taxId),
    registrationNumber: base.registrationNumber,
    footerText: pick(form.pdfFooterText, base.footerText),
    bankDetails: pick(form.pdfBankDetails, base.bankDetails),
    subtitle: (form.pdfSubtitle ?? "").trim() || null,
    show: {
      logo: form.pdfShowLogo,
      qrCode: form.pdfShowQrCode,
      bankDetails: form.pdfShowBankDetails,
      footerContact: form.pdfShowFooterContact,
      taxId: form.pdfShowTaxId,
      website: form.pdfShowWebsite,
      paidStamp: form.pdfShowPaidStamp,
      subtitle: form.pdfShowSubtitle,
    },
    currency: base.currency,
    logoWidth: clampPdfLogoPx(form.pdfLogoWidth, base.logoWidth),
    logoHeight: clampPdfLogoPx(form.pdfLogoHeight, base.logoHeight),
  };
}

function isValidHex(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function PdfSettingsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<PdfSettingsApi>(EMPTY_FORM);
  const [hasChanges, setHasChanges] = useState(false);
  const [previewTab, setPreviewTab] = useState<"invoice" | "receipt">("invoice");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: PDF_SETTINGS_QUERY_KEY,
    queryFn: fetchPdfSettings,
  });

  useEffect(() => {
    if (data?.settings) {
      const incoming = data.settings;
      setForm({
        ...EMPTY_FORM,
        ...incoming,
        pdfBrandColor: incoming.pdfBrandColor ?? "#2563eb",
        pdfAccentColor: incoming.pdfAccentColor ?? "#7c3aed",
        pdfLogoWidth: clampPdfLogoPx(
          incoming.pdfLogoWidth,
          DEFAULT_PDF_LOGO_WIDTH,
        ),
        pdfLogoHeight: clampPdfLogoPx(
          incoming.pdfLogoHeight,
          DEFAULT_PDF_LOGO_HEIGHT,
        ),
        pdfSubtitle: incoming.pdfSubtitle ?? null,
        pdfShowSubtitle: incoming.pdfShowSubtitle !== false,
      });
      setHasChanges(false);
    }
  }, [data?.settings]);

  const previewContext = useMemo(
    () => buildPreviewContext(form, data?.effective ?? null),
    [form, data?.effective],
  );

  const saveMutation = useMutation({
    mutationFn: async (payload: PdfSettingsApi) => {
      const res = await apiFetch<PdfSettingsResponse>(
        "/api/v1/utility/settings/pdf",
        {
          method: "PUT",
          body: JSON.stringify(toApiPayload(payload)),
        },
      );
      if (!res.success || !res.data) {
        throw new Error(
          formatApiError(res.error) || "Failed to save PDF settings",
        );
      }
      return res.data;
    },
    onSuccess: (next) => {
      adminToast({
        title: "PDF settings saved",
        description: "Branded documents now use these defaults.",
      });
      queryClient.setQueryData<PdfSettingsResponse>(PDF_SETTINGS_QUERY_KEY, next);
      queryClient.invalidateQueries({ queryKey: PDF_SETTINGS_QUERY_KEY });
      queryClient.invalidateQueries({
        queryKey: COMPANY_PDF_CONTEXT_QUERY_KEY,
      });
      queryClient.invalidateQueries({
        queryKey: UTILITY_PDF_CONTEXT_QUERY_KEY,
      });
      setHasChanges(false);
    },
    onError: (err: unknown) => {
      adminToast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Could not save",
        variant: "destructive",
      });
    },
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<PdfSettingsResponse>(
        "/api/v1/utility/settings/pdf",
        {
          method: "PUT",
          body: JSON.stringify(toApiPayload(DEFAULT_RESET_PAYLOAD)),
        },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to reset");
      }
      return res.data;
    },
    onSuccess: (next) => {
      adminToast({
        title: "Reset to defaults",
        description: "PDF branding has been restored.",
      });
      queryClient.setQueryData<PdfSettingsResponse>(PDF_SETTINGS_QUERY_KEY, next);
      queryClient.invalidateQueries({ queryKey: PDF_SETTINGS_QUERY_KEY });
      queryClient.invalidateQueries({
        queryKey: COMPANY_PDF_CONTEXT_QUERY_KEY,
      });
      queryClient.invalidateQueries({
        queryKey: UTILITY_PDF_CONTEXT_QUERY_KEY,
      });
      setHasChanges(false);
    },
    onError: (err: unknown) => {
      adminToast({
        title: "Reset failed",
        description: err instanceof Error ? err.message : "Could not reset",
        variant: "destructive",
      });
    },
  });

  const update = <K extends keyof PdfSettingsApi>(
    key: K,
    value: PdfSettingsApi[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setHasChanges(true);
  };

  const brandColorValid = !form.pdfBrandColor || isValidHex(form.pdfBrandColor);
  const accentColorValid =
    !form.pdfAccentColor || isValidHex(form.pdfAccentColor);
  const formValid = brandColorValid && accentColorValid;
  const usesParentDefaults = data?.usesParentDefaults === true;

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" />
        Loading PDF settings…
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-4 p-6">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            {error instanceof Error ? error.message : "Failed to load settings"}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Hero header */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-linear-to-br from-slate-900 via-slate-800 to-teal-950 p-6 shadow-lg">
        <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-teal-500/20 blur-3xl" />
        <div className="absolute -left-10 -bottom-10 h-48 w-48 rounded-full bg-slate-500/20 blur-3xl" />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 backdrop-blur-sm ring-1 ring-white/20">
              <FileText className="h-7 w-7 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  PDF & Receipt branding
                </h1>
                <Badge className="border-white/20 bg-white/15 text-white hover:bg-white/15">
                  <Building2 className="mr-1 h-3 w-3" />
                  Per company
                </Badge>
              </div>
              <p className="mt-1 max-w-xl text-sm text-slate-300">
                Customize how your utility bill invoices and payment receipts look.
                Changes apply company-wide and update preview instantly.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-sm">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-lg text-sm font-bold text-white shadow-md"
              style={{
                background: `linear-gradient(135deg, ${
                  isValidHex(form.pdfBrandColor ?? "")
                    ? form.pdfBrandColor
                    : "#2563eb"
                } 0%, ${
                  isValidHex(form.pdfAccentColor ?? "")
                    ? form.pdfAccentColor
                    : "#7c3aed"
                } 100%)`,
              }}
            >
              <Palette className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">
                {previewContext.companyName}
              </p>
              <p className="text-xs text-slate-300">Brand preview</p>
            </div>
          </div>
        </div>
      </div>

      {usesParentDefaults ? (
        <Alert className="border-teal-200 bg-teal-50">
          <Building2 className="h-4 w-4 text-teal-700" />
          <AlertDescription className="text-teal-950">
            PDF branding inherits from your linked property company. Values below reflect
            those defaults (read-only). Ask your property admin to uncheck &quot;Own utility
            (our company)&quot; if you need separate PDF branding.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <PdfBrandingEditorColumn
          form={form}
          previewContext={previewContext}
          companyNameFallback={data?.effective.companyName}
          hasChanges={hasChanges}
          formValid={formValid}
          brandColorValid={brandColorValid}
          accentColorValid={accentColorValid}
          saving={saveMutation.isPending}
          resetting={resetMutation.isPending}
          readOnly={usesParentDefaults}
          onUpdate={update}
          onLogoSizeChange={({ width, height }) => {
            setForm((prev) => ({
              ...prev,
              pdfLogoWidth: width,
              pdfLogoHeight: height,
            }));
            setHasChanges(true);
          }}
          onSave={() => saveMutation.mutate(form)}
          onReset={() => resetMutation.mutate()}
        />

        <PdfSettingsStudioPanel
          context={previewContext}
          previewTab={previewTab}
          onPreviewTabChange={setPreviewTab}
          invoice={PREVIEW_INVOICE}
          payment={PREVIEW_PAYMENT}
          hasUnsavedChanges={hasChanges}
        />
      </div>
    </div>
  );
}
