"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  Save,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import {
  notifyUtilityCompanySwitched,
  setActiveUtilityCompanyId,
} from "@/lib/utility-active-company";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { baseInput, Field, inputError, SectionHeader } from "../Field";
import {
  UTILITY_TYPE_BADGE,
  formatMoney,
  type AssignedUtilityCompany,
  type UtilityType,
} from "../types";
import { BulkBillTable } from "./BulkBillTable";
import { UnitSearchCombobox } from "./UnitSearchCombobox";
import {
  TYPE_META,
  bulkRowsGrandTotal,
  companyHeaders,
  computeLive,
  defaultBillPeriodDates,
  emptyBulkRow,
  findDuplicateUnitIds,
  formatReadingInput,
  parseNumericInput,
  pickCompanyForType,
  type BillFormMode,
  type BillingContext,
  type BulkBillRow,
  type OccupiedUnit,
} from "./bill-form-utils";
import { DateInput } from "@/components/ui/date-input";

function TypeSelector({
  availableTypes,
  companies,
  selectedType,
  selectedCompanyId,
  onPickType,
  onPickCompany,
}: {
  availableTypes: UtilityType[];
  companies: AssignedUtilityCompany[];
  selectedType: UtilityType | "";
  selectedCompanyId: string;
  onPickType: (type: UtilityType) => void;
  onPickCompany: (id: string) => void;
}) {
  const companiesForType = selectedType
    ? companies.filter((c) => c.type === selectedType)
    : [];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {availableTypes.map((type) => {
          const meta = TYPE_META[type];
          const Icon = meta.icon;
          const badge = UTILITY_TYPE_BADGE[type];
          const active = selectedType === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onPickType(type)}
              className={cn(
                "relative flex flex-col rounded-lg border p-4 text-left transition-all",
                active
                  ? "border-teal-700 bg-teal-50/60 ring-1 ring-teal-700"
                  : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/50",
              )}
            >
              {active && (
                <div className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-teal-800 text-white">
                  <Check className="h-3 w-3" />
                </div>
              )}
              <div
                className={cn(
                  "mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br text-white",
                  meta.gradient,
                )}
              >
                <Icon className="h-4 w-4" />
              </div>
              <p className="text-sm font-semibold text-slate-900">{badge.label}</p>
              <p className="mt-0.5 text-xs text-slate-500">{meta.hint}</p>
            </button>
          );
        })}
      </div>

      {selectedType && companiesForType.length > 1 && (
        <Field label="Service provider" required>
          <div className="grid gap-2 sm:grid-cols-2">
            {companiesForType.map((company) => {
              const active = selectedCompanyId === company.id;
              return (
                <button
                  key={company.id}
                  type="button"
                  onClick={() => onPickCompany(company.id)}
                  className={cn(
                    "rounded-lg border px-3 py-2.5 text-left text-sm transition",
                    active
                      ? "border-teal-700 bg-teal-50 ring-1 ring-teal-700"
                      : "border-slate-200 hover:border-slate-300",
                  )}
                >
                  <p className="font-medium text-slate-900">{company.name}</p>
                </button>
              );
            })}
          </div>
        </Field>
      )}
    </div>
  );
}

function PeriodFields({
  periodStart,
  periodEnd,
  dueDate,
  onPeriodStartChange,
  onPeriodEndChange,
  onDueDateChange,
}: {
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  onPeriodStartChange: (v: string) => void;
  onPeriodEndChange: (v: string) => void;
  onDueDateChange: (v: string) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label="Period start" htmlFor="periodStart">
        <DateInput
          id="periodStart"
          value={periodStart}
          onChange={(e) => onPeriodStartChange(e.target.value)}
          className={baseInput}
        />
      </Field>
      <Field label="Period end" htmlFor="periodEnd">
        <DateInput
          id="periodEnd"
          value={periodEnd}
          onChange={(e) => onPeriodEndChange(e.target.value)}
          className={baseInput}
        />
      </Field>
      <Field label="Due date" htmlFor="dueDate">
        <DateInput
          id="dueDate"
          value={dueDate}
          onChange={(e) => onDueDateChange(e.target.value)}
          className={baseInput}
        />
      </Field>
    </div>
  );
}

export function BillForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const initialMode: BillFormMode =
    searchParams.get("mode") === "bulk" ? "bulk" : "single";

  const [mode, setMode] = useState<BillFormMode>(initialMode);
  const [selectedType, setSelectedType] = useState<UtilityType | "">("");
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [selectedUnit, setSelectedUnit] = useState<OccupiedUnit | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [previousReading, setPreviousReading] = useState("");
  const [currentReading, setCurrentReading] = useState("");
  const [previousBalance, setPreviousBalance] = useState("");
  const [fixedAmount, setFixedAmount] = useState("");
  const [rate, setRate] = useState(0);
  const [unitLabel, setUnitLabel] = useState("KW");
  const [billingMode, setBillingMode] = useState<"METERED" | "FIXED">("METERED");
  const initialPeriodDates = useRef(defaultBillPeriodDates());
  const [periodStart, setPeriodStart] = useState(
    initialPeriodDates.current.periodStart,
  );
  const [periodEnd, setPeriodEnd] = useState(
    initialPeriodDates.current.periodEnd,
  );
  const [dueDate, setDueDate] = useState(initialPeriodDates.current.dueDate);
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [readingError, setReadingError] = useState<string | null>(null);
  const [bulkRows, setBulkRows] = useState<BulkBillRow[]>([emptyBulkRow()]);

  const isFixed = billingMode === "FIXED";

  const { data: companies = [], isLoading: loadingCompanies } = useQuery({
    queryKey: ["utility-my-companies"],
    queryFn: async () => {
      const res = await apiFetch<AssignedUtilityCompany[]>(
        "/api/v1/utility/my-companies",
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    staleTime: 30_000,
  });

  const availableTypes = useMemo(() => {
    const set = new Set<UtilityType>();
    for (const c of companies) set.add(c.type);
    return [...set];
  }, [companies]);

  const selectedCompany =
    companies.find((c) => c.id === selectedCompanyId) ?? null;

  useEffect(() => {
    if (!companies.length) return;
    const typeParam = searchParams.get("type")?.toUpperCase() as
      | UtilityType
      | undefined;
    const companyParam = searchParams.get("companyId");
    if (companyParam && companies.some((c) => c.id === companyParam)) {
      const match = companies.find((c) => c.id === companyParam)!;
      setSelectedType(match.type);
      setSelectedCompanyId(match.id);
      setActiveUtilityCompanyId(match.id);
      setBillingMode(match.type === "WASTE" ? "FIXED" : "METERED");
    } else if (
      typeParam &&
      (typeParam === "ELECTRICITY" ||
        typeParam === "WATER" ||
        typeParam === "WASTE") &&
      companies.some((c) => c.type === typeParam)
    ) {
      setSelectedType(typeParam);
      const auto = pickCompanyForType(companies, typeParam);
      if (auto) {
        setSelectedCompanyId(auto.id);
        setActiveUtilityCompanyId(auto.id);
        setBillingMode(typeParam === "WASTE" ? "FIXED" : "METERED");
      }
    }
  }, [companies, searchParams]);

  useEffect(() => {
    if (!selectedType) return;
    const auto = pickCompanyForType(
      companies.filter((c) => c.type === selectedType),
      selectedType,
    );
    if (auto && selectedCompanyId !== auto.id) {
      setSelectedCompanyId(auto.id);
      setActiveUtilityCompanyId(auto.id);
    } else if (
      selectedCompanyId &&
      !companies.some((c) => c.id === selectedCompanyId && c.type === selectedType)
    ) {
      setSelectedCompanyId("");
    }
  }, [selectedType, companies, selectedCompanyId]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    setActiveUtilityCompanyId(selectedCompanyId);
    setSelectedUnit(null);
    setSelectedUnitId("");
    setBulkRows([emptyBulkRow()]);
  }, [selectedCompanyId]);

  const { data: context, isLoading: loadingContext } = useQuery({
    queryKey: ["utility-unit-billing", selectedCompanyId, selectedUnitId],
    enabled: !!selectedCompanyId && !!selectedUnitId && mode === "single",
    queryFn: async () => {
      const res = await apiFetch<BillingContext>(
        `/api/v1/utility/units/${selectedUnitId}/billing-context`,
        { headers: companyHeaders(selectedCompanyId) },
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
  });

  useEffect(() => {
    if (!context) return;
    setPreviousReading(String(context.previousReading ?? ""));
    setPreviousBalance(String(context.previousBalance ?? ""));
    setRate(context.ratePerUnit);
    setFixedAmount(
      context.fixedAmount != null ? String(context.fixedAmount) : "",
    );
    setUnitLabel(context.unitLabel);
    setBillingMode(context.billingMode === "FIXED" ? "FIXED" : "METERED");
    setCurrentReading("");
    setReadingError(null);
  }, [context]);

  const previousNum = parseNumericInput(previousReading) ?? 0;
  const currentNum = parseNumericInput(currentReading);
  const balanceNum = parseNumericInput(previousBalance) ?? 0;
  const fixedNum = parseNumericInput(fixedAmount);

  const live = useMemo(() => {
    if (isFixed) {
      const usageCost = Math.round((fixedNum ?? 0) * 100) / 100;
      const totalAmount = Math.round((usageCost + balanceNum) * 100) / 100;
      return { unitsUsed: 0, usageCost, totalAmount };
    }
    return computeLive(previousNum, currentNum, rate, balanceNum);
  }, [isFixed, fixedNum, balanceNum, previousNum, currentNum, rate]);

  const duplicateUnitIds = useMemo(
    () => new Set(findDuplicateUnitIds(bulkRows)),
    [bulkRows],
  );

  const bulkSummary = useMemo(
    () => bulkRowsGrandTotal(bulkRows, isFixed),
    [bulkRows, isFixed],
  );

  const excludedUnitIdsForRow = (rowKey: string) =>
    bulkRows
      .filter((r) => r.key !== rowKey && r.unitId)
      .map((r) => r.unitId);

  const pickType = (type: UtilityType) => {
    setSelectedType(type);
    setFormError(null);
    setBillingMode(type === "WASTE" ? "FIXED" : "METERED");
    const auto = pickCompanyForType(companies, type);
    if (auto) {
      setSelectedCompanyId(auto.id);
      setActiveUtilityCompanyId(auto.id);
    } else {
      setSelectedCompanyId("");
    }
  };

  const pickCompany = (id: string) => {
    const company = companies.find((c) => c.id === id);
    if (!company) return;
    setSelectedCompanyId(id);
    setSelectedType(company.type);
    setActiveUtilityCompanyId(id);
    setBillingMode(company.type === "WASTE" ? "FIXED" : "METERED");
    setFormError(null);
  };

  const handleUnitSelect = (unit: OccupiedUnit) => {
    setSelectedUnit(unit);
    setSelectedUnitId(unit.id);
    setFormError(null);
  };

  const loadBulkRowContext = async (rowKey: string, unitId: string) => {
    setBulkRows((rows) =>
      rows.map((r) =>
        r.key === rowKey ? { ...r, loadingContext: true, error: null } : r,
      ),
    );
    try {
      const res = await apiFetch<BillingContext>(
        `/api/v1/utility/units/${unitId}/billing-context`,
        { headers: companyHeaders(selectedCompanyId) },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error));
      }
      const ctx = res.data;
      setBulkRows((rows) =>
        rows.map((r) =>
          r.key === rowKey
            ? {
                ...r,
                unitId,
                unit: ctx.unit,
                previousReading: String(ctx.previousReading ?? ""),
                previousBalance: String(ctx.previousBalance ?? ""),
                fixedAmount:
                  ctx.fixedAmount != null ? String(ctx.fixedAmount) : "",
                rate: ctx.ratePerUnit,
                unitLabel: ctx.unitLabel,
                currentReading: "",
                loadingContext: false,
                error: null,
              }
            : r,
        ),
      );
    } catch (e) {
      setBulkRows((rows) =>
        rows.map((r) =>
          r.key === rowKey
            ? {
                ...r,
                loadingContext: false,
                error: e instanceof Error ? e.message : "Failed to load unit",
              }
            : r,
        ),
      );
    }
  };

  const validateSingle = (): boolean => {
    setFormError(null);
    setReadingError(null);
    if (!selectedType || !selectedCompanyId) {
      setFormError("Select a service type and company.");
      return false;
    }
    if (!selectedUnitId) {
      setFormError("Search and select an occupied unit.");
      return false;
    }
    if (isFixed) {
      if (fixedNum == null || fixedNum <= 0) {
        setReadingError("Enter a fixed amount greater than zero.");
        setFormError("Enter the fixed amount.");
        return false;
      }
    } else if (currentNum == null || currentNum < previousNum) {
      setReadingError(
        currentNum == null
          ? "Enter the current meter reading."
          : "Current reading cannot be less than previous.",
      );
      setFormError("Fix meter readings before submitting.");
      return false;
    }
    return true;
  };

  const handleBulkUnitSelect = (rowKey: string, unit: OccupiedUnit) => {
    const isDuplicate = bulkRows.some(
      (r) => r.key !== rowKey && r.unitId === unit.id,
    );
    if (isDuplicate) {
      setBulkRows((rows) =>
        rows.map((r) =>
          r.key === rowKey
            ? {
                ...r,
                error: `${unit.unitNumber} is already in this batch. Choose a different unit.`,
              }
            : r,
        ),
      );
      setFormError(
        `${unit.unitNumber} is already selected. Each unit can only appear once.`,
      );
      return;
    }
    setFormError(null);
    void loadBulkRowContext(rowKey, unit.id);
  };

  const validateBulk = (): boolean => {
    setFormError(null);
    if (!selectedType || !selectedCompanyId) {
      setFormError("Select a service type and company.");
      return false;
    }
    const filled = bulkRows.filter((r) => r.unitId);
    if (!filled.length) {
      setFormError("Add at least one unit with billing details.");
      return false;
    }
    if (duplicateUnitIds.size > 0) {
      setFormError(
        "Remove duplicate units — each unit can only appear once in a bulk submission.",
      );
      return false;
    }
    for (const row of filled) {
      if (isFixed) {
        const fixed = parseNumericInput(row.fixedAmount);
        if (fixed == null || fixed <= 0) {
          setFormError(`Enter a fixed amount for ${row.unit?.unitNumber ?? "a unit"}.`);
          return false;
        }
      } else {
        const prev = parseNumericInput(row.previousReading) ?? 0;
        const curr = parseNumericInput(row.currentReading);
        if (curr == null || curr < prev) {
          setFormError(
            `Fix meter readings for ${row.unit?.unitNumber ?? "a unit"}.`,
          );
          return false;
        }
      }
    }
    return true;
  };

  const createSingleMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        unitId: selectedUnitId,
        previousBalance: balanceNum,
        notes: notes.trim() || null,
      };
      if (periodStart) body.billingPeriodStart = periodStart;
      if (periodEnd) body.billingPeriodEnd = periodEnd;
      if (dueDate) body.dueDate = dueDate;
      if (isFixed) body.fixedAmount = fixedNum;
      else {
        body.previousReading = previousNum;
        body.currentReading = currentNum;
      }
      const res = await apiFetch("/api/v1/utility/bills", {
        method: "POST",
        headers: companyHeaders(selectedCompanyId),
        body: JSON.stringify(body),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data as { id: string };
    },
    onSuccess: async (data) => {
      if (selectedCompanyId) notifyUtilityCompanySwitched(selectedCompanyId);
      await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      adminToast({ title: "Bill created" });
      router.push(`/dashboard/utility/bills/${data.id}`);
    },
    onError: (err: Error) =>
      adminToast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const createBulkMutation = useMutation({
    mutationFn: async () => {
      const seen = new Set<string>();
      const bills = bulkRows
        .filter((r) => r.unitId)
        .filter((row) => {
          if (seen.has(row.unitId)) return false;
          seen.add(row.unitId);
          return true;
        })
        .map((row) => {
          const line: Record<string, unknown> = {
            unitId: row.unitId,
            previousBalance: parseNumericInput(row.previousBalance) ?? 0,
          };
          if (isFixed) {
            line.fixedAmount = parseNumericInput(row.fixedAmount);
          } else {
            line.previousReading = parseNumericInput(row.previousReading) ?? 0;
            line.currentReading = parseNumericInput(row.currentReading);
          }
          return line;
        });
      const res = await apiFetch("/api/v1/utility/bills/bulk", {
        method: "POST",
        headers: companyHeaders(selectedCompanyId),
        body: JSON.stringify({
          billingPeriodStart: periodStart || null,
          billingPeriodEnd: periodEnd || null,
          dueDate: dueDate || null,
          bills,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data as { id: string }[];
    },
    onSuccess: async (data) => {
      if (selectedCompanyId) notifyUtilityCompanySwitched(selectedCompanyId);
      await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      adminToast({
        title: `${data.length} bill${data.length === 1 ? "" : "s"} created`,
      });
      if (data.length === 1) {
        router.push(`/dashboard/utility/bills/${data[0].id}`);
      } else {
        router.push("/dashboard/utility/bills");
      }
    },
    onError: (err: Error) =>
      adminToast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const isPending = createSingleMutation.isPending || createBulkMutation.isPending;

  const handleSubmit = () => {
    if (mode === "single") {
      if (!validateSingle()) return;
      createSingleMutation.mutate();
    } else {
      if (!validateBulk()) return;
      createBulkMutation.mutate();
    }
  };

  if (loadingCompanies) {
    return (
      <div className="min-h-screen bg-slate-50 p-6">
        <div className="mx-auto max-w-4xl space-y-4">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-96 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center sm:justify-between md:px-8">
          <div>
            <Link
              href="/dashboard/utility/bills"
              className="text-sm text-slate-500 transition-colors hover:text-slate-800"
            >
              ← Back to bills
            </Link>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
              Create bill
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {mode === "single"
                ? "Issue a service bill for one occupied unit"
                : "Bill multiple units in one submission"}
            </p>
          </div>
          <Tabs
            value={mode}
            onValueChange={(v) => {
              setMode(v as BillFormMode);
              setFormError(null);
            }}
            className="w-full sm:w-auto"
          >
            <TabsList className="grid h-10 w-full grid-cols-2 sm:w-[260px]">
              <TabsTrigger value="single">Single</TabsTrigger>
              <TabsTrigger value="bulk">Bulk</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 md:px-8">
        {formError && (
          <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {formError}
          </div>
        )}

        {!availableTypes.length ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            No service providers are assigned to your account. Contact your
            property admin.
          </div>
        ) : (
          <>
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 px-6 py-5">
                <SectionHeader
                  title="Service type"
                  description="Choose the service you are billing for"
                />
              </div>
              <div className="px-6 pb-6 pt-2">
                <TypeSelector
                  availableTypes={availableTypes}
                  companies={companies}
                  selectedType={selectedType}
                  selectedCompanyId={selectedCompanyId}
                  onPickType={pickType}
                  onPickCompany={pickCompany}
                />
                {selectedCompany && (
                  <p className="mt-4 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    Billing as{" "}
                    <span className="font-medium text-slate-800">
                      {selectedCompany.name}
                    </span>
                  </p>
                )}
              </div>
            </section>

            {mode === "single" ? (
              <>
                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-6 py-5">
                    <SectionHeader
                      title="Unit"
                      description="Search by unit number, building name, or tenant"
                    />
                  </div>
                  <div className="px-6 pb-6 pt-2">
                    <Field label="Occupied unit" required>
                      <UnitSearchCombobox
                        companyId={selectedCompanyId}
                        value={selectedUnitId}
                        selectedUnit={selectedUnit}
                        onSelect={handleUnitSelect}
                        onClear={() => {
                          setSelectedUnit(null);
                          setSelectedUnitId("");
                        }}
                        disabled={!selectedCompanyId}
                      />
                    </Field>
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-6 py-5">
                    <SectionHeader
                      title="Billing period"
                      description="Defaults to the current month · due on the 5th"
                    />
                  </div>
                  <div className="px-6 pb-6 pt-2">
                    <PeriodFields
                      periodStart={periodStart}
                      periodEnd={periodEnd}
                      dueDate={dueDate}
                      onPeriodStartChange={setPeriodStart}
                      onPeriodEndChange={setPeriodEnd}
                      onDueDateChange={setDueDate}
                    />
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-6 py-5">
                    <SectionHeader
                      title={isFixed ? "Fixed fee" : "Meter readings"}
                      description={
                        isFixed
                          ? "Flat waste fee for this period"
                          : `Readings in ${unitLabel} · rate ${formatMoney(rate)} per ${unitLabel}`
                      }
                    />
                  </div>
                  <div className="px-6 pb-6 pt-2">
                  {loadingContext && selectedUnitId ? (
                    <div className="space-y-3">
                      <Skeleton className="h-10 w-full" />
                      <Skeleton className="h-10 w-full" />
                    </div>
                  ) : isFixed ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field
                        label="Fixed amount"
                        required
                        error={readingError ?? undefined}
                      >
                        <Input
                          value={fixedAmount}
                          onChange={(e) => {
                            setFixedAmount(e.target.value);
                            setReadingError(null);
                          }}
                          onBlur={(e) =>
                            setFixedAmount(formatReadingInput(e.target.value))
                          }
                          className={cn(baseInput, readingError && inputError)}
                        />
                      </Field>
                      <Field label="Previous balance">
                        <Input
                          value={previousBalance}
                          onChange={(e) => setPreviousBalance(e.target.value)}
                          onBlur={(e) =>
                            setPreviousBalance(formatReadingInput(e.target.value))
                          }
                          className={cn(baseInput, "tabular-nums")}
                        />
                      </Field>
                    </div>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field label="Previous reading">
                        <Input
                          value={previousReading}
                          onChange={(e) => setPreviousReading(e.target.value)}
                          onBlur={(e) =>
                            setPreviousReading(formatReadingInput(e.target.value))
                          }
                          className={cn(baseInput, "tabular-nums")}
                        />
                      </Field>
                      <Field label="Current reading" required error={readingError ?? undefined}>
                        <Input
                          value={currentReading}
                          onChange={(e) => {
                            setCurrentReading(e.target.value);
                            setReadingError(null);
                          }}
                          onBlur={(e) =>
                            setCurrentReading(formatReadingInput(e.target.value))
                          }
                          className={cn(baseInput, "tabular-nums", readingError && inputError)}
                        />
                      </Field>
                      <Field label="Previous balance">
                        <Input
                          value={previousBalance}
                          onChange={(e) => setPreviousBalance(e.target.value)}
                          onBlur={(e) =>
                            setPreviousBalance(formatReadingInput(e.target.value))
                          }
                          className={cn(baseInput, "tabular-nums")}
                        />
                      </Field>
                    </div>
                  )}

                  {!loadingContext && (selectedUnitId || isFixed) && (
                    <div className="mt-5 flex items-center justify-between rounded-lg border border-teal-100 bg-teal-50/50 px-4 py-3.5">
                      <span className="text-sm font-medium text-slate-700">
                        Total due
                      </span>
                      <span className="text-xl font-semibold tabular-nums text-slate-900">
                        {formatMoney(live.totalAmount)}
                      </span>
                    </div>
                  )}
                  </div>
                </section>
              </>
            ) : (
              <>
                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-6 py-5">
                    <SectionHeader
                      title="Billing period"
                      description="Shared across all units in this bulk submission"
                    />
                  </div>
                  <div className="px-6 pb-6 pt-2">
                    <PeriodFields
                      periodStart={periodStart}
                      periodEnd={periodEnd}
                      dueDate={dueDate}
                      onPeriodStartChange={setPeriodStart}
                      onPeriodEndChange={setPeriodEnd}
                      onDueDateChange={setDueDate}
                    />
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-6 py-5">
                    <SectionHeader
                      title="Line items"
                      description="Each row creates a separate bill — one per unit"
                    />
                  </div>
                  <div className="px-4 pb-6 pt-2 sm:px-6">
                    <BulkBillTable
                      rows={bulkRows}
                      isFixed={isFixed}
                      companyId={selectedCompanyId}
                      duplicateUnitIds={duplicateUnitIds}
                      onAddRow={() =>
                        setBulkRows((rows) => [...rows, emptyBulkRow()])
                      }
                      onRemoveRow={(key) =>
                        setBulkRows((rows) => rows.filter((r) => r.key !== key))
                      }
                      onUnitSelect={handleBulkUnitSelect}
                      onUnitClear={(rowKey) =>
                        setBulkRows((rows) =>
                          rows.map((r) =>
                            r.key === rowKey
                              ? { ...emptyBulkRow(), key: rowKey }
                              : r,
                          ),
                        )
                      }
                      onRowChange={(rowKey, patch) =>
                        setBulkRows((rows) =>
                          rows.map((r) =>
                            r.key === rowKey ? { ...r, ...patch } : r,
                          ),
                        )
                      }
                      excludedUnitIdsForRow={excludedUnitIdsForRow}
                    />
                  </div>
                </section>
              </>
            )}

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="px-6 py-5">
                <Field label="Notes" htmlFor="notes" hint="Optional — visible on the bill">
                  <Input
                    id="notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Additional notes for this bill"
                    className={baseInput}
                  />
                </Field>
              </div>
            </section>
          </>
        )}
      </div>

      {availableTypes.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/80">
          <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between md:px-8">
            <div className="min-w-0">
              {mode === "bulk" && bulkSummary.billCount > 0 ? (
                <>
                  <p className="text-sm font-medium text-slate-900">
                    {bulkSummary.billCount} bill
                    {bulkSummary.billCount === 1 ? "" : "s"} ·{" "}
                    <span className="tabular-nums">
                      {formatMoney(bulkSummary.totalAmount)}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {duplicateUnitIds.size > 0
                      ? "Fix duplicate units before submitting"
                      : "Review line items above before saving"}
                  </p>
                </>
              ) : mode === "single" && selectedUnitId ? (
                <>
                  <p className="text-sm font-medium text-slate-900">
                    Total due{" "}
                    <span className="tabular-nums">
                      {formatMoney(live.totalAmount)}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {selectedUnit?.unitNumber ?? "Unit"} · {selectedCompany?.name}
                  </p>
                </>
              ) : (
                <p className="text-sm text-slate-500">
                  {mode === "bulk"
                    ? "Add units to see batch summary"
                    : "Select a unit to see total"}
                </p>
              )}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              <Button type="button" variant="outline" asChild className="border-slate-200">
                <Link href="/dashboard/utility/bills">Cancel</Link>
              </Button>
              <Button
                type="button"
                disabled={
                  isPending ||
                  !selectedCompanyId ||
                  (mode === "bulk" && duplicateUnitIds.size > 0)
                }
                onClick={handleSubmit}
                className="bg-teal-800 hover:bg-teal-900"
              >
                <Save className="mr-2 h-4 w-4" />
                {isPending
                  ? "Saving…"
                  : mode === "bulk"
                    ? "Save bills"
                    : "Save bill"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
