"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "@/lib/portal-link";
import {
  AlertCircle,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Home,
  Image as ImageIcon,
  Info,
  Layers,
  Save,
  Trash2,
  UploadCloud,
  Droplets,
  Zap,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateUnitRelatedCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";

import {
  collectUnitFormErrors,
  errorsForStep,
  FIELD_LABELS,
  formatErrorSummary,
  getFirstErrorStep,
  STEP_FIELD_KEYS,
  type UnitStepId,
} from "./unit-validation";
import {
  formToApiPayload,
  INITIAL_UNIT_FORM,
  layoutFieldsFromCatalog,
  type UnitDetail,
  type UnitFormData,
  type UnitRow,
  type UnitTypeCatalogOption,
  unitToFormData,
} from "./types";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { currencySymbol, formatMoney } from "@/lib/money";

const STEPS: { id: UnitStepId; title: string; description: string }[] = [
  { id: "basic", title: "Basic Info", description: "Building, unit & layout" },
  { id: "pricing", title: "Pricing", description: "Monthly & lease rates" },
  { id: "gallery", title: "Gallery", description: "Photos & media" },
];

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";
const inputError =
  "border-red-300 focus-visible:ring-red-200 focus-visible:border-red-500";

interface BuildingOption {
  id: string;
  name: string;
  floors?: number | null;
}

type Props =
  | { mode: "create" }
  | { mode: "edit"; unit: UnitDetail };

function Field({
  label,
  htmlFor,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </Label>
      {children}
      {error ? (
        <p className="flex items-start gap-1 text-xs text-red-600">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className="text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

function SectionHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="mb-6 border-b border-slate-100 pb-5">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
    </div>
  );
}

function MoneyInput({
  id,
  value,
  onChange,
  placeholder,
  error,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  error?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex h-10 overflow-hidden rounded-md border bg-white shadow-sm transition-[color,box-shadow]",
        error
          ? "border-red-300 focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-200"
          : "border-slate-200 focus-within:border-slate-900 focus-within:ring-2 focus-within:ring-slate-900/10",
      )}
    >
      <span
        aria-hidden
        className="flex min-w-10 shrink-0 items-center justify-center border-r border-slate-200 bg-slate-50 px-2.5 text-sm font-medium text-slate-500"
      >
        {currencySymbol()}
      </span>
      <input
        id={id}
        type="number"
        min={0}
        step={0.01}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onWheel={(e) => e.currentTarget.blur()}
        placeholder={placeholder ?? "0.00"}
        className="min-w-0 flex-1 border-0 bg-transparent px-3 text-sm tabular-nums text-slate-900 outline-none placeholder:text-slate-400 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
    </div>
  );
}

export function UnitFormWizard(props: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isEdit = props.mode === "edit";
  const unit = isEdit ? props.unit : undefined;

  const [activeStep, setActiveStep] = useState<UnitStepId>("basic");
  const [form, setForm] = useState<UnitFormData>(() =>
    unit ? unitToFormData(unit) : INITIAL_UNIT_FORM,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showValidationBanner, setShowValidationBanner] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(
    unit?.imageUrl ?? null,
  );
  const [galleryPreviews, setGalleryPreviews] = useState<
    {
      id: string;
      url: string;
      name: string;
      file?: File;
      isExisting?: boolean;
    }[]
  >(
    () =>
      unit?.documents
        ?.filter((d) => d.type === "UNIT_GALLERY")
        .map((d) => ({
          id: d.id,
          url: d.url,
          name: d.name,
          isExisting: true,
        })) ?? [],
  );

  useEffect(() => {
    if (unit) {
      setForm(unitToFormData(unit));
      setImagePreview(unit.imageUrl ?? null);
      setGalleryPreviews(
        unit.documents
          ?.filter((d) => d.type === "UNIT_GALLERY")
          .map((d) => ({
            id: d.id,
            url: d.url,
            name: d.name,
            isExisting: true,
          })) ?? [],
      );
    }
  }, [unit]);

  useEffect(() => {
    if (Object.keys(errors).length === 0) {
      setShowValidationBanner(false);
    }
  }, [errors]);

  const { data: buildings, isLoading: loadingBuildings } = useQuery({
    queryKey: ["buildings", "options"],
    queryFn: async () => {
      const response = await apiFetch<BuildingOption[]>(
        "/api/v1/admin/buildings",
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load buildings",
        );
      }
      return response.data || [];
    },
    staleTime: 60 * 1000,
  });

  const { data: unitTypes = [] } = useQuery({
    queryKey: ["unit-types", "options"],
    queryFn: async () => {
      const response = await apiFetch<(UnitTypeCatalogOption & { isActive: boolean })[]>(
        "/api/v1/admin/unit-types?limit=100&isActive=true",
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load unit types",
        );
      }
      return (response.data || []).filter((t) => t.isActive);
    },
    staleTime: 60 * 1000,
  });

  const selectedBuilding = useMemo(() => {
    const id = isEdit ? unit?.building?.id : form.buildingId;
    return (buildings || []).find((b) => b.id === id);
  }, [buildings, form.buildingId, isEdit, unit?.building?.id]);

  const validationOptions = useMemo(
    () => ({
      mode: props.mode,
      buildingFloors: selectedBuilding?.floors ?? unit?.building?.floors,
    }),
    [props.mode, selectedBuilding?.floors, unit?.building?.floors],
  );

  const selectedUnitType = useMemo(
    () => unitTypes.find((t) => t.id === form.unitTypeId),
    [unitTypes, form.unitTypeId],
  );
  const selectedUnitTypeRate =
    selectedUnitType?.serviceChargeRate ??
    (unit?.unitTypeCatalog?.id === form.unitTypeId
      ? unit?.unitTypeCatalog?.serviceChargeRate
      : null) ??
    null;
  const serviceChargeHint = !form.unitTypeId
    ? "No Unit Type selected — set an override or enter the amount when invoicing"
    : selectedUnitTypeRate != null
      ? `Leave empty to use the ${selectedUnitType?.name ?? "Unit Type"} rate (${formatMoney(selectedUnitTypeRate)}/month)`
      : "This Unit Type has no service charge rate — set an override here";

  const stepIndex = STEPS.findIndex((s) => s.id === activeStep);
  const floorsConfigured =
    selectedBuilding?.floors != null && selectedBuilding.floors >= 1;

  const progress = useMemo(() => {
    let score = 0;
    if (isEdit || form.buildingId.trim()) score += 15;
    if (form.unitNumber.trim()) score += 15;
    // Occupancy is derived from the Unit's Lease, so there is no status to fill.
    if (form.floorNumber.trim()) score += 20;
    if (form.rooms.trim() || form.bathrooms.trim() || form.kitchens.trim()) {
      score += 10;
    }
    if (form.sizeSqft.trim()) score += 10;
    if (form.monthlyRent.trim()) score += 15;
    if (
      form.dailyRent.trim() ||
      form.weeklyRent.trim() ||
      form.biAnnualRent.trim() ||
      form.annualRent.trim()
    ) {
      score += 5;
    }
    if (imagePreview || form.imageFile) score += 5;
    if (galleryPreviews.length > 0) score += 5;
    return Math.min(score, 100);
  }, [form, galleryPreviews.length, imagePreview, isEdit]);

  const setField = <K extends keyof UnitFormData>(
    key: K,
    value: UnitFormData[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key as string]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key as string];
        return next;
      });
    }
  };

  const applyCatalogUnitType = (typeId: string) => {
    if (!typeId || typeId === "__none__") {
      setForm((prev) => ({ ...prev, unitTypeId: "", unitType: "" }));
      return;
    }
    const catalog = unitTypes.find((t) => t.id === typeId);
    if (!catalog) {
      setField("unitTypeId", typeId);
      return;
    }
    setForm((prev) => ({
      ...prev,
      ...layoutFieldsFromCatalog(catalog),
    }));
    setErrors((prev) => {
      const next = { ...prev };
      for (const key of [
        "rooms",
        "bathrooms",
        "laundryRooms",
        "kitchens",
        "sizeSqft",
      ]) {
        delete next[key];
      }
      return next;
    });
  };

  const applyValidationFailure = (allErrors: Record<string, string>) => {
    setErrors(allErrors);
    setShowValidationBanner(true);
    setActiveStep(getFirstErrorStep(allErrors));
    adminToast({
      title: "Please fix validation errors before saving",
      description: formatErrorSummary(allErrors),
      variant: "destructive",
    });
  };

  const validateStep = (step: UnitStepId): boolean => {
    const allErrors = collectUnitFormErrors(form, validationOptions);
    const stepErrors = errorsForStep(step, allErrors);

    setErrors((prev) => {
      const next = { ...prev };
      STEP_FIELD_KEYS[step].forEach((key) => delete next[key]);
      return { ...next, ...stepErrors };
    });

    if (Object.keys(stepErrors).length > 0) {
      setShowValidationBanner(true);
      adminToast({
        title: "Complete this step",
        description: formatErrorSummary(stepErrors),
        variant: "destructive",
      });
      const firstField = STEP_FIELD_KEYS[step].find((key) => stepErrors[key]);
      if (firstField) {
        window.setTimeout(() => {
          document.getElementById(firstField)?.focus({ preventScroll: false });
        }, 100);
      }
    }

    return Object.keys(stepErrors).length === 0;
  };

  const validateForSave = (): boolean => {
    const allErrors = collectUnitFormErrors(form, validationOptions);
    if (Object.keys(allErrors).length === 0) {
      setShowValidationBanner(false);
      return true;
    }
    applyValidationFailure(allErrors);
    return false;
  };

  const uploadMedia = async (unitId: string) => {
    if (form.imageFile) {
      const fd = new FormData();
      fd.append("file", form.imageFile);
      const r = await apiFetch(`/api/v1/admin/units/upload/${unitId}/image`, {
        method: "POST",
        body: fd,
      });
      if (!r.success) {
        adminToast({
          title: "Image upload failed",
          description: formatApiError(r.error) || "Could not upload main image",
          variant: "destructive",
        });
      } else {
        setField("imageFile", null);
      }
    }

    if (form.galleryFiles.length > 0) {
      const fd = new FormData();
      form.galleryFiles.forEach((file, i) => {
        fd.append(`gallery_${i}`, file);
      });
      const r = await apiFetch(
        `/api/v1/admin/units/upload/${unitId}/gallery`,
        { method: "POST", body: fd },
      );
      if (!r.success) {
        adminToast({
          title: "Gallery upload failed",
          description: formatApiError(r.error) || "Could not upload gallery",
          variant: "destructive",
        });
      } else {
        setField("galleryFiles", []);
      }
    }
  };

  const saveMutation = useMutation({
    mutationFn: async (redirectAfter: boolean) => {
      const payload = formToApiPayload(form);
      const buildingId = isEdit ? unit!.buildingId : form.buildingId;

      if (isEdit) {
        const response = await apiFetch(
          `/api/v1/admin/buildings/${buildingId}/units/${unit!.id}`,
          { method: "PUT", body: JSON.stringify(payload) },
        );
        if (!response.success) {
          throw new Error(formatApiError(response.error) || "Failed to update unit");
        }
        await uploadMedia(unit!.id);
        return { id: unit!.id, redirectAfter };
      }

      const response = await apiFetch<UnitRow>(
        `/api/v1/admin/buildings/${buildingId}/units`,
        { method: "POST", body: JSON.stringify(payload) },
      );
      if (!response.success || !response.data) {
        throw new Error(formatApiError(response.error) || "Failed to create unit");
      }
      await uploadMedia(response.data.id);
      return { id: response.data.id, redirectAfter };
    },
    onSuccess: async (result) => {
      adminToast({
        title: isEdit ? "Apartment saved" : "Apartment created",
        description: "Changes saved successfully.",
      });
      await invalidateUnitRelatedCaches(queryClient);
      if (result.redirectAfter) {
        router.push("/dashboard/admin/units");
      }
    },
    onError: (err: Error) => {
      adminToast({
        title: "Could not save apartment",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const goToStep = (step: UnitStepId) => setActiveStep(step);

  const stepHasErrors = (stepId: UnitStepId) =>
    STEP_FIELD_KEYS[stepId].some((key) => errors[key]);

  const handleSave = (redirectAfter: boolean) => {
    if (!validateForSave()) return;
    saveMutation.mutate(redirectAfter);
  };

  const goNext = () => {
    if (!validateStep(activeStep)) return;
    const next = STEPS[stepIndex + 1];
    if (next) setActiveStep(next.id);
  };

  const goPrev = () => {
    const prev = STEPS[stepIndex - 1];
    if (prev) setActiveStep(prev.id);
  };

  const handleImageChange = (file: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setErrors((e) => ({ ...e, imageFile: "Image must be 2MB or smaller" }));
      return;
    }
    setField("imageFile", file);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleGalleryChange = (files: FileList | null) => {
    if (!files?.length) return;
    const valid: File[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 2 * 1024 * 1024) {
        adminToast({
          title: "File too large",
          description: `${file.name} exceeds 2MB limit`,
          variant: "destructive",
        });
        continue;
      }
      valid.push(file);
    }
    if (!valid.length) return;

    setField("galleryFiles", [...form.galleryFiles, ...valid]);
    setGalleryPreviews((prev) => [
      ...prev,
      ...valid.map((f) => ({
        id: `new-${crypto.randomUUID()}`,
        url: URL.createObjectURL(f),
        name: f.name,
        file: f,
      })),
    ]);
  };

  const removeGalleryPreview = (id: string) => {
    setGalleryPreviews((prev) => {
      const removed = prev.find((p) => p.id === id);
      if (removed?.file) {
        setForm((f) => ({
          ...f,
          galleryFiles: f.galleryFiles.filter((file) => file !== removed.file),
        }));
      }
      return prev.filter((p) => p.id !== id);
    });
  };

  const pageTitle = isEdit
    ? `Edit apartment ${unit?.unitNumber ?? ""}`.trim()
    : "Register new apartment";

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/admin/units"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              aria-label="Back"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold leading-tight text-slate-900">
                {pageTitle}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Step {stepIndex + 1} of {STEPS.length} · {STEPS[stepIndex].title}
              </p>
            </div>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <div className="text-xs tabular-nums text-slate-500">
              {progress}% complete
            </div>
            <div className="h-1.5 w-40 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-slate-900 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[280px_1fr]">
          <aside className="lg:sticky lg:top-8 lg:self-start">
            <nav aria-label="Form steps" className="space-y-1">
              {STEPS.map((step, idx) => {
                const isActive = step.id === activeStep;
                const isComplete = idx < stepIndex;
                const hasErrors = stepHasErrors(step.id);
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => goToStep(step.id)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                      isActive
                        ? "border-slate-200 bg-white shadow-sm"
                        : hasErrors
                          ? "border-red-200 bg-red-50/50 hover:bg-red-50"
                          : "border-transparent hover:bg-white/60",
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium transition-colors",
                        hasErrors && "bg-red-500 text-white",
                        !hasErrors && isComplete && "bg-emerald-500 text-white",
                        !hasErrors && isActive && !isComplete && "bg-slate-900 text-white",
                        !hasErrors && !isActive && !isComplete && "bg-slate-200 text-slate-600",
                      )}
                    >
                      {hasErrors ? (
                        <AlertCircle className="h-4 w-4" />
                      ) : isComplete ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        idx + 1
                      )}
                    </div>
                    <div className="min-w-0">
                      <div
                        className={cn(
                          "text-sm font-medium leading-tight",
                          isActive ? "text-slate-900" : "text-slate-700",
                        )}
                      >
                        {step.title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {step.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </nav>

            <div className="mt-6 hidden rounded-lg border border-slate-200 bg-white p-4 lg:block">
              <div className="flex items-start gap-2.5">
                <div className="rounded-md bg-blue-50 p-1.5">
                  <Info className="h-3.5 w-3.5 text-blue-600" />
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  Use <strong>Save Apartment</strong> at any step to persist your
                  progress. Photos upload once the apartment record is saved.
                </p>
              </div>
            </div>
          </aside>

          <div>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />
              {showValidationBanner && Object.keys(errors).length > 0 && (
                <div className="border-b border-red-200 bg-red-50 px-6 py-4 md:px-8">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-red-900">
                        Please fix the following before saving
                      </p>
                      <ul className="mt-2 space-y-1">
                        {Object.entries(errors).map(([key, message]) => (
                          <li key={key} className="text-sm text-red-800">
                            <button
                              type="button"
                              className="text-left underline-offset-2 hover:underline"
                              onClick={() => {
                                const step = getFirstErrorStep({ [key]: message });
                                setActiveStep(
                                  STEP_FIELD_KEYS[step].includes(key)
                                    ? step
                                    : getFirstErrorStep(errors),
                                );
                                window.setTimeout(() => {
                                  document.getElementById(key)?.focus();
                                  document.getElementById(key)?.scrollIntoView({
                                    behavior: "smooth",
                                    block: "center",
                                  });
                                }, 100);
                              }}
                            >
                              <span className="font-medium">
                                {FIELD_LABELS[key] ?? key}:
                              </span>{" "}
                              {message}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowValidationBanner(false)}
                      className="text-xs text-red-600 hover:text-red-800"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {activeStep === "basic" && (
                <div className="p-6 md:p-8">
                  <SectionHeader
                    title="Apartment Details"
                    description="Building assignment, unit identity, and layout"
                  />

                  {isEdit && unit && unit.building && (
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Building2 className="h-5 w-5 text-slate-400" />
                        <div>
                          <p className="font-medium text-slate-900">
                            {unit.building.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            Building cannot be changed here
                          </p>
                        </div>
                      </div>
                      <Button variant="outline" size="sm" asChild className="border-slate-200">
                        <Link href={`/dashboard/admin/buildings/${unit.building.id}/edit`}>
                          Building settings
                        </Link>
                      </Button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    {!isEdit && (
                      <div className="md:col-span-2">
                        <Field
                          label="Building"
                          htmlFor="buildingId"
                          required
                          error={errors.buildingId}
                        >
                          <SearchableSelect
                            id="buildingId"
                            value={form.buildingId}
                            onValueChange={(v) => setField("buildingId", v)}
                            disabled={loadingBuildings}
                            placeholder="Select Building"
                            searchPlaceholder="Search buildings…"
                            emptyText="No buildings found."
                            className={cn(baseInput, errors.buildingId && inputError)}
                            options={(buildings || []).map((b) => ({
                              value: b.id,
                              label: b.name,
                            }))}
                          />
                        </Field>
                      </div>
                    )}

                    <Field
                      label="Unit Number"
                      htmlFor="unitNumber"
                      required
                      error={errors.unitNumber}
                    >
                      <Input
                        id="unitNumber"
                        value={form.unitNumber}
                        onChange={(e) => setField("unitNumber", e.target.value)}
                        placeholder="Enter unit/house/apartment number"
                        className={cn(baseInput, errors.unitNumber && inputError)}
                      />
                    </Field>

                    <Field
                      label="Floor"
                      htmlFor="floorNumber"
                      required
                      error={errors.floorNumber}
                      hint={
                        form.buildingId || isEdit
                          ? floorsConfigured
                            ? `Floors 1–${selectedBuilding?.floors} configured for this building`
                            : "No floors configured for this building."
                          : "Select a building first"
                      }
                    >
                      {floorsConfigured ? (
                        <Select
                          value={form.floorNumber || undefined}
                          onValueChange={(v) => setField("floorNumber", v)}
                        >
                          <SelectTrigger
                            id="floorNumber"
                            className={cn(baseInput, errors.floorNumber && inputError)}
                          >
                            <SelectValue placeholder="Select floor" />
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from(
                              { length: selectedBuilding!.floors! },
                              (_, i) => i + 1,
                            ).map((n) => (
                              <SelectItem key={n} value={String(n)}>
                                Floor {n}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <div className="relative">
                          <Layers className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <Input
                            id="floorNumber"
                            type="number"
                            min={1}
                            value={form.floorNumber}
                            onChange={(e) => setField("floorNumber", e.target.value)}
                            placeholder="Enter floor number"
                            className={cn(baseInput, "pl-9", errors.floorNumber && inputError)}
                            disabled={!isEdit && !form.buildingId}
                          />
                        </div>
                      )}
                    </Field>

                  </div>

                  <div className="mt-8 overflow-hidden rounded-xl border border-slate-200">
                    <header className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
                        <Home className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Layout
                        </h3>
                        <p className="text-xs text-slate-500">
                          Selecting a unit type fills rooms, bathrooms, laundry,
                          kitchens, and size. You can still edit the values.
                        </p>
                      </div>
                    </header>
                    <div className="grid grid-cols-1 gap-5 p-5 md:grid-cols-2">
                    <div className="md:col-span-2">
                    <Field
                      label="Unit Type"
                      htmlFor="unitTypeId"
                      hint="Catalog type — layout fields below update automatically"
                    >
                      <Select
                        value={form.unitTypeId || "__none__"}
                        onValueChange={applyCatalogUnitType}
                      >
                        <SelectTrigger id="unitTypeId" className={baseInput}>
                          <SelectValue placeholder="Select unit type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">None</SelectItem>
                          {unitTypes.map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    </div>

                    <Field label="Rooms" htmlFor="rooms" error={errors.rooms}>
                      <Input
                        id="rooms"
                        type="number"
                        min={0}
                        value={form.rooms}
                        onChange={(e) => setField("rooms", e.target.value)}
                        placeholder="Number of rooms"
                        className={cn(baseInput, errors.rooms && inputError)}
                      />
                    </Field>

                    <Field label="Bathrooms" htmlFor="bathrooms" error={errors.bathrooms}>
                      <Input
                        id="bathrooms"
                        type="number"
                        min={0}
                        value={form.bathrooms}
                        onChange={(e) => setField("bathrooms", e.target.value)}
                        placeholder="Number of bathrooms"
                        className={cn(baseInput, errors.bathrooms && inputError)}
                      />
                    </Field>

                    <Field
                      label="Laundry rooms"
                      htmlFor="laundryRooms"
                      error={errors.laundryRooms}
                    >
                      <Input
                        id="laundryRooms"
                        type="number"
                        min={0}
                        value={form.laundryRooms}
                        onChange={(e) => setField("laundryRooms", e.target.value)}
                        placeholder="Number of laundry rooms"
                        className={cn(
                          baseInput,
                          errors.laundryRooms && inputError,
                        )}
                      />
                    </Field>

                    <Field label="Kitchens" htmlFor="kitchens" error={errors.kitchens}>
                      <Input
                        id="kitchens"
                        type="number"
                        min={0}
                        value={form.kitchens}
                        onChange={(e) => setField("kitchens", e.target.value)}
                        placeholder="Number of kitchens"
                        className={cn(baseInput, errors.kitchens && inputError)}
                      />
                    </Field>

                    <Field
                      label="Size (m²)"
                      htmlFor="sizeSqft"
                      error={errors.sizeSqft}
                    >
                      <Input
                        id="sizeSqft"
                        type="number"
                        min={0}
                        step={0.01}
                        value={form.sizeSqft}
                        onChange={(e) => setField("sizeSqft", e.target.value)}
                        placeholder="Enter size in square meters"
                        className={cn(baseInput, errors.sizeSqft && inputError)}
                      />
                    </Field>

                    <Field
                      label="Electricity meter serial"
                      htmlFor="electricityMeterSerial"
                      hint="Printed on the unit's electricity meter — shown on utility charges"
                    >
                      <div className="relative">
                        <Zap className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-500" />
                        <Input
                          id="electricityMeterSerial"
                          value={form.electricityMeterSerial}
                          onChange={(e) =>
                            setField("electricityMeterSerial", e.target.value)
                          }
                          placeholder="e.g. EM-00123"
                          maxLength={60}
                          className={cn(baseInput, "pl-9")}
                        />
                      </div>
                    </Field>

                    <Field
                      label="Water meter serial"
                      htmlFor="waterMeterSerial"
                      hint="Printed on the unit's water meter — shown on utility charges"
                    >
                      <div className="relative">
                        <Droplets className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sky-500" />
                        <Input
                          id="waterMeterSerial"
                          value={form.waterMeterSerial}
                          onChange={(e) => setField("waterMeterSerial", e.target.value)}
                          placeholder="e.g. WM-00123"
                          maxLength={60}
                          className={cn(baseInput, "pl-9")}
                        />
                      </div>
                    </Field>
                    </div>
                  </div>
                </div>
              )}

              {activeStep === "pricing" && (
                <div className="p-6 md:p-8">
                  <SectionHeader
                    title="Rental Pricing"
                    description="Set the primary monthly rent and optional lease-period rates"
                  />

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <Field
                        label="Monthly Rent"
                        htmlFor="monthlyRent"
                        required
                        error={errors.monthlyRent}
                        hint="Monthly rent amount for this apartment"
                      >
                        <MoneyInput
                          id="monthlyRent"
                          value={form.monthlyRent}
                          onChange={(v) => setField("monthlyRent", v)}
                          error={Boolean(errors.monthlyRent)}
                        />
                      </Field>
                    </div>
                  </div>

                  <div className="mt-8 rounded-lg border border-slate-200 bg-slate-50/50 p-5 md:p-6">
                    <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <CurrencyIcon className="h-4 w-4 text-slate-500" />
                      Lease Period Rates
                    </h3>
                    <p className="mb-5 text-xs text-slate-500">
                      Optional rates for different lease lengths
                    </p>
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                      {(
                        [
                          ["dailyRent", "Daily Rent"],
                          ["weeklyRent", "Weekly Rent"],
                          ["biAnnualRent", "Bi-Annually Rent"],
                          ["annualRent", "Annually Rent"],
                        ] as const
                      ).map(([key, label]) => (
                        <Field
                          key={key}
                          label={label}
                          htmlFor={key}
                          error={errors[key]}
                        >
                          <MoneyInput
                            id={key}
                            value={form[key]}
                            onChange={(v) => setField(key, v)}
                            error={Boolean(errors[key])}
                          />
                        </Field>
                      ))}
                    </div>
                  </div>

                  <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50/50 p-5 md:p-6">
                    <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <CurrencyIcon className="h-4 w-4 text-slate-500" />
                      Owner Service Charge
                    </h3>
                    <p className="mb-5 text-xs text-slate-500">
                      Monthly amount billed to the Owner on the Owner Invoice.
                      Separate from the Service Fee deducted from rent.
                    </p>
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                      <Field
                        label="Service charge override"
                        htmlFor="serviceChargeOverride"
                        error={errors.serviceChargeOverride}
                        hint={serviceChargeHint}
                      >
                        <MoneyInput
                          id="serviceChargeOverride"
                          value={form.serviceChargeOverride}
                          onChange={(v) => setField("serviceChargeOverride", v)}
                          placeholder={
                            selectedUnitTypeRate != null
                              ? String(selectedUnitTypeRate)
                              : "Leave empty to use the Unit Type rate"
                          }
                          error={Boolean(errors.serviceChargeOverride)}
                        />
                      </Field>
                    </div>
                  </div>
                </div>
              )}

              {activeStep === "gallery" && (
                <div className="p-6 md:p-8">
                  <SectionHeader
                    title="Apartment Images"
                    description="Main photo and additional gallery images"
                  />

                  <Field
                    label="Main Image"
                    hint="JPG, PNG (Max: 2MB). Optional — default image will be used if not provided."
                    error={errors.imageFile}
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                      <div className="relative flex h-32 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 sm:h-36 sm:w-48">
                        {imagePreview ? (
                          <Image
                            src={imagePreview}
                            alt="Unit preview"
                            fill
                            className="object-cover"
                            unoptimized
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-2 text-slate-400">
                            <Home className="h-8 w-8" />
                            <span className="text-xs">No file chosen</span>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50">
                          <UploadCloud className="h-4 w-4" />
                          Choose image
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/jpg"
                            className="sr-only"
                            onChange={(e) =>
                              handleImageChange(e.target.files?.[0] ?? null)
                            }
                          />
                        </label>
                      </div>
                    </div>
                  </Field>

                  <div className="mt-8">
                    <Field
                      label="Gallery Images"
                      hint="You can select multiple images. JPG, PNG (Max: 2MB each). Optional."
                      error={errors.galleryFiles}
                    >
                      <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 px-6 py-10 transition-colors hover:border-slate-300 hover:bg-slate-100/80">
                        <div className="rounded-full bg-white p-3 shadow-sm">
                          <ImageIcon className="h-6 w-6 text-slate-600" />
                        </div>
                        <div className="text-center">
                          <p className="text-sm font-medium text-slate-700">
                            Click to upload gallery images
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Multiple files supported
                          </p>
                        </div>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/jpg"
                          multiple
                          className="sr-only"
                          onChange={(e) => handleGalleryChange(e.target.files)}
                        />
                      </label>
                    </Field>

                    {galleryPreviews.length > 0 && (
                      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                        {galleryPreviews.map((item) => (
                          <div
                            key={item.id}
                            className="group relative aspect-square overflow-hidden rounded-lg border border-slate-200"
                          >
                            <Image
                              src={item.url}
                              alt={item.name}
                              fill
                              className="object-cover"
                              unoptimized
                            />
                            {!item.isExisting && (
                              <button
                                type="button"
                                onClick={() => removeGalleryPreview(item.id)}
                                className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100"
                                aria-label="Remove"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-col-reverse gap-3 border-t border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between md:px-8">
                <div className="flex gap-2">
                  {stepIndex > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={goPrev}
                      className="border-slate-200"
                    >
                      <ChevronLeft className="mr-1 h-4 w-4" />
                      Previous
                    </Button>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saveMutation.isPending}
                    onClick={() => handleSave(false)}
                    className="border-slate-200"
                  >
                    <Save className="mr-2 h-4 w-4" />
                    {saveMutation.isPending ? "Saving..." : "Save Apartment"}
                  </Button>

                  {stepIndex < STEPS.length - 1 ? (
                    <Button
                      type="button"
                      onClick={goNext}
                      className="bg-slate-900 hover:bg-slate-800"
                    >
                      Next
                      <ChevronRight className="ml-1 h-4 w-4" />
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      disabled={saveMutation.isPending}
                      onClick={() => handleSave(true)}
                      className="bg-slate-900 hover:bg-slate-800"
                    >
                      <Save className="mr-2 h-4 w-4" />
                      {saveMutation.isPending ? "Saving..." : "Save & Finish"}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
