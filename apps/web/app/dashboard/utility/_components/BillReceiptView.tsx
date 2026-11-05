"use client";

import { format } from "date-fns";
import { Zap, Droplets, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  BILL_STATUS_BADGE,
  UTILITY_TYPE_BADGE,
  formatMoney,
  type UtilityBill,
} from "./types";

type Props = {
  bill: UtilityBill;
};

export function BillReceiptView({ bill }: Props) {
  const typeBadge = UTILITY_TYPE_BADGE[bill.utilityCompany.type];
  const statusBadge = BILL_STATUS_BADGE[bill.status];
  const isWaste = bill.utilityCompany.type === "WASTE";
  const TypeIcon =
    bill.utilityCompany.type === "ELECTRICITY"
      ? Zap
      : bill.utilityCompany.type === "WATER"
        ? Droplets
        : Trash2;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm print:max-w-none print:rounded-none print:border-0 print:shadow-none">
      <div className="border-b border-slate-100 bg-gradient-to-r from-slate-900 to-slate-800 px-6 py-7 text-white print:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/10">
              <TypeIcon className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">{bill.utilityCompany.name}</h2>
              <p className="text-sm text-slate-300">Utility bill / receipt</p>
            </div>
          </div>
          <span
            className={cn(
              "rounded-full px-3 py-1 text-xs font-semibold",
              typeBadge.tone,
            )}
          >
            {typeBadge.label}
          </span>
        </div>
      </div>

      <div className="space-y-6 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Invoice
            </p>
            <p className="text-2xl font-bold text-slate-900">
              #{bill.billNumber}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {format(new Date(bill.issueDate), "dd MMM yyyy")}
            </p>
          </div>
          <span
            className={cn(
              "rounded-full px-3 py-1 text-xs font-semibold",
              statusBadge.tone,
            )}
          >
            {statusBadge.label}
          </span>
        </div>

        <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Unit
            </p>
            <p className="mt-1 font-semibold text-slate-900">
              {bill.unit
                ? `${bill.unit.building.name} — ${bill.unit.unitNumber}`
                : bill.utilityCustomer.houseNo}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Tenant
            </p>
            <p className="mt-1 font-semibold text-slate-900">
              {bill.utilityCustomer.customerName}
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200">
          {isWaste ? (
            <div className="px-4 py-4 text-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Billing
              </p>
              <p className="mt-1 font-semibold text-slate-900">
                Fixed waste management fee
              </p>
              <p className="mt-1 text-slate-600">
                Flat amount for this period (no meter readings)
              </p>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/80 text-left">
                  <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Previous reading
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Current reading
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Units used
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-slate-100">
                  <td className="px-4 py-4 font-medium tabular-nums">
                    {bill.previousReading.toLocaleString()}
                  </td>
                  <td className="px-4 py-4 font-medium tabular-nums">
                    {bill.currentReading.toLocaleString()}
                  </td>
                  <td className="px-4 py-4 font-bold tabular-nums text-slate-900">
                    {bill.unitsUsed.toLocaleString()} {bill.unitLabel}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </div>

        <div className="space-y-2 rounded-lg border border-slate-200 p-4">
          {isWaste ? (
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Fixed fee</span>
              <span className="font-medium tabular-nums">
                {formatMoney(bill.usageCost)}
              </span>
            </div>
          ) : (
            <>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">Rate ({bill.unitLabel})</span>
                <span className="font-medium tabular-nums">
                  {formatMoney(bill.ratePerUnit)}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">Usage cost</span>
                <span className="font-medium tabular-nums">
                  {formatMoney(bill.usageCost)}
                </span>
              </div>
            </>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-slate-600">Previous balance</span>
            <span className="font-medium tabular-nums text-amber-700">
              {formatMoney(bill.previousBalance)}
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-blue-50 px-4 py-3">
            <span className="font-semibold text-blue-900">Total amount</span>
            <span className="text-2xl font-bold tabular-nums text-blue-900">
              {formatMoney(bill.totalAmount)}
            </span>
          </div>
        </div>

        {bill.utilityCompany.paymentInstructions ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="mb-1 font-semibold">Payment instructions</p>
            <p className="whitespace-pre-wrap">
              {bill.utilityCompany.paymentInstructions}
            </p>
          </div>
        ) : null}

      </div>
    </div>
  );
}
