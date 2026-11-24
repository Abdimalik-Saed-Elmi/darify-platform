"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight } from "lucide-react";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
import {
  formatLeaseLabelFromLease,
  leasePrimaryTenantName,
} from "@/lib/lease-display";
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
import {
  formatCurrency,
  type LeaseDetailLease,
  type LeaseListRow,
} from "./types";
import { getActiveCurrency } from "@/lib/money";

type Props = {
  lease: LeaseDetailLease;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function primaryTenantLabel(row: LeaseListRow | LeaseDetailLease): string {
  return leasePrimaryTenantName(row.tenants) || "Unassigned tenant";
}

function leaseOptionLabel(row: LeaseListRow): string {
  const label = formatLeaseLabelFromLease(row);
  const building = row.unit.building.name;
  return `${label} · ${building}`;
}

export function SwapUnitsDialog({ lease, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const [otherLeaseId, setOtherLeaseId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (open) setOtherLeaseId("");
  }, [open]);

  const { data: leases = [], isFetching } = useQuery({
    queryKey: ["leases", "swap-units", lease.id],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: "1",
        limit: "100",
        status: "ACTIVE",
      });
      const res = await apiFetch<LeaseListRow[]>(
        `/api/v1/admin/leases?${params.toString()}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load leases");
      }
      return sortByUnit(
        (res.data || []).filter((l) => l.id !== lease.id),
        (l) => l.unit?.building?.name,
        (l) => l.unit?.unitNumber,
      );
    },
    enabled: open,
    staleTime: 30_000,
  });

  const options = useMemo(
    () =>
      leases.map((l) => ({
        value: l.id,
        label: leaseOptionLabel(l),
        keywords: `${leaseOptionLabel(l)} ${l.unit.unitNumber} ${l.contractNumber ?? ""}`,
      })),
    [leases],
  );

  const other = leases.find((l) => l.id === otherLeaseId);
  const currency = getActiveCurrency(); // Company currency
  const leaseLabel = formatLeaseLabelFromLease(lease);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!otherLeaseId) throw new Error("Select a lease to swap with");
      const res = await apiFetch(`/api/v1/admin/leases/swap-units`, {
        method: "POST",
        body: JSON.stringify({
          leaseIdA: lease.id,
          leaseIdB: otherLeaseId,
        }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to swap units");
      }
    },
    onSuccess: async () => {
      setConfirmOpen(false);
      onOpenChange(false);
      adminToast({
        title: "Units swapped",
        description: other
          ? `This lease is now on ${other.unit.building.name} · ${other.unit.unitNumber}.`
          : "The apartments were exchanged between the two leases.",
      });
      await invalidateLeaseRelatedCaches(queryClient);
      await queryClient.invalidateQueries({ queryKey: ["lease", lease.id] });
      await queryClient.invalidateQueries({
        queryKey: ["manager", "lease", lease.id],
      });
      if (otherLeaseId) {
        await queryClient.invalidateQueries({
          queryKey: ["lease", otherLeaseId],
        });
        await queryClient.invalidateQueries({
          queryKey: ["manager", "lease", otherLeaseId],
        });
      }
    },
    onError: (e: Error) => {
      adminToast({
        title: "Could not swap units",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const canSwap = lease.status === "ACTIVE";

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-slate-600" />
              Swap units between leases
            </DialogTitle>
            <DialogDescription>
              Exchange apartments with another active lease. Both tenants keep
              their contracts; only the unit assignments change.
            </DialogDescription>
          </DialogHeader>

          {!canSwap ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
              Only active leases can swap units. This lease is{" "}
              <span className="font-semibold">{lease.status.toLowerCase()}</span>.
            </p>
          ) : (
            <div className="space-y-4 py-1">
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  This lease
                </p>
                <p className="mt-1 font-medium text-slate-900">
                  {leaseLabel} · {lease.unit.building.name}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {lease.contractNumber
                    ? `${lease.contractNumber} · `
                    : ""}
                  {formatCurrency(lease.rentAmount, currency)}
                </p>
              </div>

              <div className="space-y-2">
                <Label required>Swap with</Label>
                <SearchableSelect
                  value={otherLeaseId}
                  onValueChange={setOtherLeaseId}
                  options={options}
                  placeholder={
                    isFetching ? "Loading leases…" : "Select active lease"
                  }
                  searchPlaceholder="Search tenant, unit, or contract…"
                  emptyText="No other active leases found."
                  disabled={isFetching}
                />
              </div>

              {other && (
                <div className="rounded-lg border border-slate-200 px-3.5 py-3 text-sm">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    After swap
                  </p>
                  <ul className="mt-2 space-y-1.5 text-slate-700">
                    <li>
                      <span className="font-medium text-slate-900">
                        {primaryTenantLabel(lease)}
                      </span>{" "}
                      → {other.unit.building.name} · {other.unit.unitNumber}
                    </li>
                    <li>
                      <span className="font-medium text-slate-900">
                        {primaryTenantLabel(other)}
                      </span>{" "}
                      → {lease.unit.building.name} · {lease.unit.unitNumber}
                    </li>
                  </ul>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              className="bg-slate-900 hover:bg-slate-800"
              disabled={!canSwap || !otherLeaseId || mutation.isPending}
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
        title="Confirm unit swap"
        description={
          other ? (
            <>
              <p>
                Swap apartments between{" "}
                <span className="font-semibold text-slate-900">
                  {primaryTenantLabel(lease)}
                </span>{" "}
                and{" "}
                <span className="font-semibold text-slate-900">
                  {primaryTenantLabel(other)}
                </span>
                ?
              </p>
              <p className="text-xs text-slate-500">
                {lease.unit.unitNumber} ↔ {other.unit.unitNumber}. This is
                applied in one transaction so neither lease is left without a
                unit.
              </p>
            </>
          ) : (
            <p>Confirm the unit swap.</p>
          )
        }
        confirmLabel="Yes, swap units"
        tone="warning"
        loading={mutation.isPending}
        loadingLabel="Swapping…"
        preventAutoClose
        onConfirm={() => mutation.mutate()}
      />
    </>
  );
}
