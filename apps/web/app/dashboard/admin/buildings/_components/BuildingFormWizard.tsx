"use client";

import { useMemo, useState, useEffect, useRef } from "react";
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
  Image as ImageIcon,
  Info,
  Layers,
  MapPin,
  Save,
  Trash2,
  UploadCloud,
  Wand2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { usePortal } from "@/lib/portal";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateBuildingRelatedCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";

import { UnitQuickSetupFields } from "@/app/dashboard/admin/_components/UnitQuickSetupFields";
import {
  parseTotalUnits,
  syncUnitsPerFloorToTotal,
} from "@/lib/unit-numbering";

import { CountrySelect } from "@/components/ui/country-phone-field";
import { MapPicker } from "@/components/ui/map-picker";
import { DEFAULT_COUNTRY_NAME } from "@/lib/countries";

import { BUILDING_AMENITIES } from "./constants";
import { BusinessesStep } from "./BusinessesStep";
import { type BusinessKey } from "./businesses-types";
import { useBusinessesStep } from "./businesses-state";
import {
  collectBuildingFormErrors,
  errorsForStep,
  FIELD_LABELS,
  formatErrorSummary,
  getFirstErrorStep,
  STEP_FIELD_KEYS,
  type BuildingStepId,
} from "./building-validation";
import {
  BUILDING_KIND_LABELS,
  type Building,
  type BuildingDocument,
  type BuildingFormData,
  type BuildingKind,
  type BuildingLocation,
  buildingToFormData,
  formToApiPayload,
  INITIAL_BUILDING_FORM,
} from "./types";

type StepId = BuildingStepId;

const STEPS: { id: StepId; title: string; description: string }[] = [
  { id: "basic", title: "Basic Info", description: "Name, code & cover image" },
  { id: "location", title: "Location", description: "Address & geography" },
  { id: "details", title: "Details", description: "Units, year & manager" },
  { id: "amenities", title: "Amenities", description: "Building features" },
  { id: "gallery", title: "Gallery", description: "Additional photos" },
  {
    id: "auto-generate",
    title: "Quick Setup",
    description: "Auto-generate apartments",
  },
  {
    id: "businesses",
    title: "Businesses",
    description: "Which businesses it is in",
  },
];

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";
const inputError =
  "border-red-300 focus-visible:ring-red-200 focus-visible:border-red-500";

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

type Props = {
  mode: "create" | "edit";
  building?: Building;
  existingGallery?: BuildingDocument[];
  /**
   * ONE FORM, THREE DOORS (BUILDINGS-AND-OWNERS.md §10.1; the owner's ruling of 18 November 2026,
   * 21:10 point 1). The business the user came through: /dashboard/admin/associations/new-building
   * or /dashboard/admin/real-estate/new-building. TWO of the three doors are built; the third,
   * ?for=pm|assoc|sales on this page, is NOT. An earlier version of this comment named it as though
   * it worked, and nothing in this repository reads a query parameter. It is the SAME
   * form and the same core facts whichever door it is; only the business block beneath changes, and
   * it is ticked already. Left out - the Buildings section's own "New building" - every business is
   * offered and none is ticked: nothing defaults to Property Management.
   */
  door?: BusinessKey;
};

export function BuildingFormWizard({ mode, building, existingGallery = [], door }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [activeStep, setActiveStep] = useState<StepId>("basic");
  const [savedBuildingId, setSavedBuildingId] = useState<string | null>(
    building?.id ?? null,
  );
  // Which businesses a building is in is the administrator's to read and to change: a manager's form has no such step.
  const isAdmin = usePortal().kind === "admin";
  const steps = isAdmin ? STEPS : STEPS.filter((s) => s.id !== "businesses");
  const businesses = useBusinessesStep({ mode, buildingId: savedBuildingId, door: mode === "create" ? door : undefined, enabled: isAdmin });
  const [form, setForm] = useState<BuildingFormData>(() =>
    building ? buildingToFormData(building) : INITIAL_BUILDING_FORM,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showValidationBanner, setShowValidationBanner] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(
    building?.imageUrl ?? null,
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
    existingGallery.map((d) => ({
      id: d.id,
      url: d.url,
      name: d.name,
      isExisting: true,
    })),
  );

  // On an existing building the pin and the Company's default country come from the new read (R10-C5); the building GET carries
  // neither. A failed read leaves the pin empty and untouched, so a save then sends no `pin` and changes nothing.
  const locationQuery = useQuery({
    queryKey: ["building-location", savedBuildingId],
    queryFn: async () => {
      const res = await apiFetch<BuildingLocation>(`/api/v1/admin/buildings/${savedBuildingId}/location`);
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Failed to load the map pin");
      return res.data;
    },
    enabled: mode === "edit" && !!savedBuildingId,
    retry: false,
  });
  const locationApplied = useRef(false);
  useEffect(() => {
    const loc = locationQuery.data;
    if (!loc || locationApplied.current) return;
    locationApplied.current = true;
    setForm((prev) => ({
      ...prev,
      country: prev.country || loc.country || loc.defaultCountry,
      // Anything the person typed before the read arrived wins.
      ...(prev.pinTouched || !loc.pin
        ? {}
        : {
            pinLatitude: String(loc.pin.latitude),
            pinLongitude: String(loc.pin.longitude),
            pinAccuracy: loc.pin.accuracyM != null ? String(loc.pin.accuracyM) : "",
          }),
    }));
  }, [locationQuery.data]);

  const stepIndex = steps.findIndex((s) => s.id === activeStep);
  const isCreate = mode === "create";
  const hasExistingUnits = (building?.units?.length ?? 0) > 0;

  useEffect(() => {
    if (Object.keys(errors).length === 0) {
      setShowValidationBanner(false);
    }
  }, [errors]);

  const floorCount = parseInt(form.floors, 10) || 0;
  const totalUnitsCount = parseTotalUnits(form.totalUnits);

  useEffect(() => {
    if (floorCount < 1) return;
    setForm((prev) => {
      const total = parseTotalUnits(prev.totalUnits);
      const nextUnits =
        total > 0
          ? syncUnitsPerFloorToTotal(prev.unitsPerFloor, floorCount, total)
          : syncUnitsPerFloorToTotal(prev.unitsPerFloor, floorCount, 0);
      if (
        nextUnits.length === prev.unitsPerFloor.length &&
        nextUnits.every((v, i) => v === prev.unitsPerFloor[i])
      ) {
        return prev;
      }
      return { ...prev, unitsPerFloor: nextUnits };
    });
  }, [floorCount, totalUnitsCount]);

  const progress = useMemo(() => {
    let score = 0;
    if (form.name.trim()) score += 20;
    if (form.location.trim()) score += 20;
    if (form.city.trim() || form.streetAddress.trim()) score += 15;
    if (form.totalUnits.trim()) score += 15;
    if (form.amenities.length > 0 || form.extraAmenities.trim()) score += 10;
    if (imagePreview || form.imageFile) score += 10;
    if (galleryPreviews.length > 0) score += 10;
    return Math.min(score, 100);
  }, [form, imagePreview, galleryPreviews.length]);

  const setField = <K extends keyof BuildingFormData>(
    key: K,
    value: BuildingFormData[K],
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

  const toggleAmenity = (amenity: string) => {
    setForm((prev) => ({
      ...prev,
      amenities: prev.amenities.includes(amenity)
        ? prev.amenities.filter((a) => a !== amenity)
        : [...prev.amenities, amenity],
    }));
  };

  const validationOptions = useMemo(
    () => ({
      autoGenerateEnabled: form.autoGenerateEnabled,
      isCreate,
      hasExistingUnits,
    }),
    [form.autoGenerateEnabled, isCreate, hasExistingUnits],
  );

  const applyValidationFailure = (allErrors: Record<string, string>) => {
    setErrors(allErrors);
    setShowValidationBanner(true);

    const firstStep = getFirstErrorStep(allErrors);
    setActiveStep(firstStep);

    const firstField = STEP_FIELD_KEYS[firstStep].find((key) => allErrors[key]);
    if (firstField) {
      window.setTimeout(() => {
        document.getElementById(firstField)?.focus({ preventScroll: false });
        document.getElementById(firstField)?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }, 150);
    }

    const summary = formatErrorSummary(allErrors);
    adminToast({
      title: `${Object.keys(allErrors).length} required field${Object.keys(allErrors).length > 1 ? "s" : ""} need attention`,
      description: summary,
      variant: "destructive",
    });
  };

  const validateStep = (step: StepId): boolean => {
    const allErrors = collectBuildingFormErrors(form, validationOptions);
    const stepErrors = errorsForStep(step, allErrors);

    setErrors((prev) => {
      const next = { ...prev };
      STEP_FIELD_KEYS[step].forEach((key) => delete next[key]);
      return { ...next, ...stepErrors };
    });

    if (Object.keys(stepErrors).length > 0) {
      setShowValidationBanner(true);
      const summary = formatErrorSummary(stepErrors);
      adminToast({
        title: "Complete this step",
        description: summary,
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
    const allErrors = collectBuildingFormErrors(form, validationOptions);
    if (Object.keys(allErrors).length === 0) {
      setShowValidationBanner(false);
      return true;
    }
    applyValidationFailure(allErrors);
    return false;
  };

  const uploadMedia = async (buildingId: string) => {
    if (form.imageFile) {
      const fd = new FormData();
      fd.append("file", form.imageFile);
      const r = await apiFetch(
        `/api/v1/admin/buildings/upload/${buildingId}/image`,
        { method: "POST", body: fd },
      );
      if (!r.success) {
        adminToast({
          title: "Image upload failed",
          description: formatApiError(r.error) || "Could not upload cover image",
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
        `/api/v1/admin/buildings/upload/${buildingId}/gallery`,
        { method: "POST", body: fd },
      );
      if (!r.success) {
        const fileHint =
          typeof (r as { fileName?: string }).fileName === "string"
            ? ` (${(r as { fileName?: string }).fileName})`
            : "";
        adminToast({
          title: "Gallery upload failed",
          description:
            `${formatApiError(r.error) || "Could not upload gallery"}${fileHint}`,
          variant: "destructive",
        });
      } else {
        setField("galleryFiles", []);
      }
    }

    // The businesses are saved after the building itself, as the uploads are: a failure here leaves the building saved.
    await businesses.saveAll(buildingId, form.name);
  };

  const saveMutation = useMutation({
    mutationFn: async (redirectAfter: boolean) => {
      const includeAutoGenerate =
        isCreate && form.autoGenerateEnabled && !hasExistingUnits;
      const body = formToApiPayload(form, { includeAutoGenerate });

      const buildUpdateBody = (): Record<string, unknown> => {
        const payload: Record<string, unknown> = { ...body, isActive: form.isActive };
        delete payload.autoGenerate;
        return payload;
      };

      if (mode === "edit" && savedBuildingId) {
        const response = await apiFetch<Building>(
          `/api/v1/admin/buildings/${savedBuildingId}`,
          { method: "PUT", body: JSON.stringify(buildUpdateBody()) },
        );
        if (!response.success) {
          const apiErrors = response.errors ?? response.error;
          throw new Error(formatApiError(apiErrors) || "Failed to update building");
        }
        await uploadMedia(savedBuildingId);
        return { building: response.data, redirectAfter };
      }

      if (savedBuildingId) {
        const response = await apiFetch<Building>(
          `/api/v1/admin/buildings/${savedBuildingId}`,
          { method: "PUT", body: JSON.stringify(buildUpdateBody()) },
        );
        if (!response.success) {
          const apiErrors = response.errors ?? response.error;
          throw new Error(formatApiError(apiErrors) || "Failed to update building");
        }
        await uploadMedia(savedBuildingId);
        return { building: response.data, redirectAfter };
      }

      // A cleared pin on a building not yet saved is "no pin": send nothing.
      if (body.pin === null) delete body.pin;
      const response = await apiFetch<Building>(
        "/api/v1/admin/buildings",
        { method: "POST", body: JSON.stringify(body) },
      );
      if (!response.success || !response.data) {
        const apiErrors = response.errors ?? response.error;
        throw new Error(formatApiError(apiErrors) || "Failed to create building");
      }

      const id = response.data.id;
      setSavedBuildingId(id);
      await uploadMedia(id);

      const unitsCreated =
        typeof (response as { unitsCreated?: number }).unitsCreated === "number"
          ? (response as { unitsCreated?: number }).unitsCreated
          : undefined;

      return {
        building: response.data,
        unitsCreated,
        redirectAfter,
      };
    },
    onSuccess: async (result) => {
      await invalidateBuildingRelatedCaches(queryClient);

      const unitsMsg =
        result.unitsCreated && result.unitsCreated > 0
          ? ` · ${result.unitsCreated} apartments generated`
          : "";

      adminToast({
        title: isCreate && !building ? "Building created" : "Building saved",
        description: `Changes saved successfully${unitsMsg}.`,
      });

      if (result.redirectAfter && !businesses.failedRef.current) {
        router.push("/dashboard/admin/buildings");
      }
    },
    onError: (error: Error) => {
      adminToast({
        title: "Could not save building",
        description: error.message || "Something went wrong",
        variant: "destructive",
      });
    },
  });

  const goToStep = (step: StepId) => setActiveStep(step);

  const stepHasErrors = (stepId: StepId) =>
    STEP_FIELD_KEYS[stepId].some((key) => errors[key]);

  const handleSave = (redirectAfter: boolean) => {
    if (!validateForSave()) return;
    // A manager's form has no "businesses" step to be sent to.
    const businessProblem = isAdmin ? businesses.problem() : null;
    if (businessProblem) {
      setActiveStep("businesses");
      adminToast({ title: "Complete this step", description: businessProblem, variant: "destructive" });
      return;
    }
    saveMutation.mutate(redirectAfter);
  };

  const goNext = () => {
    if (!validateStep(activeStep)) return;
    const next = steps[stepIndex + 1];
    if (next) setActiveStep(next.id);
  };

  const goPrev = () => {
    const prev = steps[stepIndex - 1];
    if (prev) setActiveStep(prev.id);
  };

  const handleImageChange = (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrors((e) => ({ ...e, imageFile: "Image must be 5MB or smaller" }));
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

  const pageTitle =
    mode === "edit" ? "Edit building" : "Register new building";

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/admin/buildings"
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
                Step {stepIndex + 1} of {steps.length} · {steps[stepIndex].title}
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
              {steps.map((step, idx) => {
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
                  Use <strong>Save Building</strong> at any step to persist your
                  progress. Uploads are saved once the building record exists.
                </p>
              </div>
            </div>
          </aside>

          <div>
            <div className="rounded-lg border border-slate-200 bg-white">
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
                                  STEP_FIELD_KEYS[step].includes(key) ? step : getFirstErrorStep(errors),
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
                    title="Basic Info"
                    description="Core identity and cover image for this building"
                  />

                  {mode === "edit" && (
                    <div className="mb-6 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                      <div>
                        <Label htmlFor="active">Active</Label>
                        <p className="text-xs text-slate-500">
                          Inactive buildings are hidden from active workflows
                        </p>
                      </div>
                      <Switch
                        id="active"
                        checked={form.isActive}
                        onCheckedChange={(v) => setField("isActive", v)}
                      />
                    </div>
                  )}

                  <div className="mb-6">
                    <Field
                      label="Building Image"
                      hint="JPG, PNG (Max: 5MB). Optional."
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                        <div className="relative flex h-32 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 sm:h-36 sm:w-48">
                          {imagePreview ? (
                            <Image
                              src={imagePreview}
                              alt="Building preview"
                              fill
                              className="object-cover"
                              unoptimized
                            />
                          ) : (
                            <div className="flex flex-col items-center gap-2 text-slate-400">
                              <Building2 className="h-8 w-8" />
                              <span className="text-xs">No image chosen</span>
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
                          {errors.imageFile && (
                            <p className="text-xs text-red-600">{errors.imageFile}</p>
                          )}
                        </div>
                      </div>
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <Field
                      label="Building Name"
                      htmlFor="name"
                      required
                      error={errors.name}
                    >
                      <Input
                        id="name"
                        value={form.name}
                        onChange={(e) => setField("name", e.target.value)}
                        placeholder="Enter building name"
                        className={cn(baseInput, errors.name && inputError)}
                      />
                    </Field>

                    <Field
                      label="Building Code"
                      htmlFor="code"
                      hint="e.g., BLG-001"
                    >
                      <Input
                        id="code"
                        value={form.code}
                        onChange={(e) => setField("code", e.target.value)}
                        placeholder="Enter building code"
                        className={cn(baseInput, "font-mono uppercase tracking-wide")}
                      />
                    </Field>

                    <div className="md:col-span-2">
                      <Field label="Building Type" htmlFor="buildingKind">
                        <Select
                          value={form.buildingKind}
                          onValueChange={(v) =>
                            setField("buildingKind", v as BuildingKind)
                          }
                        >
                          <SelectTrigger id="buildingKind" className={baseInput}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(Object.keys(BUILDING_KIND_LABELS) as BuildingKind[]).map(
                              (k) => (
                                <SelectItem key={k} value={k}>
                                  {BUILDING_KIND_LABELS[k]}
                                </SelectItem>
                              ),
                            )}
                          </SelectContent>
                        </Select>
                      </Field>
                    </div>

                    <div className="md:col-span-2">
                      <Field label="Description" htmlFor="description">
                        <Textarea
                          id="description"
                          value={form.description}
                          onChange={(e) => setField("description", e.target.value)}
                          placeholder="Enter building description"
                          rows={4}
                          className="border-slate-200 bg-white focus-visible:ring-slate-900/10"
                        />
                      </Field>
                    </div>

                    <div className="md:col-span-2">
                      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                        <div>
                          <Label htmlFor="head">Head office</Label>
                          <p className="text-xs text-slate-500">
                            Only one head office per company
                          </p>
                        </div>
                        <Switch
                          id="head"
                          checked={form.isHeadOffice}
                          onCheckedChange={(v) => setField("isHeadOffice", v)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeStep === "location" && (
                <div className="p-6 md:p-8">
                  <SectionHeader
                    title="Location Information"
                    description="Where this building is situated"
                  />

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <Field
                        label="Location"
                        htmlFor="location"
                        required
                        error={errors.location}
                      >
                        <div className="relative">
                          <MapPin className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <Input
                            id="location"
                            value={form.location}
                            onChange={(e) => setField("location", e.target.value)}
                            placeholder="Enter location/area"
                            className={cn(baseInput, "pl-9", errors.location && inputError)}
                          />
                        </div>
                      </Field>
                    </div>

                    <div className="md:col-span-2">
                      <Field label="Street Address" htmlFor="streetAddress">
                        <Input
                          id="streetAddress"
                          value={form.streetAddress}
                          onChange={(e) => setField("streetAddress", e.target.value)}
                          placeholder="Enter street address"
                          className={baseInput}
                        />
                      </Field>
                    </div>

                    <Field label="City" htmlFor="city">
                      <Input
                        id="city"
                        value={form.city}
                        onChange={(e) => setField("city", e.target.value)}
                        placeholder="Enter city"
                        className={baseInput}
                      />
                    </Field>

                    <Field label="State/Province" htmlFor="state">
                      <Input
                        id="state"
                        value={form.state}
                        onChange={(e) => setField("state", e.target.value)}
                        placeholder="Enter state"
                        className={baseInput}
                      />
                    </Field>

                    <Field label="Postal Code" htmlFor="postalCode">
                      <Input
                        id="postalCode"
                        value={form.postalCode}
                        onChange={(e) => setField("postalCode", e.target.value)}
                        placeholder="Enter postal code"
                        className={baseInput}
                      />
                    </Field>

                    <Field label="Country" htmlFor="country">
                      <CountrySelect
                        id="country"
                        value={form.country}
                        onChange={(v) => setField("country", v)}
                        className={baseInput}
                      />
                    </Field>

                    <div className="md:col-span-2">
                      <Field
                        label="Map pin"
                        htmlFor="pin"
                        error={errors.pin}
                        hint="Optional. The pin is kept apart from the address text."
                      >
                        <div id="pin" className="space-y-3">
                          <MapPicker
                            country={form.country || DEFAULT_COUNTRY_NAME}
                            value={{ latitude: form.pinLatitude, longitude: form.pinLongitude, accuracy: form.pinAccuracy }}
                            onChange={(next) => {
                              setForm((prev) => ({
                                ...prev,
                                pinLatitude: next.latitude,
                                pinLongitude: next.longitude,
                                pinAccuracy: next.accuracy,
                                pinTouched: true,
                              }));
                              if (errors.pin) {
                                setErrors((prev) => {
                                  const rest = { ...prev };
                                  delete rest.pin;
                                  return rest;
                                });
                              }
                            }}
                          />
                          {form.pinLatitude.trim() || form.pinLongitude.trim() || form.pinAccuracy.trim() ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="border-slate-200"
                              onClick={() =>
                                setForm((prev) => ({ ...prev, pinLatitude: "", pinLongitude: "", pinAccuracy: "", pinTouched: true }))
                              }
                            >
                              Clear pin
                            </Button>
                          ) : null}
                        </div>
                      </Field>
                    </div>
                  </div>
                </div>
              )}

              {activeStep === "details" && (
                <div className="p-6 md:p-8">
                  <SectionHeader
                    title="Building Details"
                    description="Operational data and property management contacts"
                  />

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <Field
                      label="Number of Floors"
                      htmlFor="floors"
                      required
                      error={errors.floors}
                      hint="Required for unit assignment and Quick Setup"
                    >
                      <Input
                        id="floors"
                        type="number"
                        min={1}
                        value={form.floors}
                        onChange={(e) => setField("floors", e.target.value)}
                        placeholder="e.g. 5"
                        className={cn(baseInput, errors.floors && inputError)}
                      />
                    </Field>

                    <Field
                      label="Total Units"
                      htmlFor="totalUnits"
                      error={errors.totalUnits}
                      hint="Required for Quick Setup — per-floor counts are allocated from this total"
                    >
                      <Input
                        id="totalUnits"
                        type="number"
                        min={1}
                        value={form.totalUnits}
                        onChange={(e) => setField("totalUnits", e.target.value)}
                        placeholder="Enter total units"
                        className={cn(baseInput, errors.totalUnits && inputError)}
                      />
                    </Field>

                    <Field label="Year Built" htmlFor="yearBuilt">
                      <Input
                        id="yearBuilt"
                        type="number"
                        value={form.yearBuilt}
                        onChange={(e) => setField("yearBuilt", e.target.value)}
                        placeholder="Enter year built"
                        className={baseInput}
                      />
                    </Field>

                    <Field label="Year Renovated" htmlFor="yearRenovated">
                      <Input
                        id="yearRenovated"
                        type="number"
                        value={form.yearRenovated}
                        onChange={(e) => setField("yearRenovated", e.target.value)}
                        placeholder="Enter year renovated"
                        className={baseInput}
                      />
                    </Field>

                    <Field label="Parking Spaces" htmlFor="parkingSpaces">
                      <Input
                        id="parkingSpaces"
                        type="number"
                        min={0}
                        value={form.parkingSpaces}
                        onChange={(e) => setField("parkingSpaces", e.target.value)}
                        placeholder="Enter number of parking spaces"
                        className={baseInput}
                      />
                    </Field>

                    <Field label="Property Manager" htmlFor="propertyManager">
                      <Input
                        id="propertyManager"
                        value={form.propertyManager}
                        onChange={(e) => setField("propertyManager", e.target.value)}
                        placeholder="Enter property manager name"
                        className={baseInput}
                      />
                    </Field>

                    <Field label="Manager Phone" htmlFor="managerPhone">
                      <Input
                        id="managerPhone"
                        value={form.managerPhone}
                        onChange={(e) => setField("managerPhone", e.target.value)}
                        placeholder="Enter manager phone"
                        className={baseInput}
                      />
                    </Field>

                    <Field
                      label="Manager Email"
                      htmlFor="managerEmail"
                      error={errors.managerEmail}
                    >
                      <Input
                        id="managerEmail"
                        type="email"
                        value={form.managerEmail}
                        onChange={(e) => setField("managerEmail", e.target.value)}
                        placeholder="Enter manager email"
                        className={cn(baseInput, errors.managerEmail && inputError)}
                      />
                    </Field>

                    <div className="md:col-span-2">
                      <Field label="Notes" htmlFor="notes">
                        <Textarea
                          id="notes"
                          value={form.notes}
                          onChange={(e) => setField("notes", e.target.value)}
                          placeholder="Enter notes"
                          rows={4}
                          className="border-slate-200 bg-white"
                        />
                      </Field>
                    </div>
                  </div>
                </div>
              )}

              {activeStep === "amenities" && (
                <div className="p-6 md:p-8">
                  <SectionHeader
                    title="Building Amenities"
                    description="Select the amenities available in this building"
                  />

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {BUILDING_AMENITIES.map((amenity) => {
                      const checked = form.amenities.includes(amenity);
                      return (
                        <label
                          key={amenity}
                          className={cn(
                            "flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 transition-colors",
                            checked
                              ? "border-slate-900 bg-slate-900/5"
                              : "border-slate-200 hover:border-slate-300 hover:bg-slate-50",
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleAmenity(amenity)}
                          />
                          <span className="text-sm text-slate-700">{amenity}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="mt-6">
                    <Field
                      label="Additional Amenities (comma-separated)"
                      htmlFor="extraAmenities"
                      hint="e.g., Wi-Fi, CCTV, Garden, Playground"
                    >
                      <Input
                        id="extraAmenities"
                        value={form.extraAmenities}
                        onChange={(e) => setField("extraAmenities", e.target.value)}
                        placeholder="e.g., Wi-Fi, CCTV, Garden, Playground"
                        className={baseInput}
                      />
                    </Field>
                  </div>
                </div>
              )}

              {activeStep === "gallery" && (
                <div className="p-6 md:p-8">
                  <SectionHeader
                    title="Gallery Images"
                    description="Additional photos to showcase this building"
                  />

                  <Field
                    label="Additional Images"
                    hint="You can select multiple images. JPG, PNG (Max: 2MB each). Optional."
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
              )}

              {activeStep === "auto-generate" && (
                <div className="p-6 md:p-8">
                  <SectionHeader
                    title="Quick Setup"
                    description="Automatically create apartments for this building with the settings below"
                  />

                  {hasExistingUnits ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
                      <div className="flex items-start gap-2">
                        <Layers className="mt-0.5 h-4 w-4 shrink-0" />
                        <p>
                          This building already has{" "}
                          <strong>{building?.units?.length ?? 0}</strong> units.
                          Auto-generation is only available when creating a new
                          building with no existing apartments.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="mb-6 rounded-lg border border-blue-100 bg-blue-50/80 px-4 py-4">
                        <div className="flex items-start gap-2.5">
                          <Wand2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                          <p className="text-sm text-blue-900">
                            Quick Setup — Automatically create apartments for this
                            building with the settings below. This feature requires
                            you to specify the <strong>Total Units</strong> in the
                            Details tab. Per-floor counts are allocated from that
                            total — the last floor receives any remaining units.
                          </p>
                        </div>
                      </div>

                      <div className="mb-6 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                        <div>
                          <Label htmlFor="autoGen">Enable auto-generation</Label>
                          <p className="text-xs text-slate-500">
                            Create units when saving a new building
                          </p>
                        </div>
                        <Switch
                          id="autoGen"
                          checked={form.autoGenerateEnabled}
                          onCheckedChange={(v) => setField("autoGenerateEnabled", v)}
                          disabled={!isCreate}
                        />
                      </div>

                      {floorCount < 1 ? (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
                          Set the <strong>Number of Floors</strong> in the Details
                          tab before configuring Quick Setup.
                        </div>
                      ) : (
                        <UnitQuickSetupFields
                          floors={floorCount}
                          totalUnits={totalUnitsCount}
                          values={{
                            unitPrefixOption: form.unitPrefixOption,
                            unitPrefix: form.unitPrefix,
                            numberingScheme: form.numberingScheme,
                            startNumber: form.startNumber,
                            padLength: form.padLength,
                            unitsPerFloor: form.unitsPerFloor,
                            defaultSizeSqft: form.defaultSizeSqft,
                            defaultMonthlyRent: form.defaultMonthlyRent,
                          }}
                          onChange={(key, value) => {
                            setField(
                              key as keyof typeof form,
                              value as (typeof form)[keyof typeof form],
                            );
                          }}
                          errors={errors}
                          disabled={!form.autoGenerateEnabled}
                        />
                      )}
                    </>
                  )}
                </div>
              )}

              {activeStep === "businesses" && (
                <BusinessesStep controller={businesses} buildingName={form.name} />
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
                    {saveMutation.isPending ? "Saving..." : "Save Building"}
                  </Button>

                  {stepIndex < steps.length - 1 ? (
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
                      <Wand2 className="mr-2 h-4 w-4" />
                      {saveMutation.isPending ? "Saving..." : "Save & Finish"}
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {savedBuildingId && (
              <p className="mt-3 text-center text-xs text-emerald-600">
                Building record saved · ID ready for uploads
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
