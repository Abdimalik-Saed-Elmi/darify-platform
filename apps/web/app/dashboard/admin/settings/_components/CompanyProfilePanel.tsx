"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Building2, Loader2, Save } from "lucide-react";
import { useSession } from "next-auth/react";
import { CompanyLogoEditor } from "./CompanyLogoEditor";
import { invalidateCompanyBrandingCaches } from "@/lib/admin-query-invalidation";
import { withImageCacheBust } from "@/lib/image-cache-bust";
import { SUPPORTED_CURRENCIES, currencySymbol, formatMoney } from "@/lib/money";
import { COMPANY_CURRENCY_QUERY_KEY } from "@/hooks/useCompanyCurrency";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type CompanyProfile = {
  id: string;
  name: string;
  businessType: string;
  phone: string;
  email: string;
  country: string;
  city: string;
  address: string | null;
  taxNumber: string | null;
  registrationNumber: string | null;
  currency: string;
  timezone: string;
  domain: string | null;
  logo: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  isActive: boolean;
  updatedAt?: string;
};

type FormState = {
  name: string;
  phone: string;
  email: string;
  country: string;
  city: string;
  address: string;
  taxNumber: string;
  registrationNumber: string;
  currency: string;
  timezone: string;
  primaryColor: string;
  secondaryColor: string;
};

async function fetchProfile(): Promise<CompanyProfile> {
  const res = await apiFetch<CompanyProfile>(
    "/api/v1/admin/settings/company-profile",
  );
  if (!res.success || !res.data) {
    throw new Error(formatApiError(res.error) || "Failed to load profile");
  }
  return res.data;
}

function toForm(p: CompanyProfile): FormState {
  return {
    name: p.name ?? "",
    phone: p.phone ?? "",
    email: p.email ?? "",
    country: p.country ?? "",
    city: p.city ?? "",
    address: p.address ?? "",
    taxNumber: p.taxNumber ?? "",
    registrationNumber: p.registrationNumber ?? "",
    currency: p.currency ?? "",
    timezone: p.timezone ?? "",
    primaryColor: p.primaryColor ?? "#000000",
    secondaryColor: p.secondaryColor ?? "#FFFFFF",
  };
}

export function CompanyProfilePanel({
  onCompanyNameChange,
}: {
  onCompanyNameChange?: (name: string) => void;
}) {
  const queryClient = useQueryClient();
  const { data: session, update: updateSession } = useSession();
  const [form, setForm] = useState<FormState | null>(null);
  const [hasChanges, setHasChanges] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["company-profile"],
    queryFn: fetchProfile,
  });

  useEffect(() => {
    if (data) {
      setForm(toForm(data));
      setHasChanges(false);
      onCompanyNameChange?.(data.name);
    }
  }, [data, onCompanyNameChange]);

  const saveMutation = useMutation({
    mutationFn: async (payload: FormState) => {
      const res = await apiFetch<CompanyProfile>(
        "/api/v1/admin/settings/company-profile",
        {
          method: "PUT",
          body: JSON.stringify({
            name: payload.name.trim(),
            phone: payload.phone.trim(),
            email: payload.email.trim().toLowerCase(),
            country: payload.country.trim(),
            city: payload.city.trim(),
            address: payload.address.trim() || null,
            taxNumber: payload.taxNumber.trim() || null,
            registrationNumber: payload.registrationNumber.trim() || null,
            currency: payload.currency.trim(),
            timezone: payload.timezone.trim(),
            primaryColor: payload.primaryColor.trim() || null,
            secondaryColor: payload.secondaryColor.trim() || null,
          }),
        },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to save");
      }
      return res.data;
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(["company-profile"], updated);
      onCompanyNameChange?.(updated.name);
      setHasChanges(false);
      await invalidateCompanyBrandingCaches(queryClient);
      await queryClient.invalidateQueries({ queryKey: COMPANY_CURRENCY_QUERY_KEY });
      await updateSession({
        company: {
          ...session?.user?.company,
          companyName: updated.name,
          logo: updated.logo,
          logoUrl: updated.logo,
          updatedAt: updated.updatedAt,
        },
      });
      adminToast({
        title: "Profile saved",
        description: "Company profile was updated successfully.",
      });
    },
    onError: (error: unknown) => {
      adminToast({
        title: "Save failed",
        description:
          error instanceof Error ? error.message : "Failed to update profile",
        variant: "destructive",
      });
    },
  });

  const logoMutation = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("logo", file);
      const res = await apiFetch<CompanyProfile>(
        "/api/v1/admin/settings/company-profile/logo",
        { method: "POST", body: fd },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to upload logo");
      }
      return res.data;
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(["company-profile"], updated);
      await invalidateCompanyBrandingCaches(queryClient);
      await updateSession({
        company: {
          ...session?.user?.company,
          companyName: updated.name,
          logo: updated.logo,
          logoUrl: updated.logo,
          updatedAt: updated.updatedAt,
        },
      });
      adminToast({
        title: "Logo saved",
        description: "This logo appears on invoices, receipts, and branded PDFs.",
      });
    },
    onError: (error: unknown) => {
      adminToast({
        title: "Logo save failed",
        description:
          error instanceof Error ? error.message : "Failed to upload logo",
        variant: "destructive",
      });
    },
  });

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    setHasChanges(true);
  };

  if (isLoading || !form) {
    return (
      <div className="flex min-h-[24vh] items-center justify-center gap-2 text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" />
        Loading company profile…
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white shadow-md">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Company profile
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Legal and contact details used across invoices and Messages
            </p>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-6">
        <CompanyLogoEditor
          key={data?.updatedAt ?? data?.logo ?? "none"}
          currentLogoUrl={
            withImageCacheBust(data?.logo, data?.updatedAt) || null
          }
          companyName={data?.name ?? "Company"}
          isSaving={logoMutation.isPending}
          onSave={(file) => logoMutation.mutate(file)}
          onError={(message) =>
            adminToast({
              title: "Invalid logo",
              description: message,
              variant: "destructive",
            })
          }
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Company name" htmlFor="co-name">
            <Input
              id="co-name"
              value={form.name}
              onChange={(e) => setField("name", e.target.value)}
            />
          </Field>
          <Field label="Business email" htmlFor="co-email">
            <Input
              id="co-email"
              type="email"
              value={form.email}
              onChange={(e) => setField("email", e.target.value)}
            />
          </Field>
          <Field label="Phone" htmlFor="co-phone">
            <Input
              id="co-phone"
              value={form.phone}
              onChange={(e) => setField("phone", e.target.value)}
            />
          </Field>
          <Field label="Country" htmlFor="co-country">
            <Input
              id="co-country"
              value={form.country}
              onChange={(e) => setField("country", e.target.value)}
            />
          </Field>
          <Field label="City" htmlFor="co-city">
            <Input
              id="co-city"
              value={form.city}
              onChange={(e) => setField("city", e.target.value)}
            />
          </Field>
          <Field label="Address" htmlFor="co-address">
            <Input
              id="co-address"
              value={form.address}
              onChange={(e) => setField("address", e.target.value)}
            />
          </Field>
          <Field label="Tax number" htmlFor="co-tax">
            <Input
              id="co-tax"
              value={form.taxNumber}
              onChange={(e) => setField("taxNumber", e.target.value)}
            />
          </Field>
          <Field label="Registration number" htmlFor="co-reg">
            <Input
              id="co-reg"
              value={form.registrationNumber}
              onChange={(e) => setField("registrationNumber", e.target.value)}
            />
          </Field>
          <Field label="Currency" htmlFor="co-currency">
            <Select
              value={form.currency || undefined}
              onValueChange={(v) => setField("currency", v)}
            >
              <SelectTrigger id="co-currency" className="w-full">
                <SelectValue placeholder="Choose currency" />
              </SelectTrigger>
              <SelectContent>
                {[
                  ...SUPPORTED_CURRENCIES,
                  ...(form.currency &&
                  !SUPPORTED_CURRENCIES.some((c) => c.code === form.currency)
                    ? [{ code: form.currency, label: form.currency }]
                    : []),
                ].map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    <span className="inline-flex w-12 font-medium tabular-nums text-slate-500">
                      {currencySymbol(c.code)}
                    </span>
                    {c.code} — {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {form.currency ? (
              <p className="text-xs text-slate-500">
                Amounts show as{" "}
                <span className="font-medium tabular-nums text-slate-700">
                  {formatMoney(12500, form.currency)}
                </span>{" "}
                across every portal, invoice and receipt.
              </p>
            ) : null}
          </Field>
          <Field label="Timezone" htmlFor="co-tz">
            <Input
              id="co-tz"
              value={form.timezone}
              onChange={(e) => setField("timezone", e.target.value)}
              placeholder="e.g. Africa/Mogadishu"
            />
          </Field>
          <Field label="Primary color" htmlFor="co-primary">
            <div className="flex items-center gap-2">
              <Input
                id="co-primary"
                type="color"
                value={form.primaryColor || "#000000"}
                onChange={(e) => setField("primaryColor", e.target.value)}
                className="h-10 w-14 p-1"
              />
              <Input
                value={form.primaryColor}
                onChange={(e) => setField("primaryColor", e.target.value)}
              />
            </div>
          </Field>
          <Field label="Secondary color" htmlFor="co-secondary">
            <div className="flex items-center gap-2">
              <Input
                id="co-secondary"
                type="color"
                value={form.secondaryColor || "#FFFFFF"}
                onChange={(e) => setField("secondaryColor", e.target.value)}
                className="h-10 w-14 p-1"
              />
              <Input
                value={form.secondaryColor}
                onChange={(e) => setField("secondaryColor", e.target.value)}
              />
            </div>
          </Field>
        </div>

        <div className="flex items-center gap-3 pt-2 border-t border-slate-100">
          <Button
            onClick={() => saveMutation.mutate(form)}
            disabled={!hasChanges || saveMutation.isPending}
            className="bg-slate-900 hover:bg-slate-800 gap-2"
          >
            {saveMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save profile
          </Button>
          {hasChanges && (
            <span className="text-xs text-amber-700">Unsaved changes</span>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}
