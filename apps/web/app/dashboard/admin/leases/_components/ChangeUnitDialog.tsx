"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Home } from "lucide-react";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
import { formatLeaseLabelFromLease } from "@/lib/lease-display";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import type { UnitRow } from "../../units/_components/types";
import { formatCurrency, type LeaseDetailLease } from "./types";
import { getActiveCurrency } from "@/lib/money";

type Props = {
  lease: LeaseDetailLease;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ChangeUnitDialog({ lease, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const [unitId, setUnitId] = useState(lease.unitId);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (open) setUnitId(lease.unitId);
  }, [open, lease.unitId]);

  const { data: units = [], isFetching } = useQuery({
    queryKey: ["units", "change-lease-unit", lease.id, lease.unitId],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: "1",
        limit: "100",
        forLeaseAssignment: "true",
        includeUnitId: lease.unitId,
      });
      const res = await apiFetch<UnitRow[]>(
        `/api/v1/admin/units?${params.toString()}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load apartments");
      }
      // R9-1 rule 2: a unit with no Building (a Plot) is not offered for a lease.
      return sortByUnit((res.data || []).filter((u) => u.building), (u) => u.building?.name, (u) => u.unitNumber);
    },
    enabled: open,
    staleTime: 30_000,
  });

  const options = useMemo(
    () =>
      units.map((u) => {
        const isCurrent = u.id === lease.unitId;
        const building = u.building?.name ?? "Building";
        return {
          value: u.id,
          label: `${building} · ${u.unitNumber}${isCurrent ? " (current)" : " · vacant"}`,
          keywords: `${building} ${u.unitNumber} ${u.floorNumber}`,
        };
      }),
    [units, lease.unitId],
  );

  const selected = units.find((u) => u.id === unitId);
  const unchanged = unitId === lease.unitId;

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/leases/${lease.id}/unit`, {
        method: "PUT",
        body: JSON.stringify({ unitId }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to change unit");
      }
    },
    onSuccess: async () => {
      setConfirmOpen(false);
      onOpenChange(false);
      adminToast({
        title: "Apartment updated",
        description: selected
          ? `Lease moved to ${selected.building?.name ?? ""} · ${selected.unitNumber}`.trim()
          : "Lease unit was updated.",
      });
      await invalidateLeaseRelatedCaches(queryClient);
      await queryClient.invalidateQueries({ queryKey: ["lease", lease.id] });
      await queryClient.invalidateQueries({
        queryKey: ["manager", "lease", lease.id],
      });
    },
    onError: (e: Error) => {
      adminToast({
        title: "Could not change apartment",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const currency = getActiveCurrency(); // Company currency
  const leaseLabel = formatLeaseLabelFromLease(lease);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Home className="h-4 w-4 text-slate-600" />
              Change apartment
            </DialogTitle>
            <DialogDescription>
              Move {leaseLabel} to a vacant apartment. Only vacant units and the
              current unit are listed.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Current apartment
              </p>
              <p className="mt-1 font-medium text-slate-900">
                {lease.unit.building.name} · {lease.unit.unitNumber}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Rent {formatCurrency(lease.rentAmount, currency)}
              </p>
            </div>

            <div className="space-y-2">
              <Label required>New apartment</Label>
              <SearchableSelect
                value={unitId}
                onValueChange={setUnitId}
                options={options}
                placeholder={isFetching ? "Loading…" : "Select apartment"}
                searchPlaceholder="Search building or unit…"
                emptyText="No vacant apartments found."
                disabled={isFetching}
              />
              <p className="text-xs text-slate-500">
                Occupied apartments with an active lease cannot be selected.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              className="bg-slate-900 hover:bg-slate-800"
              disabled={unchanged || !unitId || mutation.isPending}
              onClick={() => setConfirmOpen(true)}
            >
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Confirm apartment change"
        description={
          <>
            <p>
              Move this lease from{" "}
              <span className="font-semibold text-slate-900">
                {lease.unit.building.name} · {lease.unit.unitNumber}
              </span>{" "}
              to{" "}
              <span className="font-semibold text-slate-900">
                {selected?.building?.name ?? "—"} · {selected?.unitNumber ?? "—"}
              </span>
              ?
            </p>
            <p className="text-xs text-slate-500">
              Tenant assignment and rent amount stay the same. Schedules and
              payments remain on this lease.
            </p>
          </>
        }
        confirmLabel="Yes, change apartment"
        tone="warning"
        loading={mutation.isPending}
        loadingLabel="Updating…"
        preventAutoClose
        onConfirm={() => mutation.mutate()}
      />
    </>
  );
}
