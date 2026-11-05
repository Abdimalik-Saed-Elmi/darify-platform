"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { TenantRow } from "../../tenants/_components/types";
import type { LeaseTenantRole } from "./types";
import { LEASE_TENANT_ROLE_LABELS, LEASE_TENANT_ROLES } from "./types";
import { tenantDisplayEmail, tenantDisplayName } from "@/lib/tenant-display";
import { DateInput } from "@/components/ui/date-input";

export type LeaseTenantFormLine = {
  id: string;
  tenantId: string;
  role: LeaseTenantRole;
  startDate: string;
  endDate: string;
};

function newLine(role: LeaseTenantRole = "PRIMARY"): LeaseTenantFormLine {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    tenantId: "",
    role,
    startDate: "",
    endDate: "",
  };
}

type Props = {
  lines: LeaseTenantFormLine[];
  onChange: (lines: LeaseTenantFormLine[]) => void;
  errors?: Record<string, string>;
};

export function TenantPicker({ lines, onChange, errors }: Props) {
  const [search, setSearch] = useState("");

  const { data: tenants = [] } = useQuery({
    queryKey: ["tenants", "picker", search],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("limit", "30");
      if (search.trim()) params.set("search", search.trim());
      const res = await apiFetch<TenantRow[]>(
        `/api/v1/admin/tenants?${params.toString()}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load tenants");
      }
      return res.data || [];
    },
    staleTime: 60_000,
  });

  function updateLine(id: string, patch: Partial<LeaseTenantFormLine>) {
    onChange(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function removeLine(id: string) {
    onChange(lines.filter((l) => l.id !== id));
  }

  function addLine() {
    onChange([...lines, newLine("CO_TENANT")]);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Label className="text-base">Tenants on lease</Label>
        <Button type="button" variant="outline" size="sm" onClick={addLine}>
          <Plus className="mr-1 h-4 w-4" />
          Add tenant
        </Button>
      </div>

      <Input
        placeholder="Search tenants by name or email…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {lines.map((line, idx) => {
        const tenant = tenants.find((t) => t.id === line.tenantId);
        return (
          <div
            key={line.id}
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-bold uppercase text-slate-500">
                Tenant {idx + 1}
              </span>
              {lines.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-rose-600"
                  onClick={() => removeLine(line.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label>Select tenant</Label>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-white bg-white">
                  {tenants
                    .filter((t) => {
                      if (t.id === line.tenantId) return true;
                      return !lines.some(
                        (l) => l.id !== line.id && l.tenantId === t.id,
                      );
                    })
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          updateLine(line.id, { tenantId: t.id })
                        }
                        className={`block w-full border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-violet-50 ${line.tenantId === t.id ? "bg-violet-100 font-medium" : ""
                          }`}
                      >
                        {tenantDisplayName(t)}{" "}
                        <span className="text-xs text-slate-500">
                          ({tenantDisplayEmail(t)})
                        </span>
                      </button>
                    ))}
                </div>
                {tenant ? (
                  <p className="text-xs text-slate-600">
                    Selected: <strong>{tenantDisplayName(tenant)}</strong>
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label>Role</Label>
                <Select
                  value={line.role}
                  onValueChange={(v) =>
                    updateLine(line.id, { role: v as LeaseTenantRole })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEASE_TENANT_ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {LEASE_TENANT_ROLE_LABELS[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>On lease from (optional)</Label>
                <DateInput
                  value={line.startDate}
                  onChange={(e) =>
                    updateLine(line.id, { startDate: e.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>On lease until (optional)</Label>
                <DateInput
                  value={line.endDate}
                  onChange={(e) =>
                    updateLine(line.id, { endDate: e.target.value })
                  }
                />
              </div>
            </div>
          </div>
        );
      })}

      {errors?.tenants ? (
        <p className="text-sm text-rose-600">{errors.tenants}</p>
      ) : null}
    </div>
  );
}

export function initialTenantLines(): LeaseTenantFormLine[] {
  return [newLine("PRIMARY")];
}
