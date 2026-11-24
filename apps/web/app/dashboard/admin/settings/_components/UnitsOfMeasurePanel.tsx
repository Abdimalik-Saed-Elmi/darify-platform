"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Ruler } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  UNITS_OF_MEASURE_QUERY_KEY,
  useUnitsOfMeasure,
} from "@/components/admin/UnitOfMeasureFields";

/**
 * The Company's Units of Measure: how Supplies and Shop Products are counted.
 * Admins add units and deactivate ones they no longer use (never delete).
 */
export function UnitsOfMeasurePanel() {
  const queryClient = useQueryClient();
  const { data: units = [], isLoading } = useUnitsOfMeasure();
  const [name, setName] = useState("");

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: [...UNITS_OF_MEASURE_QUERY_KEY] });

  const addMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Enter a unit name");
      const res = await apiFetch("/api/v1/admin/units-of-measure", {
        method: "POST",
        body: JSON.stringify({ name: name.trim() }),
      });
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to add unit");
      return res;
    },
    onSuccess: async () => {
      adminToast({ title: "Unit of Measure added" });
      setName("");
      await refresh();
    },
    onError: (e: Error) =>
      adminToast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const res = await apiFetch(`/api/v1/admin/units-of-measure/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      });
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to update unit");
      return res;
    },
    onSuccess: refresh,
    onError: (e: Error) =>
      adminToast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white shadow-md">
          <Ruler className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-slate-900">Units of Measure</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            How Supplies and Shop Products are counted — piece, box, kg, litre… Deactivated
            units stay on items that use them but are not offered for new ones.
          </p>
        </div>
      </div>

      <div className="p-6 space-y-5 max-w-2xl">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addMutation.mutate();
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New unit, e.g. carton"
            maxLength={40}
            className="max-w-xs"
          />
          <Button
            type="submit"
            disabled={addMutation.isPending || !name.trim()}
            className="bg-slate-900 hover:bg-slate-800 gap-2"
          >
            {addMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Add unit
          </Button>
        </form>

        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading units…
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
            {units.map((unit) => (
              <li key={unit.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="flex items-center gap-2 text-sm font-medium text-slate-900">
                  {unit.name}
                  {!unit.isActive ? <Badge variant="outline">Deactivated</Badge> : null}
                </span>
                <Switch
                  checked={unit.isActive}
                  disabled={toggleMutation.isPending}
                  onCheckedChange={(isActive) => toggleMutation.mutate({ id: unit.id, isActive })}
                  aria-label={unit.isActive ? `Deactivate ${unit.name}` : `Activate ${unit.name}`}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
