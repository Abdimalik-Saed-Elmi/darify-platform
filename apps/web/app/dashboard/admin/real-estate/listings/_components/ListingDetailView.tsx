"use client";

// Follows: app/dashboard/admin/units/_components/UnitDetailView.tsx:244-785 (catalogue row 20)
// DetailRow, Section and StatTile are copied from that file (pattern 0, finding 3: each detail view declares its own).
// State changes are a ConfirmActionDialog (catalogue row 21); the destructive one (Withdraw) is last and red.
// "Rented and listed": the listing read carries `possession` and `tenancyEndsOn`; this view never asks the lease module.

import { useState } from "react";
import Link from "@/lib/portal-link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import { minorToMajor } from "@/lib/association-statements";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { OCCUPANCY_BADGE_CLASSES, OCCUPANCY_LABELS, unitOccupancy } from "@/lib/occupancy";
import { ArrowUpRight, Building2, Calendar, Edit, FileText, Home, Key, Layers, Tag } from "lucide-react";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { formatUnitType, type UnitDetail } from "@/app/dashboard/admin/units/_components/types";
import { formatSize } from "@/app/dashboard/admin/units/_components/unit-media";
import { useSalesUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import {
  LISTING_STATE_LABELS,
  LISTING_STATE_TONES,
  POSSESSION_LABELS,
  POSSESSION_TONES,
  type ListingRow,
  type ListingState,
} from "./types";

function DetailRow({ label, value }: { label: string; value?: React.ReactNode }) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">{value}</dd>
    </div>
  );
}

function Section({
  title,
  description,
  icon: Icon,
  iconColor = "text-slate-600",
  iconBg = "bg-slate-100",
  badge,
  action,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ElementType;
  iconColor?: string;
  iconBg?: string;
  badge?: string | number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", iconBg)}>
              <Icon className={cn("h-4 w-4", iconColor)} />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
            {description && <p className="truncate text-xs text-slate-500">{description}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {badge != null && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {badge}
            </span>
          )}
          {action}
        </div>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  valueClass,
  iconWrapClass,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ElementType;
  valueClass?: string;
  iconWrapClass?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className={cn("mt-1.5 truncate text-xl font-bold tabular-nums text-slate-900", valueClass)}>{value}</p>
          {sub && <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>}
        </div>
        <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100", iconWrapClass)}>
          <Icon className="h-5 w-5 text-slate-600" />
        </div>
      </div>
    </div>
  );
}

/** The moves staff may make (listing-rules.ts MOVES.STAFF); a listing under offer or sold is moved by its deal. */
const STAFF_MOVES: Partial<Record<ListingState, ("LISTED" | "WITHDRAWN")[]>> = {
  DRAFT: ["LISTED", "WITHDRAWN"],
  LISTED: ["WITHDRAWN"],
  WITHDRAWN: ["LISTED"],
};

export function ListingDetailView({ listing }: { listing: ListingRow }) {
  const queryClient = useQueryClient();
  const { readOnly } = useSalesUse();
  const [confirmTo, setConfirmTo] = useState<"LISTED" | "WITHDRAWN" | null>(null);

  const { data: unit } = useQuery({
    queryKey: ["unit", listing.unitId],
    queryFn: async () => {
      const res = await apiFetch<UnitDetail>(`/api/v1/admin/units/${listing.unitId}`);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch unit");
      return res.data ?? null;
    },
  });

  const stateMutation = useMutation({
    mutationFn: async (to: "LISTED" | "WITHDRAWN") => {
      const res = await apiFetch(`/api/v1/admin/sales/listings/${listing.id}/state`, {
        method: "POST",
        body: JSON.stringify({ to }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async (_res, to) => {
      adminToast({ title: to === "LISTED" ? "Listing listed" : "Listing withdrawn" });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["listing", listing.id] }),
        queryClient.invalidateQueries({ queryKey: ["listings"] }),
      ]);
      setConfirmTo(null);
    },
    onError: (e) => {
      adminToast({
        title: "Could not change the listing",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      });
      setConfirmTo(null);
    },
  });

  const moves = readOnly ? [] : (STAFF_MOVES[listing.state] ?? []);
  const unitLabel = unit?.unitNumber ?? "Unit";
  const price = formatMoney(minorToMajor(listing.askingPriceMinor), listing.currency);
  const occupancy = unit ? unitOccupancy(unit) : null;
  const building = unit?.building ?? null;
  const buildingLocation = [building?.city, building?.country].filter(Boolean).join(", ");
  const tenancyEnds = listing.tenancyEndsOn ? formatOwnerInvoiceDate(listing.tenancyEndsOn) : null;
  const possessionSub =
    listing.possession === "SUBJECT_TO_TENANCY"
      ? tenancyEnds
        ? `Until ${tenancyEnds}`
        : "No end date on the tenancy"
      : undefined;

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link href="/dashboard/admin/real-estate/listings" className="transition-colors hover:text-slate-900">
          Listings
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{unitLabel}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />

        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1 shadow-sm md:h-[72px] md:w-[72px]">
              <Tag className="h-8 w-8 text-slate-400" />
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge className={cn("border-0 px-2.5 text-[11px] font-medium", LISTING_STATE_TONES[listing.state])}>
                  {LISTING_STATE_LABELS[listing.state]}
                </Badge>
                <Badge className={cn("border-0 px-2.5 text-[11px] font-medium", POSSESSION_TONES[listing.possession])}>
                  {POSSESSION_LABELS[listing.possession]}
                </Badge>
                {unit ? (
                  <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                    {formatUnitType(unit.unitType)}
                  </span>
                ) : null}
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{unitLabel}</h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                {building ? (
                  <Link
                    href={`/dashboard/admin/buildings/${building.id}`}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-slate-900 hover:underline"
                  >
                    <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
                    {building.name}
                  </Link>
                ) : null}
                {unit ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Layers className="h-4 w-4 shrink-0 text-slate-400" />
                    Floor {unit.floorNumber}
                  </span>
                ) : null}
                {buildingLocation && <span className="text-slate-500">{buildingLocation}</span>}
              </div>
            </div>
          </div>

          {!readOnly ? (
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button variant="outline" size="sm" className="border-slate-200" asChild>
                <Link href={`/dashboard/admin/real-estate/listings/${listing.id}/edit`}>
                  <Edit className="mr-1.5 h-4 w-4" />
                  Edit listing
                </Link>
              </Button>
              {moves.includes("LISTED") && (
                <Button size="sm" className="bg-slate-900 hover:bg-slate-800" onClick={() => setConfirmTo("LISTED")}>
                  {listing.state === "WITHDRAWN" ? "List again" : "List for sale"}
                </Button>
              )}
              {moves.includes("WITHDRAWN") && (
                <Button variant="destructive" size="sm" onClick={() => setConfirmTo("WITHDRAWN")}>
                  Withdraw
                </Button>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Asking price" value={price} sub={listing.currency} icon={CurrencyIcon} />
        <StatTile label="State" value={LISTING_STATE_LABELS[listing.state]} sub={`Since ${formatOwnerInvoiceDate(listing.stateChangedAt)}`} icon={Tag} />
        <StatTile
          label="Possession"
          value={POSSESSION_LABELS[listing.possession]}
          sub={possessionSub}
          icon={Key}
          iconWrapClass={listing.possession === "SUBJECT_TO_TENANCY" ? "bg-amber-50" : "bg-emerald-50"}
        />
        <StatTile
          label="Available from"
          value={listing.availableFrom ? formatOwnerInvoiceDate(listing.availableFrom) : "—"}
          sub={listing.availableFrom ? undefined : "No date set"}
          icon={Calendar}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section title="Sale terms" description="Asking price, state and availability" icon={Tag} iconBg="bg-sky-50" iconColor="text-sky-600">
            <dl>
              <DetailRow label="Asking price" value={price} />
              <DetailRow label="State" value={LISTING_STATE_LABELS[listing.state]} />
              <DetailRow label="First listed" value={listing.listedAt ? formatOwnerInvoiceDate(listing.listedAt) : null} />
              <DetailRow label="State changed" value={formatOwnerInvoiceDate(listing.stateChangedAt)} />
              <DetailRow label="Available from" value={listing.availableFrom ? formatOwnerInvoiceDate(listing.availableFrom) : null} />
              <DetailRow label="Notes" value={listing.notes} />
            </dl>
          </Section>

          <Section
            title="Possession"
            description={
              listing.possession === "SUBJECT_TO_TENANCY" ? "Rented and listed: a buyer buys subject to the tenancy" : "Who holds the unit today"
            }
            icon={Key}
            iconBg={listing.possession === "SUBJECT_TO_TENANCY" ? "bg-amber-50" : "bg-emerald-50"}
            iconColor={listing.possession === "SUBJECT_TO_TENANCY" ? "text-amber-600" : "text-emerald-600"}
          >
            {listing.possession === "SUBJECT_TO_TENANCY" ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
                This unit is rented. The tenant keeps the lease and the buyer buys subject to it
                {tenancyEnds ? `, until ${tenancyEnds}` : ", with no end date on the tenancy"}.
              </div>
            ) : listing.possession === "VACANT_POSSESSION" ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-800">Vacant possession</p>
                <p className="mt-1 text-xs text-slate-500">No tenancy is in place; the buyer takes the unit empty.</p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-800">Not known</p>
                <p className="mt-1 text-xs text-slate-500">Possession could not be read for this unit.</p>
              </div>
            )}
          </Section>
        </div>

        <div className="space-y-6">
          <Section
            title="Apartment"
            icon={Home}
            iconBg="bg-violet-50"
            iconColor="text-violet-600"
            action={
              unit ? (
                <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
                  <Link href={`/dashboard/admin/units/${listing.unitId}`}>
                    Open
                    <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                  </Link>
                </Button>
              ) : undefined
            }
          >
            <dl>
              <DetailRow label="Unit" value={unit?.unitNumber} />
              <DetailRow label="Building" value={building?.name} />
              <DetailRow label="Floor" value={unit ? String(unit.floorNumber) : null} />
              <DetailRow label="Type" value={unit ? formatUnitType(unit.unitType) : null} />
              <DetailRow label="Size" value={unit ? formatSize(unit) : null} />
              <DetailRow
                label="Occupancy"
                value={
                  occupancy ? (
                    <Badge className={cn("border-0 px-2.5 text-[11px] font-medium", OCCUPANCY_BADGE_CLASSES[occupancy])}>
                      {OCCUPANCY_LABELS[occupancy]}
                    </Badge>
                  ) : null
                }
              />
            </dl>
          </Section>

          <Section title="Timeline" icon={FileText} iconBg="bg-slate-100" iconColor="text-slate-600">
            <dl>
              <DetailRow label="Created" value={formatOwnerInvoiceDate(listing.createdAt)} />
              <DetailRow label="Last updated" value={formatOwnerInvoiceDate(listing.updatedAt)} />
            </dl>
          </Section>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirmTo !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTo(null);
        }}
        title={confirmTo === "WITHDRAWN" ? "Withdraw this listing?" : listing.state === "WITHDRAWN" ? "List this unit again?" : "List this unit for sale?"}
        description={
          confirmTo === "WITHDRAWN" ? (
            <p>
              <strong>{unitLabel}</strong> will be taken off the market. You can list it again later.
            </p>
          ) : (
            <p>
              <strong>{unitLabel}</strong> will be offered for sale at <strong>{price}</strong>.
            </p>
          )
        }
        confirmLabel={confirmTo === "WITHDRAWN" ? "Withdraw listing" : "List for sale"}
        loadingLabel="Saving…"
        tone={confirmTo === "WITHDRAWN" ? "destructive" : "default"}
        loading={stateMutation.isPending}
        preventAutoClose
        onConfirm={() => confirmTo && stateMutation.mutate(confirmTo)}
      />
    </div>
  );
}
