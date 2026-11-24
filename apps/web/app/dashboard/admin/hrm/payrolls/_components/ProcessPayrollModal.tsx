"use client";

import { AlertTriangle, Check, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import type { PayrollLineDetail, PayrollLineRow, PayrollRow } from "../../_components/types";
import {
  formatPayrollAmount,
  formatPayrollPeriod,
} from "./utils";

type SingleProps = {
  line: PayrollLineDetail;
  lines?: never;
  payroll?: never;
};

type BulkProps = {
  line?: never;
  lines: PayrollLineRow[];
  payroll: PayrollRow;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  isPending?: boolean;
} & (SingleProps | BulkProps);

function BreakdownRow({
  label,
  value,
  tone = "default",
  bold,
}: {
  label: string;
  value: string;
  tone?: "default" | "green" | "red" | "blue";
  bold?: boolean;
}) {
  const bg =
    tone === "green"
      ? "bg-emerald-50"
      : tone === "red"
        ? "bg-red-50"
        : tone === "blue"
          ? "bg-blue-50"
          : "";
  const labelClass =
    tone === "green"
      ? "text-emerald-700"
      : tone === "red"
        ? "text-red-600"
        : tone === "blue"
          ? "text-blue-600"
          : "text-slate-600";
  const valueClass =
    tone === "green"
      ? "text-emerald-600"
      : tone === "red"
        ? "text-red-600"
        : tone === "blue"
          ? "font-bold text-blue-600"
          : bold
            ? "font-bold text-slate-900"
            : "text-slate-900";

  return (
    <div className={`flex items-center justify-between rounded-lg px-4 py-3 ${bg}`}>
      <span className={`text-sm ${labelClass} ${bold ? "font-semibold" : ""}`}>{label}</span>
      <span className={`text-sm tabular-nums ${valueClass}`}>{value}</span>
    </div>
  );
}

export function ProcessPayrollModal({
  open,
  onOpenChange,
  line,
  lines,
  payroll,
  onConfirm,
  isPending,
}: Props) {
  const isBulk = Boolean(lines?.length);
  const targetLines = isBulk ? lines! : [line!];
  const payrollData = isBulk ? payroll! : line!.payroll;
  const period = formatPayrollPeriod(payrollData.month, payrollData.year);
  const totalNet = targetLines.reduce((sum, l) => sum + l.netSalary, 0);
  const totalBasic = targetLines.reduce((sum, l) => sum + l.basicSalary, 0);
  const totalAllowances = targetLines.reduce((sum, l) => sum + l.totalAllowances, 0);
  const totalGross = targetLines.reduce((sum, l) => sum + l.grossSalary, 0);
  const totalDeductions = targetLines.reduce(
    (sum, l) => sum + l.totalDeductions + l.advanceDeduction,
    0,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`max-w-md gap-0 overflow-hidden rounded-xl border-0 p-0 shadow-xl [&>button.absolute]:hidden ${isBulk ? "max-w-lg" : ""}`}
      >
        <div className="flex items-center justify-between bg-emerald-600 px-5 py-4">
          <div className="flex items-center gap-2 text-white">
            <Check className="h-5 w-5" />
            <h2 className="text-lg font-semibold">
              {isBulk ? `Process ${targetLines.length} Payroll Lines` : "Process Payroll"}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-md p-1 text-white/90 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="space-y-2 rounded-xl bg-emerald-50 px-4 py-4">
            {!isBulk ? (
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-600">Staff</span>
                <span className="font-semibold text-slate-900">
                  {line!.employee?.fullName ?? "—"}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-1.5 text-slate-600">
                  <Users className="h-4 w-4" />
                  Staff Members
                </span>
                <span className="font-semibold text-slate-900">{targetLines.length}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Period</span>
              <span className="font-semibold text-slate-900">{period}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-600">
                {isBulk ? "Total Net Salary" : "Net Salary"}
              </span>
              <span className="text-2xl font-bold tabular-nums text-slate-900">
                {formatPayrollAmount(totalNet)}
              </span>
            </div>
          </div>

          {isBulk && (
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/50 p-2">
              {targetLines.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between rounded-md px-3 py-2 text-sm hover:bg-white"
                >
                  <span className="font-medium text-slate-800">
                    {l.employee?.fullName ?? "—"}
                    {l.employee?.employeeCode ? (
                      <span className="ml-1.5 text-xs font-normal text-slate-500">
                        {l.employee.employeeCode}
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums text-slate-600">
                    {formatPayrollAmount(l.netSalary)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1">
            <BreakdownRow label="Basic Salary" value={formatPayrollAmount(totalBasic)} />
            <BreakdownRow
              label="Allowances"
              value={`+ ${formatPayrollAmount(totalAllowances)}`}
              tone="green"
            />
            <BreakdownRow
              label="Gross Salary"
              value={formatPayrollAmount(totalGross)}
              bold
            />
            <BreakdownRow
              label="Deductions"
              value={`- ${formatPayrollAmount(totalDeductions)}`}
              tone="red"
            />
            <BreakdownRow
              label="Net Salary"
              value={formatPayrollAmount(totalNet)}
              tone="blue"
              bold
            />
          </div>

          <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="text-sm text-amber-900">
              {isBulk
                ? "Processing will lock these payroll lines for editing and generate payslips for each staff member."
                : "Processing will lock this payroll for editing and generate a payslip."}
            </p>
          </div>
        </div>

        <DialogFooter className="border-t border-slate-100 bg-slate-50/50 px-5 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button
            className="bg-emerald-600 hover:bg-emerald-700"
            onClick={onConfirm}
            disabled={isPending}
          >
            <Check className="mr-2 h-4 w-4" />
            {isPending
              ? "Processing…"
              : isBulk
                ? `Process ${targetLines.length} Lines`
                : "Process Payroll"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
