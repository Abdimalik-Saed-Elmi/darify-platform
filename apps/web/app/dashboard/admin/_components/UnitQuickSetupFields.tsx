"use client";

import { useMemo } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  generateUnitsFromConfig,
  maxUnitsForEditableFloor,
  NUMBERING_SCHEME_OPTIONS,
  parsePerFloorCounts,
  parseTotalUnits,
  resolvePerFloorCounts,
  resolveUnitPrefix,
  setEditableFloorCount,
  totalUnitsFromPerFloor,
  UNIT_PREFIX_OPTIONS,
  type UnitNumberingScheme,
  type UnitPrefixOption,
} from "@/lib/unit-numbering";
import { cn } from "@/lib/utils";

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";

const readOnlyInput =
  "h-10 bg-slate-50 border-slate-200 text-slate-600 cursor-not-allowed";

export type QuickSetupValues = {
  unitPrefixOption: UnitPrefixOption;
  unitPrefix: string;
  numberingScheme: UnitNumberingScheme;
  startNumber: string;
  padLength: string;
  unitsPerFloor: string[];
  defaultSizeSqft: string;
  defaultMonthlyRent: string;
};

type FieldProps = {
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
};

function Field({
  label,
  htmlFor,
  required,
  error,
  hint,
  children,
}: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </Label>
      {children}
      {error ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : hint ? (
        <p className="text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

type Props = {
  floors: number;
  totalUnits?: number | string;
  values: QuickSetupValues;
  onChange: <K extends keyof QuickSetupValues>(
    key: K,
    value: QuickSetupValues[K],
  ) => void;
  errors?: Record<string, string>;
  showPreview?: boolean;
  disabled?: boolean;
};

export function UnitQuickSetupFields({
  floors,
  totalUnits: totalUnitsProp,
  values,
  onChange,
  errors = {},
  showPreview = true,
  disabled = false,
}: Props) {
  const totalUnits = parseTotalUnits(totalUnitsProp);
  const totalDriven = totalUnits > 0;

  const resolvedCounts = useMemo(
    () =>
      totalDriven
        ? resolvePerFloorCounts(values.unitsPerFloor, floors, totalUnits)
        : parsePerFloorCounts(values.unitsPerFloor).slice(0, floors),
    [totalDriven, values.unitsPerFloor, floors, totalUnits],
  );

  const computedTotal = useMemo(
    () =>
      totalDriven
        ? totalUnits
        : totalUnitsFromPerFloor(parsePerFloorCounts(values.unitsPerFloor)),
    [totalDriven, totalUnits, values.unitsPerFloor],
  );

  const previewRows = useMemo(() => {
    if (floors < 1 || computedTotal < 1) return [];
    return generateUnitsFromConfig({
      numberingScheme: values.numberingScheme,
      unitPrefix: resolveUnitPrefix(values.unitPrefixOption, values.unitPrefix),
      startNumber: parseInt(values.startNumber, 10) || 1,
      padLength: parseInt(values.padLength, 10) || 0,
      unitsPerFloor: resolvedCounts,
    }).slice(0, 20);
  }, [floors, computedTotal, values, resolvedCounts]);

  const setFloorCount = (floorIdx: number, count: string) => {
    if (totalDriven) {
      onChange(
        "unitsPerFloor",
        setEditableFloorCount(
          values.unitsPerFloor,
          floors,
          totalUnits,
          floorIdx,
          count,
        ),
      );
      return;
    }

    const next = [...values.unitsPerFloor];
    while (next.length < floors) next.push("");
    next[floorIdx] = count;
    onChange("unitsPerFloor", next);
  };

  const lastFloorIndex = floors - 1;

  return (
    <div
      className={cn(
        "space-y-5",
        disabled && "pointer-events-none opacity-50",
      )}
    >
      <p className="text-sm font-medium text-slate-800">Apartment Settings</p>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Field label="Unit Prefix" htmlFor="unitPrefixOption">
          <Select
            value={values.unitPrefixOption}
            onValueChange={(v) =>
              onChange("unitPrefixOption", v as UnitPrefixOption)
            }
          >
            <SelectTrigger id="unitPrefixOption" className={baseInput}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {UNIT_PREFIX_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        {values.unitPrefixOption === "custom" && (
          <Field label="Custom Prefix" htmlFor="unitPrefix">
            <Input
              id="unitPrefix"
              value={values.unitPrefix}
              onChange={(e) => onChange("unitPrefix", e.target.value)}
              placeholder="e.g. Flat"
              className={baseInput}
            />
          </Field>
        )}

        <Field label="Numbering Style" htmlFor="numberingScheme">
          <Select
            value={values.numberingScheme}
            onValueChange={(v) =>
              onChange("numberingScheme", v as UnitNumberingScheme)
            }
          >
            <SelectTrigger id="numberingScheme" className={baseInput}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NUMBERING_SCHEME_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-slate-500">
            {
              NUMBERING_SCHEME_OPTIONS.find(
                (o) => o.value === values.numberingScheme,
              )?.description
            }
          </p>
        </Field>

        {values.numberingScheme === "sequential" && (
          <Field
            label="Start Number"
            htmlFor="startNumber"
            hint="First number in the sequence (continues across floors)"
          >
            <Input
              id="startNumber"
              type="number"
              min={1}
              value={values.startNumber}
              onChange={(e) => onChange("startNumber", e.target.value)}
              className={baseInput}
            />
          </Field>
        )}

        {values.numberingScheme === "sequential" && (
          <Field
            label="Zero Padding"
            htmlFor="padLength"
            hint="0 = no padding (1, 2, 3). 3 = 001, 002, 003"
          >
            <Input
              id="padLength"
              type="number"
              min={0}
              max={6}
              value={values.padLength}
              onChange={(e) => onChange("padLength", e.target.value)}
              className={baseInput}
            />
          </Field>
        )}

        <Field
          label="Default Size (m²)"
          htmlFor="defaultSizeSqft"
          hint="Optional"
        >
          <Input
            id="defaultSizeSqft"
            type="number"
            min={0}
            value={values.defaultSizeSqft}
            onChange={(e) => onChange("defaultSizeSqft", e.target.value)}
            placeholder="Optional"
            className={baseInput}
          />
        </Field>

        <Field
          label="Default Monthly Rent"
          htmlFor="defaultMonthlyRent"
          hint="Optional fallback — floor-specific rates take priority"
        >
          <Input
            id="defaultMonthlyRent"
            type="number"
            min={0}
            value={values.defaultMonthlyRent}
            onChange={(e) => onChange("defaultMonthlyRent", e.target.value)}
            placeholder="Optional"
            className={baseInput}
          />
        </Field>
      </div>

      {floors >= 1 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label className="text-sm font-medium text-slate-700">
              Units per floor
            </Label>
            <span className="text-sm font-medium text-slate-900">
              Total: {computedTotal} unit{computedTotal !== 1 ? "s" : ""}
              {totalDriven && (
                <span className="ml-1 font-normal text-slate-500">
                  of {totalUnits}
                </span>
              )}
            </span>
          </div>
          {totalDriven && floors > 1 && (
            <p className="text-xs text-slate-500">
              Last floor receives remaining units
            </p>
          )}
          {errors.unitsPerFloor && (
            <p className="text-xs text-red-600">{errors.unitsPerFloor}</p>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {Array.from({ length: floors }, (_, i) => i + 1).map((floor) => {
              const floorIdx = floor - 1;
              const isLastFloor = totalDriven && floorIdx === lastFloorIndex;
              const displayValue = isLastFloor
                ? String(resolvedCounts[floorIdx] ?? 0)
                : (values.unitsPerFloor[floorIdx] ?? "");
              const maxForFloor =
                totalDriven && !isLastFloor
                  ? maxUnitsForEditableFloor(
                      values.unitsPerFloor,
                      floorIdx,
                      floors,
                      totalUnits,
                    )
                  : undefined;

              return (
                <Field
                  key={floor}
                  label={`Floor ${floor} Units`}
                  htmlFor={`floor-${floor}-units`}
                  hint={
                    isLastFloor ? "Auto-calculated from remaining units" : undefined
                  }
                >
                  <Input
                    id={`floor-${floor}-units`}
                    type="number"
                    min={0}
                    max={
                      maxForFloor !== undefined &&
                      Number.isFinite(maxForFloor)
                        ? maxForFloor
                        : undefined
                    }
                    value={displayValue}
                    onChange={(e) => setFloorCount(floorIdx, e.target.value)}
                    readOnly={isLastFloor}
                    placeholder="0"
                    className={isLastFloor ? readOnlyInput : baseInput}
                  />
                </Field>
              );
            })}
          </div>
        </div>
      )}

      {showPreview && previewRows.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/50">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-medium text-slate-900">Preview</p>
            <p className="text-xs text-slate-500">
              Showing first {previewRows.length} of {computedTotal} units
            </p>
          </div>
          <div className="max-h-48 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Unit number</th>
                  <th className="px-4 py-2">Floor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewRows.map((row) => (
                  <tr key={`${row.floorNumber}-${row.unitNumber}`}>
                    <td className="px-4 py-2 font-medium text-slate-900">
                      {row.unitNumber}
                    </td>
                    <td className="px-4 py-2 text-slate-600">{row.floorNumber}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
