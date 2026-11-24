"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  Droplets,
  Gauge,
  Loader2,
  Save,
  Settings as SettingsIcon,
  Trash2,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  baseInput,
  Field,
  SectionHeader,
} from "@/app/dashboard/utility/_components/Field";
import {
  UTILITY_TYPE_BADGE,
  type UtilityCompanyProfile,
  type UtilityType,
} from "../_components/types";
import { cn } from "@/lib/utils";

const UNIT_PRESETS = ["KW", "m³", "L", "gal"];

const TYPE_ICON: Record<UtilityType, React.ElementType> = {
  ELECTRICITY: Zap,
  WATER: Droplets,
  WASTE: Trash2,
};

type SettingsResponse = {
  companies: UtilityCompanyProfile[];
  company: UtilityCompanyProfile | null;
};

type Draft = {
  ratePerUnit: string;
  fixedAmount: string;
  unitLabel: string;
  paymentInstructions: string;
  dirty: boolean;
};

function emptyDraft(c: UtilityCompanyProfile): Draft {
  return {
    ratePerUnit: c.ratePerUnit != null ? String(c.ratePerUnit) : "",
    fixedAmount: c.fixedAmount != null ? String(c.fixedAmount) : "",
    unitLabel:
      c.unitLabel ||
      (c.type === "ELECTRICITY" ? "KW" : c.type === "WATER" ? "m³" : "fee"),
    paymentInstructions: c.paymentInstructions ?? "",
    dirty: false,
  };
}

export function CompanySettingsPage() {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const { data, isLoading } = useQuery({
    queryKey: ["utility-settings"],
    queryFn: async () => {
      const res = await apiFetch<SettingsResponse | UtilityCompanyProfile>(
        "/api/v1/utility/settings",
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      const payload = res.data;
      if ("companies" in payload && Array.isArray(payload.companies)) {
        return payload as SettingsResponse;
      }
      const single = payload as UtilityCompanyProfile;
      return { companies: [single], company: single } satisfies SettingsResponse;
    },
  });

  const companies = data?.companies ?? [];

  useEffect(() => {
    if (!companies.length) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const c of companies) {
        if (!next[c.id] || !next[c.id].dirty) {
          next[c.id] = emptyDraft(c);
        }
      }
      return next;
    });
  }, [companies]);

  const saveBillingMutation = useMutation({
    mutationFn: async (companyId: string) => {
      const draft = drafts[companyId];
      const company = companies.find((c) => c.id === companyId);
      if (!draft || !company) throw new Error("Company not found");
      const isWaste = company.type === "WASTE";
      const body: Record<string, unknown> = {
        utilityCompanyId: companyId,
        paymentInstructions: draft.paymentInstructions.trim() || null,
      };
      if (isWaste) {
        body.fixedAmount = draft.fixedAmount.trim()
          ? Number(draft.fixedAmount)
          : null;
        body.unitLabel = draft.unitLabel.trim() || "fee";
      } else {
        body.ratePerUnit = draft.ratePerUnit.trim()
          ? Number(draft.ratePerUnit)
          : null;
        body.unitLabel = draft.unitLabel.trim() || "KW";
      }
      const res = await apiFetch("/api/v1/utility/settings", {
        method: "PUT",
        headers: { "X-Utility-Company-Id": companyId },
        body: JSON.stringify(body),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return { companyId, data: res.data };
    },
    onSuccess: async ({ companyId }) => {
      await queryClient.invalidateQueries({ queryKey: ["utility-settings"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      setDrafts((prev) => ({
        ...prev,
        [companyId]: { ...prev[companyId], dirty: false },
      }));
      adminToast({ title: "Billing settings saved" });
    },
    onError: (err: Error) =>
      adminToast({
        title: "Failed to save",
        description: err.message,
        variant: "destructive",
      }),
  });

  const updateDraft = (companyId: string, patch: Partial<Draft>) => {
    setDrafts((prev) => ({
      ...prev,
      [companyId]: {
        ...(prev[companyId] ?? emptyDraft(companies.find((c) => c.id === companyId)!)),
        ...patch,
        dirty: true,
      },
    }));
  };

  if (isLoading || !data) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" />
        Loading settings…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6 pb-10">
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-slate-800 to-teal-900 p-6 shadow-lg">
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
                <SettingsIcon className="h-7 w-7 text-white" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold text-white">Billing settings</h1>
                  <Badge className="border-white/20 bg-white/15 text-white hover:bg-white/15">
                    Service provider portal
                  </Badge>
                </div>
                <p className="mt-1 max-w-xl text-sm text-slate-300">
                  Configure rates, fees, and payment instructions for each service
                  provider you manage. SMS, WhatsApp, and email live under Integrations.
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm text-slate-200">
              {companies.length} compan
              {companies.length === 1 ? "y" : "ies"} assigned
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {companies.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
              No service providers assigned.
            </div>
          ) : (
            companies.map((company) => {
              const draft = drafts[company.id] ?? emptyDraft(company);
              const isWaste = company.type === "WASTE";
              const typeBadge = UTILITY_TYPE_BADGE[company.type];
              const TypeIcon = TYPE_ICON[company.type];
              return (
                <div
                  key={company.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 md:px-6">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
                      <TypeIcon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-semibold text-slate-900">
                          {company.name}
                        </h2>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            typeBadge.tone,
                          )}
                        >
                          {typeBadge.label}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {isWaste
                          ? "Fixed fee per billing period"
                          : "Metered rate configuration"}
                      </p>
                    </div>
                  </div>

                  <div className="p-5 md:p-6">
                    <SectionHeader
                      title="Billing configuration"
                      description={
                        isWaste
                          ? "Fixed fee applied to each waste bill"
                          : "Default rate and unit for new bills"
                      }
                    />
                    <div className="max-w-2xl space-y-5">
                      <div className="grid gap-5 md:grid-cols-2">
                        {isWaste ? (
                          <Field
                            label="Fixed amount per period"
                            htmlFor={`fixed-${company.id}`}
                            required
                          >
                            <Input
                              id={`fixed-${company.id}`}
                              type="number"
                              step="0.01"
                              min="0"
                              value={draft.fixedAmount}
                              onChange={(e) =>
                                updateDraft(company.id, {
                                  fixedAmount: e.target.value,
                                })
                              }
                              placeholder="e.g. 15.00"
                              className={baseInput}
                            />
                          </Field>
                        ) : (
                          <Field
                            label="Rate per unit"
                            htmlFor={`rate-${company.id}`}
                            required
                          >
                            <Input
                              id={`rate-${company.id}`}
                              type="number"
                              step="0.0001"
                              min="0"
                              value={draft.ratePerUnit}
                              onChange={(e) =>
                                updateDraft(company.id, {
                                  ratePerUnit: e.target.value,
                                })
                              }
                              placeholder="e.g. 0.33"
                              className={baseInput}
                            />
                          </Field>
                        )}
                        {!isWaste ? (
                          <Field
                            label="Unit of measure"
                            htmlFor={`unit-${company.id}`}
                            required
                          >
                            <Input
                              id={`unit-${company.id}`}
                              list={`unit-presets-${company.id}`}
                              value={draft.unitLabel}
                              onChange={(e) =>
                                updateDraft(company.id, {
                                  unitLabel: e.target.value,
                                })
                              }
                              className={baseInput}
                            />
                            <datalist id={`unit-presets-${company.id}`}>
                              {UNIT_PRESETS.map((u) => (
                                <option key={u} value={u} />
                              ))}
                            </datalist>
                          </Field>
                        ) : (
                          <div className="flex items-end">
                            <p className="rounded-lg border border-emerald-100 bg-emerald-50/70 px-3 py-3 text-xs text-emerald-900">
                              Waste bills are a flat fee. Meter readings are not used.
                            </p>
                          </div>
                        )}
                      </div>
                      <Field
                        label="Payment instructions"
                        htmlFor={`pay-${company.id}`}
                        hint="Shown on bills and receipts"
                      >
                        <Textarea
                          id={`pay-${company.id}`}
                          rows={3}
                          value={draft.paymentInstructions}
                          onChange={(e) =>
                            updateDraft(company.id, {
                              paymentInstructions: e.target.value,
                            })
                          }
                          placeholder="Mobile money account, bank details..."
                          className="border-slate-200"
                        />
                      </Field>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 md:px-6">
                    {draft.dirty ? (
                      <div className="flex items-center gap-2 text-sm text-amber-700">
                        <AlertCircle className="h-4 w-4" />
                        Unsaved changes
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-sm text-emerald-600">
                        <Check className="h-4 w-4" />
                        Saved
                      </div>
                    )}
                    <Button
                      onClick={() => saveBillingMutation.mutate(company.id)}
                      disabled={
                        !draft.dirty ||
                        (saveBillingMutation.isPending &&
                          saveBillingMutation.variables === company.id)
                      }
                      className="bg-teal-800 hover:bg-teal-900"
                    >
                      <Save className="mr-2 h-4 w-4" />
                      {saveBillingMutation.isPending &&
                      saveBillingMutation.variables === company.id
                        ? "Saving..."
                        : "Save billing"}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
