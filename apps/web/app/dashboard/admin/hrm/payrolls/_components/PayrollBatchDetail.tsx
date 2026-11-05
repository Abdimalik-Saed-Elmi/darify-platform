"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RowSelectionState } from "@tanstack/react-table";
import {
  ArrowLeft,
  Banknote,
  Check,
  ChevronRight,
  Pencil,
  Users,
} from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import {
  ActionIconBtn,
  StatusPill,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
} from "@/components/ui/data-table-cells";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import type { PayrollLineRow, PayrollRow } from "../../_components/types";
import { PaySalaryModal } from "./PaySalaryModal";
import { ProcessPayrollModal } from "./ProcessPayrollModal";
import {
  computePayrollBatchTotals,
  formatDateRange,
  formatPayDate,
  formatPayrollAmount,
  formatPayrollPeriod,
  lineStatus,
  lineStatusLabel,
  lineStatusTone,
  payrollStatusLabel,
  payrollStatusTone,
  type LineStatus,
} from "./utils";

const STATUS_FILTERS: { label: string; value: LineStatus | "ALL" }[] = [
  { label: "All", value: "ALL" },
  { label: "Draft", value: "DRAFT" },
  { label: "Processed", value: "PROCESSED" },
  { label: "Paid", value: "PAID" },
];

type BulkActionResult = {
  processed: string[];
  failed: { lineId: string; reason: string }[];
};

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

type Props = {
  payrollId: string;
};

export function PayrollBatchDetail({ payrollId }: Props) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<LineStatus | "ALL">("ALL");
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [processOpen, setProcessOpen] = useState(false);
  const [paySalaryOpen, setPaySalaryOpen] = useState(false);
  const [processTarget, setProcessTarget] = useState<PayrollLineRow[]>([]);
  const [payTarget, setPayTarget] = useState<PayrollLineRow[]>([]);

  const { data: payroll, isLoading, error } = useQuery({
    queryKey: ["hrm-payroll", payrollId],
    queryFn: async () => {
      const res = await apiFetch<PayrollRow>(`/api/v1/admin/hrm/payrolls/${payrollId}`);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  const lines = payroll?.lines ?? [];

  const totals = useMemo(() => computePayrollBatchTotals(lines), [lines]);

  const filteredLines = useMemo(() => {
    if (statusFilter === "ALL") return lines;
    return lines.filter((line) => lineStatus(line) === statusFilter);
  }, [lines, statusFilter]);

  const draftLines = useMemo(
    () => lines.filter((line) => lineStatus(line) === "DRAFT"),
    [lines],
  );

  const processedLines = useMemo(
    () => lines.filter((line) => lineStatus(line) === "PROCESSED"),
    [lines],
  );

  const selectedLines = useMemo(
    () => lines.filter((line) => rowSelection[line.id]),
    [lines, rowSelection],
  );

  const selectedDraftLines = useMemo(
    () => selectedLines.filter((line) => lineStatus(line) === "DRAFT"),
    [selectedLines],
  );

  const selectedProcessedLines = useMemo(
    () => selectedLines.filter((line) => lineStatus(line) === "PROCESSED"),
    [selectedLines],
  );

  useEffect(() => {
    setRowSelection({});
  }, [statusFilter]);

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["hrm-payroll", payrollId] });
    await queryClient.invalidateQueries({ queryKey: ["hrm-payrolls"] });
    await queryClient.invalidateQueries({ queryKey: ["hrm-payslips"] });
    await queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
  };

  const showBulkResultToast = (
    action: "processed" | "paid",
    result: BulkActionResult,
    total: number,
  ) => {
    const successCount = result.processed.length;
    const failCount = result.failed.length;
    const skipped = total - successCount - failCount;

    if (successCount === 0 && failCount > 0) {
      adminToast({
        title: "Action failed",
        description: `No staff ${action}. ${failCount} failed.`,
        variant: "destructive",
      });
      return;
    }

    const parts = [`${successCount} ${action}`];
    if (failCount > 0) parts.push(`${failCount} failed`);
    if (skipped > 0) parts.push(`${skipped} skipped`);

    adminToast({
      title: successCount === total ? "Complete" : "Partially complete",
      description: parts.join(", "),
      variant: failCount > 0 ? "destructive" : "default",
    });
  };

  const bulkProcessMutation = useMutation({
    mutationFn: async (lineIds?: string[]) => {
      const res = await apiFetch<BulkActionResult>(
        `/api/v1/admin/hrm/payrolls/${payrollId}/process`,
        {
          method: "POST",
          body: JSON.stringify(lineIds?.length ? { lineIds } : {}),
        },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    onSuccess: async (result, lineIds) => {
      showBulkResultToast(
        "processed",
        result,
        lineIds?.length ?? processTarget.length,
      );
      setProcessOpen(false);
      setProcessTarget([]);
      setRowSelection({});
      await invalidate();
    },
    onError: (e) =>
      adminToast({ title: "Error", description: (e as Error).message, variant: "destructive" }),
  });

  const bulkPayMutation = useMutation({
    mutationFn: async ({ accountId, lineIds }: { accountId: string; lineIds?: string[] }) => {
      const res = await apiFetch<BulkActionResult>(
        `/api/v1/admin/hrm/payrolls/${payrollId}/pay-salary`,
        {
          method: "POST",
          body: JSON.stringify({
            accountId,
            ...(lineIds?.length ? { lineIds } : {}),
          }),
        },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    onSuccess: async (result, { lineIds }) => {
      showBulkResultToast("paid", result, lineIds?.length ?? payTarget.length);
      setPaySalaryOpen(false);
      setPayTarget([]);
      setRowSelection({});
      await invalidate();
    },
    onError: (e) =>
      adminToast({ title: "Error", description: (e as Error).message, variant: "destructive" }),
  });

  const openProcessModal = (target: PayrollLineRow[]) => {
    setProcessTarget(target);
    setProcessOpen(true);
  };

  const openPayModal = (target: PayrollLineRow[]) => {
    setPayTarget(target);
    setPaySalaryOpen(true);
  };

  const columns = useMemo((): ColumnDef<PayrollLineRow>[] => {
    return [
      dataTableSelectColumn<PayrollLineRow>(),
      dataTableIndexColumn<PayrollLineRow>(),
      {
        id: "staff",
        header: "Staff Member",
        cell: ({ row }) => {
          const employee = row.original.employee;
          return (
            <Link
              href={`/dashboard/admin/hrm/payrolls/${payrollId}/${row.original.id}`}
              className="group block min-w-[160px]"
            >
              <p className="font-semibold text-slate-900 transition-colors group-hover:text-blue-600">
                {employee?.fullName ?? "—"}
              </p>
              {employee?.employeeCode ? (
                <p className="mt-0.5 text-xs text-slate-500">{employee.employeeCode}</p>
              ) : null}
            </Link>
          );
        },
      },
      {
        accessorKey: "basicSalary",
        header: "Basic",
        cell: ({ row }) => (
          <span className="tabular-nums text-slate-700">
            {formatPayrollAmount(row.original.basicSalary)}
          </span>
        ),
      },
      {
        accessorKey: "totalAllowances",
        header: "Allowances",
        cell: ({ row }) => (
          <span className="tabular-nums text-emerald-600">
            + {formatPayrollAmount(row.original.totalAllowances)}
          </span>
        ),
      },
      {
        id: "deductions",
        header: "Deductions",
        cell: ({ row }) => {
          const total =
            row.original.totalDeductions + row.original.advanceDeduction;
          return (
            <span className="tabular-nums text-red-600">
              - {formatPayrollAmount(total)}
            </span>
          );
        },
      },
      {
        accessorKey: "netSalary",
        header: "Net Salary",
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-blue-600">
            {formatPayrollAmount(row.original.netSalary)}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => {
          const status = lineStatus(row.original);
          return (
            <StatusPill label={lineStatusLabel(status)} tone={lineStatusTone(status)} />
          );
        },
      },
      dataTableActionsColumn<PayrollLineRow>((row) => (
        <Link href={`/dashboard/admin/hrm/payrolls/${payrollId}/${row.id}`}>
          <ActionIconBtn
            label="View details"
            icon={ChevronRight}
            className="bg-slate-700 hover:bg-slate-800"
            onClick={() => undefined}
          />
        </Link>
      )),
    ];
  }, [payrollId]);

  if (error) {
    return <p className="text-red-700">{(error as Error).message}</p>;
  }

  if (isLoading) {
    return <p className="text-sm text-slate-500">Loading payroll details…</p>;
  }

  if (!payroll) {
    return <p className="text-red-700">Payroll not found</p>;
  }

  const period = formatPayrollPeriod(payroll.month, payroll.year);
  const dateRange = formatDateRange(payroll.periodStart, payroll.periodEnd);
  const isDraft = payroll.status === "DRAFT";
  const hasBulkActions = draftLines.length > 0 || processedLines.length > 0;

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link href="/dashboard/admin/hrm/payrolls" className="transition-colors hover:text-slate-900">
          Payrolls
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{period}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-center md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-blue-50 ring-1 ring-blue-100">
              <Banknote className="h-7 w-7 text-blue-600" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-bold text-slate-900">{period} Payroll</h1>
                <StatusPill
                  label={payrollStatusLabel(payroll.status)}
                  tone={payrollStatusTone(payroll.status)}
                />
              </div>
              <p className="mt-1 text-sm text-slate-500">
                {dateRange} · Pay date {formatPayDate(payroll.payDate)}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                  <Users className="h-3.5 w-3.5" />
                  {totals.staffCount} staff
                </span>
                {totals.draftCount > 0 && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                    {totals.draftCount} draft
                  </span>
                )}
                {totals.processedCount > 0 && (
                  <span className="rounded-full bg-blue-50 px-2.5 py-1 font-medium text-blue-700">
                    {totals.processedCount} processed
                  </span>
                )}
                {totals.paidCount > 0 && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
                    {totals.paidCount} paid
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDraft && (
              <Button size="sm" className="bg-orange-500 hover:bg-orange-600" asChild>
                <Link href={`/dashboard/admin/hrm/payrolls/${payrollId}/edit`}>
                  <Pencil className="mr-1.5 h-4 w-4" />
                  Edit Period
                </Link>
              </Button>
            )}
            <Button size="sm" variant="outline" asChild>
              <Link href="/dashboard/admin/hrm/payrolls">
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiStat label="Total Basic" value={formatPayrollAmount(totals.basic)} />
        <KpiStat
          label="Total Allowances"
          value={`+ ${formatPayrollAmount(totals.allowances)}`}
          tone="green"
        />
        <KpiStat
          label="Total Deductions"
          value={`- ${formatPayrollAmount(totals.deductions)}`}
          tone="red"
        />
        <KpiStat
          label="Total Net"
          value={formatPayrollAmount(totals.net)}
          tone="blue"
        />
      </section>

      <div className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Staff Payroll Lines</h2>
            <p className="text-sm text-slate-500">
              Select staff to process or pay in bulk, or open a row for individual actions.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {STATUS_FILTERS.map((filter) => (
              <Button
                key={filter.value}
                size="sm"
                variant={statusFilter === filter.value ? "default" : "outline"}
                className={cn(
                  statusFilter === filter.value &&
                    "bg-slate-900 text-white hover:bg-slate-800",
                )}
                onClick={() => setStatusFilter(filter.value)}
              >
                {filter.label}
              </Button>
            ))}
          </div>
        </div>

        {hasBulkActions && (
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-slate-600">
              {selectedLines.length > 0 ? (
                <span>
                  <span className="font-semibold text-slate-900">{selectedLines.length}</span>{" "}
                  selected
                  {selectedDraftLines.length > 0 && selectedProcessedLines.length > 0 && (
                    <span className="text-slate-500">
                      {" "}
                      ({selectedDraftLines.length} draft, {selectedProcessedLines.length}{" "}
                      processed)
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-slate-500">Select staff rows to run bulk actions</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {draftLines.length > 0 && (
                <>
                  <Button
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700"
                    onClick={() => openProcessModal(draftLines)}
                  >
                    <Check className="mr-1.5 h-4 w-4" />
                    Process All Draft ({draftLines.length})
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50"
                    disabled={selectedDraftLines.length === 0}
                    onClick={() => openProcessModal(selectedDraftLines)}
                  >
                    Process Selected
                    {selectedDraftLines.length > 0 && ` (${selectedDraftLines.length})`}
                  </Button>
                </>
              )}
              {processedLines.length > 0 && (
                <>
                  <Button
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700"
                    onClick={() => openPayModal(processedLines)}
                  >
                    <Banknote className="mr-1.5 h-4 w-4" />
                    Pay All Processed ({processedLines.length})
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50"
                    disabled={selectedProcessedLines.length === 0}
                    onClick={() => openPayModal(selectedProcessedLines)}
                  >
                    Pay Selected
                    {selectedProcessedLines.length > 0 && ` (${selectedProcessedLines.length})`}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {filteredLines.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center">
              <Users className="h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">
                No staff lines match this filter.
              </p>
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={filteredLines}
              variant="clean"
              getRowId={(row) => row.id}
              rowSelection={rowSelection}
              onRowSelectionChange={setRowSelection}
              enableRowSelection={(row) => lineStatus(row.original) !== "PAID"}
            />
          )}
        </div>
      </div>

      {processTarget.length > 0 && (
        <ProcessPayrollModal
          open={processOpen}
          onOpenChange={(open) => {
            setProcessOpen(open);
            if (!open) setProcessTarget([]);
          }}
          lines={processTarget}
          payroll={payroll}
          onConfirm={() =>
            bulkProcessMutation.mutate(
              processTarget.length < draftLines.length
                ? processTarget.map((l) => l.id)
                : undefined,
            )
          }
          isPending={bulkProcessMutation.isPending}
        />
      )}

      {payTarget.length > 0 && (
        <PaySalaryModal
          open={paySalaryOpen}
          onOpenChange={(open) => {
            setPaySalaryOpen(open);
            if (!open) setPayTarget([]);
          }}
          lines={payTarget}
          payroll={payroll}
          onConfirm={(accountId) =>
            bulkPayMutation.mutate({
              accountId,
              lineIds:
                payTarget.length < processedLines.length
                  ? payTarget.map((l) => l.id)
                  : undefined,
            })
          }
          isPending={bulkPayMutation.isPending}
        />
      )}
    </div>
  );
}
