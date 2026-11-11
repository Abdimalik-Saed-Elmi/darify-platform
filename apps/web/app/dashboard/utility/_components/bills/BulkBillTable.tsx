"use client";

import { Layers, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { baseInput } from "../Field";
import { formatMoney } from "../types";
import {
  computeLive,
  formatReadingInput,
  parseNumericInput,
  type BulkBillRow,
  type OccupiedUnit,
} from "./bill-form-utils";
import { UnitSearchCombobox } from "./UnitSearchCombobox";

type Props = {
  rows: BulkBillRow[];
  isFixed: boolean;
  companyId: string;
  duplicateUnitIds: Set<string>;
  onAddRow: () => void;
  onRemoveRow: (key: string) => void;
  onUnitSelect: (rowKey: string, unit: OccupiedUnit) => void;
  onUnitClear: (rowKey: string) => void;
  onRowChange: (rowKey: string, patch: Partial<BulkBillRow>) => void;
  excludedUnitIdsForRow: (rowKey: string) => string[];
};

function BulkRowFields({
  row,
  isFixed,
  duplicate,
  onRowChange,
}: {
  row: BulkBillRow;
  isFixed: boolean;
  duplicate: boolean;
  onRowChange: (rowKey: string, patch: Partial<BulkBillRow>) => void;
}) {
  const compactInput = cn(baseInput, "h-9 tabular-nums text-sm");

  if (row.loadingContext) {
    return (
      <>
        <TableCell colSpan={isFixed ? 3 : 4}>
          <Skeleton className="h-9 w-full" />
        </TableCell>
      </>
    );
  }

  if (isFixed) {
    return (
      <>
        <TableCell className="min-w-[7rem]">
          <Input
            value={row.fixedAmount}
            onChange={(e) =>
              onRowChange(row.key, { fixedAmount: e.target.value, error: null })
            }
            onBlur={(e) =>
              onRowChange(row.key, {
                fixedAmount: formatReadingInput(e.target.value),
              })
            }
            placeholder="0.00"
            className={cn(compactInput, duplicate && "border-red-300")}
            aria-label="Fixed amount"
          />
        </TableCell>
        <TableCell className="min-w-[7rem]">
          <Input
            value={row.previousBalance}
            onChange={(e) =>
              onRowChange(row.key, { previousBalance: e.target.value })
            }
            onBlur={(e) =>
              onRowChange(row.key, {
                previousBalance: formatReadingInput(e.target.value),
              })
            }
            placeholder="0.00"
            className={compactInput}
            aria-label="Previous balance"
          />
        </TableCell>
      </>
    );
  }

  return (
    <>
      <TableCell className="min-w-[6rem]">
        <Input
          value={row.previousReading}
          onChange={(e) =>
            onRowChange(row.key, { previousReading: e.target.value })
          }
          onBlur={(e) =>
            onRowChange(row.key, {
              previousReading: formatReadingInput(e.target.value),
            })
          }
          placeholder="—"
          className={compactInput}
          aria-label="Previous reading"
        />
      </TableCell>
      <TableCell className="min-w-[6rem]">
        <Input
          value={row.currentReading}
          onChange={(e) =>
            onRowChange(row.key, { currentReading: e.target.value, error: null })
          }
          onBlur={(e) =>
            onRowChange(row.key, {
              currentReading: formatReadingInput(e.target.value),
            })
          }
          placeholder="—"
          className={cn(compactInput, duplicate && "border-red-300")}
          aria-label="Current reading"
        />
      </TableCell>
      <TableCell className="min-w-[6rem]">
        <Input
          value={row.previousBalance}
          onChange={(e) =>
            onRowChange(row.key, { previousBalance: e.target.value })
          }
          onBlur={(e) =>
            onRowChange(row.key, {
              previousBalance: formatReadingInput(e.target.value),
            })
          }
          placeholder="0.00"
          className={compactInput}
          aria-label="Previous balance"
        />
      </TableCell>
    </>
  );
}

function MobileBulkCard({
  row,
  index,
  isFixed,
  companyId,
  canRemove,
  duplicate,
  excludedUnitIds,
  onUnitSelect,
  onUnitClear,
  onRemoveRow,
  onRowChange,
}: {
  row: BulkBillRow;
  index: number;
  isFixed: boolean;
  companyId: string;
  canRemove: boolean;
  duplicate: boolean;
  excludedUnitIds: string[];
  onUnitSelect: (rowKey: string, unit: OccupiedUnit) => void;
  onUnitClear: (rowKey: string) => void;
  onRemoveRow: (key: string) => void;
  onRowChange: (rowKey: string, patch: Partial<BulkBillRow>) => void;
}) {
  const prev = parseNumericInput(row.previousReading) ?? 0;
  const curr = parseNumericInput(row.currentReading);
  const bal = parseNumericInput(row.previousBalance) ?? 0;
  const fixed = parseNumericInput(row.fixedAmount);
  const rowLive = isFixed
    ? { totalAmount: Math.round(((fixed ?? 0) + bal) * 100) / 100 }
    : computeLive(prev, curr, row.rate, bal);

  return (
    <div
      className={cn(
        "rounded-lg border bg-white p-4",
        duplicate ? "border-red-200 bg-red-50/30" : "border-slate-200",
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
          {index + 1}
        </span>
        {canRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-slate-400 hover:text-red-600"
            onClick={() => onRemoveRow(row.key)}
            aria-label={`Remove row ${index + 1}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="space-y-3">
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">Unit</p>
          <UnitSearchCombobox
            companyId={companyId}
            value={row.unitId}
            selectedUnit={row.unit}
            excludedUnitIds={excludedUnitIds}
            onSelect={(unit) => onUnitSelect(row.key, unit)}
            onClear={() => onUnitClear(row.key)}
            disabled={!companyId}
          />
        </div>

        {row.loadingContext ? (
          <Skeleton className="h-9 w-full" />
        ) : row.unitId ? (
          <div className="grid grid-cols-2 gap-3">
            {isFixed ? (
              <>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-600">
                    Fixed amount
                  </p>
                  <Input
                    value={row.fixedAmount}
                    onChange={(e) =>
                      onRowChange(row.key, {
                        fixedAmount: e.target.value,
                        error: null,
                      })
                    }
                    className={cn(baseInput, "h-9 tabular-nums")}
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-600">
                    Balance
                  </p>
                  <Input
                    value={row.previousBalance}
                    onChange={(e) =>
                      onRowChange(row.key, {
                        previousBalance: e.target.value,
                      })
                    }
                    className={cn(baseInput, "h-9 tabular-nums")}
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-600">
                    Previous
                  </p>
                  <Input
                    value={row.previousReading}
                    onChange={(e) =>
                      onRowChange(row.key, {
                        previousReading: e.target.value,
                      })
                    }
                    className={cn(baseInput, "h-9 tabular-nums")}
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-600">
                    Current
                  </p>
                  <Input
                    value={row.currentReading}
                    onChange={(e) =>
                      onRowChange(row.key, {
                        currentReading: e.target.value,
                        error: null,
                      })
                    }
                    className={cn(baseInput, "h-9 tabular-nums")}
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-600">
                    Balance
                  </p>
                  <Input
                    value={row.previousBalance}
                    onChange={(e) =>
                      onRowChange(row.key, {
                        previousBalance: e.target.value,
                      })
                    }
                    className={cn(baseInput, "h-9 tabular-nums")}
                  />
                </div>
              </>
            )}
            <div className="flex flex-col justify-end">
              <p className="mb-1.5 text-xs font-medium text-slate-600">Total</p>
              <p className="text-sm font-semibold tabular-nums text-slate-900">
                {formatMoney(rowLive.totalAmount)}
              </p>
            </div>
          </div>
        ) : null}

        {duplicate && (
          <p className="text-xs text-red-600">
            This unit is already in the batch. Choose a different unit.
          </p>
        )}
        {row.error && !duplicate && (
          <p className="text-xs text-red-600">{row.error}</p>
        )}
      </div>
    </div>
  );
}

export function BulkBillTable({
  rows,
  isFixed,
  companyId,
  duplicateUnitIds,
  onAddRow,
  onRemoveRow,
  onUnitSelect,
  onUnitClear,
  onRowChange,
  excludedUnitIdsForRow,
}: Props) {
  const canRemove = rows.length > 1;

  if (!companyId) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-6 py-12 text-center">
        <Layers className="mb-3 h-8 w-8 text-slate-300" />
        <p className="text-sm font-medium text-slate-700">
          Select a service type first
        </p>
        <p className="mt-1 text-sm text-slate-500">
          Choose water, electricity, or waste above to add units.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          {rows.filter((r) => r.unitId).length} of {rows.length} row
          {rows.length === 1 ? "" : "s"} filled
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onAddRow}
          className="border-slate-200"
        >
          <Plus className="mr-1.5 h-4 w-4" />
          Add row
        </Button>
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-lg border border-slate-200 md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-200 bg-slate-50/80 hover:bg-slate-50/80">
              <TableHead className="w-10 text-slate-600">#</TableHead>
              <TableHead className="min-w-[14rem] text-slate-600">Unit</TableHead>
              {isFixed ? (
                <>
                  <TableHead className="text-slate-600">Fixed amount</TableHead>
                  <TableHead className="text-slate-600">Balance</TableHead>
                </>
              ) : (
                <>
                  <TableHead className="text-slate-600">Previous</TableHead>
                  <TableHead className="text-slate-600">Current</TableHead>
                  <TableHead className="text-slate-600">Balance</TableHead>
                </>
              )}
              <TableHead className="w-24 text-right text-slate-600">Total</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const duplicate =
                !!row.unitId && duplicateUnitIds.has(row.unitId);
              const prev = parseNumericInput(row.previousReading) ?? 0;
              const curr = parseNumericInput(row.currentReading);
              const bal = parseNumericInput(row.previousBalance) ?? 0;
              const fixed = parseNumericInput(row.fixedAmount);
              const rowLive = isFixed
                ? {
                    totalAmount:
                      Math.round(((fixed ?? 0) + bal) * 100) / 100,
                  }
                : computeLive(prev, curr, row.rate, bal);

              return (
                <TableRow
                  key={row.key}
                  className={cn(
                    "border-slate-100 hover:bg-slate-50/50",
                    duplicate && "bg-red-50/40",
                  )}
                >
                  <TableCell className="text-xs font-medium text-slate-500">
                    {index + 1}
                  </TableCell>
                  <TableCell className="min-w-[14rem]">
                    <UnitSearchCombobox
                      companyId={companyId}
                      value={row.unitId}
                      selectedUnit={row.unit}
                      excludedUnitIds={excludedUnitIdsForRow(row.key)}
                      onSelect={(unit) => onUnitSelect(row.key, unit)}
                      onClear={() => onUnitClear(row.key)}
                      disabled={!companyId}
                    />
                    {duplicate && (
                      <p className="mt-1 text-xs text-red-600">
                        Duplicate unit — already in this batch
                      </p>
                    )}
                    {row.error && !duplicate && (
                      <p className="mt-1 text-xs text-red-600">{row.error}</p>
                    )}
                  </TableCell>

                  <BulkRowFields
                    row={row}
                    isFixed={isFixed}
                    duplicate={duplicate}
                    onRowChange={onRowChange}
                  />

                  <TableCell className="text-right">
                    {row.unitId && !row.loadingContext ? (
                      <span className="text-sm font-semibold tabular-nums text-slate-900">
                        {formatMoney(rowLive.totalAmount)}
                      </span>
                    ) : (
                      <span className="text-sm text-slate-300">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {canRemove && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-red-600"
                        onClick={() => onRemoveRow(row.key)}
                        aria-label={`Remove row ${index + 1}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Mobile stacked cards */}
      <div className="space-y-3 md:hidden">
        {rows.map((row, index) => (
          <MobileBulkCard
            key={row.key}
            row={row}
            index={index}
            isFixed={isFixed}
            companyId={companyId}
            canRemove={canRemove}
            duplicate={!!row.unitId && duplicateUnitIds.has(row.unitId)}
            excludedUnitIds={excludedUnitIdsForRow(row.key)}
            onUnitSelect={onUnitSelect}
            onUnitClear={onUnitClear}
            onRemoveRow={onRemoveRow}
            onRowChange={onRowChange}
          />
        ))}
      </div>
    </div>
  );
}
