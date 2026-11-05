"use client";

import Link from "@/lib/portal-link";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CreditCard,
  Edit,
  Eye,
  FileText,
  Flag,
  Home,
  IdCard,
  Mail,
  Phone,
  User,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { withImageCacheBust } from "@/lib/image-cache-bust";
import { DocumentPreviewDialog } from "@/app/dashboard/global/(pages)/companies/_components/DocumentPreviewDialog";
import type { CompanyDocumentItem } from "@/app/dashboard/global/(pages)/companies/_components/DocumentsSlider";
import {
  tenantDisplayEmail,
  tenantDisplayName,
  tenantDisplayPhone,
} from "@/lib/tenant-display";
import {
  LEASE_STATUS_LABELS,
  type LeaseStatus,
} from "../../leases/_components/types";

import {
  isImageIdentityFile,
  isTenantIdDocument,
  isTenantPhotoDocument,
  resolveTenantPhotoUrl,
  tenantIdDocuments,
} from "./tenant-identity";
import {
  calcAgeFromDob,
  formatTenantCurrency,
  formatTenantDate,
  type TenantDetailData,
} from "./types";
import { TenantPortalAccessCard } from "./TenantPortalAccessCard";
import { getActiveCurrency } from "@/lib/money";

function tenantFullLabel(tenant: TenantDetailData): string {
  const name = tenantDisplayName(tenant);
  const title = tenant.title?.trim();
  if (title && !name.toLowerCase().startsWith(title.toLowerCase())) {
    return `${title} ${name}`;
  }
  return name;
}

function tenantInitials(tenant: TenantDetailData): string {
  const name = tenantDisplayName(tenant);
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "TN";
}

function idInfo(tenant: TenantDetailData): string {
  const type = tenant.idType?.trim();
  const num = tenant.passportNumber ?? tenant.nationalId ?? "";
  if (type && num) return `${type} · ${num}`;
  if (num) return num;
  return "—";
}

function leaseStatusLabel(status?: string | null): string {
  if (!status) return "—";
  return LEASE_STATUS_LABELS[status as LeaseStatus] ?? status;
}

function leaseStatusTone(status?: string | null): string {
  switch (status) {
    case "ACTIVE":
      return "bg-emerald-100 text-emerald-700";
    case "PENDING":
      return "bg-amber-100 text-amber-800";
    case "EXPIRED":
      return "bg-orange-100 text-orange-800";
    case "TERMINATED":
    case "CANCELLED":
      return "bg-rose-100 text-rose-700";
    default:
      return "bg-slate-100 text-slate-600";
  }
}

function ContactTile({
  label,
  value,
  icon: Icon,
  iconBg,
  iconColor,
}: {
  label: string;
  value: string;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
            iconBg,
          )}
        >
          <Icon className={cn("h-4 w-4", iconColor)} />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            {label}
          </p>
          <p className="mt-1 truncate text-sm font-medium text-slate-900">{value}</p>
        </div>
      </div>
    </div>
  );
}

function MoneyCard({
  label,
  value,
  formula,
  tone,
}: {
  label: string;
  value: string;
  formula?: string;
  tone?: "danger" | "success" | "neutral";
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p
        className={cn(
          "mt-1.5 text-2xl font-bold tabular-nums text-slate-900",
          tone === "danger" && "text-red-600",
          tone === "success" && "text-emerald-600",
        )}
      >
        {value}
      </p>
      {formula && (
        <p className="mt-1 text-[11px] leading-snug text-slate-500">{formula}</p>
      )}
    </div>
  );
}

function FormulaRow({
  label,
  formula,
  value,
  tone,
  emphasize,
}: {
  label: string;
  formula?: string;
  value: string;
  tone?: "danger" | "success";
  emphasize?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-3 px-4 py-3",
        emphasize && "bg-slate-50",
      )}
    >
      <div className="min-w-0">
        <dt
          className={cn(
            "text-sm text-slate-600",
            emphasize && "font-semibold text-slate-800",
          )}
        >
          {label}
        </dt>
        {formula && (
          <p className="mt-0.5 text-[11px] text-slate-400">{formula}</p>
        )}
      </div>
      <dd
        className={cn(
          "shrink-0 text-sm font-medium tabular-nums text-slate-900",
          tone === "success" && "text-emerald-600",
          tone === "danger" && "text-red-600",
          emphasize && "font-bold",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

type Props = {
  tenant: TenantDetailData;
};

export function TenantDetailView({ tenant }: Props) {
  const fs = tenant.financialSummary;
  const currency = getActiveCurrency(); // Company currency
  const money = (value: number | null | undefined) =>
    formatTenantCurrency(value, currency);
  const hasOutstanding = fs.totalOutstanding > 0;
  const displayName = tenantFullLabel(tenant);
  const shortName = tenantDisplayName(tenant).split(/\s+/)[0] ?? "Tenant";
  const rentAmount = fs.rentAmount ?? 0;
  const billed = fs.totalInvoiced;
  const paid = fs.totalPaid;
  const applied = fs.amountApplied;
  const invoiceTotal = fs.invoiceTotal ?? 0;
  const invoicePaid = fs.invoicePaid ?? 0;
  const invoiceBalance = fs.invoiceBalance ?? Math.max(0, invoiceTotal - invoicePaid);
  const deposit = fs.securityDeposit ?? 0;
  const depositDue = fs.depositOutstanding ?? 0;
  const rentDue = fs.rentOutstanding ?? 0;
  const depositBilled = fs.invoiceDepositBilled ?? 0;
  const photoUrl = resolveTenantPhotoUrl(tenant.photoUrl, tenant.documents);
  const idDocs = useMemo(
    () => tenantIdDocuments(tenant.documents, photoUrl),
    [photoUrl, tenant.documents],
  );
  const primaryId = idDocs[0] ?? null;
  const photoSrc = photoUrl
    ? withImageCacheBust(photoUrl, tenant.updatedAt)
    : "";
  const photoNeedsReupload =
    !photoUrl &&
    (tenant.documents ?? []).some(
      (doc) => isTenantPhotoDocument(doc) && !doc.url?.trim(),
    );
  const idNeedsReupload =
    !primaryId &&
    (tenant.documents ?? []).some(
      (doc) => isTenantIdDocument(doc) && !doc.url?.trim(),
    );

  const photoPreviewDocs: CompanyDocumentItem[] = useMemo(() => {
    if (!photoUrl) return [];
    return [
      {
        id: `photo-${tenant.id}`,
        name: `${displayName} — Profile photo`,
        type: "PASSPORT_PHOTO",
        status: "APPROVED",
        uploadedAt: tenant.updatedAt,
        url: photoUrl,
        fileType: "image/jpeg",
      },
    ];
  }, [displayName, photoUrl, tenant.id, tenant.updatedAt]);

  const idPreviewDocs: CompanyDocumentItem[] = useMemo(
    () =>
      idDocs.map((doc) => ({
        id: doc.id,
        name: doc.name,
        type: doc.type,
        status: doc.status,
        uploadedAt: doc.uploadedAt,
        url: doc.url,
        fileType: doc.fileType ?? undefined,
      })),
    [idDocs],
  );

  const [docOpen, setDocOpen] = useState(false);
  const [docIndex, setDocIndex] = useState(0);
  const [previewDocs, setPreviewDocs] = useState<CompanyDocumentItem[]>([]);

  const openPhotoPreview = () => {
    if (!photoPreviewDocs.length) return;
    setPreviewDocs(photoPreviewDocs);
    setDocIndex(0);
    setDocOpen(true);
  };

  const openIdPreview = (id: string) => {
    if (!idPreviewDocs.length) return;
    const idx = idPreviewDocs.findIndex((d) => d.id === id);
    setPreviewDocs(idPreviewDocs);
    setDocIndex(idx >= 0 ? idx : 0);
    setDocOpen(true);
  };

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link
          href="/dashboard/admin/tenants"
          className="transition-colors hover:text-slate-900"
        >
          Tenants
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{shortName}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-center md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-teal-700 text-xl font-bold text-white shadow-sm">
              {photoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoSrc}
                  alt={displayName}
                  className="h-full w-full object-cover"
                />
              ) : (
                tenantInitials(tenant)
              )}
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold text-slate-900 md:text-2xl">
                {displayName}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  {tenantDisplayEmail(tenant)}
                </span>
                {tenantDisplayPhone(tenant) && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    {tenantDisplayPhone(tenant)}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button className="bg-slate-900 hover:bg-slate-800" asChild>
              <Link href={`/dashboard/admin/tenants/${tenant.id}/edit`}>
                <Edit className="mr-2 h-4 w-4" />
                Edit
              </Link>
            </Button>
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/admin/tenants">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to List
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MoneyCard
          label="Rent amount"
          value={money(rentAmount)}
          formula={
            (fs.activeLeaseCount ?? 0) > 1
              ? `Sum of ${(fs.activeLeaseCount ?? 0)} active lease rents`
              : "Active lease contract rent"
          }
        />
        <MoneyCard
          label="Paid"
          value={money(paid)}
          formula="Sum of completed payments"
          tone="success"
        />
        <MoneyCard
          label="Outstanding"
          value={money(fs.totalOutstanding)}
          formula="Rent due + unpaid deposit"
          tone={hasOutstanding ? "danger" : "success"}
        />
        <MoneyCard
          label="Security deposit"
          value={money(deposit)}
          formula={
            depositDue > 0
              ? `Still due ${money(depositDue)}`
              : "Held on the lease"
          }
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50">
                  <IdCard className="h-4 w-4 text-teal-700" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Identity
                  </h2>
                  <p className="text-xs text-slate-500">
                    Profile photo and ID on file
                  </p>
                </div>
              </div>
              <Button variant="outline" size="sm" className="h-8 border-slate-200" asChild>
                <Link href={`/dashboard/admin/tenants/${tenant.id}/edit`}>
                  Update
                </Link>
              </Button>
            </header>
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <button
                type="button"
                disabled={!photoSrc}
                onClick={openPhotoPreview}
                className={cn(
                  "overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left",
                  photoSrc && "hover:border-slate-300",
                )}
              >
                <div className="relative aspect-4/3 bg-slate-100">
                  {photoSrc ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photoSrc}
                      alt="Profile photo"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                      <User className="h-8 w-8" />
                      <span className="text-xs font-medium">
                        {photoNeedsReupload
                          ? "Needs a new upload"
                          : "No photo on file"}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-white px-3 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Profile photo</p>
                    <p className="text-[11px] text-slate-500">
                      {photoSrc
                        ? "Click to enlarge"
                        : photoNeedsReupload
                          ? "Previous file was overwritten — upload again from Edit tenant"
                          : "Upload from Edit tenant"}
                    </p>
                  </div>
                  {photoSrc && <Eye className="h-4 w-4 text-slate-400" />}
                </div>
              </button>

              {primaryId ? (
                <button
                  type="button"
                  onClick={() => openIdPreview(primaryId.id)}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left hover:border-slate-300"
                >
                  <div className="relative aspect-4/3 bg-slate-100">
                    {isImageIdentityFile(primaryId) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={withImageCacheBust(primaryId.url, primaryId.uploadedAt)}
                        alt={primaryId.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-500">
                        <FileText className="h-8 w-8 text-teal-700" />
                        <span className="px-3 text-center text-xs font-medium text-slate-600">
                          {primaryId.name}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-white px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">ID document</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {idInfo(tenant)} · {formatTenantDate(primaryId.uploadedAt)}
                      </p>
                    </div>
                    <Eye className="h-4 w-4 shrink-0 text-slate-400" />
                  </div>
                </button>
              ) : (
                <div className="overflow-hidden rounded-xl border border-dashed border-slate-200 bg-slate-50">
                  <div className="flex aspect-4/3 flex-col items-center justify-center gap-2 text-slate-400">
                    <IdCard className="h-8 w-8" />
                    <span className="text-xs font-medium">
                      {idNeedsReupload ? "Needs a new upload" : "No ID document on file"}
                    </span>
                  </div>
                  <div className="border-t border-slate-100 bg-white px-3 py-2.5">
                    <p className="text-sm font-medium text-slate-900">ID document</p>
                    <p className="text-[11px] text-slate-500">
                      {idNeedsReupload
                        ? `${idInfo(tenant)} · previous file was overwritten — upload again from Edit tenant`
                        : idInfo(tenant)}
                    </p>
                  </div>
                </div>
              )}
            </div>
            {idDocs.length > 1 && (
              <ul className="space-y-2 border-t border-slate-100 px-5 py-4">
                {idDocs.slice(1).map((doc) => (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => openIdPreview(doc.id)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-left hover:border-slate-300 hover:bg-slate-50"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                        <span className="truncate text-sm text-slate-800">{doc.name}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-500">
                        {formatTenantDate(doc.uploadedAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                <IdCard className="h-4 w-4 text-slate-600" />
              </div>
              <h2 className="text-sm font-semibold text-slate-900">
                Contact Information
              </h2>
            </header>
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <ContactTile
                label="Email"
                value={tenantDisplayEmail(tenant)}
                icon={Mail}
                iconBg="bg-blue-50"
                iconColor="text-blue-600"
              />
              <ContactTile
                label="Phone"
                value={tenantDisplayPhone(tenant) ?? "—"}
                icon={Phone}
                iconBg="bg-emerald-50"
                iconColor="text-emerald-600"
              />
              <ContactTile
                label="Nationality"
                value={tenant.nationality?.trim() || "—"}
                icon={Flag}
                iconBg="bg-amber-50"
                iconColor="text-amber-600"
              />
              <ContactTile
                label="ID Information"
                value={idInfo(tenant)}
                icon={IdCard}
                iconBg="bg-rose-50"
                iconColor="text-rose-600"
              />
              {tenant.gender && (
                <ContactTile
                  label="Gender"
                  value={tenant.gender}
                  icon={User}
                  iconBg="bg-violet-50"
                  iconColor="text-violet-600"
                />
              )}
              {tenant.dateOfBirth && (
                <ContactTile
                  label="Date of Birth"
                  value={`${formatTenantDate(tenant.dateOfBirth)} · Age ${calcAgeFromDob(tenant.dateOfBirth.slice(0, 10))}`}
                  icon={Calendar}
                  iconBg="bg-slate-100"
                  iconColor="text-slate-600"
                />
              )}
            </div>
            {tenant.notes?.trim() && (
              <div className="border-t border-slate-100 px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Details
                </p>
                <p className="mt-2 text-sm text-slate-700">{tenant.notes}</p>
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50">
                  <Home className="h-4 w-4 text-emerald-600" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Assigned Apartments
                  </h2>
                  <p className="text-xs text-slate-500">
                    Rent, dates, and outstanding per lease
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {tenant.leases.length}
              </span>
            </header>
            {tenant.leases.length === 0 ? (
              <p className="px-5 py-8 text-sm text-slate-500">No leases assigned.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Building / Unit</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Term</th>
                      <th className="px-5 py-3 text-right">Rent</th>
                      <th className="px-5 py-3 text-right">Outstanding</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tenant.leases.map((lease) => {
                      const start =
                        lease.leaseTenant.startDate ?? lease.startDate;
                      const end = lease.leaseTenant.endDate ?? lease.endDate;
                      const leaseMoney = (value: number | null | undefined) =>
                        formatTenantCurrency(value, lease.currency || currency);
                      const leaseOut = lease.outstanding ?? 0;
                      return (
                        <tr
                          key={lease.id}
                          className="border-b border-slate-50 last:border-0"
                        >
                          <td className="px-5 py-3">
                            <p className="font-medium text-slate-900">
                              {lease.unit.building.name}
                            </p>
                            <Link
                              href={`/dashboard/admin/units/${lease.unit.id}`}
                              className="text-xs text-slate-500 hover:text-slate-800 hover:underline"
                            >
                              {lease.unit.unitNumber} · Floor {lease.unit.floorNumber}
                            </Link>
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={cn(
                                "inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                                leaseStatusTone(lease.status),
                              )}
                            >
                              {leaseStatusLabel(lease.status)}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-slate-600">
                            {formatTenantDate(start)}
                            <span className="text-slate-400"> → </span>
                            {formatTenantDate(end)}
                          </td>
                          <td className="px-5 py-3 text-right font-medium tabular-nums text-slate-900">
                            {leaseMoney(lease.rentAmount)}
                          </td>
                          <td
                            className={cn(
                              "px-5 py-3 text-right font-medium tabular-nums",
                              leaseOut > 0 ? "text-red-600" : "text-emerald-600",
                            )}
                          >
                            {leaseMoney(leaseOut)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Button size="sm" className="h-8 bg-slate-900 hover:bg-slate-800" asChild>
                              <Link href={`/dashboard/admin/leases/${lease.id}`}>
                                View
                              </Link>
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <TenantPortalAccessCard tenant={tenant} />

          {hasOutstanding && (
            <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p>
                Outstanding {money(fs.totalOutstanding)} = rent due {money(rentDue)}{" "}
                + deposit due {money(depositDue)}.
              </p>
            </div>
          )}

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="border-b border-orange-200 bg-orange-500 px-4 py-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Wallet className="h-4 w-4" />
                Amounts
              </h2>
            </header>
            <dl className="divide-y divide-slate-100 text-sm">
              <FormulaRow
                label="Rent amount"
                formula="Contract rent on the active lease"
                value={money(rentAmount)}
              />
              <FormulaRow
                label="Billed"
                formula="Sum of expected rent periods"
                value={money(billed)}
              />
              <FormulaRow
                label="Paid"
                formula="Sum of completed payments"
                value={money(paid)}
                tone="success"
              />
              <FormulaRow
                label="Applied to billed"
                formula="Allocated to rent periods"
                value={money(applied)}
              />
              <FormulaRow
                label="Rent due"
                formula="Unpaid billed periods that are due"
                value={money(rentDue)}
                tone={rentDue > 0 ? "danger" : undefined}
              />
              <FormulaRow
                label="Deposit on lease"
                formula="Security deposit in the contract"
                value={money(deposit)}
              />
              {depositBilled > 0 && (
                <FormulaRow
                  label="Deposit billed"
                  formula="Deposit amount on invoices"
                  value={money(depositBilled)}
                />
              )}
              <FormulaRow
                label="Deposit due"
                formula="Unpaid security deposit"
                value={money(depositDue)}
                tone={depositDue > 0 ? "danger" : undefined}
              />
              <FormulaRow
                label="Outstanding"
                formula="Rent due + deposit due"
                value={money(fs.totalOutstanding)}
                tone={hasOutstanding ? "danger" : "success"}
                emphasize
              />
            </dl>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
              <FileText className="h-4 w-4 text-slate-500" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Invoices vs payments
                </h2>
                <p className="text-[11px] text-slate-500">
                  Outstanding invoices = billed − paid
                </p>
              </div>
            </header>
            <dl className="divide-y divide-slate-100 text-sm">
              <FormulaRow
                label="Invoice total"
                formula="Sum of invoice totals (not cancelled)"
                value={money(invoiceTotal)}
              />
              <FormulaRow
                label="Paid on invoices"
                formula="Sum of invoice paid amounts"
                value={money(invoicePaid)}
                tone="success"
              />
              <FormulaRow
                label="Invoice balance"
                formula={`${money(invoiceTotal)} − ${money(invoicePaid)}`}
                value={money(invoiceBalance)}
                tone={invoiceBalance > 0 ? "danger" : "success"}
                emphasize
              />
            </dl>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
              <CreditCard className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">
                Recent Payments
              </h2>
            </header>
            {tenant.recentPayments.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">No payments yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {tenant.recentPayments.map((p) => {
                  const method = p.method ?? "—";
                  const monthYear = new Date(p.paidAt).toLocaleDateString("en-US", {
                    month: "long",
                    year: "numeric",
                  });
                  return (
                    <li key={p.id} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/dashboard/admin/financial/payments/${p.id}`}
                          className="text-base font-bold tabular-nums text-emerald-600 hover:underline"
                        >
                          {money(p.amount)}
                        </Link>
                        <span
                          className={
                            p.status === "REFUNDED"
                              ? "rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600"
                              : "rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-700"
                          }
                        >
                          {p.status === "PARTIAL" ? "Partial" : p.status === "REFUNDED" ? "Refunded" : "Paid"}
                        </span>
                      </div>
                      <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                        <Calendar className="h-3 w-3" />
                        {monthYear} · {method}
                        {p.receiptNumber ? ` · ${p.receiptNumber}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <DocumentPreviewDialog
        open={docOpen}
        onOpenChange={setDocOpen}
        documents={previewDocs}
        initialIndex={docIndex}
        companyName={displayName}
      />
    </div>
  );
}
