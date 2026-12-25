"use client";

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import {
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  Car,
  CheckCircle2,
  Edit,
  Eye,
  FileText,
  Hash,
  ImageIcon,
  Layers,
  Mail,
  MapPin,
  Phone,
  User,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DocumentPreviewDialog } from "@/app/dashboard/global/(pages)/companies/_components/DocumentPreviewDialog";
import { usePortal } from "@/lib/portal";
import { cn } from "@/lib/utils";

import {
  buildDocumentList,
  buildMediaGallery,
  formatBuildingDate,
  formatFileSize,
} from "./building-media";
import { useBuildingBusinesses } from "./building-businesses-api";
import {
  BuildingBusinessesTable,
  NO_SINGLE_OWNER,
  buildBusinessRows,
  hasActiveAssociation,
} from "./BuildingBusinessesTable";
import { BUILDING_KIND_LABELS, type BuildingDetail } from "./types";

function DetailRow({
  label,
  value,
}: {
  label: string;
  value?: string | number | null;
}) {
  if (value == null || value === "") return null;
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

type StatColor = "indigo" | "amber" | "violet" | "emerald";

const STAT_COLORS: Record<StatColor, { icon: string; text: string }> = {
  indigo: { icon: "bg-indigo-50 text-indigo-600", text: "text-indigo-600" },
  amber: { icon: "bg-amber-50 text-amber-600", text: "text-amber-600" },
  violet: { icon: "bg-violet-50 text-violet-600", text: "text-violet-600" },
  emerald: {
    icon: "bg-emerald-50 text-emerald-600",
    text: "text-emerald-600",
  },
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
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {label}
          </p>
          <p className="mt-1.5 text-3xl font-bold tabular-nums text-slate-900">
            {value}
          </p>
          {sub && (
            <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>
          )}
        </div>
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg",
            c.icon,
          )}
        >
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

type ContactCardProps = {
  icon: React.ElementType;
  label: string;
  value: string;
  href?: string;
  iconBg?: string;
  iconColor?: string;
  full?: boolean;
};

function ContactCard({
  icon: Icon,
  label,
  value,
  href,
  iconBg = "bg-slate-100",
  iconColor = "text-slate-600",
  full,
}: ContactCardProps) {
  const inner = (
    <div
      className={cn(
        "flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 transition-colors",
        href && "hover:border-slate-300 hover:bg-slate-50",
        full && "sm:col-span-2",
      )}
    >
      <div
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
          iconBg,
        )}
      >
        <Icon className={cn("h-5 w-5", iconColor)} />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
          {value}
        </p>
      </div>
    </div>
  );

  if (href) {
    return (
      <a href={href} className={cn("block", full && "sm:col-span-2")}>
        {inner}
      </a>
    );
  }
  return inner;
}

type Props = {
  building: BuildingDetail;
};

export function BuildingDetailView({ building }: Props) {
  const isAdmin = usePortal().kind === "admin";
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [docOpen, setDocOpen] = useState(false);
  const [docIndex, setDocIndex] = useState(0);

  const gallery = useMemo(() => buildMediaGallery(building), [building]);
  const documents = useMemo(() => buildDocumentList(building), [building]);
  const allPreviewDocs = useMemo(
    () => [...gallery, ...documents],
    [gallery, documents],
  );

  const { data: businesses } = useBuildingBusinesses(building.id);
  const businessRows = useMemo(() => buildBusinessRows(businesses), [businesses]);

  const unitCount = building.units?.length ?? building.totalUnits ?? 0;
  const teamCount = building.staffAssignments?.length ?? 0;
  const amenityCount = building.amenities?.length ?? 0;
  const coverImage = building.imageUrl ?? gallery[0]?.url;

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

  const openDocument = (index: number) => {
    setDocIndex(gallery.length + index);
    setDocOpen(true);
  };

  const buildingInitials = building.name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="space-y-6 pb-10">
      {/* Breadcrumb */}
      <nav className="text-sm text-slate-500">
        <Link
          href="/dashboard/admin/buildings"
          className="transition-colors hover:text-slate-900"
        >
          Buildings
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{building.name}</span>
      </nav>

      {/* Profile header — compact, no full-height banner */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />

        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            {/* Fixed-size logo — object-contain so tall logos don't stretch */}
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1.5 shadow-sm md:h-[72px] md:w-[72px]">
              {coverImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverImage}
                  alt={building.name}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <span className="text-lg font-bold text-slate-400">
                  {buildingInitials}
                </span>
              )}
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  className={cn(
                    "border-0 px-2.5 text-[11px] font-medium",
                    building.isActive
                      ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                      : "bg-slate-200 text-slate-700 hover:bg-slate-200",
                  )}
                >
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  {building.isActive ? "Active" : "Inactive"}
                </Badge>
                <Badge className="border-0 bg-slate-900 px-2.5 text-[11px] font-medium text-white hover:bg-slate-900">
                  {BUILDING_KIND_LABELS[building.buildingKind ?? "MIXED_USE"]}
                </Badge>
                {building.isHeadOffice && (
                  <Badge className="border-0 bg-blue-600 px-2.5 text-[11px] font-medium text-white hover:bg-blue-600">
                    Head office
                  </Badge>
                )}
                {building.code && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                    <Hash className="h-3 w-3" />
                    {building.code}
                  </span>
                )}
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
                {building.name}
              </h1>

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

              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  Added {formatBuildingDate(building.createdAt)}
                </span>
                {building.updatedAt && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    Updated {formatBuildingDate(building.updatedAt)}
                  </span>
                )}
                {gallery.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openGallery(0)}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-600 transition-colors hover:text-slate-900"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    {gallery.length} photo{gallery.length !== 1 ? "s" : ""}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            {/* A manager has neither page: the Building's report and its staff logins are the administrator's. */}
            {isAdmin && (
              <>
                <Button size="sm" variant="outline" className="border-slate-200" asChild>
                  <Link href={`/dashboard/admin/branch/${building.id}/report`}>
                    <BarChart3 className="mr-1.5 h-4 w-4" />
                    Report
                  </Link>
                </Button>
                <Button size="sm" variant="outline" className="border-slate-200" asChild>
                  <Link href={`/dashboard/admin/branch/${building.id}/users`}>
                    <Users className="mr-1.5 h-4 w-4" />
                    Team
                  </Link>
                </Button>
              </>
            )}
            <Button
              size="sm"
              className="bg-slate-900 hover:bg-slate-800"
              asChild
            >
              <Link href={`/dashboard/admin/buildings/${building.id}/edit`}>
                <Edit className="mr-1.5 h-4 w-4" />
                Edit building
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Units"
          value={unitCount}
          sub={
            building.totalUnits != null
              ? `${building.totalUnits} planned`
              : undefined
          }
          icon={Layers}
          color="indigo"
        />
        <StatTile
          label="Floors"
          value={building.floors ?? "—"}
          sub={building.yearBuilt ? `Built ${building.yearBuilt}` : undefined}
          icon={Building2}
          color="violet"
        />
        <StatTile
          label="Parking"
          value={building.parkingSpaces ?? "—"}
          sub="Parking spaces"
          icon={Car}
          color="amber"
        />
        <StatTile
          label="Team"
          value={teamCount}
          sub={teamCount > 0 ? "Assigned staff" : "No staff yet"}
          icon={Users}
          color="emerald"
        />
      </div>

      {businessRows.length > 0 && (
        <Section
          title="Businesses"
          description="Where this building has been, in date order"
          icon={Briefcase}
          iconBg="bg-slate-100"
          iconColor="text-slate-600"
          badge={businessRows.length}
          dataModule="businesses"
        >
          <BuildingBusinessesTable rows={businessRows} />
        </Section>
      )}

      {/* Main grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {building.description && (
            <Section
              title="About this building"
              icon={FileText}
              iconBg="bg-violet-50"
              iconColor="text-violet-600"
            >
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                {building.description}
              </p>
            </Section>
          )}

          <Section
            title="Location"
            description="Where this building is situated"
            icon={MapPin}
            iconBg="bg-rose-50"
            iconColor="text-rose-600"
          >
            <dl>
              <DetailRow label="Area / Location" value={building.location} />
              <DetailRow
                label="Street address"
                value={building.streetAddress ?? building.address}
              />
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
              <DetailRow
                label="Total units (planned)"
                value={building.totalUnits}
              />
              <DetailRow label="Year built" value={building.yearBuilt} />
              <DetailRow
                label="Year renovated"
                value={building.yearRenovated}
              />
              <DetailRow label="Building phone" value={building.phone} />
              <DetailRow label="Building email" value={building.email} />
              <DetailRow
                label="Owner"
                value={
                  hasActiveAssociation(businessRows) ? NO_SINGLE_OWNER : null
                }
              />
            </dl>
          </Section>

          {(building.propertyManager ||
            building.managerPhone ||
            building.managerEmail) && (
            <Section
              title="Property manager"
              description="Primary contact for this building"
              icon={User}
              iconBg="bg-blue-50"
              iconColor="text-blue-600"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {building.propertyManager && (
                  <ContactCard
                    icon={User}
                    label="Manager"
                    value={building.propertyManager}
                    iconBg="bg-blue-50"
                    iconColor="text-blue-600"
                  />
                )}
                {building.managerPhone && (
                  <ContactCard
                    icon={Phone}
                    label="Phone"
                    value={building.managerPhone}
                    href={`tel:${building.managerPhone}`}
                    iconBg="bg-emerald-50"
                    iconColor="text-emerald-600"
                  />
                )}
                {building.managerEmail && (
                  <ContactCard
                    icon={Mail}
                    label="Email"
                    value={building.managerEmail}
                    href={`mailto:${building.managerEmail}`}
                    iconBg="bg-violet-50"
                    iconColor="text-violet-600"
                    full
                  />
                )}
              </div>
            </Section>
          )}

          {building.notes && (
            <Section
              title="Notes"
              icon={FileText}
              iconBg="bg-amber-50"
              iconColor="text-amber-600"
            >
              <p className="whitespace-pre-wrap rounded-lg border border-amber-100 bg-amber-50/60 p-4 text-sm leading-relaxed text-slate-700">
                {building.notes}
              </p>
            </Section>
          )}
        </div>

        <div className="space-y-6">
          {amenityCount > 0 && (
            <Section
              title="Amenities"
              description="Features available in this building"
              icon={CheckCircle2}
              iconBg="bg-emerald-50"
              iconColor="text-emerald-600"
              badge={amenityCount}
            >
              <div className="flex flex-wrap gap-2">
                {building.amenities!.map((a) => (
                  <span
                    key={a}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700"
                  >
                    <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                    {a}
                  </span>
                ))}
              </div>
            </Section>
          )}

          <Section
            title="Documents"
            description={
              documents.length === 0
                ? "No documents attached"
                : `${documents.length} file${documents.length !== 1 ? "s" : ""}`
            }
            icon={FileText}
            iconBg="bg-indigo-50"
            iconColor="text-indigo-600"
            badge={documents.length || undefined}
          >
            {documents.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 py-8 text-center">
                <FileText className="mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm font-medium text-slate-600">
                  No documents
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {documents.map((doc, index) => (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => openDocument(index)}
                      className="flex w-full items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-indigo-50">
                        <FileText className="h-4 w-4 text-indigo-600" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {doc.name}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {doc.type} · {formatFileSize(doc.fileSize)}
                        </p>
                      </div>
                      <Eye className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {(building.staffAssignments?.length ?? 0) > 0 && (
            <Section
              title="Assigned team"
              description="Staff working at this building"
              icon={Users}
              iconBg="bg-blue-50"
              iconColor="text-blue-600"
              badge={building.staffAssignments!.length}
            >
              <ul className="space-y-2">
                {building.staffAssignments!.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-slate-700 to-slate-900 text-xs font-semibold text-white">
                      {a.user.name
                        .split(" ")
                        .map((w) => w[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {a.user.name}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {a.role.replace(/_/g, " ")} · {a.user.email}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        a.user.isActive
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {a.user.isActive ? "Active" : "Off"}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section
            title="Timeline"
            icon={Calendar}
            iconBg="bg-slate-100"
            iconColor="text-slate-600"
          >
            <dl>
              <DetailRow
                label="Created"
                value={formatBuildingDate(building.createdAt)}
              />
              <DetailRow
                label="Last updated"
                value={formatBuildingDate(building.updatedAt)}
              />
            </dl>
          </Section>
        </div>
      </div>

      {/* Full-width photo gallery — compact uniform grid */}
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

      <DocumentPreviewDialog
        open={docOpen}
        onOpenChange={setDocOpen}
        documents={allPreviewDocs}
        initialIndex={docIndex}
        companyName={building.name}
      />
    </div>
  );
}
