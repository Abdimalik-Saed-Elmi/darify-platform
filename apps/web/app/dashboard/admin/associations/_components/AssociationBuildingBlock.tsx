"use client";

// Follows: app/dashboard/admin/buildings/_components/BuildingDetailView.tsx:224-757 (catalogue row 2)
// The building as the PM building page presents it: hero, StatTile grid, "Location", "Building details",
// "Photo gallery". Section, DetailRow and StatTile are copied locally, as every detail view does (pattern 2).
// Shared facilities come from the attachment's shared parts.

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { Building2, CheckCircle2, Eye, Hash, ImageIcon, Layers, MapPin, Wrench } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { DocumentPreviewDialog } from "@/app/dashboard/global/(pages)/companies/_components/DocumentPreviewDialog";
import { cn } from "@/lib/utils";
import { buildMediaGallery } from "@/app/dashboard/admin/buildings/_components/building-media";
import { NO_SINGLE_OWNER } from "@/app/dashboard/admin/buildings/_components/BuildingBusinessesTable";
import { BUILDING_KIND_LABELS, type BuildingDetail } from "@/app/dashboard/admin/buildings/_components/types";
import { SHARED_PART_LABELS, type AssociationBuildingPeriod } from "./association-building-api";

function DetailRow({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === "") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">{value}</dd>
    </div>
  );
}

type StatColor = "indigo" | "amber" | "violet" | "emerald";

const STAT_COLORS: Record<StatColor, { icon: string; text: string }> = {
  indigo: { icon: "bg-indigo-50 text-indigo-600", text: "text-indigo-600" },
  amber: { icon: "bg-amber-50 text-amber-600", text: "text-amber-600" },
  violet: { icon: "bg-violet-50 text-violet-600", text: "text-violet-600" },
  emerald: { icon: "bg-emerald-50 text-emerald-600", text: "text-emerald-600" },
};

function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  color = "indigo",
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ElementType;
  color?: StatColor;
}) {
  const c = STAT_COLORS[color];
  return (
    <div className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-1.5 text-3xl font-bold tabular-nums text-slate-900">{value}</p>
          {sub && <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>}
        </div>
        <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-lg", c.icon)}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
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

export function AssociationBuildingBlock({
  building,
  period,
  unitCount,
}: {
  building: BuildingDetail;
  period: AssociationBuildingPeriod;
  unitCount: number;
}) {
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);

  const gallery = useMemo(() => buildMediaGallery(building), [building]);
  const coverImage = building.imageUrl ?? gallery[0]?.url;
  const sharedParts = period.sharedParts.filter((p) => !p.effectiveTo);

  const fullAddress = [
    building.streetAddress ?? building.address,
    building.city,
    building.state,
    building.postalCode,
    building.country,
  ]
    .filter(Boolean)
    .join(", ");

  const openGallery = (index: number) => {
    setGalleryIndex(index);
    setGalleryOpen(true);
  };

  const buildingInitials = building.name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="space-y-6">
      {/* Profile header */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1.5 shadow-sm md:h-[72px] md:w-[72px]">
              {coverImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={coverImage} alt={building.name} className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-lg font-bold text-slate-400">{buildingInitials}</span>
              )}
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge className="border-0 bg-slate-900 px-2.5 text-[11px] font-medium text-white hover:bg-slate-900">
                  {BUILDING_KIND_LABELS[building.buildingKind ?? "MIXED_USE"]}
                </Badge>
                {building.code && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                    <Hash className="h-3 w-3" />
                    {building.code}
                  </span>
                )}
              </div>

              <h2 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
                <Link href={`/dashboard/admin/buildings/${building.id}`} className="transition-colors hover:text-slate-700">
                  {building.name}
                </Link>
              </h2>

              {(building.location || fullAddress) && (
                <p className="flex items-start gap-1.5 text-sm text-slate-600">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>
                    {building.location}
                    {building.location && fullAddress ? " · " : ""}
                    {fullAddress}
                  </span>
                </p>
              )}

              {gallery.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500">
                  <button
                    type="button"
                    onClick={() => openGallery(0)}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-600 transition-colors hover:text-slate-900"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    {gallery.length} photo{gallery.length !== 1 ? "s" : ""}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Units" value={unitCount} sub="In this association" icon={Layers} color="indigo" />
        <StatTile label="Floors" value={building.floors ?? "—"} icon={Building2} color="violet" />
        <StatTile label="Year built" value={building.yearBuilt ?? "—"} icon={Hash} color="amber" />
        <StatTile label="Shared facilities" value={sharedParts.length} icon={Wrench} color="emerald" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section
            title="Location"
            description="Where this building is situated"
            icon={MapPin}
            iconBg="bg-rose-50"
            iconColor="text-rose-600"
          >
            <dl>
              <DetailRow label="Area / Location" value={building.location} />
              <DetailRow label="Street address" value={building.streetAddress ?? building.address} />
              <DetailRow label="City" value={building.city} />
              <DetailRow label="State / Province" value={building.state} />
              <DetailRow label="Postal code" value={building.postalCode} />
              <DetailRow label="Country" value={building.country} />
            </dl>
          </Section>

          <Section
            title="Building details"
            description="Operational and contact info"
            icon={Hash}
            iconBg="bg-indigo-50"
            iconColor="text-indigo-600"
          >
            <dl>
              <DetailRow label="Total units (planned)" value={building.totalUnits} />
              <DetailRow label="Year built" value={building.yearBuilt} />
              <DetailRow label="Year renovated" value={building.yearRenovated} />
              <DetailRow label="Building phone" value={building.phone} />
              <DetailRow label="Building email" value={building.email} />
              <DetailRow label="Owner" value={NO_SINGLE_OWNER} />
            </dl>
          </Section>
        </div>

        <div className="space-y-6">
          <Section
            title="Shared facilities"
            description="Parts of the building used by everyone"
            icon={Wrench}
            iconBg="bg-emerald-50"
            iconColor="text-emerald-600"
            badge={sharedParts.length}
          >
            <p className="mb-3 text-sm text-slate-500">
              The shared parts belong to the association, which means all the owners jointly.
            </p>
            {sharedParts.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 py-8 text-center">
                <Wrench className="mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm font-medium text-slate-600">No shared facilities</p>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {sharedParts.map((p) => (
                  <span
                    key={p.id}
                    title={p.note ?? undefined}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700"
                  >
                    <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                    {p.name || SHARED_PART_LABELS[p.kind]}
                  </span>
                ))}
              </div>
            )}
          </Section>
        </div>
      </div>

      {gallery.length > 0 && (
        <Section
          title="Photo gallery"
          description="Click any photo to preview with slider"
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
                <span className="absolute bottom-0 left-0 right-0 truncate bg-black/50 px-1 py-0.5 text-[9px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {index + 1}/{gallery.length}
                </span>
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
        companyName={building.name}
      />
    </div>
  );
}
