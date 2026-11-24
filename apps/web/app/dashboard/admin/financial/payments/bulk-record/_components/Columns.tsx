"use client";

import { memo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, CheckCircle2, RotateCcw, Trash2 } from "lucide-react";
import {
  EntityContextCell,
  shrinkColMeta,
  stopRowClick,
} from "@/components/ui/data-table-cells";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatUnitContext } from "@/lib/format-unit-label";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type {
  AccountRow,
  InvoiceRow,
  PaymentMethodRow,
} from "../../../_components/types";
import { InvoiceStatusDisplay } from "../../../_components/InvoiceStatusDisplay";
import { InvoiceDueSummary } from "../../../_components/InvoiceDueSummary";
import {
  defaultSplitDraft,
  emptySplitDraft,
  invoiceHasSplit,
  invoiceRemaining,
  parseSplitDraft,
  splitChargeTypes,
  splitDraftError,
  syncSplitDraftOnEdit,
} from "../../../_components/payment-allocation";
import {
  CHARGE_LABELS,
  CHARGE_TOLERANCE,
  CHARGE_TONES,
  CHARGE_TYPES,
  emptyCharges,
  round2,
  totalOfCharges,
  type ChargeType,
} from "@/lib/charges";
import { DateField } from "./DateField";
import type { BulkPaymentRowDraft } from "./types";

type ColumnHandlers = {
  /** Read current draft without baking Map into column identity (avoids remount/focus loss). */
  getDraft: (invoiceId: string) => BulkPaymentRowDraft | undefined;
  methods: PaymentMethodRow[];
  accounts: AccountRow[];
  onPatchDraft: (
    invoiceId: string,
    patch: Partial<BulkPaymentRowDraft>,
  ) => void;
  onRemoveRow: (invoiceId: string) => void;
};

const AmountCell = memo(function AmountCell({
  invoice,
  draft,
  onPatchDraft,
}: {
  invoice: InvoiceRow;
  draft: BulkPaymentRowDraft | undefined;
  onPatchDraft: ColumnHandlers["onPatchDraft"];
}) {
  const amount = draft?.amount ?? "";
  const split = draft?.split ?? emptySplitDraft();
  const parsed = parseFloat(amount);
  const paid = Number.isNaN(parsed) ? 0 : round2(parsed);
  const overBalance = paid > invoice.balance + 1e-9;
  const hasSplit = invoiceHasSplit(invoice);
  const offered = new Set(splitChargeTypes(invoice));
  // Settlement order: deposit → rent → water → electricity → waste.
  const types = CHARGE_TYPES.filter((t) => offered.has(t));
  const owes = invoiceRemaining(invoice);
  const parts = hasSplit ? parseSplitDraft(split) : { ...emptyCharges(), RENT: paid };
  const partsTotal = totalOfCharges(parts);
  const diff = round2(paid - partsTotal);
  const balanced = paid > 0 && Math.abs(diff) <= CHARGE_TOLERANCE;
  const allocError =
    hasSplit && paid > 0 ? splitDraftError(invoice, paid, split) : null;
  const isDefault =
    hasSplit &&
    types.every(
      (t) =>
        Math.abs(parts[t] - parseSplitDraft(defaultSplitDraft(invoice, paid))[t]) < 0.005,
    );

  const patchAmount = (raw: string) => {
    const next = parseFloat(raw);
    onPatchDraft(invoice.id, {
      amount: raw,
      split: defaultSplitDraft(invoice, Number.isNaN(next) ? 0 : next),
    });
  };

  const patchCharge = (type: ChargeType, raw: string) => {
    onPatchDraft(invoice.id, {
      split: syncSplitDraftOnEdit(invoice, paid, split, type, raw),
    });
  };

  return (
    <div className="w-[19rem] space-y-1.5" onClick={stopRowClick}>
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Input
            type="number"
            min={0.01}
            step="0.01"
            max={invoice.balance}
            value={amount}
            onChange={(e) => patchAmount(e.target.value)}
            className={cn(
              "h-8 pr-16 font-semibold tabular-nums",
              overBalance && "border-red-400 focus-visible:ring-red-400",
            )}
            aria-label="Paid amount"
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => patchAmount(String(invoice.balance))}
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            title="Pay the full balance"
          >
            Full
          </button>
        </div>
        {hasSplit && !isDefault && paid > 0 && (
          <button
            type="button"
            onClick={() =>
              onPatchDraft(invoice.id, { split: defaultSplitDraft(invoice, paid) })
            }
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium text-indigo-600 hover:bg-indigo-50"
            title="Deposit → rent → water → electricity → waste"
          >
            <RotateCcw className="size-3" />
            Default
          </button>
        )}
      </div>
      {overBalance && (
        <p className="text-[10px] text-red-600">
          More than the balance due ({formatMoney(invoice.balance)})
        </p>
      )}

      <div className="overflow-hidden rounded-md border border-slate-200">
        <div className="grid grid-cols-[1fr_4.5rem_5.5rem] gap-x-2 bg-slate-50 px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
          <span>Covers</span>
          <span className="text-right">Owes</span>
          <span className="text-right">This payment</span>
        </div>
        {types.map((t, i) => {
          const share = parts[t];
          const left = round2(Math.max(0, owes[t] - share));
          const over = t !== "RENT" && share > owes[t] + CHARGE_TOLERANCE;
          return (
            <div
              key={t}
              className={cn(
                "grid grid-cols-[1fr_4.5rem_5.5rem] items-center gap-x-2 border-t border-slate-100 px-2 py-1",
                share > 0 && CHARGE_TONES[t].bg,
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="w-3 text-[9px] tabular-nums text-slate-300">{i + 1}</span>
                <span className={cn("truncate text-[11px] font-medium", CHARGE_TONES[t].text)}>
                  {CHARGE_LABELS[t]}
                </span>
              </span>
              <span className="text-right text-[11px] tabular-nums text-slate-500">
                {formatMoney(owes[t])}
              </span>
              {hasSplit ? (
                <div className="text-right">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={split[t]}
                    onChange={(e) => patchCharge(t, e.target.value)}
                    className={cn(
                      "h-6 bg-white px-1.5 text-right text-[11px] tabular-nums",
                      over && "border-red-400 text-red-700",
                    )}
                    aria-label={`For ${CHARGE_LABELS[t].toLowerCase()}`}
                  />
                </div>
              ) : (
                <span className="text-right text-[11px] font-semibold tabular-nums text-slate-800">
                  {formatMoney(share)}
                </span>
              )}
              {share > 0 && (
                <span className="col-span-3 -mt-0.5 text-right text-[9px] tabular-nums text-slate-400">
                  {left > 0 ? `${formatMoney(left)} still due after` : "settled"}
                </span>
              )}
            </div>
          );
        })}
        <div
          className={cn(
            "flex items-center justify-between border-t px-2 py-1 text-[10px] font-medium",
            paid <= 0
              ? "border-slate-100 text-slate-400"
              : balanced && !allocError
                ? "border-emerald-100 bg-emerald-50 text-emerald-700"
                : "border-red-100 bg-red-50 text-red-700",
          )}
        >
          <span className="inline-flex items-center gap-1">
            {paid > 0 &&
              (balanced && !allocError ? (
                <CheckCircle2 className="size-3" />
              ) : (
                <AlertTriangle className="size-3" />
              ))}
            {paid <= 0
              ? "Enter an amount"
              : !balanced
                ? diff > 0
                  ? `${formatMoney(diff)} not assigned`
                  : `${formatMoney(-diff)} over the amount`
                : allocError ?? "Parts add up"}
          </span>
          <span className="tabular-nums">
            {formatMoney(partsTotal)} / {formatMoney(paid)}
          </span>
        </div>
      </div>
    </div>
  );
});

export function getBulkRecordColumns({
  getDraft,
  methods,
  accounts,
  onPatchDraft,
  onRemoveRow,
}: ColumnHandlers): ColumnDef<InvoiceRow>[] {
  return [
    {
      id: "tenant",
      header: "Tenant / Unit",
      meta: { headClassName: "min-w-[10rem]", cellClassName: "min-w-[10rem]" },
      cell: ({ row }) => (
        <EntityContextCell
          title={row.original.tenant.displayName || "—"}
          subtitle={formatUnitContext(
            row.original.unit.building.name,
            row.original.unit.unitNumber,
          )}
          meta={row.original.tenant.contactPhone || undefined}
        />
      ),
    },
    {
      id: "invoice",
      header: "Invoice",
      meta: {
        headClassName: "min-w-[11rem]",
        cellClassName: "min-w-[11rem] align-top",
      },
      cell: ({ row }) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium tabular-nums text-slate-900">
              {row.original.invoiceNumber}
            </span>
            <InvoiceStatusDisplay
              status={row.original.status}
              dueDate={row.original.dueDate}
            />
          </div>
          <InvoiceDueSummary
            invoice={row.original}
            compact
            className="mt-1"
          />
        </div>
      ),
    },
    {
      id: "amount",
      header: "Payment · what it covers",
      meta: {
        headClassName: "min-w-[19rem]",
        cellClassName: "min-w-[19rem] align-top",
      },
      cell: ({ row }) => (
        <AmountCell
          invoice={row.original}
          draft={getDraft(row.original.id)}
          onPatchDraft={onPatchDraft}
        />
      ),
    },
    {
      id: "method",
      header: "Method",
      meta: shrinkColMeta,
      cell: ({ row }) => {
        const draft = getDraft(row.original.id);
        return (
          <div className="w-[7.5rem]" onClick={stopRowClick}>
            <Select
              value={draft?.paymentMethodId || undefined}
              onValueChange={(v) =>
                onPatchDraft(row.original.id, { paymentMethodId: v })
              }
            >
              <SelectTrigger className="h-8">
                <SelectValue placeholder="Method" />
              </SelectTrigger>
              <SelectContent>
                {methods
                  .filter((m) => m.isActive && m.id)
                  .map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        );
      },
    },
    {
      id: "account",
      header: "Cash & Bank",
      meta: shrinkColMeta,
      cell: ({ row }) => {
        const draft = getDraft(row.original.id);
        return (
          <div className="w-[8rem]" onClick={stopRowClick}>
            <Select
              value={draft?.accountId || undefined}
              onValueChange={(v) =>
                onPatchDraft(row.original.id, { accountId: v })
              }
            >
              <SelectTrigger className="h-8">
                <SelectValue placeholder="Cash & Bank" />
              </SelectTrigger>
              <SelectContent>
                {accounts
                  .filter((a) => a.isActive && a.id)
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        );
      },
    },
    {
      id: "paidAt",
      header: "Paid date",
      meta: shrinkColMeta,
      cell: ({ row }) => {
        const draft = getDraft(row.original.id);
        return (
          <div className="w-[10.5rem]" onClick={stopRowClick}>
            <DateField
              value={draft?.paidAt ?? ""}
              onChange={(v) => onPatchDraft(row.original.id, { paidAt: v })}
              className="[&_input]:h-8 [&_button]:h-8 [&_button]:w-8"
            />
          </div>
        );
      },
    },
    {
      id: "paymentMonth",
      header: "Month",
      meta: shrinkColMeta,
      cell: ({ row }) => {
        const draft = getDraft(row.original.id);
        return (
          <div className="w-[7.5rem]" onClick={stopRowClick}>
            <MonthPicker
              aria-label="Payment month"
              value={draft?.paymentMonth ?? ""}
              onChange={(m) =>
                onPatchDraft(row.original.id, {
                  paymentMonth: m,
                })
              }
              placeholder="Month"
              className="h-8 gap-1.5 px-2 text-xs"
            />
          </div>
        );
      },
    },
    {
      id: "remove",
      header: "",
      meta: shrinkColMeta,
      cell: ({ row }) => (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-slate-400 hover:text-red-600"
          onClick={(e) => {
            stopRowClick(e);
            onRemoveRow(row.original.id);
          }}
          aria-label="Remove payment"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      ),
    },
  ];
}
