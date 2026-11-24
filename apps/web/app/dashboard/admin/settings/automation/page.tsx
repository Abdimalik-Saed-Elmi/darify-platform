"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { useConfirmDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  RadioGroup,
  RadioGroupItem,
} from "@/components/ui/radio-group";
import { Play, Plus, X } from "lucide-react";

type AutomationSettings = {
  automationEnabled: boolean;
  rentReminderDays: number[];
  leaseExpiryReminderDays: number[];
  maintenanceIdleHours: number;
  emailChannelEnabled: boolean;
  smsChannelEnabled: boolean;
  autoInvoiceEnabled: boolean;
  autoInvoiceDayOfMonth: number;
  autoInvoiceHour: number;
  billingPeriodStandard: "LEASE_MONTHS" | "CALENDAR";
  /** Day of the invoice month (1–28) tenant invoices are due on by default. */
  invoiceDueDay: number;
  timezone: string;
};

type JobRunSummary = {
  jobName: string;
  startedAt: string;
  finishedAt: string;
  companiesProcessed: number;
  itemsAffected: number;
  errors: string[];
};

type JobsResponse = {
  jobs: { name: string; lastRun: JobRunSummary | null }[];
  available: string[];
};

function DayChipEditor({
  label,
  values,
  onChange,
  maxHint,
}: {
  label: string;
  values: number[];
  onChange: (next: number[]) => void;
  maxHint: string;
}) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const n = Number(draft);
    if (!Number.isFinite(n)) return;
    const v = Math.floor(n);
    if (v < 0) return;
    const next = [...new Set([...values, v])].sort((a, b) => b - a);
    onChange(next);
    setDraft("");
  };

  const remove = (x: number) => {
    onChange(values.filter((d) => d !== x));
  };

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <p className="text-xs text-slate-500">{maxHint}</p>
      <div className="flex flex-wrap gap-2">
        {values.map((d) => (
          <Badge
            key={d}
            variant="secondary"
            className="gap-1 pr-1 font-normal"
          >
            {d} days
            <button
              type="button"
              className="rounded p-0.5 hover:bg-slate-200"
              onClick={() => remove(d)}
              aria-label={`Remove ${d}`}
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
      </div>
      <div className="flex max-w-xs gap-2">
        <Input
          type="number"
          min={0}
          placeholder="Days before"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
        />
        <Button type="button" variant="outline" size="icon" onClick={add}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export default function AutomationSettingsPage() {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["admin-automation-settings"],
    queryFn: async () => {
      const res = await apiFetch<AutomationSettings>(
        "/api/v1/admin/settings/automation",
      );
      if (!res.success || !res.data) {
        throw new Error(
          formatApiError(res.error) || "Failed to load automation settings",
        );
      }
      return res.data;
    },
  });

  const [form, setForm] = useState<AutomationSettings | null>(null);

  useEffect(() => {
    if (data) {
      setForm({
        ...data,
        autoInvoiceEnabled: data.autoInvoiceEnabled ?? false,
        autoInvoiceDayOfMonth: data.autoInvoiceDayOfMonth ?? 1,
        autoInvoiceHour: data.autoInvoiceHour ?? 2,
        billingPeriodStandard: data.billingPeriodStandard ?? "LEASE_MONTHS",
        invoiceDueDay: data.invoiceDueDay ?? 5,
        timezone: data.timezone ?? "UTC",
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: async (body: Partial<AutomationSettings>) => {
      const res = await apiFetch<AutomationSettings>(
        "/api/v1/admin/settings/automation",
        { method: "PUT", body: JSON.stringify(body) },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Save failed");
      }
      return res.data;
    },
    onSuccess: (d) => {
      setForm(d);
      queryClient.setQueryData(["admin-automation-settings"], d);
      adminToast({ title: "Saved", description: "Automation settings updated." });
    },
    onError: (e: Error) => {
      adminToast({
        variant: "destructive",
        title: "Error",
        description: e.message,
      });
    },
  });

  const jobsQuery = useQuery({
    queryKey: ["admin-automation-jobs"],
    queryFn: async () => {
      const res = await apiFetch<JobsResponse>("/api/v1/admin/automation/jobs");
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load jobs");
      }
      return res.data;
    },
    refetchInterval: 30_000,
  });

  const runJob = useMutation({
    mutationFn: async (jobName: string) => {
      const res = await apiFetch<JobRunSummary>(
        `/api/v1/admin/automation/run/${encodeURIComponent(jobName)}`,
        { method: "POST", body: JSON.stringify({}) },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || res.message || "Run failed");
      }
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-automation-jobs"] });
      adminToast({ title: "Job finished", description: "See summary in the log table." });
    },
    onError: (e: Error) => {
      adminToast({
        variant: "destructive",
        title: "Job error",
        description: e.message,
      });
    },
  });

  const dirty = useMemo(() => {
    if (!data || !form) return false;
    return JSON.stringify(data) !== JSON.stringify(form);
  }, [data, form]);

  if (isLoading || !form) {
    return (
      <div className="space-y-4 p-4 md:p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <p className="p-8 text-red-600">
        {(error as Error).message || "Could not load settings"}
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-4 md:p-8">
      <div>
        <p className="text-sm font-medium text-slate-500">Administration</p>
        <h1 className="text-2xl font-black text-slate-900">Automation</h1>
        <p className="mt-1 text-sm text-slate-600">
          Scheduled reminders, channels, and manual job runs for your company.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Company automation</CardTitle>
          <CardDescription>
            Jobs run hourly (UTC cron) when automation is enabled. Per-company
            schedules (like monthly invoices) use your company timezone.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
            <div>
              <Label htmlFor="automation-on">Automation enabled</Label>
              <p className="text-xs text-slate-500">
                When off, cron jobs and manual runs no-op for this company.
              </p>
            </div>
            <Switch
              id="automation-on"
              checked={form.automationEnabled}
              onCheckedChange={(automationEnabled) =>
                setForm((f) => (f ? { ...f, automationEnabled } : f))
              }
            />
          </div>

          <div className="space-y-4 rounded-lg border p-4">
            <div>
              <Label>Billing period standard</Label>
              <p className="mt-1 text-xs text-slate-500">
                Controls how rent schedules and invoice date suggestions align
                periods for all leases.
              </p>
            </div>
            <RadioGroup
              value={form.billingPeriodStandard}
              onValueChange={(v) =>
                setForm((f) =>
                  f
                    ? {
                        ...f,
                        billingPeriodStandard: v as
                          | "LEASE_MONTHS"
                          | "CALENDAR",
                      }
                    : f,
                )
              }
              className="space-y-3"
            >
              <label
                htmlFor="billing-lease-months"
                className="flex cursor-pointer gap-3 rounded-md border border-slate-200 p-3 hover:bg-slate-50"
              >
                <RadioGroupItem
                  value="LEASE_MONTHS"
                  id="billing-lease-months"
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-medium text-slate-900">
                    Lease months (default)
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Periods follow the lease start date (e.g. every 3 months from
                    5 Aug → 5 Nov).
                  </span>
                </span>
              </label>
              <label
                htmlFor="billing-calendar"
                className="flex cursor-pointer gap-3 rounded-md border border-slate-200 p-3 hover:bg-slate-50"
              >
                <RadioGroupItem
                  value="CALENDAR"
                  id="billing-calendar"
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-medium text-slate-900">
                    Calendar
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Periods follow the common calendar (e.g. quarterly Jul
                    1–Sep 30; due not before lease start).
                  </span>
                </span>
              </label>
            </RadioGroup>
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <Label htmlFor="invoice-due-day">Invoice due day</Label>
              <p className="text-xs text-slate-500">
                Every tenant invoice is due on this day of its month by default
                (never before the lease starts). Staff can still change the due
                date on an invoice.
              </p>
              <Select
                value={String(form.invoiceDueDay)}
                onValueChange={(v) =>
                  setForm((f) => (f ? { ...f, invoiceDueDay: Number(v) } : f))
                }
              >
                <SelectTrigger id="invoice-due-day" className="max-w-xs">
                  <SelectValue placeholder="Day" />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {d}
                      {d === 5 ? " (default)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-4 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="auto-invoice-on">Monthly auto-invoices</Label>
                <p className="text-xs text-slate-500">
                  Create invoices from unpaid rent schedules due this month or
                  earlier. Times use company timezone ({form.timezone || "UTC"}
                  ).
                </p>
              </div>
              <Switch
                id="auto-invoice-on"
                checked={form.autoInvoiceEnabled}
                onCheckedChange={(autoInvoiceEnabled) =>
                  setForm((f) => (f ? { ...f, autoInvoiceEnabled } : f))
                }
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Day of month</Label>
                <Select
                  value={String(form.autoInvoiceDayOfMonth)}
                  onValueChange={(v) =>
                    setForm((f) =>
                      f
                        ? { ...f, autoInvoiceDayOfMonth: Number(v) }
                        : f,
                    )
                  }
                >
                  <SelectTrigger className="max-w-xs">
                    <SelectValue placeholder="Day" />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Hour (0–23)</Label>
                <Select
                  value={String(form.autoInvoiceHour)}
                  onValueChange={(v) =>
                    setForm((f) =>
                      f ? { ...f, autoInvoiceHour: Number(v) } : f,
                    )
                  }
                >
                  <SelectTrigger className="max-w-xs">
                    <SelectValue placeholder="Hour" />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 24 }, (_, i) => i).map((h) => (
                      <SelectItem key={h} value={String(h)}>
                        {String(h).padStart(2, "0")}:00
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
            <div>
              <Label htmlFor="email-ch">Email channel</Label>
              <p className="text-xs text-slate-500">
                Automated Reminders and alerts are sent by email via the
                company&apos;s Resend email integration.
              </p>
            </div>
            <Switch
              id="email-ch"
              checked={form.emailChannelEnabled}
              onCheckedChange={(emailChannelEnabled) =>
                setForm((f) => (f ? { ...f, emailChannelEnabled } : f))
              }
            />
          </div>

          <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
            <div>
              <Label htmlFor="sms-ch">SMS channel</Label>
              <p className="text-xs text-slate-500">
                Automated Reminders and alerts are sent by SMS via the
                company&apos;s SMS (Hormuud) integration.
              </p>
            </div>
            <Switch
              id="sms-ch"
              checked={form.smsChannelEnabled}
              onCheckedChange={(smsChannelEnabled) =>
                setForm((f) => (f ? { ...f, smsChannelEnabled } : f))
              }
            />
          </div>

          <DayChipEditor
            label="Rent reminder days"
            values={form.rentReminderDays}
            onChange={(rentReminderDays) =>
              setForm((f) => (f ? { ...f, rentReminderDays } : f))
            }
            maxHint="Send tenants a Reminder this many days before the due date (0 = due date)."
          />

          <DayChipEditor
            label="Lease expiry reminder days"
            values={form.leaseExpiryReminderDays}
            onChange={(leaseExpiryReminderDays) =>
              setForm((f) => (f ? { ...f, leaseExpiryReminderDays } : f))
            }
            maxHint="Remind before lease end (larger values first)."
          />

          <div className="space-y-2">
            <Label htmlFor="idle-h">Maintenance idle (hours)</Label>
            <p className="text-xs text-slate-500">
              Open or in-progress requests with no updates longer than this get
              an idle alert.
            </p>
            <Input
              id="idle-h"
              type="number"
              min={1}
              className="max-w-xs"
              value={form.maintenanceIdleHours}
              onChange={(e) => {
                const n = Number(e.target.value);
                setForm((f) =>
                  f ? { ...f, maintenanceIdleHours: Number.isFinite(n) ? n : f.maintenanceIdleHours } : f,
                );
              }}
            />
          </div>

          <Button
            type="button"
            disabled={!dirty || save.isPending}
            onClick={() => save.mutate(form)}
          >
            {save.isPending ? "Saving…" : "Save changes"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Run jobs now</CardTitle>
          <CardDescription>
            Executes the same handlers as the scheduler for this company.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {(jobsQuery.data?.available ?? []).map((name) => (
            <Button
              key={name}
              type="button"
              variant="outline"
              size="sm"
              disabled={runJob.isPending}
              onClick={async () => {
                const ok = await confirm({
                  description: (
                    <>
                      <p>
                        Run automation job{" "}
                        <span className="font-mono font-semibold text-slate-900">
                          {name}
                        </span>{" "}
                        now?
                      </p>
                      <p className="text-xs text-slate-500">
                        This may send reminders or generate invoices for your
                        company.
                      </p>
                    </>
                  ),
                  confirmLabel: "Yes, run job",
                  tone: "warning",
                });
                if (ok) runJob.mutate(name);
              }}
            >
              <Play className="mr-1 h-3 w-3" />
              {name}
            </Button>
          ))}
          {jobsQuery.isLoading ? (
            <span className="text-sm text-slate-500">Loading jobs…</span>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Job log</CardTitle>
          <CardDescription>Last run summary per job (in-memory on API).</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Job</TableHead>
                <TableHead>Last run</TableHead>
                <TableHead>Companies</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Errors</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(jobsQuery.data?.jobs ?? []).map((j) => (
                <TableRow key={j.name}>
                  <TableCell className="font-mono text-xs">{j.name}</TableCell>
                  <TableCell className="text-xs">
                    {j.lastRun
                      ? new Date(j.lastRun.finishedAt).toLocaleString()
                      : "—"}
                  </TableCell>
                  <TableCell>{j.lastRun?.companiesProcessed ?? "—"}</TableCell>
                  <TableCell>{j.lastRun?.itemsAffected ?? "—"}</TableCell>
                  <TableCell className="max-w-[200px] truncate text-xs text-amber-700">
                    {j.lastRun?.errors?.length
                      ? j.lastRun.errors.join("; ")
                      : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {dialog}
    </div>
  );
}
