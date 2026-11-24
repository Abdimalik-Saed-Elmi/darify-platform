"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import {
  createEmptyUnitTypeGroupRow,
  isBlankUnitTypeGroupRow,
  UNIT_TYPE_GROUP_MAX_ROWS,
  validateUnitTypeGroupRows,
  type UnitTypeBulkResult,
  type UnitTypeGroupField,
  type UnitTypeGroupRow,
  type UnitTypeGroupRowErrors,
} from "./types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isPending?: boolean;
  onSubmit: (items: Record<string, unknown>[]) => Promise<UnitTypeBulkResult>;
};

const cellInput =
  "h-8 rounded-md border-slate-200 bg-white text-sm shadow-none focus-visible:ring-1 focus-visible:ring-slate-400";
const inputError =
  "border-red-300 bg-red-50/50 focus-visible:ring-red-200 focus-visible:border-red-500";

const COLUMNS: {
  key: UnitTypeGroupField;
  label: string;
  required?: boolean;
  type?: "text" | "number";
  step?: string;
  minWidth: string;
}[] = [
  {
    key: "name",
    label: "Name",
    required: true,
    minWidth: "min-w-[140px]",
  },
  {
    key: "rooms",
    label: "Rooms",
    type: "number",
    minWidth: "min-w-[88px]",
  },
  {
    key: "bathrooms",
    label: "Bathrooms",
    type: "number",
    minWidth: "min-w-[96px]",
  },
  {
    key: "laundryRooms",
    label: "Laundry rooms",
    type: "number",
    minWidth: "min-w-[110px]",
  },
  {
    key: "kitchens",
    label: "Kitchens",
    type: "number",
    minWidth: "min-w-[88px]",
  },
  {
    key: "unitSizeSm",
    label: "Size (m²)",
    type: "number",
    step: "0.01",
    minWidth: "min-w-[120px]",
  },
];

export function UnitTypeGroupCreateDialog({
  open,
  onOpenChange,
  isPending,
  onSubmit,
}: Props) {
  const [rows, setRows] = useState<UnitTypeGroupRow[]>(() => [
    createEmptyUnitTypeGroupRow(),
  ]);
  const [rowErrors, setRowErrors] = useState<
    Record<string, UnitTypeGroupRowErrors>
  >({});
  const [formError, setFormError] = useState<string | undefined>();
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (open) {
      setRows([createEmptyUnitTypeGroupRow()]);
      setRowErrors({});
      setFormError(undefined);
      setSubmitted(false);
    }
  }, [open]);

  const updateRow = (id: string, field: UnitTypeGroupField, value: string) => {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );
    if (submitted) {
      setRowErrors((prev) => {
        const next = { ...prev };
        if (next[id]) {
          const fieldErrors = { ...next[id] };
          delete fieldErrors[field];
          if (Object.keys(fieldErrors).length === 0) {
            delete next[id];
          } else {
            next[id] = fieldErrors;
          }
        }
        return next;
      });
      if (formError) setFormError(undefined);
    }
  };

  const addRow = () => {
    setRows((prev) => {
      if (prev.length >= UNIT_TYPE_GROUP_MAX_ROWS) return prev;
      return [...prev, createEmptyUnitTypeGroupRow()];
    });
  };

  const removeRow = (id: string) => {
    setRows((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((row) => row.id !== id);
    });
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateUnitTypeGroupRows(rows);
    setSubmitted(true);
    setFormError(validation.formError);
    setRowErrors(validation.rowErrors);

    if (validation.formError || Object.keys(validation.rowErrors).length > 0) {
      return;
    }

    const filled = rows.filter((row) => !isBlankUnitTypeGroupRow(row));
    let result: UnitTypeBulkResult;
    try {
      result = await onSubmit(validation.items);
    } catch {
      return;
    }

    if (result.errors.length === 0) {
      onOpenChange(false);
      return;
    }

    const nextErrors: Record<string, UnitTypeGroupRowErrors> = {};
    for (const err of result.errors) {
      const row = filled[err.index];
      if (!row) continue;
      nextErrors[row.id] = {
        ...(nextErrors[row.id] ?? {}),
        name: err.error,
      };
    }

    const failedIds = new Set(result.errors.map((err) => filled[err.index]?.id));
    const remaining = rows.filter(
      (row) => failedIds.has(row.id) || isBlankUnitTypeGroupRow(row),
    );
    setRows(remaining.length ? remaining : [createEmptyUnitTypeGroupRow()]);
    setRowErrors(nextErrors);
    setFormError(
      result.created.length > 0
        ? `${result.created.length} created; ${result.errors.length} could not be saved`
        : "Could not create unit types. Fix the highlighted rows and try again.",
    );
  };

  const fieldError = (id: string, field: UnitTypeGroupField) =>
    rowErrors[id]?.[field];

  const filledCount = rows.filter((row) => !isBlankUnitTypeGroupRow(row)).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-hidden sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>New unit types</DialogTitle>
          <DialogDescription>
            Add layouts as a group. Each row is one type (e.g. 2+1). Save creates
            all rows at once.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-3">
              <p className="text-xs text-slate-500">
                {rows.length} row{rows.length !== 1 ? "s" : ""}
                {filledCount ? ` · ${filledCount} to create` : ""}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 border-slate-200"
                onClick={addRow}
                disabled={rows.length >= UNIT_TYPE_GROUP_MAX_ROWS || isPending}
              >
                <Plus className="h-4 w-4" />
                Add new item
              </Button>
            </div>

            {formError ? (
              <div className="border-b border-red-100 bg-red-50/80 px-4 py-2.5 text-xs text-red-700">
                <span className="flex items-center gap-1.5 font-medium">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  {formError}
                </span>
              </div>
            ) : null}

            <div className="max-h-[min(52vh,480px)] overflow-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                    <th className="w-10 px-3 py-3 text-center">#</th>
                    {COLUMNS.map((col) => (
                      <th key={col.key} className={cn(col.minWidth, "px-3 py-3")}>
                        {col.label}
                        {col.required ? (
                          <span className="text-red-500"> *</span>
                        ) : null}
                      </th>
                    ))}
                    <th className="w-12 px-2 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row, index) => (
                    <tr
                      key={row.id}
                      className={cn(
                        "transition-colors hover:bg-slate-50/80",
                        rowErrors[row.id] && "bg-red-50/30",
                      )}
                    >
                      <td className="px-3 py-2 text-center tabular-nums text-slate-400">
                        {index + 1}
                      </td>
                      {COLUMNS.map((col) => (
                        <td key={col.key} className="px-3 py-2 align-top">
                          <Input
                            type={col.type ?? "text"}
                            min={col.type === "number" ? 0 : undefined}
                            step={col.step}
                            value={row[col.key]}
                            onChange={(e) =>
                              updateRow(row.id, col.key, e.target.value)
                            }
                            className={cn(
                              cellInput,
                              fieldError(row.id, col.key) && inputError,
                            )}
                            aria-invalid={Boolean(fieldError(row.id, col.key))}
                            autoFocus={index === 0 && col.key === "name"}
                          />
                          {fieldError(row.id, col.key) ? (
                            <p className="mt-0.5 text-[10px] text-red-600">
                              {fieldError(row.id, col.key)}
                            </p>
                          ) : null}
                        </td>
                      ))}
                      <td className="px-2 py-2 align-top">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-slate-400 hover:text-red-600"
                          onClick={() => removeRow(row.id)}
                          disabled={rows.length <= 1 || isPending}
                          aria-label="Remove row"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-slate-900 hover:bg-slate-800"
              disabled={isPending}
            >
              {isPending
                ? "Saving…"
                : filledCount > 1
                  ? `Create ${filledCount} types`
                  : "Create unit types"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
