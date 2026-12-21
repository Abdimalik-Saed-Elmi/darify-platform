"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import {
  ArrowLeft,
  Building2,
  FileText,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Settings2,
  User,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/data-table-cells";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { isOwnerLedgerCredit, ownerLedgerTypeLabel } from "@/lib/owner-ledger";
import { cn } from "@/lib/utils";
import { FeeSettingsDialog } from "../../owners/_components/FeeSettingsDialog";
import {
  OCCUPANCY_LABELS,
  OCCUPANCY_TONES,
  OccupancyStatusPair,
  UNIT_STATUS_LABELS,
  UNIT_STATUS_TONES,
} from "../../owners/_components/occupancy";
import { AssignDialog } from "../_components/AssignDialog";
import type { AssignmentDetail, AssignmentRow } from "../_components/types";
import { formatMoney as formatCompanyMoney } from "@/lib/money";


function formatMoney(n: number) {
  return formatCompanyMoney(n);
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function UnitAssignmentDetailPage() {
  const params = useParams();
  const unitId = params?.unitId as string;

  const [editOpen, setEditOpen] = useState(false);
  const [feeOpen, setFeeOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["unit-assignment-detail", unitId],
    queryFn: async () => {
      const res = await apiFetch<AssignmentDetail>(
        `/api/v1/admin/units/${unitId}/assignment`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load");
      }
      return res.data;
    },
    enabled: !!unitId,
  });

  const editRow: AssignmentRow | null = useMemo(() => {
    if (!data) return null;
    return {
      id: data.unit.id,
      unitNumber: data.unit.unitNumber,
      floorNumber: data.unit.floorNumber,
      status: data.unit.status,
      monthlyRent: data.unit.monthlyRent,
      // null for a Unit with no Building (a Plot, ADR-028); every read below guards it (R9-1).
      building: data.unit.building,
      updatedAt: data.assignment?.updatedAt,
      assignment: data.assignment
        ? {
            id: data.assignment.id,
            occupancyType: data.assignment.occupancyType,
            ownerId: data.assignment.ownerId,
            startDate: data.assignment.startDate,
            endDate: data.assignment.endDate,
            isActive: data.assignment.isActive,
            createdAt: data.assignment.createdAt,
            updatedAt: data.assignment.updatedAt,
            owner: {
              id: data.assignment.owner.id,
              name: data.assignment.owner.name,
              email: data.assignment.owner.email,
              phone: data.assignment.owner.phone,
            },
          }
        : null,
      activeLease: data.activeLease
        ? {
            id: data.activeLease.id,
            occupantType: data.activeLease.occupantType,
            status: data.activeLease.status,
            rentAmount: data.activeLease.rentAmount,
            tenant: data.activeLease.tenants[0]?.tenant
              ? {
                  id: data.activeLease.tenants[0].tenant.id,
                  displayName: data.activeLease.tenants[0].tenant.displayName,
                  contactEmail:
                    data.activeLease.tenants[0].tenant.contactEmail,
                  contactPhone:
                    data.activeLease.tenants[0].tenant.contactPhone,
                }
              : null,
          }
        : null,
      feeSettings: data.feeSettings,
    };
  }, [data]);

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="min-h-screen bg-slate-50 p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {(error as Error)?.message || "Assignment not found"}
        </div>
        <Button asChild variant="outline" className="mt-4 border-slate-200">
          <Link href="/dashboard/admin/unit-assignments">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back
          </Link>
        </Button>
      </main>
    );
  }

  const { unit, assignment, ownerBalance, feeSettings, activeLease } = data;
  const isRental = assignment?.occupancyType === "RENTAL";
  const primaryTenant = activeLease?.tenants?.[0]?.tenant;

  return (
    <main className="min-h-screen bg-slate-50 pb-16">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center">
          <Link
            href="/dashboard/admin/unit-assignments"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              {assignment ? (
                <StatusPill
                  label={OCCUPANCY_LABELS[assignment.occupancyType]}
                  tone={OCCUPANCY_TONES[assignment.occupancyType]}
                />
              ) : (
                <StatusPill
                  label="Unassigned"
                  tone="bg-slate-100 text-slate-600 ring-1 ring-slate-400/15"
                />
              )}
              <StatusPill
                label={UNIT_STATUS_LABELS[unit.status] ?? unit.status}
                tone={
                  UNIT_STATUS_TONES[unit.status] ??
                  "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15"
                }
              />
            </div>
            <h1 className="truncate text-xl font-bold tracking-tight text-slate-900">
              {unit.building ? `${unit.building.name} — ` : ""}
              {unit.unitNumber}
            </h1>
            <p className="text-sm text-slate-500">
              Floor {unit.floorNumber}
              {unit.unitType ? ` · ${unit.unitType}` : ""}
              {assignment
                ? ` · Assigned ${formatDate(assignment.startDate)}`
                : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="border-slate-200"
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="mr-1.5 h-3.5 w-3.5" />
              Edit
            </Button>
            {isRental && (
              <Button
                type="button"
                className="bg-teal-700 text-white hover:bg-teal-800"
                onClick={() => setFeeOpen(true)}
              >
                <Settings2 className="mr-1.5 h-3.5 w-3.5" />
                {feeSettings ? "Edit fees" : "Set fee"}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Assignment summary */}
          <SectionCard
            title="Assignment"
            subtitle="Owner link and occupancy for this unit"
            accent
          >
            {assignment ? (
              <dl className="space-y-3 text-sm">
                <Row
                  label="Occupancy"
                  value={OCCUPANCY_LABELS[assignment.occupancyType]}
                />
                <Row label="Start" value={formatDate(assignment.startDate)} />
                <Row
                  label="Updated"
                  value={formatDate(assignment.updatedAt)}
                />
                <div className="pt-1">
                  <OccupancyStatusPair
                    occupancyType={assignment.occupancyType}
                    unitStatus={unit.status}
                  />
                </div>
              </dl>
            ) : (
              <p className="text-sm text-slate-500">
                No owner assigned to this unit yet.
              </p>
            )}
          </SectionCard>

          {/* Owner */}
          <SectionCard title="Owner" subtitle="Property owner account">
            {assignment ? (
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                    <User className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">
                      {assignment.owner.name}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Mail className="h-3 w-3" />
                      {assignment.owner.email}
                    </p>
                    {assignment.owner.phone && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                        <Phone className="h-3 w-3" />
                        {assignment.owner.phone}
                      </p>
                    )}
                  </div>
                </div>
                {ownerBalance != null && (
                  <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                    <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-500">
                      <Wallet className="h-3.5 w-3.5" />
                      Balance
                    </span>
                    <span
                      className={cn(
                        "text-sm font-bold tabular-nums",
                        ownerBalance >= 0 ? "text-slate-900" : "text-red-600",
                      )}
                    >
                      {formatMoney(ownerBalance)}
                    </span>
                  </div>
                )}
                <Button asChild variant="outline" size="sm" className="w-full border-slate-200">
                  <Link href={`/dashboard/admin/owners/${assignment.owner.id}`}>
                    View owner profile
                  </Link>
                </Button>
              </div>
            ) : (
              <p className="text-sm text-slate-500">—</p>
            )}
          </SectionCard>

          {/* Unit */}
          <SectionCard title="Unit" subtitle="Physical unit details">
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  {unit.building ? (
                    <p className="font-semibold text-slate-900">
                      {unit.building.name}
                    </p>
                  ) : null}
                  <p className="text-xs text-slate-500">
                    {unit.unitNumber} · Floor {unit.floorNumber}
                  </p>
                  {unit.building && (unit.building.address || unit.building.location) && (
                    <p className="mt-0.5 text-xs text-slate-400">
                      {unit.building.address || unit.building.location}
                    </p>
                  )}
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <Row label="Type" value={unit.unitType || "—"} />
                <Row
                  label="Rent"
                  value={
                    unit.monthlyRent != null
                      ? formatMoney(unit.monthlyRent)
                      : "—"
                  }
                />
                <Row
                  label="Rooms"
                  value={unit.rooms != null ? String(unit.rooms) : "—"}
                />
                <Row
                  label="Size"
                  value={
                    unit.sizeSqm != null ? `${unit.sizeSqm} m²` : "—"
                  }
                />
              </dl>
            </div>
          </SectionCard>
        </div>

        {/* Tenant / lease */}
        <SectionCard
          title="Tenant & lease"
          subtitle={
            isRental
              ? "Active rental occupant for this unit"
              : "Lease linked to this assignment"
          }
        >
          {!activeLease ? (
            <p className="text-sm text-slate-500">No active lease on this unit.</p>
          ) : (
            <div className="grid gap-6 md:grid-cols-2">
              <dl className="space-y-2 text-sm">
                <Row label="Lease status" value={activeLease.status} />
                <Row
                  label="Occupant type"
                  value={
                    activeLease.occupantType === "OWNER" ? "Owner" : "Tenant"
                  }
                />
                <Row
                  label="Rent"
                  value={formatMoney(activeLease.rentAmount)}
                />
                <Row
                  label="Period"
                  value={`${formatDate(activeLease.startDate)} → ${formatDate(activeLease.endDate)}`}
                />
                {activeLease.contractNumber && (
                  <Row label="Contract #" value={activeLease.contractNumber} />
                )}
              </dl>
              <div>
                {activeLease.occupantType === "OWNER" ? (
                  <p className="text-sm text-slate-600">
                    Owner lives in this unit — rent and security are typically
                    {formatMoney(0)}; no owner-ledger rent postings.
                  </p>
                ) : primaryTenant ? (
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Primary tenant
                    </p>
                    <p className="mt-1 font-semibold text-slate-900">
                      {primaryTenant.displayName}
                    </p>
                    {primaryTenant.contactEmail && (
                      <p className="mt-0.5 text-xs text-slate-500">
                        {primaryTenant.contactEmail}
                      </p>
                    )}
                    {primaryTenant.contactPhone && (
                      <p className="text-xs text-slate-500">
                        {primaryTenant.contactPhone}
                      </p>
                    )}
                    <Button
                      asChild
                      variant="link"
                      className="mt-2 h-auto px-0 text-teal-700"
                    >
                      <Link href={`/dashboard/admin/tenants/${primaryTenant.id}`}>
                        View tenant
                      </Link>
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">
                    Tenant details not available on this lease.
                  </p>
                )}
              </div>
            </div>
          )}
        </SectionCard>

        {/* Fees */}
        {isRental && (
          <SectionCard
            title="Owner fee settings"
            subtitle="Custom recurring fees deducted from rent income"
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-slate-200"
                onClick={() => setFeeOpen(true)}
              >
                <Settings2 className="mr-1.5 h-3.5 w-3.5" />
                {feeSettings ? "Edit" : "Set fee"}
              </Button>
            }
          >
            {feeSettings ? (
              <div className="space-y-3 text-sm">
                {(() => {
                  const lines: Array<{
                    name: string;
                    type: string;
                    value: number;
                  }> = [];
                  if (Number(feeSettings.serviceFeeValue) > 0) {
                    lines.push({
                      name: "Service fee",
                      type: feeSettings.serviceFeeType,
                      value: feeSettings.serviceFeeValue,
                    });
                  }
                  for (const f of feeSettings.additionalFees ?? []) {
                    if (f?.name?.trim()) lines.push(f);
                  }
                  if (lines.length === 0) {
                    return (
                      <p className="text-slate-500">
                        No recurring fees configured.
                      </p>
                    );
                  }
                  return (
                    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                      {lines.map((f, i) => (
                        <li
                          key={`${f.name}-${i}`}
                          className="flex justify-between px-3 py-2 text-slate-600"
                        >
                          <span className="font-medium text-slate-800">
                            {f.name}
                          </span>
                          <span className="tabular-nums">
                            {f.type === "PERCENTAGE"
                              ? `${f.value}%`
                              : formatMoney(f.value)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  );
                })()}
              </div>
            ) : (
              <p className="text-sm text-slate-500">
                No fee settings configured for this rental unit yet.
              </p>
            )}
          </SectionCard>
        )}

        {/* Invoices / payments */}
        <SectionCard
          title="Invoices & payments"
          subtitle="Recent invoices billed against this unit"
        >
          {data.invoices.length === 0 ? (
            <p className="text-sm text-slate-500">No invoices for this unit.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2.5 font-medium">Invoice</th>
                    <th className="px-3 py-2.5 font-medium">Tenant</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium text-right">Total</th>
                    <th className="px-3 py-2.5 font-medium text-right">
                      Balance
                    </th>
                    <th className="px-3 py-2.5 font-medium">Due</th>
                    <th className="px-3 py-2.5 font-medium">Payments</th>
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className="border-b border-slate-50 last:border-0"
                    >
                      <td className="px-3 py-2.5">
                        <Link
                          href={`/dashboard/admin/financial/invoices/${inv.id}`}
                          className="inline-flex items-center gap-1.5 font-medium text-teal-700 hover:underline"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          {inv.invoiceNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        {inv.tenant.displayName}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusPill
                          label={inv.status}
                          tone="bg-slate-100 text-slate-700 ring-1 ring-slate-400/15"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatMoney(inv.totalAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatMoney(inv.balance)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                        {formatDate(inv.dueDate)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-500">
                        {inv.payments.length === 0
                          ? "—"
                          : inv.payments
                              .map(
                                (p) =>
                                  `${formatMoney(p.amount)} (${p.paymentMethod.name})`,
                              )
                              .join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        {/* Owner ledger for this unit */}
        {assignment && (
          <SectionCard
            title="Owner ledger (this unit)"
            subtitle={`Transactions posted to ${assignment.owner.name} for this unit`}
          >
            {data.ledgerTransactions.length === 0 ? (
              <p className="text-sm text-slate-500">
                No owner ledger entries for this unit yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-2.5 font-medium">Date</th>
                      <th className="px-3 py-2.5 font-medium">Type</th>
                      <th className="px-3 py-2.5 font-medium">Note</th>
                      <th className="px-3 py-2.5 font-medium text-right">
                        Amount
                      </th>
                      {/* A manager's rows carry no running balance: no column then, rather than a false zero. */}
                      {data.ledgerTransactions.some((tx) => tx.runningBalance !== undefined) && (
                        <th className="px-3 py-2.5 font-medium text-right">
                          Balance
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.ledgerTransactions.map((tx) => {
                      const credit = isOwnerLedgerCredit(tx.type);
                      return (
                        <tr
                          key={tx.id}
                          className="border-b border-slate-50 last:border-0"
                        >
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                            {new Date(tx.createdAt).toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusPill
                              label={ownerLedgerTypeLabel(tx.type)}
                              tone="bg-slate-100 text-slate-700 ring-1 ring-slate-400/15"
                            />
                          </td>
                          <td className="max-w-xs truncate px-3 py-2.5 text-slate-500">
                            {tx.feeName || tx.note || "—"}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-2.5 text-right font-medium tabular-nums",
                              credit ? "text-teal-700" : "text-slate-900",
                            )}
                          >
                            {credit ? "+" : "−"}
                            {formatMoney(tx.amount)}
                          </td>
                          {tx.runningBalance !== undefined && (
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                              {formatMoney(tx.runningBalance)}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        )}
      </div>

      <AssignDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        editing={editRow}
        mode="edit"
      />

      <FeeSettingsDialog
        open={feeOpen}
        onOpenChange={setFeeOpen}
        unitId={unit.id}
        unitLabel={`${unit.building ? `${unit.building.name} — ` : ""}${unit.unitNumber}`}
        initial={feeSettings}
        invalidateKeys={[
          ["unit-assignment-detail", unitId],
          ["unit-assignments"],
        ]}
      />
    </main>
  );
}

function SectionCard({
  title,
  subtitle,
  children,
  accent,
  action,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  accent?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {accent && <div className="h-1 bg-linear-to-r from-teal-500 to-slate-700" />}
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
          )}
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-xs font-medium uppercase tracking-wider text-slate-400">
        {label}
      </dt>
      <dd className="text-right text-slate-800">{value}</dd>
    </div>
  );
}
