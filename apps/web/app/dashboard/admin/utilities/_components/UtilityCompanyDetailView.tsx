"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  CheckCircle2,
  Droplets,
  Edit,
  Mail,
  MapPin,
  Phone,
  Trash2,
  User,
  Users,
  Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateUtilityCompanyCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";
import { RatesSummary } from "./BuyingRatesSection";
import {
  UTILITY_TYPE_BADGE,
  type UtilityCompanyDetail,
  type UtilityType,
} from "./types";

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

function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  iconClass,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ElementType;
  iconClass: string;
}) {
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
          {sub ? (
            <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>
          ) : null}
        </div>
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg",
            iconClass,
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
          {Icon ? (
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                iconBg,
              )}
            >
              <Icon className={cn("h-4 w-4", iconColor)} />
            </div>
          ) : null}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">
              {title}
            </h2>
            {description ? (
              <p className="truncate text-xs text-slate-500">{description}</p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {badge != null ? (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {badge}
            </span>
          ) : null}
          {action}
        </div>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const TYPE_ICON: Record<UtilityType, React.ElementType> = {
  ELECTRICITY: Zap,
  WATER: Droplets,
  WASTE: Trash2,
};

const TYPE_ACCENT: Record<UtilityType, string> = {
  ELECTRICITY: "from-amber-500 via-amber-400 to-orange-500",
  WATER: "from-sky-500 via-sky-400 to-cyan-500",
  WASTE: "from-emerald-500 via-emerald-400 to-teal-500",
};

type Props = {
  company: UtilityCompanyDetail;
};

export function UtilityCompanyDetailView({ company }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const typeBadge = UTILITY_TYPE_BADGE[company.type];
  const TypeIcon = TYPE_ICON[company.type];
  const userCount = company._count?.users ?? company.users?.length ?? 0;
  const loginOnCount = company.users?.filter((u) => u.loginEnabled).length ?? 0;

  const typeTone =
    company.type === "ELECTRICITY"
      ? {
          border: "border-amber-200 bg-amber-50",
          icon: "text-amber-600",
          tile: "bg-amber-50 text-amber-600",
          sectionBg: "bg-amber-50",
        }
      : company.type === "WATER"
        ? {
            border: "border-sky-200 bg-sky-50",
            icon: "text-sky-600",
            tile: "bg-sky-50 text-sky-600",
            sectionBg: "bg-sky-50",
          }
        : {
            border: "border-emerald-200 bg-emerald-50",
            icon: "text-emerald-600",
            tile: "bg-emerald-50 text-emerald-600",
            sectionBg: "bg-emerald-50",
          };

  const { data: parentBuildings = [] } = useQuery({
    queryKey: ["buildings"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/buildings",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
    staleTime: 60_000,
  });

  const assignedIds = company.assignedBuildingIds ?? [];
  const assignedLabel =
    !assignedIds.length
      ? "All buildings"
      : parentBuildings
          .filter((b) => assignedIds.includes(b.id))
          .map((b) => b.name)
          .join(", ") || `${assignedIds.length} building(s)`;

  const initials = company.name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/utility-companies/${company.id}`, {
        method: "DELETE",
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Service provider removed" });
      await invalidateUtilityCompanyCaches(queryClient, { companyId: company.id });
      router.push("/dashboard/admin/utilities");
    },
    onError: (e: Error) =>
      adminToast({
        title: "Remove failed",
        description: e.message,
        variant: "destructive",
      }),
  });

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link
          href="/dashboard/admin/utilities"
          className="transition-colors hover:text-slate-900"
        >
          Service providers
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{company.name}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className={cn("h-1.5 bg-linear-to-r", TYPE_ACCENT[company.type])} />

        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <div
              className={cn(
                "flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border shadow-sm md:h-[72px] md:w-[72px]",
                typeTone.border,
              )}
            >
              <TypeIcon className={cn("h-8 w-8", typeTone.icon)} />
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  className={cn(
                    "border-0 px-2.5 text-[11px] font-medium",
                    company.isActive
                      ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                      : "bg-slate-200 text-slate-700 hover:bg-slate-200",
                  )}
                >
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  {company.isActive ? "Active" : "Inactive"}
                </Badge>
                <Badge
                  className={cn(
                    "border-0 px-2.5 text-[11px] font-medium",
                    typeBadge.className,
                  )}
                >
                  {typeBadge.label}
                </Badge>
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
                {company.name}
              </h1>

              {company.address ? (
                <p className="flex items-start gap-1.5 text-sm text-slate-600">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>{company.address}</span>
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  Registered {formatDate(company.createdAt)}
                </span>
                {company.updatedAt ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    Updated {formatDate(company.updatedAt)}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <Button size="sm" variant="outline" className="border-slate-200" asChild>
              <Link href={`/dashboard/admin/utilities/${company.id}/users`}>
                <Users className="mr-1.5 h-4 w-4" />
                Manage users
              </Link>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-red-200 text-red-700 hover:bg-red-50"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Delete
            </Button>
            <Button size="sm" className="bg-slate-900 hover:bg-slate-800" asChild>
              <Link href={`/dashboard/admin/utilities/${company.id}/edit`}>
                <Edit className="mr-1.5 h-4 w-4" />
                Edit company
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Portal users"
          value={userCount}
          sub={userCount > 0 ? `${loginOnCount} with login on` : "No users yet"}
          icon={Users}
          iconClass="bg-indigo-50 text-indigo-600"
        />
        <StatTile
          label="Type"
          value={typeBadge.label}
          sub="Service category"
          icon={TypeIcon}
          iconClass={typeTone.tile}
        />
        <StatTile
          label="Status"
          value={company.isActive ? "Active" : "Inactive"}
          sub={company.isActive ? "Available for use" : "Disabled"}
          icon={CheckCircle2}
          iconClass={
            company.isActive
              ? "bg-emerald-50 text-emerald-600"
              : "bg-slate-100 text-slate-600"
          }
        />
        <StatTile
          label="Contact"
          value={company.contactPerson || "—"}
          sub={company.email || company.phone || "No contact info"}
          icon={User}
          iconClass="bg-violet-50 text-violet-600"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section
            title="Company details"
            description="Registration and contact information"
            icon={TypeIcon}
            iconBg={typeTone.sectionBg}
            iconColor={typeTone.icon}
          >
            <dl>
              <DetailRow label="Company name" value={company.name} />
              <DetailRow label="Service type" value={typeBadge.label} />
              <DetailRow
                label="Property company"
                value={company.parentCompany?.name ?? "Linked to your organization"}
              />
              <DetailRow label="Contact person" value={company.contactPerson} />
              <DetailRow label="Email" value={company.email} />
              <DetailRow label="Phone" value={company.phone} />
              <DetailRow label="Address" value={company.address} />
              <DetailRow label="Assigned buildings" value={assignedLabel} />
            </dl>
          </Section>

          {company.isOwnCompanyUtility ? (
            <Section
              title="Buying & selling"
              description="Your own service: Supplier, buying rate, selling rate and profit"
              icon={TypeIcon}
              iconBg={typeTone.sectionBg}
              iconColor={typeTone.icon}
            >
              <RatesSummary
                type={company.type}
                unitLabel={company.unitLabel}
                supplierName={company.supplier?.name}
                buyingRate={company.buyingRate}
                sellingRate={company.type === "WASTE" ? company.fixedAmount : company.ratePerUnit}
              />
            </Section>
          ) : null}

          {(company.contactPerson || company.email || company.phone) && (
            <Section
              title="Quick contact"
              description="Reach this service provider directly"
              icon={Phone}
              iconBg="bg-emerald-50"
              iconColor="text-emerald-600"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {company.contactPerson ? (
                  <div className="flex items-center gap-3 rounded-lg border border-slate-200 px-4 py-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50">
                      <User className="h-5 w-5 text-blue-600" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">Contact</p>
                      <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                        {company.contactPerson}
                      </p>
                    </div>
                  </div>
                ) : null}
                {company.phone ? (
                  <a
                    href={`tel:${company.phone}`}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 px-4 py-3 transition-colors hover:border-slate-300 hover:bg-slate-50"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50">
                      <Phone className="h-5 w-5 text-emerald-600" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">Phone</p>
                      <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                        {company.phone}
                      </p>
                    </div>
                  </a>
                ) : null}
                {company.email ? (
                  <a
                    href={`mailto:${company.email}`}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 px-4 py-3 transition-colors hover:border-slate-300 hover:bg-slate-50 sm:col-span-2"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-50">
                      <Mail className="h-5 w-5 text-violet-600" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">Email</p>
                      <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                        {company.email}
                      </p>
                    </div>
                  </a>
                ) : null}
              </div>
            </Section>
          )}
        </div>

        <div className="space-y-6">
          <Section
            title="Portal users"
            description={
              userCount === 0
                ? "No login accounts yet"
                : `${userCount} registered user${userCount !== 1 ? "s" : ""}`
            }
            icon={Users}
            iconBg="bg-indigo-50"
            iconColor="text-indigo-600"
            badge={userCount || undefined}
            action={
              <Link
                href={`/dashboard/admin/utilities/${company.id}/users`}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
              >
                View all
              </Link>
            }
          >
            {company.users?.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 py-8 text-center">
                <Users className="mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm font-medium text-slate-600">No users yet</p>
                <Button size="sm" className="mt-4 bg-slate-900 hover:bg-slate-800" asChild>
                  <Link href={`/dashboard/admin/utilities/${company.id}/users`}>
                    Add first user
                  </Link>
                </Button>
              </div>
            ) : (
              <ul className="space-y-2">
                {company.users.map((user) => (
                  <li
                    key={user.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-slate-700 to-slate-900 text-xs font-semibold text-white">
                      {user.name
                        .split(" ")
                        .map((w) => w[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase() || initials.slice(0, 1)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {user.name}
                      </p>
                      <p className="truncate text-xs text-slate-500">{user.email}</p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        user.loginEnabled
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {user.loginEnabled ? "Login on" : "Login off"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Timeline"
            icon={Calendar}
            iconBg="bg-slate-100"
            iconColor="text-slate-600"
          >
            <dl>
              <DetailRow label="Registered" value={formatDate(company.createdAt)} />
              <DetailRow label="Last updated" value={formatDate(company.updatedAt)} />
            </dl>
          </Section>
        </div>
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {company.name}?</AlertDialogTitle>
          </AlertDialogHeader>
          <p className="text-sm text-slate-600">
            Associated service provider users will also be removed. This action cannot be undone.
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              className="bg-red-600 hover:bg-red-700"
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Removing…" : "Remove company"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
