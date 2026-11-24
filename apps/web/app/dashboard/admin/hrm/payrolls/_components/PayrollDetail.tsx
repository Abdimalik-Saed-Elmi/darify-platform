"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Banknote,
  Calculator,
  Check,
  ClipboardList,
  Pencil,
  RefreshCw,
  Trash2,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/data-table-cells";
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
import { cn } from "@/lib/utils";
import type { PayrollLineDetail } from "../../_components/types";
import { PayrollDonutSummary } from "./PayrollDonutSummary";
import { PaySalaryModal } from "./PaySalaryModal";
import { ProcessPayrollModal } from "./ProcessPayrollModal";
import {
  formatDateRange,
  formatPayDate,
  formatPayrollAmount,
  formatPayrollPeriod,
  lineStatus,
  lineStatusLabel,
  lineStatusTone,
} from "./utils";

function InfoCard({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
        <Icon className="h-4 w-4 text-slate-500" />
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      </header>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-100 py-3 last:border-0">
      <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</span>
      <span className="text-sm font-medium text-slate-900">{value}</span>
    </div>
  );
}

function KpiStat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "green" | "red" | "blue";
}) {
  const bg =
    tone === "green"
      ? "bg-emerald-50"
      : tone === "red"
        ? "bg-red-50"
        : tone === "blue"
          ? "bg-blue-50"
          : "bg-white";
  const valueColor =
    tone === "green"
      ? "text-emerald-600"
      : tone === "red"
        ? "text-red-600"
        : tone === "blue"
          ? "text-blue-600"
          : "text-slate-900";

  return (
    <div className={cn("rounded-xl border border-slate-200 px-5 py-4 shadow-sm", bg)}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={cn("mt-2 text-2xl font-bold tabular-nums", valueColor)}>{value}</p>
    </div>
  );
}

function BreakdownRow({
  label,
  value,
  tone = "default",
  bold,
  highlight,
}: {
  label: string;
  value: string;
  tone?: "default" | "green" | "red";
  bold?: boolean;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between rounded-lg px-4 py-3 text-sm",
        highlight ? "bg-blue-50" : bold ? "bg-slate-50" : "",
      )}
    >
      <span
        className={cn(
          tone === "green" ? "text-emerald-600" : tone === "red" ? "text-red-600" : "text-slate-600",
          bold && !highlight && "font-semibold text-slate-900",
          highlight && "font-semibold text-blue-600",
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "tabular-nums",
          tone === "green" && "text-emerald-600",
          tone === "red" && "text-red-600",
          bold && !highlight && "font-semibold text-slate-900",
          highlight && "font-bold text-blue-600",
        )}
      >
        {value}
      </span>
    </div>
  );
}

type Props = {
  payrollId: string;
  lineId: string;
};

export function PayrollDetail({ payrollId, lineId }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [processOpen, setProcessOpen] = useState(false);
  const [paySalaryOpen, setPaySalaryOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const queryKey = ["hrm-payroll-line", payrollId, lineId];

  const { data: line, isLoading, error } = useQuery({
    queryKey,
    queryFn: async () => {
      const res = await apiFetch<PayrollLineDetail>(
        `/api/v1/admin/hrm/payrolls/${payrollId}/lines/${lineId}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey });
    await queryClient.invalidateQueries({ queryKey: ["hrm-payroll", payrollId] });
    await queryClient.invalidateQueries({ queryKey: ["hrm-payrolls"] });
    await queryClient.invalidateQueries({ queryKey: ["hrm-payslips"] });
  };

  const recalculateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<PayrollLineDetail>(
        `/api/v1/admin/hrm/payrolls/${payrollId}/lines/${lineId}/recalculate`,
        { method: "POST" },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    onSuccess: async () => {
      adminToast({ title: "Recalculated", description: "Payroll figures updated from salary structure." });
      await invalidate();
    },
    onError: (e) =>
      adminToast({ title: "Error", description: (e as Error).message, variant: "destructive" }),
  });

  const processMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<PayrollLineDetail>(
        `/api/v1/admin/hrm/payrolls/${payrollId}/lines/${lineId}/process`,
        { method: "POST" },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    onSuccess: async () => {
      adminToast({ title: "Processed", description: "Payslip has been generated." });
      setProcessOpen(false);
      await invalidate();
    },
    onError: (e) =>
      adminToast({ title: "Error", description: (e as Error).message, variant: "destructive" }),
  });

  const paySalaryMutation = useMutation({
    mutationFn: async (accountId: string) => {
      const res = await apiFetch<PayrollLineDetail>(
        `/api/v1/admin/hrm/payrolls/${payrollId}/lines/${lineId}/pay-salary`,
        {
          method: "POST",
          body: JSON.stringify({ accountId }),
        },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    onSuccess: async () => {
      adminToast({ title: "Paid", description: "Salary has been marked as paid." });
      setPaySalaryOpen(false);
      await invalidate();
    },
    onError: (e) =>
      adminToast({ title: "Error", description: (e as Error).message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/v1/admin/hrm/payrolls/${payrollId}/lines/${lineId}`,
        { method: "DELETE" },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Deleted", description: "Payroll line removed." });
      setDeleteOpen(false);
      await invalidate();
      router.push(`/dashboard/admin/hrm/payrolls/${payrollId}`);
    },
    onError: (e) =>
      adminToast({ title: "Error", description: (e as Error).message, variant: "destructive" }),
  });

  if (isLoading) return <p className="text-sm text-slate-500">Loading payroll details…</p>;
  if (error || !line) {
    return <p className="text-red-700">{(error as Error)?.message || "Payroll not found"}</p>;
  }

  const payroll = line.payroll;
  const staffName = line.employee?.fullName ?? "—";
  const period = formatPayrollPeriod(payroll.month, payroll.year);
  const dateRange = formatDateRange(payroll.periodStart, payroll.periodEnd);
  const status = lineStatus(line);
  const isDraft = status === "DRAFT";
  const isProcessed = status === "PROCESSED";
  const isPaid = status === "PAID";
  const totalDeductions = line.totalDeductions + line.advanceDeduction;
  const statusTone = lineStatusTone(status);
  const statusLabel = lineStatusLabel(status);

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link href="/dashboard/admin/hrm/payrolls" className="transition-colors hover:text-slate-900">
          Payrolls
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <Link
          href={`/dashboard/admin/hrm/payrolls/${payrollId}`}
          className="transition-colors hover:text-slate-900"
        >
          {period}
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{staffName}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-center md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-blue-50 ring-1 ring-blue-100">
              <Banknote className="h-7 w-7 text-blue-600" />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-slate-900">{staffName}</h1>
              <p className="mt-1 text-sm text-slate-500">
                {period} · {dateRange}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusPill label={statusLabel} tone={statusTone} />
            {isDraft && (
              <>
                <Button
                  size="sm"
                  className="bg-blue-600 hover:bg-blue-700"
                  onClick={() => recalculateMutation.mutate()}
                  disabled={recalculateMutation.isPending}
                >
                  <RefreshCw className="mr-1.5 h-4 w-4" />
                  Recalculate
                </Button>
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => setProcessOpen(true)}
                >
                  <Check className="mr-1.5 h-4 w-4" />
                  Process
                </Button>
                <Button size="sm" className="bg-orange-500 hover:bg-orange-600" asChild>
                  <Link href={`/dashboard/admin/hrm/payrolls/${payrollId}/${lineId}/edit`}>
                    <Pencil className="mr-1.5 h-4 w-4" />
                    Edit
                  </Link>
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  className="bg-red-600 hover:bg-red-700"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="mr-1.5 h-4 w-4" />
                  Delete
                </Button>
              </>
            )}
            {isProcessed && (
              <>
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => setPaySalaryOpen(true)}
                >
                  <Banknote className="mr-1.5 h-4 w-4" />
                  Pay Salary
                </Button>
                {line.payslip?.id && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/dashboard/admin/hrm/payslips/${line.payslip.id}`}>
                      View Payslip
                    </Link>
                  </Button>
                )}
              </>
            )}
            {isPaid && line.payslip?.id && (
              <Button size="sm" variant="outline" asChild>
                <Link href={`/dashboard/admin/hrm/payslips/${line.payslip.id}`}>View Payslip</Link>
              </Button>
            )}
            <Button size="sm" variant="outline" asChild>
              <Link href={`/dashboard/admin/hrm/payrolls/${payrollId}`}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiStat label="Basic Salary" value={formatPayrollAmount(line.basicSalary)} />
        <KpiStat
          label="Allowances"
          value={`+ ${formatPayrollAmount(line.totalAllowances)}`}
          tone="green"
        />
        <KpiStat
          label="Deductions"
          value={`- ${formatPayrollAmount(totalDeductions)}`}
          tone="red"
        />
        <KpiStat
          label="Net Salary"
          value={formatPayrollAmount(line.netSalary)}
          tone="blue"
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <InfoCard title="Staff Information" icon={User}>
          <InfoRow label="Staff Member" value={staffName} />
          <InfoRow label="Period" value={period} />
          <InfoRow label="Pay Period" value={dateRange} />
          <InfoRow label="Pay Date" value={formatPayDate(payroll.payDate)} />
          <InfoRow label="Status" value={<StatusPill label={statusLabel} tone={statusTone} />} />
          {isPaid && line.paidAt && (
            <InfoRow
              label="Paid On"
              value={new Date(line.paidAt).toLocaleDateString(undefined, {
                month: "long",
                day: "2-digit",
                year: "numeric",
              })}
            />
          )}
          {isPaid && line.account && (
            <InfoRow
              label="Paid From"
              value={
                <>
                  {line.account.name}
                  {line.account.code ? ` (${line.account.code})` : ""}
                </>
              }
            />
          )}
        </InfoCard>

        <InfoCard title="Salary Breakdown" icon={Calculator}>
          <div className="space-y-1">
            <BreakdownRow label="Basic Salary" value={formatPayrollAmount(line.basicSalary)} />
            <BreakdownRow
              label="Allowances"
              value={`+ ${formatPayrollAmount(line.totalAllowances)}`}
              tone="green"
            />
            <BreakdownRow
              label="Gross Salary"
              value={formatPayrollAmount(line.grossSalary)}
              bold
            />
            <BreakdownRow
              label="Deductions"
              value={`- ${formatPayrollAmount(totalDeductions)}`}
              tone="red"
            />
            <BreakdownRow
              label="Net Salary"
              value={formatPayrollAmount(line.netSalary)}
              highlight
            />
          </div>
        </InfoCard>

        <InfoCard title="Summary" icon={ClipboardList}>
          <PayrollDonutSummary line={line} />
        </InfoCard>
      </div>

      <ProcessPayrollModal
        open={processOpen}
        onOpenChange={setProcessOpen}
        line={line}
        onConfirm={() => processMutation.mutate()}
        isPending={processMutation.isPending}
      />

      <PaySalaryModal
        open={paySalaryOpen}
        onOpenChange={setPaySalaryOpen}
        line={line}
        onConfirm={(accountId) => paySalaryMutation.mutate(accountId)}
        isPending={paySalaryMutation.isPending}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete payroll for {staffName}?</AlertDialogTitle>
          </AlertDialogHeader>
          <p className="text-sm text-slate-600">
            This will remove this staff member from the {period} payroll draft.
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
