"use client";

import { useState } from "react";
import { Building2, Loader2, RotateCcw, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import {
  type IntegrationScope,
  revertUtilityIntegrationToCompanyDefaults,
} from "./integration-api";

export type UtilityIntegrationApiMeta = {
  useCompanyDefaults?: boolean;
  isOwnCompanyUtility?: boolean;
  isPersisted?: boolean;
  parentCompanyName?: string;
  inheritedFrom?: string | null;
  readOnly?: boolean;
  configured?: boolean;
};

type Props = {
  scope: IntegrationScope;
  channel: "email" | "sms" | "whatsapp";
  meta?: UtilityIntegrationApiMeta;
  customizing: boolean;
  onCustomizingChange: (value: boolean) => void;
  onRefresh: () => void;
};

export function UtilityIntegrationDefaultsBar({
  scope,
  channel,
  meta,
  customizing,
  onCustomizingChange,
  onRefresh,
}: Props) {
  const [reverting, setReverting] = useState(false);

  if (scope !== "utility" || !meta) return null;
  if (!meta.isOwnCompanyUtility) return null;

  const usingDefaults = meta.useCompanyDefaults && !customizing;
  const companyName = meta.parentCompanyName ?? meta.inheritedFrom ?? "property company";

  const handleRevert = async () => {
    setReverting(true);
    try {
      const res = await revertUtilityIntegrationToCompanyDefaults(scope, channel);
      if (!res.success) throw new Error(formatApiError(res.error));
      adminToast({
        title: "Using company defaults",
        description: `Restored ${companyName} ${channel} settings.`,
      });
      onCustomizingChange(false);
      onRefresh();
    } catch (err) {
      adminToast({
        title: "Could not revert",
        description: err instanceof Error ? err.message : "Failed",
        variant: "destructive",
      });
    } finally {
      setReverting(false);
    }
  };

  return (
    <div className="rounded-xl border border-teal-100 bg-teal-50/70 px-4 py-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-800 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-teal-950">
              {usingDefaults ? "Using property company defaults" : "Custom integration"}
            </p>
            <p className="mt-0.5 text-xs text-teal-900/80">
              {usingDefaults
                ? `Inherited from ${companyName}. Values below are read-only.`
                : `This service has its own ${channel} configuration.`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <Switch
              id={`${channel}-use-defaults`}
              checked={usingDefaults}
              onCheckedChange={(checked) => {
                if (checked) {
                  if (meta.isPersisted) {
                    void handleRevert();
                  } else {
                    onCustomizingChange(false);
                  }
                } else {
                  onCustomizingChange(true);
                }
              }}
              disabled={reverting}
            />
            <Label htmlFor={`${channel}-use-defaults`} className="text-xs font-medium text-teal-950">
              Company defaults
            </Label>
          </div>
        </div>
      </div>

      {usingDefaults && !meta.configured && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
          {companyName} has not configured {channel} yet. Ask your property admin to set it up,
          or turn off company defaults to configure your own credentials.
        </p>
      )}

      {!usingDefaults && meta.isPersisted && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-teal-200 text-teal-900 hover:bg-teal-100"
          onClick={() => void handleRevert()}
          disabled={reverting}
        >
          {reverting ? (
            <Loader2 className="h-4 w-4 animate-spin mr-2" />
          ) : (
            <RotateCcw className="h-4 w-4 mr-2" />
          )}
          Revert to {companyName} defaults
        </Button>
      )}

      {!usingDefaults && !meta.isPersisted && (
        <div className="flex items-center gap-2 text-xs text-teal-800">
          <Settings2 className="h-3.5 w-3.5" />
          Save to create a service-specific override.
        </div>
      )}
    </div>
  );
}
