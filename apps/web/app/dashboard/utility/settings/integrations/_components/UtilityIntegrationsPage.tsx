"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Plug, Settings as SettingsIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { IntegrationSetupSection } from "@/app/dashboard/_components/settings/IntegrationSetupCards";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { setActiveUtilityCompanyId } from "@/lib/utility-active-company";
import {
  UTILITY_TYPE_BADGE,
  type UtilityCompanyProfile,
} from "../../../_components/types";
import { cn } from "@/lib/utils";

type SettingsResponse = {
  companies: UtilityCompanyProfile[];
  company: UtilityCompanyProfile | null;
};

export function UtilityIntegrationsPage() {
  const [integrationCompanyId, setIntegrationCompanyId] = useState<string | null>(
    null,
  );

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
    setIntegrationCompanyId((id) => {
      if (id && companies.some((c) => c.id === id)) return id;
      return data?.company?.id ?? companies[0].id;
    });
  }, [companies, data?.company?.id]);

  const integrationCompany = useMemo(
    () => companies.find((c) => c.id === integrationCompanyId) ?? companies[0],
    [companies, integrationCompanyId],
  );

  useEffect(() => {
    if (integrationCompanyId) {
      setActiveUtilityCompanyId(integrationCompanyId);
    }
  }, [integrationCompanyId]);

  if (isLoading || !data) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" />
        Loading integrations…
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
                <Plug className="h-7 w-7 text-white" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold text-white">Integrations</h1>
                  <Badge className="border-white/20 bg-white/15 text-white hover:bg-white/15">
                    SMS · WhatsApp · Email
                  </Badge>
                </div>
                <p className="mt-1 max-w-xl text-sm text-slate-300">
                  Configure bill reminder channels for your service providers. By default,
                  settings inherit from your linked property company.
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm text-slate-200">
              {companies.length} compan
              {companies.length === 1 ? "y" : "ies"} assigned
            </div>
          </div>
        </div>

        {companies.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
            No service providers assigned.
          </div>
        ) : (
          <div className="space-y-4">
            {companies.length > 1 && (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Configure channels for
                </p>
                <div className="flex flex-wrap gap-2">
                  {companies.map((c) => {
                    const active = c.id === integrationCompany?.id;
                    const badge = UTILITY_TYPE_BADGE[c.type];
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setIntegrationCompanyId(c.id)}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left text-sm transition",
                          active
                            ? "border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-600"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-white",
                        )}
                      >
                        <span className="block font-medium">{c.name}</span>
                        <span
                          className={cn(
                            "mt-0.5 inline-block rounded-full px-1.5 text-[10px] font-semibold",
                            badge.tone,
                          )}
                        >
                          {badge.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {integrationCompany && (
              <>
                <div className="flex items-start gap-3 rounded-xl border border-teal-100 bg-teal-50/60 px-4 py-3 text-sm text-teal-950">
                  <SettingsIcon className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
                  <p>
                    Channels for <strong>{integrationCompany.name}</strong> power bill
                    payment reminders.
                    {integrationCompany.isOwnCompanyUtility ? (
                      <>
                        {" "}
                        This service uses your property company&apos;s integrations — toggle
                        company defaults per channel or customize your own Hormuud SMS, WhatsApp
                        Web, and Resend email setup.
                      </>
                    ) : (
                      <>
                        {" "}
                        This is an external service provider — configure Hormuud SMS, WhatsApp
                        Web, and Resend email below.
                      </>
                    )}
                  </p>
                </div>
                <IntegrationSetupSection
                  key={integrationCompany.id}
                  scope="utility"
                  companyName={integrationCompany.name}
                  isOwnCompanyUtility={integrationCompany.isOwnCompanyUtility === true}
                />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
