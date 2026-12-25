"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { usePortal } from "@/lib/portal";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarRange,
  ChevronLeft,
  CreditCard,
  Home,
  Loader2,
  Paperclip,
  Save,
  Scale,
  Shield,
  User,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
import { formatLeaseLabelFromLease } from "@/lib/lease-display";
import { apiFieldErrors, leaseContractValue, leaseDiscountProblem, rentAfterDiscount } from "@/lib/lease-discount";
import { tenantDisplayEmail, tenantDisplayName, tenantDisplayPhone } from "@/lib/tenant-display";
import { cn } from "@/lib/utils";

import type { TenantRow } from "../../tenants/_components/types";
import type { UnitRow } from "../../units/_components/types";
import { ChangeUnitDialog } from "./ChangeUnitDialog";
import {
  LeaseAttachmentsSection,
  uploadLeaseAttachments,
} from "./LeaseAttachmentsSection";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  BILLING_PERIOD_PRESETS,
  BILLING_PERIOD_STANDARD_HINT,
  DISCOUNT_TYPES,
  LEASE_PERIOD_OPTIONS,
  LEASE_STATUSES,
  LEASE_STATUS_LABELS,
  addMonthsToDate,
  billingPeriodLabel,
  calcLeaseDurationMonths,
  formatCurrency,
  leaseDetailToFormDefaults,
  monthsBetweenDates,
  paymentFrequencyFromMonths,
  periodRentAmount,
  type BillingPeriodStandard,
  type DocumentRow,
  type LeaseDetailLease,
  type LeaseStatus,
  type PendingLeaseAttachment,
} from "./types";
import { currencyInputPadding, currencySymbol, formatMoney as formatCompanyMoney, getActiveCurrency } from "@/lib/money";
import { DateInput } from "@/components/ui/date-input";

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";

type SectionDef = {
  id: string;
  title: string;
  description: string;
  icon: React.ElementType;
};

const SECTIONS: SectionDef[] = [
  {
    id: "property",
    title: "Property",
    description: "Unit and billing frequency",
    icon: Home,
  },
  {
    id: "tenant",
    title: "Tenant",
    description: "Lessee and contact",
    icon: User,
  },
  {
    id: "terms",
    title: "Lease term",
    description: "Start and end dates",
    icon: CalendarRange,
  },
  {
    id: "rent",
    title: "Rent & charges",
    description: "Monthly rent, period rent, discount",
    icon: CreditCard,
  },
  {
    id: "deposit",
    title: "Security deposit",
    description: "Held as guarantee",
    icon: Shield,
  },
  {
    id: "estimate",
    title: "Estimated contract",
    description: "Full-term reference total",
    icon: CalendarRange,
  },
  {
    id: "legal",
    title: "Legal",
    description: "Terms and conditions",
    icon: Scale,
  },
  {
    id: "attachments",
    title: "Attachments & notes",
    description: "Documents and remarks",
    icon: Paperclip,
  },
];

function Section({
  id,
  step,
  title,
  description,
  icon: Icon,
  children,
}: {
  id: string;
  step: number;
  title: string;
  description?: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-24 overflow-hidden rounded-2xl border border-slate-200 bg-white"
    >
      <header className="flex items-start gap-4 border-b border-slate-100 px-6 py-5 md:px-8">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Section {step}
          </p>
          <h2 className="mt-0.5 text-base font-semibold text-slate-900">
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 text-sm text-slate-500">{description}</p>
          )}
        </div>
      </header>
      <div className="px-6 py-6 md:px-8">{children}</div>
    </section>
  );
}

function Field({
  label,
  htmlFor,
  required,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </Label>
      {children}
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

type Props =
  | { mode: "create" }
  | { mode: "edit"; lease: LeaseDetailLease; documents?: DocumentRow[] };

export function LeaseForm(props: Props) {
  const isEdit = props.mode === "edit";
  const lease = isEdit ? props.lease : null;
  const existingDocuments = isEdit ? (props.documents ?? []) : [];
  const leaseId = lease?.id;
  const defaults = isEdit && lease ? leaseDetailToFormDefaults(lease) : null;

  const router = useRouter();
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);

  const [billingPeriodMonths, setBillingPeriodMonths] = useState<number>(
    defaults?.billingPeriodMonths ?? 1,
  );
  const [billingPreset, setBillingPreset] = useState<string>(() => {
    const n = defaults?.billingPeriodMonths ?? 1;
    return BILLING_PERIOD_PRESETS.some((p) => p.value === n)
      ? String(n)
      : "CUSTOM";
  });
  const [customMonths, setCustomMonths] = useState(() => {
    const n = defaults?.billingPeriodMonths ?? 1;
    return BILLING_PERIOD_PRESETS.some((p) => p.value === n) ? "" : String(n);
  });
  const [leasePeriodMonths, setLeasePeriodMonths] = useState(
    defaults?.leasePeriodMonths ?? "12",
  );
  const [unitId, setUnitId] = useState(defaults?.unitId ?? "");
  const [tenantId, setTenantId] = useState(defaults?.tenantId ?? "");
  const [ownerId, setOwnerId] = useState("");
  const [occupancyType, setOccupancyType] = useState<
    "OWNER_OCCUPIED" | "RENTAL" | "VACANT" | ""
  >("");
  const [assignmentLocked, setAssignmentLocked] = useState(false);
  const [startDate, setStartDate] = useState(defaults?.startDate ?? today);
  const [endDate, setEndDate] = useState(
    defaults?.endDate ?? addMonthsToDate(today, 12),
  );
  const [autoRenew, setAutoRenew] = useState(defaults?.autoRenew ?? false);
  const [rentAmount, setRentAmount] = useState(defaults?.rentAmount ?? "");
  const [numberOfMonths, setNumberOfMonths] = useState(
    defaults?.numberOfMonths ?? "12",
  );
  const [discountType, setDiscountType] = useState(
    defaults?.discountType ?? "NONE",
  );
  const [discountAmount, setDiscountAmount] = useState(
    defaults?.discountAmount ?? "",
  );
  const [securityDeposit, setSecurityDeposit] = useState(
    defaults?.securityDeposit ?? "0",
  );
  const [termsAndConditions, setTermsAndConditions] = useState(
    defaults?.termsAndConditions ?? "",
  );
  const [additionalNotes, setAdditionalNotes] = useState(
    defaults?.additionalNotes ?? "",
  );
  const [status, setStatus] = useState<LeaseStatus>(
    defaults?.status ?? "ACTIVE",
  );
  const [pendingAttachments, setPendingAttachments] = useState<PendingLeaseAttachment[]>(
    [],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [changeUnitOpen, setChangeUnitOpen] = useState(false);

  const { data: units = [] } = useQuery({
    queryKey: ["units", "lease-form", billingPeriodMonths, isEdit ? "edit" : "create"],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: "1",
        limit: "100",
        forLeaseAssignment: "true",
      });
      const res = await apiFetch<UnitRow[]>(`/api/v1/admin/units?${params}`);
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load apartments");
      }
      return sortByUnit(res.data || [], (u) => u.building?.name, (u) => u.unitNumber);
    },
    enabled: true,
    staleTime: 30_000,
  });

  // The automation settings are the administrator's: a manager is not shown the billing hint that needs them.
  const isAdmin = usePortal().kind === "admin";
  const { data: automationSettings } = useQuery({
    enabled: isAdmin,
    queryKey: ["admin-automation-settings"],
    queryFn: async () => {
      const res = await apiFetch<{
        billingPeriodStandard?: BillingPeriodStandard;
      }>("/api/v1/admin/settings/automation");
      if (!res.success || !res.data) {
        throw new Error(
          formatApiError(res.error) || "Failed to load billing settings",
        );
      }
      return res.data;
    },
    staleTime: 60_000,
  });

  const billingStandard: BillingPeriodStandard =
    automationSettings?.billingPeriodStandard ?? "LEASE_MONTHS";

  const { data: tenants = [] } = useQuery({
    queryKey: ["tenants", "lease-form", isEdit ? "edit" : "create"],
    queryFn: async () => {
      const params = new URLSearchParams({ page: "1", limit: "100" });
      const res = await apiFetch<TenantRow[]>(`/api/v1/admin/tenants?${params}`);
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load tenants");
      }
      return res.data || [];
    },
    enabled: true,
    staleTime: 30_000,
  });

  const { data: owners = [] } = useQuery({
    queryKey: ["owners", "lease-form"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string; email: string }>>(
        "/api/v1/admin/owners?limit=100",
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load owners");
      }
      return res.data || [];
    },
    enabled: true,
    staleTime: 60_000,
  });

  const editUnitId = isEdit ? lease?.unitId ?? "" : unitId;

  const { data: unitAssignment } = useQuery({
    queryKey: ["unit-assignment", editUnitId],
    queryFn: async () => {
      const res = await apiFetch<{
        assignment: {
          ownerId: string;
          occupancyType: "OWNER_OCCUPIED" | "RENTAL" | "VACANT";
          owner: { id: string; name: string; email: string };
        } | null;
        locked: boolean;
      }>(`/api/v1/admin/units/${editUnitId}/assignment`);
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load assignment");
      }
      return res.data;
    },
    enabled: !!editUnitId,
    staleTime: 15_000,
  });

  // The Lease decides Occupancy: owner-occupied when the owner is the occupant,
  // otherwise rented. Unit Assignment only fixes which Owner that is.
  const isOwnerOccupied = useMemo(() => {
    if (occupancyType === "OWNER_OCCUPIED") return true;
    if (occupancyType === "RENTAL") return false;
    return isEdit && lease?.occupantType === "OWNER";
  }, [occupancyType, isEdit, lease?.occupantType]);

  const isOwnerRequired =
    !assignmentLocked && occupancyType === "OWNER_OCCUPIED";

  useEffect(() => {
    if (isEdit) return;
    setAssignmentLocked(false);
    setOwnerId("");
    setOccupancyType("");
  }, [isEdit, unitId]);

  useEffect(() => {
    if (!unitAssignment) return;
    if (unitAssignment.assignment) {
      // The Owner is locked; Occupancy is chosen per Lease below.
      setAssignmentLocked(true);
      setOwnerId(unitAssignment.assignment.ownerId);
    } else {
      setAssignmentLocked(false);
    }
  }, [isEdit, unitAssignment]);

  useEffect(() => {
    if (!isEdit || !lease?.occupantType) return;
    setOccupancyType(lease.occupantType === "OWNER" ? "OWNER_OCCUPIED" : "RENTAL");
  }, [isEdit, lease?.occupantType]);

  useEffect(() => {
    if (isEdit) return;
    if (occupancyType === "OWNER_OCCUPIED") {
      setRentAmount("0");
      setSecurityDeposit("0");
      setTenantId("");
    }
  }, [isEdit, occupancyType]);

  const selectedUnit = units.find((u) => u.id === unitId);

  // R9-1 rule 2: a unit with no Building (a Plot) is not offered for a lease.
  const unitOptions = useMemo(
    () =>
      units.filter((u) => u.building).map((u) => ({
        value: u.id,
        label: `${u.building.name} — ${u.unitNumber}${
          u.monthlyRent != null ? ` · ${formatCurrency(u.monthlyRent)}` : ""
        }`,
        keywords: u.unitNumber,
      })),
    [units],
  );

  const tenantOptions = useMemo(
    () =>
      tenants.map((t) => ({
        value: t.id,
        label: tenantDisplayName(t),
        keywords: [tenantDisplayEmail(t), tenantDisplayPhone(t)]
          .filter(Boolean)
          .join(" "),
      })),
    [tenants],
  );

  const ownerOptions = useMemo(
    () =>
      owners.map((o) => ({
        value: o.id,
        label: `${o.name} (${o.email})`,
        keywords: o.email,
      })),
    [owners],
  );

  useEffect(() => {
    if (isEdit || !selectedUnit?.monthlyRent || isOwnerOccupied) return;
    setRentAmount(String(selectedUnit.monthlyRent));
  }, [isEdit, selectedUnit?.id, selectedUnit?.monthlyRent, isOwnerOccupied]);

  useEffect(() => {
    if (isEdit) return;
    if (startDate && leasePeriodMonths) {
      const months = Number(leasePeriodMonths);
      if (months > 0) {
        setEndDate(addMonthsToDate(startDate, months));
      }
    }
  }, [isEdit, startDate, leasePeriodMonths]);

  // Number of months for estimate = span of start→end (not duration preset)
  useEffect(() => {
    if (isEdit) return;
    const span = monthsBetweenDates(startDate, endDate || null);
    if (span > 0) setNumberOfMonths(String(span));
  }, [isEdit, startDate, endDate]);

  const rentNum = Number(rentAmount) || 0;
  const monthsNum = Number(numberOfMonths) || 0;
  const periodRent = periodRentAmount(rentNum, billingPeriodMonths);
  const depositNum = Number(securityDeposit) || 0;
  const subtotal = rentNum * monthsNum;
  const discountNum = Number(discountAmount) || 0;
  const discounted = { rentAmount: rentNum, months: monthsNum, periodMonths: billingPeriodMonths, discountType, discountAmount: discountNum };
  const chargedMonthly = rentAfterDiscount(discounted, 1);
  const chargedPeriod = rentAfterDiscount(discounted, billingPeriodMonths);
  const outstandingPreview = chargedPeriod + depositNum;

  const grandTotal = leaseContractValue({ ...discounted, securityDeposit: depositNum });
  const durationLabel = calcLeaseDurationMonths(startDate, endDate || null);

  const backHref = isEdit
    ? `/dashboard/admin/leases/${leaseId}`
    : "/dashboard/admin/leases";
  const cancelHref = backHref;

  const validate = () => {
    const next: Record<string, string> = {};
    if (!isEdit) {
      if (!unitId) next.unitId = "Select an apartment";
    }
    if (isOwnerRequired) {
      if (!ownerId) next.ownerId = "Select an owner";
    } else if (isOwnerOccupied) {
      const effectiveOwnerId =
        ownerId || unitAssignment?.assignment?.ownerId || "";
      if (!effectiveOwnerId) next.ownerId = "Select an owner";
    } else {
      if (!tenantId) next.tenantId = "Select a tenant";
      if (!isOwnerOccupied && (!rentAmount.trim() || rentNum <= 0)) {
        next.rentAmount = "Enter monthly rent";
      }
    }
    if (!assignmentLocked && ownerId && !occupancyType) {
      next.occupancyType = "Select occupancy type";
    }
    if (!startDate) next.startDate = "Start date is required";
    const discountProblem = leaseDiscountProblem(discountType, discountAmount);
    if (discountProblem) next.discountAmount = discountProblem;
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const effectiveRent = isOwnerOccupied ? 0 : rentNum;
      const effectiveDeposit = isOwnerOccupied ? 0 : depositNum;
      const shared = {
        startDate: new Date(startDate).toISOString(),
        endDate: endDate.trim() ? new Date(endDate).toISOString() : null,
        rentAmount: effectiveRent,
        billingPeriodMonths,
        paymentFrequency: paymentFrequencyFromMonths(billingPeriodMonths),
        securityDeposit: effectiveDeposit,
        currency: getActiveCurrency(),
        autoRenew,
        leasePeriodMonths: Number(leasePeriodMonths) || null,
        numberOfMonths: monthsNum,
        // NONE is sent: left out, an edit would keep the old discount.
        discountType,
        discountAmount: discountType === "NONE" ? undefined : discountNum,
        termsAndConditions: termsAndConditions.trim() || undefined,
        additionalNotes: additionalNotes.trim() || undefined,
        notes: additionalNotes.trim() || undefined,
      };

      let savedLeaseId: string;

      if (isEdit && leaseId) {
        const occupancyPayload: Record<string, unknown> = {
          occupantType: isOwnerOccupied ? "OWNER" : "TENANT",
        };
        if (isOwnerOccupied) {
          const effectiveOwnerId =
            ownerId || unitAssignment?.assignment?.ownerId;
          if (effectiveOwnerId) occupancyPayload.ownerId = effectiveOwnerId;
          if (!assignmentLocked && occupancyType) {
            occupancyPayload.occupancyType = occupancyType;
          }
        } else {
          occupancyPayload.tenants = [{ tenantId, role: "PRIMARY" as const }];
          if (!assignmentLocked && ownerId && occupancyType) {
            occupancyPayload.ownerId = ownerId;
            occupancyPayload.occupancyType = occupancyType;
          }
        }
        const res = await apiFetch(`/api/v1/admin/leases/${leaseId}`, {
          method: "PUT",
          body: JSON.stringify({ ...shared, status, ...occupancyPayload }),
        });
        if (!res.success) {
          setErrors(apiFieldErrors(res.error));
          throw new Error(formatApiError(res.error) || "Failed to update lease");
        }
        savedLeaseId = leaseId;
      } else {
        const payload: Record<string, unknown> = {
          ...shared,
          status: "ACTIVE" as const,
          occupantType: isOwnerOccupied ? "OWNER" : "TENANT",
        };
        if (isOwnerOccupied) {
          const effectiveOwnerId =
            ownerId || unitAssignment?.assignment?.ownerId;
          if (effectiveOwnerId) payload.ownerId = effectiveOwnerId;
          if (!assignmentLocked && occupancyType) {
            payload.occupancyType = occupancyType;
          }
        } else {
          payload.tenants = [{ tenantId, role: "PRIMARY" as const }];
          if (!assignmentLocked && ownerId && occupancyType) {
            payload.ownerId = ownerId;
            payload.occupancyType = occupancyType;
          }
        }
        const res = await apiFetch<{ id: string }>(
          `/api/v1/admin/units/${unitId}/leases`,
          {
            method: "POST",
            body: JSON.stringify(payload),
          },
        );
        if (!res.success || !res.data?.id) {
          setErrors(apiFieldErrors(res.error));
          throw new Error(formatApiError(res.error) || "Failed to create lease");
        }
        savedLeaseId = res.data.id;
      }

      if (pendingAttachments.length > 0) {
        await uploadLeaseAttachments(savedLeaseId, pendingAttachments);
      }

      return { id: savedLeaseId, uploadedCount: pendingAttachments.length };
    },
    onSuccess: async ({ id, uploadedCount }) => {
      adminToast({
        title: isEdit ? "Lease updated" : "Lease created",
        description:
          uploadedCount > 0
            ? `Saved with ${uploadedCount} attachment${uploadedCount === 1 ? "" : "s"}.`
            : isEdit
              ? "Changes were saved successfully."
              : "The lease was saved and the apartment marked occupied.",
      });
      await invalidateLeaseRelatedCaches(queryClient);
      if (isEdit) {
        await queryClient.invalidateQueries({ queryKey: ["lease", id] });
        router.push(`/dashboard/admin/leases/${id}`);
      } else {
        router.push("/dashboard/admin/leases");
      }
    },
    onError: (e: Error) => {
      adminToast({
        title: isEdit ? "Could not update lease" : "Could not save lease",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const leaseLabel = lease ? formatLeaseLabelFromLease(lease) : "";

  return (
    <div className="min-h-screen bg-slate-50 pb-32">
      <div className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href={backHref}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                {isEdit ? "Edit lease" : "Create new lease"}
              </h1>
              <p className="text-xs text-slate-500">
                {isEdit
                  ? leaseLabel ||
                    `${lease?.unit.building ? `${lease.unit.building.name} · ` : ""}${lease?.unit.unitNumber}`
                  : "Set up a rental contract for an apartment"}
              </p>
            </div>
          </div>
          <div className="hidden items-center gap-2 md:flex">
            {isEdit && (
              <Button variant="outline" size="sm" className="border-slate-200" asChild>
                <Link href={`/dashboard/admin/leases/${leaseId}/manage`}>
                  Payments & schedules
                </Link>
              </Button>
            )}
            <Button variant="ghost" size="sm" asChild>
              <Link href={cancelHref}>Cancel</Link>
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-slate-900 hover:bg-slate-800"
              disabled={saveMutation.isPending}
              onClick={() => {
                if (validate()) saveMutation.mutate();
              }}
            >
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Save className="mr-2 h-4 w-4" />
                  {isEdit ? "Save changes" : "Save lease"}
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto grid max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[240px_1fr]">
        <aside className="hidden lg:block">
          <nav className="sticky top-24 space-y-1.5">
            {SECTIONS.map((s, i) => {
              const Icon = s.icon;
              return (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className="group flex items-start gap-3 rounded-lg border border-transparent px-3 py-2.5 text-sm text-slate-600 hover:border-slate-200 hover:bg-white"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-600 group-hover:bg-slate-900 group-hover:text-white">
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium text-slate-900">
                      {s.title}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {s.description}
                    </span>
                  </span>
                  <Icon className="ml-auto hidden h-4 w-4 shrink-0 text-slate-300 lg:block" />
                </a>
              );
            })}
          </nav>
        </aside>

        <div className="space-y-6">
        <Section
          id="property"
          step={1}
          title="Property information"
          description="Unit and billing frequency"
          icon={Home}
        >
          <div className="grid gap-5 md:grid-cols-2">
            <Field
              label="Billing every"
              htmlFor="billingPeriod"
              required
              hint={isAdmin ? BILLING_PERIOD_STANDARD_HINT[billingStandard] : undefined}
            >
              <div className="space-y-2">
                <Select
                  value={billingPreset}
                  onValueChange={(v) => {
                    setBillingPreset(v);
                    if (v === "CUSTOM") {
                      const n = Number(customMonths);
                      if (n >= 1 && n <= 120) setBillingPeriodMonths(n);
                    } else {
                      setBillingPeriodMonths(Number(v));
                    }
                  }}
                >
                  <SelectTrigger id="billingPeriod" className={baseInput}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BILLING_PERIOD_PRESETS.map((p) => (
                      <SelectItem key={p.value} value={String(p.value)}>
                        {p.label}
                      </SelectItem>
                    ))}
                    <SelectItem value="CUSTOM">Custom months</SelectItem>
                  </SelectContent>
                </Select>
                {billingPreset === "CUSTOM" && (
                  <Input
                    type="number"
                    min={1}
                    max={120}
                    placeholder="Months (1–120)"
                    value={customMonths}
                    onChange={(e) => {
                      setCustomMonths(e.target.value);
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n >= 1 && n <= 120) {
                        setBillingPeriodMonths(Math.floor(n));
                      }
                    }}
                    className={baseInput}
                  />
                )}
              </div>
            </Field>
            <Field
              label="Duration preset"
              hint="Only sets the end date from start — not used for outstanding or money"
            >
              <Select value={leasePeriodMonths} onValueChange={setLeasePeriodMonths}>
                <SelectTrigger className={baseInput}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEASE_PERIOD_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={String(o.value)}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="md:col-span-2">
              {isEdit && lease ? (
                <Field
                  label="Unit"
                  hint="Use Change apartment to move this lease to a vacant unit"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input
                      readOnly
                      value={`${lease.unit.building ? `${lease.unit.building.name} — ` : ""}${lease.unit.unitNumber}`}
                      className={cn(baseInput, "bg-slate-50 sm:flex-1")}
                    />
                    {lease.status !== "TERMINATED" &&
                      lease.status !== "CANCELLED" &&
                      lease.status !== "EXPIRED" && (
                        <Button
                          type="button"
                          variant="outline"
                          className="shrink-0 border-slate-200"
                          onClick={() => setChangeUnitOpen(true)}
                        >
                          Change apartment
                        </Button>
                      )}
                  </div>
                </Field>
              ) : (
                <Field
                  label="Unit"
                  htmlFor="unit"
                  required
                  hint="Only vacant apartments are shown"
                >
                  <SearchableSelect
                    id="unit"
                    value={unitId}
                    onValueChange={setUnitId}
                    options={unitOptions}
                    placeholder="Select Unit"
                    searchPlaceholder="Search apartment or unit…"
                    emptyText="No apartments found."
                    className={cn(
                      "border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-slate-900/10",
                      errors.unitId && "border-red-300",
                    )}
                  />
                  {errors.unitId && <p className="text-xs text-red-600">{errors.unitId}</p>}
                </Field>
              )}
            </div>
            {isEdit && (
              <Field label="Status" htmlFor="status">
                <Select value={status} onValueChange={(v) => setStatus(v as LeaseStatus)}>
                  <SelectTrigger id="status" className={baseInput}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEASE_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {LEASE_STATUS_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </div>
        </Section>

        <Section
          id="tenant"
          step={2}
          title="Occupant & ownership"
          description={
            isEdit
              ? "Tenant or owner-occupied; apartment is fixed on this lease"
              : "Tenant or owner-occupied; unit assignment may be locked"
          }
          icon={User}
        >
          <div className="mb-5 grid gap-5 md:grid-cols-2">
            <Field
              label="Unit owner"
              required={isOwnerRequired}
              hint={
                assignmentLocked
                  ? "Locked from Unit Assignment — change it there"
                  : isOwnerRequired
                    ? "Required when occupancy type is owner-occupied"
                    : "Optional unless occupancy is owner-occupied"
              }
            >
              {assignmentLocked && unitAssignment?.assignment ? (
                <Input
                  readOnly
                  value={`${unitAssignment.assignment.owner.name} (${unitAssignment.assignment.owner.email})`}
                  className={cn(baseInput, "bg-slate-50")}
                />
              ) : (
                <SearchableSelect
                  value={ownerId}
                  onValueChange={setOwnerId}
                  options={ownerOptions}
                  placeholder={
                    isOwnerRequired ? "Select owner" : "Select owner (optional)"
                  }
                  searchPlaceholder="Search owner…"
                  emptyText="No owners found."
                  className={cn(
                    "border-slate-200 bg-white",
                    errors.ownerId && "border-red-300",
                  )}
                />
              )}
              {errors.ownerId && (
                <p className="text-xs text-red-600">{errors.ownerId}</p>
              )}
            </Field>
            <Field
              label="Occupancy"
              required={!!ownerId && !assignmentLocked}
              hint="Rented to a tenant, or owner-occupied — the unit's occupancy follows this lease"
            >
              {(
                <Select
                  value={occupancyType || undefined}
                  onValueChange={(v) =>
                    setOccupancyType(v as "OWNER_OCCUPIED" | "RENTAL")
                  }
                >
                  <SelectTrigger
                    className={cn(
                      baseInput,
                      errors.occupancyType && "border-red-300",
                    )}
                  >
                    <SelectValue placeholder="Select occupancy" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="RENTAL">Rented</SelectItem>
                    <SelectItem value="OWNER_OCCUPIED">
                      Owner-occupied
                    </SelectItem>
                  </SelectContent>
                </Select>
              )}
              {errors.occupancyType && (
                <p className="text-xs text-red-600">{errors.occupancyType}</p>
              )}
            </Field>
          </div>
          {isOwnerOccupied ? (
            <Field
              label="Occupant"
              hint={`Owner-occupied: the unit owner is the occupant; rent and security deposit are ${formatCompanyMoney(0)}`}
            >
              <Input
                readOnly
                value={
                  owners.find((o) => o.id === ownerId)?.name ||
                  unitAssignment?.assignment?.owner.name ||
                  "Owner"
                }
                className={cn(baseInput, "bg-slate-50")}
              />
            </Field>
          ) : (
            <Field label="Select Tenant" htmlFor="tenant" required hint="Select tenant for this lease">
              <SearchableSelect
                id="tenant"
                value={tenantId}
                onValueChange={setTenantId}
                options={tenantOptions}
                placeholder="Select Tenant"
                searchPlaceholder="Search tenant by name…"
                emptyText="No tenants found."
                className={cn(
                  "border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-slate-900/10",
                  errors.tenantId && "border-red-300",
                )}
              />
              {errors.tenantId && <p className="text-xs text-red-600">{errors.tenantId}</p>}
            </Field>
          )}
        </Section>

        <Section
          id="terms"
          step={3}
          title="Lease term"
          description="Start, end, and renewal options"
          icon={CalendarRange}
        >
          <div className="grid gap-5 md:grid-cols-2">
            <Field
              label="Lease Start Date"
              htmlFor="startDate"
              required
              hint="First day of the lease. End date can be set below or left blank for open-ended."
            >
              <DateInput
                id="startDate"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={cn(baseInput, errors.startDate && "border-red-300")}
              />
            </Field>
            <Field
              label="Lease End Date"
              htmlFor="endDate"
              hint="Optional. Leave blank for open-ended lease."
            >
              <DateInput
                id="endDate"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={baseInput}
              />
            </Field>
            <Field label="Duration (Months)" hint="From lease dates or open-ended">
              <Input value={durationLabel} readOnly disabled className={cn(baseInput, "bg-slate-50")} />
            </Field>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3 md:col-span-2">
              <div>
                <Label>Renewal Terms</Label>
                <p className="text-xs text-slate-500">Automatically renew at end of term</p>
              </div>
              <Switch checked={autoRenew} onCheckedChange={setAutoRenew} />
            </div>
          </div>
        </Section>

        <Section
          id="rent"
          step={4}
          title="Rent & charges"
          description="Monthly rent, period rent, and discount"
          icon={CreditCard}
        >
          <div className="grid gap-5 md:grid-cols-2">
            <Field
              label="Monthly Rent"
              htmlFor="rent"
              required={!isOwnerOccupied}
              hint={
                isOwnerOccupied
                  ? `Owner-occupied: rent is ${formatCompanyMoney(0)}`
                  : isEdit
                    ? `Current: ${formatCurrency(lease?.rentAmount ?? 0)}`
                    : "Auto-filled from apartment"
              }
            >
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">{currencySymbol()}</span>
                <Input
                  id="rent"
                  type="number"
                  min={0}
                  step="0.01"
                  value={isOwnerOccupied ? "0" : rentAmount}
                  readOnly={isOwnerOccupied}
                  disabled={isOwnerOccupied}
                  onChange={(e) => setRentAmount(e.target.value)}
                  placeholder={
                    isEdit && lease
                      ? String(lease.rentAmount)
                      : "Enter monthly rent"
                  }
                  className={cn(
                    baseInput,
                    currencyInputPadding(),
                    isOwnerOccupied && "bg-slate-50",
                    errors.rentAmount && "border-red-300",
                  )}
                />
              </div>
            </Field>
            <Field
              label="Period rent"
              hint={`${billingPeriodLabel(billingPeriodMonths)} · ${billingPeriodMonths} × monthly`}
            >
              <Input
                value={formatCurrency(periodRent)}
                readOnly
                disabled
                className={cn(baseInput, "bg-slate-50 font-medium")}
              />
            </Field>
            <Field label="Discount Type">
              <Select value={discountType} onValueChange={setDiscountType}>
                <SelectTrigger className={cn(baseInput, errors.discountType && "border-red-300")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DISCOUNT_TYPES.map((d) => (
                    <SelectItem key={d.value} value={d.value}>
                      {d.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.discountType && <p className="text-xs text-red-600">{errors.discountType}</p>}
            </Field>
            {discountType !== "NONE" && (
              <Field label={discountType === "PERCENTAGE" ? "Discount %" : "Discount Amount"}>
                <Input
                  type="number"
                  min={0}
                  max={discountType === "PERCENTAGE" ? 100 : undefined}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className={cn(baseInput, errors.discountAmount && "border-red-300")}
                />
                {errors.discountAmount && <p className="text-xs text-red-600">{errors.discountAmount}</p>}
              </Field>
            )}
            {discountType !== "NONE" && (
              <Field
                label="Rent per month after discount"
                hint={
                  discountType === "FIXED"
                    ? monthsNum > 0
                      ? `Spread over ${monthsNum} months; none after that`
                      : "Enter an end date: a fixed discount is spread over the months of the lease"
                    : "Taken off every rent invoice"
                }
              >
                <Input
                  value={formatCurrency(chargedMonthly)}
                  readOnly
                  disabled
                  className={cn(baseInput, "bg-slate-50 font-medium")}
                />
              </Field>
            )}
            {discountType !== "NONE" && billingPeriodMonths > 1 && (
              <Field label="Period rent after discount" hint="The rent on each invoice">
                <Input
                  value={formatCurrency(chargedPeriod)}
                  readOnly
                  disabled
                  className={cn(baseInput, "bg-slate-50 font-medium")}
                />
              </Field>
            )}
          </div>
          {isEdit && discountType !== "NONE" && (
            <p className="mt-4 rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700">
              A change of discount counts for invoices not made yet. Invoices already made stay as they are.
            </p>
          )}
          {!isEdit && (
            <p className="mt-4 rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700">
              Saving this lease creates the contract and rent schedule only. Record payments later
              through Financial → Invoices.
            </p>
          )}
        </Section>

        <Section
          id="deposit"
          step={5}
          title="Security deposit"
          description="Held as guarantee against damages or unpaid rent"
          icon={Shield}
        >
          <Field
            label="Security Deposit Amount"
            hint={
              isOwnerOccupied
                ? `Owner-occupied: security deposit is ${formatCompanyMoney(0)}`
                : undefined
            }
          >
            <div className="relative max-w-xs">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">{currencySymbol()}</span>
              <Input
                type="number"
                min={0}
                value={isOwnerOccupied ? "0" : securityDeposit}
                readOnly={isOwnerOccupied}
                disabled={isOwnerOccupied}
                onChange={(e) => setSecurityDeposit(e.target.value)}
                className={cn(baseInput, currencyInputPadding(), isOwnerOccupied && "bg-slate-50")}
              />
            </div>
          </Field>
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Outstanding preview
            </p>
            <p className="mt-1 text-lg font-semibold text-slate-900">
              {formatCurrency(outstandingPreview)}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Period rent {formatCurrency(chargedPeriod)}
              {depositNum > 0
                ? ` + security deposit ${formatCurrency(depositNum)}`
                : ""}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Rent becomes due from the lease start date each billing period. Unpaid
              periods accumulate. Deposit stays outstanding until invoiced and paid.
            </p>
          </div>
        </Section>

        <Section
          id="estimate"
          step={6}
          title="Estimated contract value"
          description="Full-term reference only — not the same as outstanding"
          icon={CalendarRange}
        >
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Term months" hint="From start and end dates">
              <Input
                value={monthsNum > 0 ? `${monthsNum} Months` : "—"}
                readOnly
                disabled
                className={cn(baseInput, "bg-slate-50")}
              />
            </Field>
            <Field label="Subtotal (monthly × term)">
              <Input
                value={formatCurrency(subtotal)}
                readOnly
                disabled
                className={cn(baseInput, "bg-slate-50")}
              />
            </Field>
            <Field
              label="Estimated contract value"
              hint="Monthly × term months − discount + deposit (reference only)"
            >
              <Input
                value={formatCurrency(grandTotal)}
                readOnly
                disabled
                className={cn(baseInput, "bg-slate-50 font-semibold")}
              />
            </Field>
          </div>
        </Section>

        <Section
          id="legal"
          step={7}
          title="Legal & agreement"
          description="Terms and conditions for this lease"
          icon={Scale}
        >
          <Field
            label="Lease Terms & Conditions"
            hint="Enter all legal terms, conditions, and agreement clauses here."
          >
            <Textarea
              rows={5}
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              placeholder="Enter any specific terms and conditions for this lease"
              className="border-slate-200"
            />
          </Field>
        </Section>

        <Section
          id="attachments"
          step={8}
          title="Attachments & notes"
          description="Documents and any additional context"
          icon={Paperclip}
        >
          <div className="space-y-6">
            <Field
              label="Lease Documents"
              hint="Upload signed agreements, tenant ID copies, insurance, or other supporting files."
            >
              <LeaseAttachmentsSection
                pending={pendingAttachments}
                onPendingChange={setPendingAttachments}
                existing={existingDocuments}
                disabled={saveMutation.isPending}
              />
            </Field>
            <Field label="Additional Notes">
              <Textarea
                rows={3}
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="Enter any additional notes or special instructions about this lease"
                className="border-slate-200"
              />
            </Field>
          </div>
        </Section>

          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-4 md:px-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                {isEdit
                  ? "Your changes are saved when you click Save changes."
                  : "Unit will be marked occupied once the lease is created."}
              </p>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  variant="outline"
                  className="border-slate-200"
                  asChild
                >
                  <Link href={cancelHref}>Cancel</Link>
                </Button>
                <Button
                  type="button"
                  className="bg-slate-900 hover:bg-slate-800"
                  disabled={saveMutation.isPending}
                  onClick={() => {
                    if (validate()) saveMutation.mutate();
                  }}
                >
                  {saveMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {pendingAttachments.length > 0
                        ? "Saving & uploading…"
                        : "Saving…"}
                    </>
                  ) : (
                    <>
                      <Save className="mr-2 h-4 w-4" />
                      {isEdit ? "Save changes" : "Save lease"}
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {isEdit && lease && (
        <ChangeUnitDialog
          lease={lease}
          open={changeUnitOpen}
          onOpenChange={setChangeUnitOpen}
        />
      )}
    </div>
  );
}
