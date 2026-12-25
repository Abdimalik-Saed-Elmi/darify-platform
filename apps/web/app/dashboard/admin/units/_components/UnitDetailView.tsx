"use client";

import { useMemo, useState } from "react";
import {
  OCCUPANCY_BADGE_CLASSES,
  OCCUPANCY_LABELS,
  unitOccupancy,
} from "@/lib/occupancy";
import Link from "@/lib/portal-link";
import { usePortal } from "@/lib/portal";
import {
  ArrowUpRight,
  Bath,
  Building2,
  Calendar,
  Edit,
  Eye,
  FileText,
  History,
  Home,
  ImageIcon,
  Layers,
  Mail,
  Phone,
  User,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DocumentPreviewDialog } from "@/app/dashboard/global/(pages)/companies/_components/DocumentPreviewDialog";
import { cn } from "@/lib/utils";
import {
  tenantDisplayEmail,
  tenantDisplayName,
  tenantDisplayPhone,
} from "@/lib/tenant-display";
import {
  LEASE_STATUS_LABELS,
  PAYMENT_FREQUENCY_LABELS,
  type LeaseStatus,
  type PaymentFrequency,
} from "../../leases/_components/types";

import {
  buildUnitMediaGallery,
  formatSize,
  formatUnitDate,
} from "./unit-media";
import {
  formatCurrency,
  formatUnitType,
  type UnitCurrentTenant,
  type UnitDetail,
} from "./types";
import { getActiveCurrency } from "@/lib/money";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { hasAssociationOrSaleRole, useUnitHistory } from "./unit-history-api";
import { UnitHistoryTable } from "./UnitHistoryTable";

function DetailRow({
  label,
  value,
}: {
  label: string;
  value?: React.ReactNode;
}) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">
        {value}
      </dd>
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
  dataModule,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ElementType;
  iconColor?: string;
  iconBg?: string;
  badge?: string | number;
  action?: React.ReactNode;
  /** Brief 13 (Appendix B A.2): the DOM-snapshot harness masks elements that carry `data-module`. Unset for every PM section. */
  dataModule?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      data-module={dataModule}
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                iconBg,
              )}
            >
              <Icon className={cn("h-4 w-4", iconColor)} />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">
              {title}
            </h2>
            {description && (
              <p className="truncate text-xs text-slate-500">{description}</p>
            )}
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
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {label}
          </p>
          <p
            className={cn(
              "mt-1.5 truncate text-xl font-bold tabular-nums text-slate-900",
              valueClass,
            )}
          >
            {value}
          </p>
          {sub && (
            <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>
          )}
        </div>
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100",
            iconWrapClass,
          )}
        >
          <Icon className="h-5 w-5 text-slate-600" />
        </div>
      </div>
    </div>
  );
}

function tenantInitials(tenant: UnitCurrentTenant): string {
  const name = tenantDisplayName(tenant);
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "TN";
}

function leaseStatusLabel(status?: string | null): string {
  if (!status) return "—";
  return LEASE_STATUS_LABELS[status as LeaseStatus] ?? status;
}

function frequencyLabel(value?: string | null): string | null {
  if (!value) return null;
  return PAYMENT_FREQUENCY_LABELS[value as PaymentFrequency] ?? value;
}

type Props = {
  unit: UnitDetail;
};

export function UnitDetailView({ unit }: Props) {
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);

  const gallery = useMemo(() => buildUnitMediaGallery(unit), [unit]);
  // Brief 13 decision 3: the unit's whole life across the three lines. Nothing is rendered while it
  // loads, on error, or for a unit with no Association or Real Estate role (R9-17: entries show as returned).
  const isAdmin = usePortal().kind === "admin";
  const { data: history } = useUnitHistory(unit.id, isAdmin);
  const historyEvents = history && hasAssociationOrSaleRole(history) ? history.events : null;
  const coverImage = unit.imageUrl ?? gallery[0]?.url;
  const currency = getActiveCurrency(); // Company currency
  const lease = unit.currentLease ?? null;
  const occupancyTenants = unit.occupancyTenants ?? [];
  const currentTenant = unit.currentTenant;
  // Occupancy is derived on the server from the active Lease.
  const occupancy = unitOccupancy(unit);
  const occupancyLabel = OCCUPANCY_LABELS[occupancy];
  const isOccupied = occupancy !== "VACANT";
  const outstanding = unit.outstandingBalance ?? 0;
  const rentDue = unit.rentOutstanding ?? 0;
  const depositDue = unit.depositOutstanding ?? 0;
  const currentRent = lease?.rentAmount ?? unit.monthlyRent ?? null;

  const buildingLocation = [unit.building?.city, unit.building?.country]
    .filter(Boolean)
    .join(", ");

  const statusTone = OCCUPANCY_BADGE_CLASSES[occupancy];

  const openGallery = (index: number) => {
    setGalleryIndex(index);
    setGalleryOpen(true);
  };

  const layoutSummary = [
    unit.rooms != null ? `${unit.rooms} bed` : null,
    unit.bathrooms != null ? `${unit.bathrooms} bath` : null,
    unit.laundryRooms != null ? `${unit.laundryRooms} laundry` : null,
    unit.kitchens != null ? `${unit.kitchens} kitchen` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link
          href="/dashboard/admin/units"
          className="transition-colors hover:text-slate-900"
        >
          Units
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{unit.unitNumber}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />

        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1 shadow-sm md:h-[72px] md:w-[72px]">
              {coverImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverImage}
                  alt={unit.unitNumber}
                  className="max-h-full max-w-full object-cover"
                />
              ) : (
                <Home className="h-8 w-8 text-slate-400" />
              )}
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge className={cn("border-0 px-2.5 text-[11px] font-medium", statusTone)}>
                  {occupancyLabel}
                </Badge>
                <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                  {formatUnitType(unit.unitType)}
                </span>
                {lease?.status === "ACTIVE" && (
                  <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                    Active lease
                  </span>
                )}
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {unit.unitNumber}
              </h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                {unit.building ? (
                  <Link
                    href={`/dashboard/admin/buildings/${unit.building.id}`}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-slate-900 hover:underline"
                  >
                    <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
                    {unit.building.name}
                  </Link>
                ) : null}
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="h-4 w-4 shrink-0 text-slate-400" />
                  Floor {unit.floorNumber}
                </span>
                {buildingLocation && (
                  <span className="text-slate-500">{buildingLocation}</span>
                )}
              </div>

              {layoutSummary && (
                <p className="text-sm text-slate-500">{layoutSummary}</p>
              )}
              {currentTenant && (
                <p className="text-sm text-slate-600">
                  Tenant{" "}
                  <Link
                    href={`/dashboard/admin/tenants/${currentTenant.id}`}
                    className="font-medium text-slate-900 hover:underline"
                  >
                    {tenantDisplayName(currentTenant)}
                  </Link>
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <Button variant="outline" size="sm" className="border-slate-200" asChild>
              <Link href={`/dashboard/admin/units/${unit.id}/edit`}>
                <Edit className="mr-1.5 h-4 w-4" />
                Edit apartment
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Occupancy"
          value={occupancyLabel}
          sub={
            isOccupied
              ? currentTenant
                ? tenantDisplayName(currentTenant)
                : "Occupied"
              : "No current tenant"
          }
          icon={Home}
          iconWrapClass={isOccupied ? "bg-blue-50" : "bg-emerald-50"}
        />
        <StatTile
          label="Current rent"
          value={formatCurrency(currentRent, currency)}
          sub={
            lease
              ? frequencyLabel(lease.paymentFrequency) ?? "Lease rent"
              : "Listed monthly rent"
          }
          icon={CurrencyIcon}
        />
        <StatTile
          label="Outstanding"
          value={formatCurrency(outstanding, currency)}
          sub={
            outstanding > 0
              ? [
                  rentDue > 0 ? `Rent ${formatCurrency(rentDue, currency)}` : null,
                  depositDue > 0
                    ? `Security deposit ${formatCurrency(depositDue, currency)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Balance due"
              : "Rent due + unpaid deposit"
          }
          icon={Wallet}
          valueClass={outstanding > 0 ? "text-red-600" : "text-emerald-600"}
          iconWrapClass={outstanding > 0 ? "bg-rose-50" : "bg-emerald-50"}
        />
        <StatTile
          label="Size"
          value={formatSize(unit)}
          sub={`Floor ${unit.floorNumber}${
            unit.building?.floors ? ` of ${unit.building.floors}` : ""
          }`}
          icon={Layers}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section
            title="Current tenant"
            description={
              occupancyTenants.length > 1
                ? `${occupancyTenants.length} occupants on the current lease`
                : "Name, phone, and email"
            }
            icon={User}
            iconBg="bg-violet-50"
            iconColor="text-violet-600"
            action={
              currentTenant ? (
                <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
                  <Link href={`/dashboard/admin/tenants/${currentTenant.id}`}>
                    Profile
                    <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                  </Link>
                </Button>
              ) : undefined
            }
          >
            {!currentTenant ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-800">Vacant</p>
                <p className="mt-1 text-xs text-slate-500">
                  No tenant is assigned to this apartment.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {(occupancyTenants.length > 0 ? occupancyTenants : [{ role: "PRIMARY", isActive: true, tenant: currentTenant }]).map(
                  (binding) => {
                    const t = binding.tenant;
                    return (
                      <div
                        key={t.id}
                        className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-sm font-bold text-white">
                            {tenantInitials(t)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/dashboard/admin/tenants/${t.id}`}
                                className="truncate font-semibold text-slate-900 hover:underline"
                              >
                                {tenantDisplayName(t)}
                              </Link>
                              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 ring-1 ring-slate-200">
                                {binding.role.replace("_", " ")}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                              <span className="inline-flex items-center gap-1.5">
                                <Mail className="h-3.5 w-3.5 text-slate-400" />
                                {tenantDisplayEmail(t)}
                              </span>
                              {tenantDisplayPhone(t) && (
                                <span className="inline-flex items-center gap-1.5">
                                  <Phone className="h-3.5 w-3.5 text-slate-400" />
                                  {tenantDisplayPhone(t)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <Button size="sm" className="h-8 bg-slate-900 hover:bg-slate-800" asChild>
                          <Link href={`/dashboard/admin/tenants/${t.id}`}>
                            View tenant
                          </Link>
                        </Button>
                      </div>
                    );
                  },
                )}
              </div>
            )}
          </Section>

          <Section
            title={lease?.status === "ACTIVE" ? "Active lease" : "Lease"}
            description="Start, end, rent, and status"
            icon={FileText}
            iconBg="bg-blue-50"
            iconColor="text-blue-600"
            action={
              lease ? (
                <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
                  <Link href={`/dashboard/admin/leases/${lease.id}`}>
                    View lease
                    <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                  </Link>
                </Button>
              ) : undefined
            }
          >
            {!lease ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-800">No lease on file</p>
                <p className="mt-1 text-xs text-slate-500">
                  Assign a lease to record rent and occupancy.
                </p>
              </div>
            ) : (
              <dl>
                <DetailRow
                  label="Status"
                  value={
                    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      {leaseStatusLabel(lease.status)}
                    </span>
                  }
                />
                <DetailRow
                  label="Contract"
                  value={lease.contractNumber || "—"}
                />
                <DetailRow label="Start" value={formatUnitDate(lease.startDate)} />
                <DetailRow
                  label="End"
                  value={lease.endDate ? formatUnitDate(lease.endDate) : "Open-ended"}
                />
                <DetailRow
                  label="Rent"
                  value={formatCurrency(lease.rentAmount, currency)}
                />
                {frequencyLabel(lease.paymentFrequency) && (
                  <DetailRow
                    label="Billing"
                    value={frequencyLabel(lease.paymentFrequency)}
                  />
                )}
                <DetailRow
                  label="Security deposit"
                  value={formatCurrency(lease.securityDeposit ?? 0, currency)}
                />
                <DetailRow
                  label="Outstanding"
                  value={
                    <span className={outstanding > 0 ? "text-red-600" : undefined}>
                      {formatCurrency(outstanding, currency)}
                    </span>
                  }
                />
              </dl>
            )}
          </Section>

          <Section
            title="Unit details"
            description="Layout, type, and location"
            icon={Home}
            iconBg="bg-blue-50"
            iconColor="text-blue-600"
          >
            <dl>
              <DetailRow label="Building" value={unit.building?.name} />
              <DetailRow label="Floor" value={unit.floorNumber} />
              <DetailRow label="Unit number" value={unit.unitNumber} />
              <DetailRow
                label="Unit type"
                value={
                  unit.unitTypeCatalog?.name ||
                  formatUnitType(unit.unitType)
                }
              />
              <DetailRow label="Occupancy" value={occupancyLabel} />
              <DetailRow label="Rooms" value={unit.rooms ?? "—"} />
              <DetailRow label="Bathrooms" value={unit.bathrooms ?? "—"} />
              <DetailRow label="Laundry rooms" value={unit.laundryRooms ?? "—"} />
              <DetailRow label="Kitchens" value={unit.kitchens ?? "—"} />
              <DetailRow
                label="Size"
                value={
                  unit.sizeSqm != null
                    ? `${unit.sizeSqm} m²`
                    : formatSize(unit)
                }
              />
              {unit.sizeSqft != null && unit.sizeSqm == null && (
                <DetailRow label="Recorded size" value={`${unit.sizeSqft} m²`} />
              )}
              {unit.usagePurpose && (
                <DetailRow label="Usage purpose" value={unit.usagePurpose} />
              )}
              {unit.facility?.name && (
                <DetailRow label="Facility" value={unit.facility.name} />
              )}
            </dl>
          </Section>

          <Section
            title="Rental pricing"
            description="Listed rates for this apartment"
            icon={CurrencyIcon}
            iconBg="bg-emerald-50"
            iconColor="text-emerald-600"
          >
            <dl>
              <DetailRow
                label="Monthly rent"
                value={formatCurrency(unit.monthlyRent, currency)}
              />
              <DetailRow label="Daily rent" value={formatCurrency(unit.dailyRent, currency)} />
              <DetailRow label="Weekly rent" value={formatCurrency(unit.weeklyRent, currency)} />
              <DetailRow
                label="Bi-annually rent"
                value={formatCurrency(unit.biAnnualRent, currency)}
              />
              <DetailRow label="Annual rent" value={formatCurrency(unit.annualRent, currency)} />
              {lease && (
                <DetailRow
                  label="Lease rent"
                  value={formatCurrency(lease.rentAmount, currency)}
                />
              )}
            </dl>
          </Section>
        </div>

        <div className="space-y-6">
          {unit.building ? (
          <Section
            title="Building"
            description="Parent property"
            icon={Building2}
            iconBg="bg-slate-100"
            iconColor="text-slate-600"
            action={
              <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
                <Link href={`/dashboard/admin/buildings/${unit.building.id}`}>
                  View
                </Link>
              </Button>
            }
          >
            <dl>
              <DetailRow label="Name" value={unit.building.name} />
              <DetailRow label="Address" value={unit.building.address} />
              <DetailRow label="City" value={unit.building.city} />
              <DetailRow label="Country" value={unit.building.country} />
              <DetailRow label="Total floors" value={unit.building.floors} />
              <DetailRow label="This floor" value={unit.floorNumber} />
              <DetailRow label="Unit" value={unit.unitNumber} />
            </dl>
          </Section>
          ) : null}

          <Section
            title="Layout summary"
            icon={Bath}
            iconBg="bg-violet-50"
            iconColor="text-violet-600"
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-3 text-center">
                <Home className="mx-auto mb-1 h-4 w-4 text-slate-500" />
                <p className="text-lg font-bold text-slate-900">
                  {unit.rooms ?? "—"}
                </p>
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  Rooms
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-3 text-center">
                <Bath className="mx-auto mb-1 h-4 w-4 text-slate-500" />
                <p className="text-lg font-bold text-slate-900">
                  {unit.bathrooms ?? "—"}
                </p>
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  Baths
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-3 text-center">
                <Layers className="mx-auto mb-1 h-4 w-4 text-slate-500" />
                <p className="text-lg font-bold text-slate-900">
                  {unit.laundryRooms ?? "—"}
                </p>
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  Laundry
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-3 text-center">
                <UtensilsCrossed className="mx-auto mb-1 h-4 w-4 text-slate-500" />
                <p className="text-lg font-bold text-slate-900">
                  {unit.kitchens ?? "—"}
                </p>
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  Kitchens
                </p>
              </div>
            </div>
            <p className="mt-3 text-center text-xs text-slate-500">
              {formatSize(unit)}
            </p>
          </Section>

          <Section
            title="Balances"
            description="Due on the current lease"
            icon={Wallet}
            iconBg="bg-amber-50"
            iconColor="text-amber-700"
          >
            <dl>
              <DetailRow
                label="Rent due"
                value={formatCurrency(rentDue, currency)}
              />
              <DetailRow
                label="Deposit due"
                value={formatCurrency(depositDue, currency)}
              />
              <DetailRow
                label="Outstanding"
                value={
                  <span className={outstanding > 0 ? "font-bold text-red-600" : undefined}>
                    {formatCurrency(outstanding, currency)}
                  </span>
                }
              />
            </dl>
            <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
              Outstanding = rent due + unpaid deposit
            </p>
          </Section>

          <Section title="Timeline" icon={Calendar} iconBg="bg-slate-100" iconColor="text-slate-600">
            <dl>
              <DetailRow label="Created" value={formatUnitDate(unit.createdAt)} />
              <DetailRow label="Last updated" value={formatUnitDate(unit.updatedAt)} />
              {(unit._count?.ownerships || unit._count?.maintenanceRequests) ? (
                <DetailRow
                  label="Records"
                  value={`${unit._count?.ownerships ?? 0} ownership · ${unit._count?.maintenanceRequests ?? 0} maintenance`}
                />
              ) : null}
            </dl>
          </Section>
        </div>
      </div>

      {historyEvents && (
        <Section
          title="History"
          description={`${historyEvents.length} event(s) recorded`}
          icon={History}
          iconBg="bg-slate-100"
          iconColor="text-slate-600"
          badge={historyEvents.length}
          dataModule="history"
        >
          <UnitHistoryTable events={historyEvents} />
        </Section>
      )}

      {gallery.length > 0 && (
        <Section
          title="Photo gallery"
          description="Click any photo to preview"
          icon={ImageIcon}
          iconBg="bg-pink-50"
          iconColor="text-pink-600"
          badge={gallery.length}
          action={
            <button
              type="button"
              onClick={() => openGallery(0)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 transition-colors hover:text-slate-900"
            >
              <Eye className="h-3.5 w-3.5" />
              Slideshow
            </button>
          }
        >
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12">
            {gallery.map((item, index) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openGallery(index)}
                title={item.name}
                className="group relative aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100 shadow-sm transition-all hover:border-slate-400 hover:shadow-md hover:ring-2 hover:ring-slate-900/10"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.url}
                  alt={item.name}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-all group-hover:bg-black/35 group-hover:opacity-100">
                  <Eye className="h-4 w-4 text-white drop-shadow-md" />
                </div>
              </button>
            ))}
          </div>
        </Section>
      )}

      <DocumentPreviewDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        documents={gallery}
        initialIndex={galleryIndex}
        companyName={unit.unitNumber}
      />
    </div>
  );
}
