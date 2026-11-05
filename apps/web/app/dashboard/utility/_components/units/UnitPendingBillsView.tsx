"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Bell,
  Building2,
  Droplets,
  FileText,
  Printer,
  Trash2,
  User,
  Zap,
} from "lucide-react";

import { DownloadUnitUtilityStatementPdfButton } from "@/components/pdf-html";
import { PrintRoot } from "@/components/print/PrintRoot";
import { useAutoPrint } from "@/components/print/useAutoPrint";
import { useUtilityPdfContext } from "@/components/pdf-html/useUtilityPdfContext";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/data-table-cells";
import {
  formatUnitContext,
  formatUnitDisplay,
} from "@/lib/format-unit-label";
import { cn } from "@/lib/utils";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import {
  UTILITY_TYPE_BADGE,
  formatMoney,
  type UtilityType,
} from "../types";
import { UnitStatementPrintDocument } from "./UnitStatementPrintDocument";
import { UnitStatementReminderDialog } from "./UnitStatementReminderDialog";
import type {
  UnitPendingBillsStatement,
  UnitStatementPendingBill,
} from "./types";

const TYPE_ORDER: {
  type: UtilityType;
  icon: typeof Zap;
  iconColor: string;
  iconBg: string;
  tone: "pending" | "partial" | "collected";
}[] = [
  {
    type: "ELECTRICITY",
    icon: Zap,
    iconColor: "text-amber-700",
    iconBg: "bg-amber-50",
    tone: "pending",
  },
  {
    type: "WATER",
    icon: Droplets,
    iconColor: "text-sky-700",
    iconBg: "bg-sky-50",
    tone: "partial",
  },
  {
    type: "WASTE",
    icon: Trash2,
    iconColor: "text-emerald-700",
    iconBg: "bg-emerald-50",
    tone: "collected",
  },
];

const UNPAID_BADGE = {
  label: "Unpaid",
  tone: "bg-blue-100 text-blue-800 border border-blue-200",
};

function DetailRow({
  label,
  value,
}: {
  label: string;
  value?: string | number | null;
}) {
  if (value == null || value === "" || value === "—") return null;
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

function BillRow({ bill }: { bill: UnitStatementPendingBill }) {
  const isWaste = bill.utilityCompany.type === "WASTE";
  const period =
    bill.billingPeriodStart && bill.billingPeriodEnd
      ? `${new Date(bill.billingPeriodStart).toLocaleDateString()} – ${new Date(bill.billingPeriodEnd).toLocaleDateString()}`
      : new Date(bill.issueDate).toLocaleDateString();
  return (
    <li className="flex flex-col gap-3 border-b border-slate-100 py-4 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/dashboard/utility/bills/${bill.id}`}
            className="font-semibold text-slate-900 hover:underline"
          >
            {bill.billNumber}
          </Link>
          <StatusPill label={UNPAID_BADGE.label} tone={UNPAID_BADGE.tone} />
        </div>
        <p className="text-sm text-slate-500">{period}</p>
        <p className="text-xs text-slate-400">
          {isWaste
            ? "Fixed waste fee"
            : `${bill.unitsUsed} ${bill.unitLabel} · ${bill.utilityCompany.name}`}
        </p>
      </div>
      <div className="shrink-0 text-left sm:text-right">
        <p className="text-lg font-semibold tabular-nums text-slate-900">
          {formatMoney(bill.totalAmount)}
        </p>
        {bill.dueDate && (
          <p className="text-xs text-slate-500">
            Due {new Date(bill.dueDate).toLocaleDateString()}
          </p>
        )}
      </div>
    </li>
  );
}

type Props = {
  statement: UnitPendingBillsStatement;
  autoPrint?: boolean;
};

export function UnitPendingBillsView({
  statement,
  autoPrint = false,
}: Props) {
  const { isLoading: pdfContextLoading } = useUtilityPdfContext();
  const { unit, billsByType, totals } = statement;
  const unitLabel = formatUnitContext(unit.building.name, unit.unitNumber);
  const pendingTypes = TYPE_ORDER.filter(
    ({ type }) => (billsByType[type] ?? []).length > 0,
  );
  const [reminderOpen, setReminderOpen] = useState(false);
  const hasPendingBills = totals.billCount > 0;

  useAutoPrint(autoPrint, !pdfContextLoading);

  return (
    <div className="space-y-6 pb-10">
      <div className="print:hidden space-y-6">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="h-1.5 bg-linear-to-r from-teal-600 via-emerald-500 to-cyan-500" />

          <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
            <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-teal-50 to-emerald-50 shadow-sm ring-1 ring-teal-100 md:h-[72px] md:w-[72px]">
                <Building2 className="h-8 w-8 text-teal-600" />
              </div>
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill
                    label={unit.status}
                    tone="bg-slate-100 text-slate-700 border border-slate-200"
                  />
                  <span className="text-xs text-slate-400">
                    {totals.billCount} pending bill
                    {totals.billCount === 1 ? "" : "s"}
                  </span>
                </div>
                <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
                  {formatUnitDisplay(unit.unitNumber)}
                </h1>
                <p className="text-sm text-slate-500">{unitLabel}</p>
                {unit.tenant?.displayName && (
                  <p className="flex items-center gap-1.5 text-sm text-slate-600">
                    <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    {unit.tenant.displayName}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <Button
                size="sm"
                className="bg-teal-600 hover:bg-teal-700"
                disabled={!hasPendingBills}
                onClick={() => setReminderOpen(true)}
                title={
                  hasPendingBills
                    ? "Send combined statement PDF reminder to tenant"
                    : "No pending bills to remind about"
                }
              >
                <Bell className="mr-1.5 h-4 w-4" />
                Send reminder
              </Button>
              <DownloadUnitUtilityStatementPdfButton
                statement={statement}
                label="Download PDF"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
              >
                <Printer className="mr-1.5 h-4 w-4" />
                Print
              </Button>
            </div>
          </div>
        </div>

        <div
          className={cn(
            "grid gap-4 sm:grid-cols-2",
            pendingTypes.length === 0
              ? "lg:grid-cols-1"
              : pendingTypes.length === 1
                ? "lg:grid-cols-2"
                : pendingTypes.length === 2
                  ? "lg:grid-cols-3"
                  : "lg:grid-cols-4",
          )}
        >
          <StatCard
            label="Total due"
            value={formatMoney(totals.grandTotal)}
            icon={FileText}
            tone="outstanding"
          />
          {pendingTypes.map(({ type, icon, tone }) => (
            <StatCard
              key={type}
              label={UTILITY_TYPE_BADGE[type].label}
              value={formatMoney(
                type === "ELECTRICITY"
                  ? totals.electricity
                  : type === "WATER"
                    ? totals.water
                    : totals.waste,
              )}
              icon={icon}
              tone={tone}
            />
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-1">
            <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                <Building2 className="h-4 w-4 text-slate-600" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Unit profile
                </h2>
                <p className="text-xs text-slate-500">Property details</p>
              </div>
            </header>
            <dl className="px-5 py-2">
              <DetailRow label="Building" value={unit.building.name} />
              <DetailRow label="Unit number" value={unit.unitNumber} />
              <DetailRow label="Floor" value={unit.floorNumber} />
              <DetailRow label="Type" value={unit.unitType} />
              <DetailRow
                label="Size"
                value={unit.sizeSqm != null ? `${unit.sizeSqm} m²` : null}
              />
              <DetailRow label="Rooms" value={unit.rooms} />
              <DetailRow label="Bathrooms" value={unit.bathrooms} />
              <DetailRow label="Address" value={unit.building.address} />
              <DetailRow
                label="Tenant"
                value={unit.tenant?.displayName ?? "—"}
              />
              <DetailRow label="Phone" value={unit.tenant?.contactPhone} />
              <DetailRow label="Email" value={unit.tenant?.contactEmail} />
            </dl>
          </section>

          <div className="space-y-6 lg:col-span-2">
            {pendingTypes.length === 0 ? (
              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <p className="px-5 py-10 text-center text-sm text-slate-500">
                  This unit has no pending utility bills.
                </p>
              </section>
            ) : (
              pendingTypes.map(({ type, icon: Icon, iconColor, iconBg }) => {
                const rows = billsByType[type] ?? [];
                const badge = UTILITY_TYPE_BADGE[type];
                return (
                  <section
                    key={type}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                  >
                    <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                            iconBg,
                          )}
                        >
                          <Icon className={cn("h-4 w-4", iconColor)} />
                        </div>
                        <div className="min-w-0">
                          <h2 className="text-sm font-semibold text-slate-900">
                            {badge.label}
                          </h2>
                          <p className="text-xs text-slate-500">
                            Pending unpaid bills only
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold",
                          badge.tone,
                        )}
                      >
                        {rows.length}
                      </span>
                    </header>
                    <div className="px-5">
                      <ul>
                        {rows.map((bill) => (
                          <BillRow key={bill.id} bill={bill} />
                        ))}
                      </ul>
                    </div>
                  </section>
                );
              })
            )}
          </div>
        </div>

        <section className="print:hidden">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">
            Statement preview
          </h2>
          <UnitStatementPrintDocument statement={statement} preview />
        </section>
      </div>

      <PrintRoot>
        <UnitStatementPrintDocument statement={statement} />
      </PrintRoot>

      <UnitStatementReminderDialog
        unitId={unit.id}
        statement={statement}
        open={reminderOpen}
        onOpenChange={setReminderOpen}
      />
    </div>
  );
}
