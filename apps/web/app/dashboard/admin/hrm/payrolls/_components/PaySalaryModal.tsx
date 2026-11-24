"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Banknote, Users, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { AccountOption, PayrollLineDetail, PayrollLineRow, PayrollRow } from "../../_components/types";
import {
  formatPayDate,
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
  onConfirm: (accountId: string) => void;
  isPending?: boolean;
} & (SingleProps | BulkProps);

export function PaySalaryModal({
  open,
  onOpenChange,
  line,
  lines,
  payroll,
  onConfirm,
  isPending,
}: Props) {
  const [accountId, setAccountId] = useState("");

  const isBulk = Boolean(lines?.length);
  const targetLines = isBulk ? lines! : [line!];
  const payrollData = isBulk ? payroll! : line!.payroll;
  const period = formatPayrollPeriod(payrollData.month, payrollData.year);
  const totalNetSalary = targetLines.reduce((sum, l) => sum + l.netSalary, 0);

  const { data: accounts = [], isLoading: accountsLoading } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: async () => {
      const res = await apiFetch<AccountOption[]>("/api/v1/admin/financial/accounts");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    enabled: open,
  });

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId),
    [accounts, accountId],
  );

  const insufficientBalance =
    selectedAccount != null &&
    selectedAccount.balance != null &&
    selectedAccount.balance < totalNetSalary;

  const canSubmit = Boolean(accountId) && !insufficientBalance && !isPending;

  const handleOpenChange = (next: boolean) => {
    if (!next) setAccountId("");
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={`max-w-md gap-0 overflow-hidden rounded-xl border-0 p-0 shadow-xl [&>button.absolute]:hidden ${isBulk ? "max-w-lg" : ""}`}
      >
        <div className="flex items-center justify-between bg-emerald-600 px-5 py-4">
          <div className="flex items-center gap-2 text-white">
            <Banknote className="h-5 w-5" />
            <h2 className="text-lg font-semibold">
              {isBulk ? `Pay ${targetLines.length} Salaries` : "Pay Salary"}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => handleOpenChange(false)}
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
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Pay Date</span>
              <span className="font-semibold text-slate-900">
                {formatPayDate(payrollData.payDate)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-emerald-100 pt-3">
              <span className="text-sm text-slate-600">
                {isBulk ? "Total Amount to Pay" : "Amount to Pay"}
              </span>
              <span className="text-2xl font-bold tabular-nums text-slate-900">
                {formatPayrollAmount(totalNetSalary)}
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

          <div className="space-y-2">
            <Label htmlFor="pay-salary-account">Pay from (Cash &amp; Bank) *</Label>
            <SearchableSelect
              id="pay-salary-account"
              value={accountId}
              onValueChange={setAccountId}
              disabled={accountsLoading || isPending}
              placeholder={accountsLoading ? "Loading Cash & Bank…" : "Select Cash & Bank Account"}
              searchPlaceholder="Search Cash & Bank…"
              emptyText="No Cash & Bank Accounts found."
              options={accounts.map((account) => ({
                value: account.id,
                label: account.code
                  ? `${account.name} (${account.code})`
                  : account.name,
                keywords: account.code ?? "",
              }))}
            />
            {accounts.length === 0 && !accountsLoading && (
              <p className="text-xs text-slate-500">No active accounts found.</p>
            )}
          </div>

          {selectedAccount && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-2 text-sm text-slate-600">
                <Wallet className="h-4 w-4 text-slate-400" />
                Available Balance
              </div>
              <span
                className={`text-sm font-semibold tabular-nums ${
                  insufficientBalance ? "text-red-600" : "text-slate-900"
                }`}
              >
                {formatPayrollAmount(selectedAccount.balance ?? 0)}
              </span>
            </div>
          )}

          {insufficientBalance && (
            <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p className="text-sm text-red-900">
                Insufficient balance. Select an account with enough funds to cover the total
                salary{isBulk ? " payments" : ""} of {formatPayrollAmount(totalNetSalary)}.
              </p>
            </div>
          )}

          <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="text-sm text-amber-900">
              {isBulk
                ? "Payment will debit the selected account and mark each payroll line as paid."
                : "Payment will debit the selected account and mark this payroll line as paid."}
            </p>
          </div>
        </div>

        <DialogFooter className="border-t border-slate-100 bg-slate-50/50 px-5 py-4">
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button
            className="bg-emerald-600 hover:bg-emerald-700"
            onClick={() => onConfirm(accountId)}
            disabled={!canSubmit}
          >
            <Banknote className="mr-2 h-4 w-4" />
            {isPending
              ? "Processing…"
              : isBulk
                ? `Pay ${targetLines.length} Salaries`
                : "Confirm Payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
