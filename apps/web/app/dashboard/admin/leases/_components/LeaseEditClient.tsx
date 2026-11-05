"use client";

import { ChangeEvent, useEffect, useState } from "react";
import Link from "@/lib/portal-link";
import { useParams, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  FileText,
  Home,
  Plus,
  Trash2,
  UploadCloud,
  Pencil,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type {
  LeaseDetailResponse,
  LeaseStatus,
  LeaseTenantRow,
  RentScheduleRow,
} from "./types";
import {
  BILLING_PERIOD_PRESETS,
  LEASE_STATUSES,
  LEASE_STATUS_LABELS,
  RENT_SCHEDULE_STATUS_LABELS,
  LEASE_TENANT_ROLE_LABELS,
  LEASE_TENANT_ROLES,
  billingPeriodLabel,
  formatCurrency,
  formatDate,
  leaseRecordPaymentHref,
  paymentFrequencyFromMonths,
  resolveBillingPeriodMonths,
  type LeaseTenantRole,
} from "./types";
import { ScheduleTable } from "./ScheduleTable";
import { AddScheduleDialog } from "./AddScheduleDialog";
import { RegenerateScheduleDialog } from "./RegenerateScheduleDialog";
import { PaymentTable } from "./PaymentTable";
import type { TenantRow } from "../../tenants/_components/types";
import { formatLeaseLabelFromLease } from "@/lib/lease-display";
import { tenantDisplayEmail, tenantDisplayName } from "@/lib/tenant-display";
import { getActiveCurrency } from "@/lib/money";
import { currencySymbol } from "@/lib/money";
import { DateInput } from "@/components/ui/date-input";

const DOC_TYPES = [
  "OTHER",
  "IDENTITY_CARD",
  "INSURANCE",
  "TAX_CERTIFICATE",
  "LICENSE",
  "REGISTRATION",
] as const;

const VALID_TABS = [
  "overview",
  "tenants",
  "schedules",
  "payments",
  "documents",
] as const;
type TabId = (typeof VALID_TABS)[number];

export function LeaseEditClient() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = params?.id as string;
  const queryClient = useQueryClient();

  const tabParam = searchParams.get("tab") || "overview";
  const activeTab: TabId = VALID_TABS.includes(tabParam as TabId)
    ? (tabParam as TabId)
    : "overview";

  const setTab = (t: string) => {
    const sp = new URLSearchParams(searchParams.toString());
    sp.set("tab", t);
    router.replace(`?${sp.toString()}`, { scroll: false });
  };

  const { data, isLoading, error } = useQuery({
    queryKey: ["lease", id],
    queryFn: async () => {
      const res = await apiFetch<LeaseDetailResponse>(
        `/api/v1/admin/leases/${id}`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Lease not found");
      }
      return res.data;
    },
    enabled: !!id,
    staleTime: 60_000,
  });

  const { data: schedules = [] } = useQuery({
    queryKey: ["lease", id, "schedules"],
    queryFn: async () => {
      const res = await apiFetch<RentScheduleRow[]>(
        `/api/v1/admin/leases/${id}/schedules`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load schedules");
      }
      return res.data || [];
    },
    enabled: !!id,
    staleTime: 30_000,
  });

  const lease = data?.lease;
  const currency = getActiveCurrency(); // Company currency

  const [contractNumber, setContractNumber] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [rentAmount, setRentAmount] = useState("");
  const [billingPeriodMonths, setBillingPeriodMonths] = useState(1);
  const [billingPreset, setBillingPreset] = useState("1");
  const [customMonths, setCustomMonths] = useState("");
  const [billingDay, setBillingDay] = useState("");
  const [securityDeposit, setSecurityDeposit] = useState("");
  const [cur, setCur] = useState(getActiveCurrency());
  const [status, setStatus] = useState<LeaseStatus>("PENDING");
  const [isHistorical, setIsHistorical] = useState(false);
  const [notes, setNotes] = useState("");
  const [terminationReason, setTerminationReason] = useState("");
  const [overviewErrors, setOverviewErrors] = useState<Record<string, string>>(
    {},
  );

  useEffect(() => {
    if (!lease) return;
    setContractNumber(lease.contractNumber || "");
    setStartDate(lease.startDate.slice(0, 10));
    setEndDate(lease.endDate ? lease.endDate.slice(0, 10) : "");
    setRentAmount(String(lease.rentAmount));
    const months = resolveBillingPeriodMonths(
      lease.billingPeriodMonths,
      lease.paymentFrequency,
    );
    setBillingPeriodMonths(months);
    const isPreset = BILLING_PERIOD_PRESETS.some((p) => p.value === months);
    setBillingPreset(isPreset ? String(months) : "CUSTOM");
    setCustomMonths(isPreset ? "" : String(months));
    setBillingDay(lease.billingDay != null ? String(lease.billingDay) : "");
    setSecurityDeposit(
      lease.securityDeposit != null ? String(lease.securityDeposit) : "",
    );
    setCur(getActiveCurrency());
    setStatus(lease.status);
    setIsHistorical(lease.isHistorical);
    setNotes(lease.notes || "");
    setTerminationReason(lease.terminationReason || "");
  }, [lease]);

  const updateLeaseMutation = useMutation({
    mutationFn: async () => {
      if (!lease) throw new Error("Missing lease");
      const err: Record<string, string> = {};
      if (status === "TERMINATED" && !terminationReason.trim()) {
        err.terminationReason = "Required when status is Terminated";
      }
      setOverviewErrors(err);
      if (Object.keys(err).length) throw new Error("Validation");

      const body: Record<string, unknown> = {
        contractNumber: contractNumber.trim() || null,
        startDate: new Date(startDate).toISOString(),
        endDate: endDate.trim() ? new Date(endDate).toISOString() : null,
        rentAmount: Number(rentAmount),
        billingPeriodMonths,
        paymentFrequency: paymentFrequencyFromMonths(billingPeriodMonths),
        billingDay: billingDay.trim() ? Number(billingDay) : null,
        securityDeposit: securityDeposit.trim()
          ? Number(securityDeposit)
          : null,
        currency: cur.trim() || getActiveCurrency(),
        status,
        isHistorical,
        notes: notes.trim() || null,
        terminationReason:
          status === "TERMINATED" ? terminationReason.trim() : null,
      };

      const res = await apiFetch(`/api/v1/admin/leases/${id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Update failed");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Lease updated" });
      await invalidateLeaseRelatedCaches(queryClient);
    },
    onError: (e: Error) => {
      if (e.message === "Validation") return;
      adminToast({
        title: "Update failed",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const [addSchedOpen, setAddSchedOpen] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);

  const [addLtOpen, setAddLtOpen] = useState(false);
  const [ltSearch, setLtSearch] = useState("");
  const [ltTenantId, setLtTenantId] = useState("");
  const [ltRole, setLtRole] = useState<LeaseTenantRole>("CO_TENANT");
  const [ltStart, setLtStart] = useState("");
  const [ltEnd, setLtEnd] = useState("");

  const { data: tenantSearchRows = [] } = useQuery({
    queryKey: ["tenants", "lease-add", ltSearch],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("limit", "30");
      if (ltSearch.trim()) params.set("search", ltSearch.trim());
      const res = await apiFetch<TenantRow[]>(
        `/api/v1/admin/tenants?${params.toString()}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed");
      }
      return res.data || [];
    },
    enabled: addLtOpen,
    staleTime: 30_000,
  });

  const addLtMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/leases/${id}/lease-tenants`, {
        method: "POST",
        body: JSON.stringify({
          tenantId: ltTenantId,
          role: ltRole,
          startDate: ltStart ? new Date(ltStart).toISOString() : null,
          endDate: ltEnd ? new Date(ltEnd).toISOString() : null,
        }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to add");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Tenant added to lease" });
      setAddLtOpen(false);
      setLtTenantId("");
      setLtSearch("");
      await invalidateLeaseRelatedCaches(queryClient);
    },
    onError: (e: Error) => {
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const [editLt, setEditLt] = useState<LeaseTenantRow | null>(null);
  const [editLtRole, setEditLtRole] = useState<LeaseTenantRole>("CO_TENANT");
  const [editLtStart, setEditLtStart] = useState("");
  const [editLtEnd, setEditLtEnd] = useState("");
  const [editLtActive, setEditLtActive] = useState(true);

  const updateLtMutation = useMutation({
    mutationFn: async () => {
      if (!editLt) return;
      const res = await apiFetch(
        `/api/v1/admin/lease-tenants/${editLt.id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            role: editLtRole,
            startDate: editLtStart ? new Date(editLtStart).toISOString() : null,
            endDate: editLtEnd ? new Date(editLtEnd).toISOString() : null,
            isActive: editLtActive,
          }),
        },
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Update failed");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Updated" });
      setEditLt(null);
      await invalidateLeaseRelatedCaches(queryClient);
    },
    onError: (e: Error) => {
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const [delLtId, setDelLtId] = useState<string | null>(null);
  const delLtMutation = useMutation({
    mutationFn: async (ltId: string) => {
      const res = await apiFetch(`/api/v1/admin/lease-tenants/${ltId}`, {
        method: "DELETE",
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Delete failed");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Removed from lease" });
      setDelLtId(null);
      await invalidateLeaseRelatedCaches(queryClient);
    },
    onError: (e: Error) => {
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const [docName, setDocName] = useState("");
  const [docType, setDocType] = useState("OTHER");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docUploading, setDocUploading] = useState(false);

  async function uploadLeaseDoc() {
    if (!docFile) {
      adminToast({ title: "Choose a file", variant: "destructive" });
      return;
    }
    setDocUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", docFile);
      fd.append("name", docName.trim() || docFile.name);
      fd.append("documentType", docType);
      fd.append("description", "");
      fd.append("isRequired", "false");
      const res = await apiFetch(`/api/v1/admin/leases/${id}/documents`, {
        method: "POST",
        body: fd,
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Upload failed");
      }
      adminToast({ title: "Document uploaded" });
      setDocFile(null);
      setDocName("");
      await invalidateLeaseRelatedCaches(queryClient);
    } catch (e) {
      adminToast({
        title: "Upload failed",
        description: e instanceof Error ? e.message : "Error",
        variant: "destructive",
      });
    } finally {
      setDocUploading(false);
    }
  }

  function onDocPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setDocFile(f || null);
    if (f && !docName) setDocName(f.name);
  }

  function openEditLt(row: LeaseTenantRow) {
    setEditLt(row);
    setEditLtRole(row.role);
    setEditLtStart(row.startDate ? row.startDate.slice(0, 10) : "");
    setEditLtEnd(row.endDate ? row.endDate.slice(0, 10) : "");
    setEditLtActive(row.isActive);
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-rose-200 bg-white p-8">
        <p className="text-rose-700">
          {error instanceof Error ? error.message : "Error"}
        </p>
        <Button asChild className="mt-4" variant="outline">
          <Link href="/dashboard/admin/leases">Back</Link>
        </Button>
      </div>
    );
  }

  if (isLoading || !data || !lease) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-4">
        <div className="h-12 animate-pulse rounded bg-slate-100" />
        <div className="h-64 animate-pulse rounded-xl bg-slate-100" />
      </div>
    );
  }

  const summary = data.scheduleSummary;
  const payments = data.recentPayments ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/dashboard/admin/leases" className="gap-2">
            <ArrowLeft className="h-4 w-4" />
            Leases
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href={`/dashboard/admin/leases/${lease.id}/edit`}>
            Edit lease details
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href={`/dashboard/admin/leases/${lease.id}`}>View details</Link>
        </Button>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white/90 p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-slate-900">
              {formatLeaseLabelFromLease(lease)}
            </h1>
            <div className="mt-1 flex items-center gap-2 text-sm text-slate-600">
              <Home className="h-4 w-4" />
              {lease.unit.building.name} · {lease.unit.unitNumber}
              {lease.contractNumber ? (
                <span className="text-slate-400">· {lease.contractNumber}</span>
              ) : null}
            </div>
          </div>
          <div className="text-right text-sm">
            <div className="font-semibold text-slate-900">
              Outstanding: {formatCurrency(data.outstandingBalance, currency)}
            </div>
            <div className="text-xs text-slate-500">Across all schedules</div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {Object.entries(summary).map(([k, v]) => (
            <span
              key={k}
              className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
            >
              {(RENT_SCHEDULE_STATUS_LABELS as Record<string, string>)[k] ||
                k}
              : {v}
            </span>
          ))}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setTab} className="space-y-6">
        <TabsList className="flex flex-wrap h-auto gap-1">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="tenants">Tenants</TabsTrigger>
          <TabsTrigger value="schedules">Schedules</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <Card>
            <CardHeader>
              <CardTitle>Lease terms & status</CardTitle>
              <CardDescription>
                Update contract details and transition lifecycle status.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label>Contract number</Label>
                  <Input
                    value={contractNumber}
                    onChange={(e) => setContractNumber(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label required>Start date</Label>
                  <DateInput
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>End date</Label>
                  <DateInput
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label required>Rent amount</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={rentAmount}
                    onChange={(e) => setRentAmount(e.target.value)}
                    placeholder={
                      lease ? String(lease.rentAmount) : "Enter rent amount"
                    }
                  />
                  {lease ? (
                    <p className="text-xs text-slate-500">
                      Current:{" "}
                      {formatCurrency(lease.rentAmount, currency)}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label required>Currency</Label>
                  <Input
                    value={`${cur} (${currencySymbol(cur)})`}
                    readOnly
                    tabIndex={-1}
                    className="cursor-default bg-slate-50 text-slate-600"
                  />
                  <p className="text-xs text-slate-500">
                    Set by the Company profile.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label required>Billing every</Label>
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
                    <SelectTrigger>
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
                    />
                  )}
                  <p className="text-xs text-slate-500">
                    {billingPeriodLabel(billingPeriodMonths)}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label required>Billing day</Label>
                  <Input
                    type="number"
                    min={1}
                    max={28}
                    value={billingDay}
                    onChange={(e) => setBillingDay(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Security deposit</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={securityDeposit}
                    onChange={(e) => setSecurityDeposit(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label required>Status</Label>
                  <Select
                    value={status}
                    onValueChange={(v) => setStatus(v as LeaseStatus)}
                  >
                    <SelectTrigger>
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
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3 sm:col-span-2">
                  <div>
                    <Label>Historical</Label>
                    <p className="text-xs text-slate-500">
                      For archived / migrated agreements.
                    </p>
                  </div>
                  <Switch
                    checked={isHistorical}
                    onCheckedChange={setIsHistorical}
                  />
                </div>
                {status === "TERMINATED" ? (
                  <div className="space-y-2 sm:col-span-2">
                    <Label required>Termination reason</Label>
                    <Textarea
                      rows={2}
                      value={terminationReason}
                      onChange={(e) => setTerminationReason(e.target.value)}
                    />
                    {overviewErrors.terminationReason ? (
                      <p className="text-sm text-rose-600">
                        {overviewErrors.terminationReason}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <div className="space-y-2 sm:col-span-2">
                  <Label>Notes</Label>
                  <Textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
              </div>
              <Button
                type="button"
                disabled={updateLeaseMutation.isPending}
                onClick={() => updateLeaseMutation.mutate()}
              >
                {updateLeaseMutation.isPending ? "Saving…" : "Save changes"}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="tenants" className="space-y-4">
          <div className="flex justify-end">
            <Button type="button" onClick={() => setAddLtOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Add tenant
            </Button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Tenant</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Start</th>
                  <th className="px-3 py-2">End</th>
                  <th className="px-3 py-2">Active</th>
                  <th className="px-3 py-2 w-24" />
                </tr>
              </thead>
              <tbody>
                {lease.tenants.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">
                      <div className="font-medium">
                        {tenantDisplayName(row.tenant)}
                      </div>
                      <div className="text-xs text-slate-500">
                        {tenantDisplayEmail(row.tenant)}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {LEASE_TENANT_ROLE_LABELS[row.role]}
                    </td>
                    <td className="px-3 py-2">
                      {formatDate(row.startDate)}
                    </td>
                    <td className="px-3 py-2">{formatDate(row.endDate)}</td>
                    <td className="px-3 py-2">
                      {row.isActive ? "Yes" : "No"}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => openEditLt(row)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {row.role !== "PRIMARY" ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-rose-600"
                            onClick={() => setDelLtId(row.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Dialog open={addLtOpen} onOpenChange={setAddLtOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add tenant to lease</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 py-2">
                <Input
                  placeholder="Search tenant…"
                  value={ltSearch}
                  onChange={(e) => setLtSearch(e.target.value)}
                />
                <div className="max-h-40 overflow-y-auto rounded border">
                  {tenantSearchRows.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`block w-full border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-violet-50 ${ltTenantId === t.id ? "bg-violet-100" : ""
                        }`}
                      onClick={() => setLtTenantId(t.id)}
                    >
                      {tenantDisplayName(t)} ({tenantDisplayEmail(t)})
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  <Label>Role</Label>
                  <Select
                    value={ltRole}
                    onValueChange={(v) => setLtRole(v as LeaseTenantRole)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LEASE_TENANT_ROLES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {LEASE_TENANT_ROLE_LABELS[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label>Start</Label>
                    <DateInput
                      value={ltStart}
                      onChange={(e) => setLtStart(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label>End</Label>
                    <DateInput
                      value={ltEnd}
                      onChange={(e) => setLtEnd(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setAddLtOpen(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={!ltTenantId || addLtMutation.isPending}
                  onClick={() => addLtMutation.mutate()}
                >
                  Add
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={!!editLt} onOpenChange={() => setEditLt(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Edit lease tenant</DialogTitle>
              </DialogHeader>
              {editLt ? (
                <div className="space-y-3 py-2">
                  <p className="text-sm text-slate-600">
                    {tenantDisplayName(editLt.tenant)}
                  </p>
                  <div className="space-y-2">
                    <Label>Role</Label>
                    <Select
                      value={editLtRole}
                      onValueChange={(v) =>
                        setEditLtRole(v as LeaseTenantRole)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {LEASE_TENANT_ROLES.map((r) => (
                          <SelectItem key={r} value={r}>
                            {LEASE_TENANT_ROLE_LABELS[r]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label>Start</Label>
                      <DateInput
                        value={editLtStart}
                        onChange={(e) => setEditLtStart(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>End</Label>
                      <DateInput
                        value={editLtEnd}
                        onChange={(e) => setEditLtEnd(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between rounded border p-3">
                    <Label>Active on lease</Label>
                    <Switch
                      checked={editLtActive}
                      onCheckedChange={setEditLtActive}
                    />
                  </div>
                </div>
              ) : null}
              <DialogFooter>
                <Button variant="outline" onClick={() => setEditLt(null)}>
                  Cancel
                </Button>
                <Button
                  disabled={updateLtMutation.isPending}
                  onClick={() => updateLtMutation.mutate()}
                >
                  Save
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <AlertDialog open={!!delLtId} onOpenChange={() => setDelLtId(null)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove tenant from lease?</AlertDialogTitle>
                <AlertDialogDescription>
                  Cannot remove the PRIMARY tenant.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="flex gap-2">
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-red-600 hover:bg-red-700"
                  onClick={() => delLtId && delLtMutation.mutate(delLtId)}
                >
                  Remove
                </AlertDialogAction>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        </TabsContent>

        <TabsContent value="schedules" className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => setAddSchedOpen(true)}>
              Add schedule
            </Button>
            <Button type="button" variant="outline" onClick={() => setRegenOpen(true)}>
              Regenerate schedules
            </Button>
          </div>
          <ScheduleTable leaseId={id} currency={currency} rows={schedules} />
          <AddScheduleDialog
            leaseId={id}
            open={addSchedOpen}
            onOpenChange={setAddSchedOpen}
          />
          <RegenerateScheduleDialog
            leaseId={id}
            open={regenOpen}
            onOpenChange={setRegenOpen}
          />
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500">
              Payments are recorded against this lease&apos;s invoices.
            </p>
            <Button asChild>
              <Link href={leaseRecordPaymentHref(schedules)}>Record payment</Link>
            </Button>
          </div>
          <PaymentTable currency={currency} rows={payments} />
        </TabsContent>

        <TabsContent value="documents" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                Upload
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Name</Label>
                  <Input
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Type</Label>
                  <Select value={docType} onValueChange={setDocType}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DOC_TYPES.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Input type="file" onChange={onDocPick} />
                <Button
                  type="button"
                  disabled={docUploading || !docFile}
                  onClick={uploadLeaseDoc}
                >
                  <UploadCloud className="mr-2 h-4 w-4" />
                  {docUploading ? "Uploading…" : "Upload"}
                </Button>
              </div>
            </CardContent>
          </Card>
          <div className="rounded-xl border border-slate-200 bg-white">
            {data.documents.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No documents.</p>
            ) : (
              <ul className="divide-y">
                {data.documents.map((d) => (
                  <li
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <div className="font-medium">{d.name}</div>
                      <div className="text-xs text-slate-500">
                        {d.type} · {formatDate(d.uploadedAt)}
                      </div>
                    </div>
                    {d.url ? (
                      <Button variant="outline" size="sm" asChild>
                        <a href={d.url} target="_blank" rel="noreferrer">
                          View
                        </a>
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
