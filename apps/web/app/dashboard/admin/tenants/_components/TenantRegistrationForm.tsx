"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  FileText,
  IdCard,
  Save,
  UploadCloud,
  User,
  Users,
} from "lucide-react";
import Image from "next/image";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateTenantRelatedCaches } from "@/lib/admin-query-invalidation";
import { withImageCacheBust } from "@/lib/image-cache-bust";
import { DEFAULT_NATIONALITY, NATIONALITIES } from "@/lib/nationalities";
import { cn } from "@/lib/utils";

import {
  documentTypeForTenantIdType,
  isImageIdentityFile,
  latestTenantIdDocument,
  resolveTenantPhotoUrl,
} from "./tenant-identity";
import {
  calcAgeFromDob,
  formToApiPayload,
  INITIAL_TENANT_FORM,
  TENANT_GENDER_OPTIONS,
  TENANT_ID_TYPE_OPTIONS,
  TENANT_TITLE_OPTIONS,
  tenantToFormData,
  type TenantDetailData,
  type TenantFormData,
} from "./types";
import { DateInput } from "@/components/ui/date-input";

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";

type Props =
  | { mode: "create" }
  | { mode: "edit"; tenant: TenantDetailData };

function Field({
  label,
  htmlFor,
  required,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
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
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function TenantRegistrationForm(props: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isEdit = props.mode === "edit";
  const tenant = isEdit ? props.tenant : undefined;

  const resolvedPhotoUrl = useMemo(
    () => resolveTenantPhotoUrl(tenant?.photoUrl, tenant?.documents),
    [tenant?.documents, tenant?.photoUrl],
  );

  const existingIdDoc = useMemo(
    () => latestTenantIdDocument(tenant?.documents, resolvedPhotoUrl),
    [resolvedPhotoUrl, tenant?.documents],
  );

  const [form, setForm] = useState<TenantFormData>(() =>
    tenant ? tenantToFormData(tenant) : { ...INITIAL_TENANT_FORM, nationality: DEFAULT_NATIONALITY },
  );
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(() =>
    resolvedPhotoUrl
      ? withImageCacheBust(resolvedPhotoUrl, tenant?.updatedAt)
      : null,
  );
  const [idFile, setIdFile] = useState<File | null>(null);
  const [idPreview, setIdPreview] = useState<string | null>(() => {
    if (!existingIdDoc) return null;
    return isImageIdentityFile(existingIdDoc)
      ? withImageCacheBust(existingIdDoc.url, existingIdDoc.uploadedAt)
      : null;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const age = useMemo(() => calcAgeFromDob(form.dateOfBirth), [form.dateOfBirth]);

  const setField = <K extends keyof TenantFormData>(key: K, value: TenantFormData[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (!form.displayName.trim()) next.displayName = "Full name is required";
    if (!form.contactPhone.trim()) next.contactPhone = "Phone number is required";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const uploadFiles = async (tenantId: string) => {
    if (photoFile) {
      const fd = new FormData();
      fd.append("file", photoFile);
      fd.append("name", "Tenant photo");
      fd.append("documentType", "PASSPORT_PHOTO");
      fd.append("description", "Profile photo");
      const r = await apiFetch<{ url?: string }>(
        `/api/v1/admin/tenants/${tenantId}/documents`,
        { method: "POST", body: fd },
      );
      const uploadedUrl = r.data && typeof r.data.url === "string" ? r.data.url : null;
      if (r.success && uploadedUrl) {
        await apiFetch(`/api/v1/admin/tenants/${tenantId}`, {
          method: "PUT",
          body: JSON.stringify({ photoUrl: uploadedUrl }),
        });
      }
    }
    if (idFile) {
      const fd = new FormData();
      fd.append("file", idFile);
      fd.append("name", "ID document");
      fd.append("documentType", documentTypeForTenantIdType(form.idType));
      fd.append("description", form.idType || "ID");
      await apiFetch(`/api/v1/admin/tenants/${tenantId}/documents`, {
        method: "POST",
        body: fd,
      });
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = formToApiPayload(form);
      if (isEdit && tenant) {
        const res = await apiFetch(`/api/v1/admin/tenants/${tenant.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        if (!res.success) {
          throw new Error(formatApiError(res.error) || "Failed to update tenant");
        }
        await uploadFiles(tenant.id);
        return tenant.id;
      }
      const res = await apiFetch<{ id: string }>("/api/v1/admin/tenants", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.success || !res.data?.id) {
        throw new Error(formatApiError(res.error) || "Failed to create tenant");
      }
      await uploadFiles(res.data.id);
      return res.data.id;
    },
    onSuccess: async (tenantId) => {
      adminToast({
        title: isEdit ? "Tenant updated" : "Tenant registered",
        description: "Tenant record saved successfully.",
      });
      await invalidateTenantRelatedCaches(queryClient);
      router.push(isEdit ? `/dashboard/admin/tenants/${tenantId}` : "/dashboard/admin/tenants");
    },
    onError: (e: Error) => {
      adminToast({
        title: "Could not save tenant",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const onPhotoPick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) {
      adminToast({ title: "Photo too large", description: "Max 2MB", variant: "destructive" });
      return;
    }
    setPhotoFile(f);
    setPhotoPreview(URL.createObjectURL(f));
  };

  const onIdPick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) {
      adminToast({ title: "File too large", description: "Max 5MB", variant: "destructive" });
      return;
    }
    setIdFile(f);
    if (f.type.startsWith("image/")) {
      setIdPreview(URL.createObjectURL(f));
    } else {
      setIdPreview(null);
    }
  };

  const idFileLabel = idFile?.name
    ?? existingIdDoc?.name
    ?? "No file chosen";
  const showingExistingPdf = !idFile && existingIdDoc && !idPreview;

  const pageTitle = isEdit
    ? `Edit tenant — ${form.displayName || "Tenant"}`
    : "Tenant Registration Form";

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href={isEdit && tenant ? `/dashboard/admin/tenants/${tenant.id}` : "/dashboard/admin/tenants"}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">{pageTitle}</h1>
              <p className="text-xs text-slate-500">Personal details and references</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl space-y-6 px-6 py-8">
        <section className="rounded-lg border border-slate-200 bg-white p-6 md:p-8">
          <div className="mb-6 border-b border-slate-100 pb-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <User className="h-5 w-5 text-slate-500" />
              1. Personal Details
            </h2>
          </div>

          <div className="mb-8 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Profile photo
              </p>
              <p className="mt-0.5 text-xs text-slate-500">JPG or PNG, max 2MB</p>
              <div className="mt-4 flex items-center gap-4">
                <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
                  {photoPreview ? (
                    <Image src={photoPreview} alt="Profile preview" fill className="object-cover" unoptimized />
                  ) : (
                    <User className="h-8 w-8 text-slate-300" />
                  )}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  <UploadCloud className="h-4 w-4 text-teal-700" />
                  {photoPreview ? "Replace photo" : "Upload photo"}
                  <input type="file" accept="image/jpeg,image/png" className="sr-only" onChange={onPhotoPick} />
                </label>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                ID document
              </p>
              <p className="mt-0.5 text-xs text-slate-500">PDF, JPG, or PNG, max 5MB</p>
              <div className="mt-4 flex items-center gap-4">
                <div className="relative flex h-24 w-36 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
                  {idPreview ? (
                    <Image src={idPreview} alt="ID preview" fill className="object-cover" unoptimized />
                  ) : showingExistingPdf ? (
                    <div className="flex flex-col items-center gap-1 px-2 text-center">
                      <FileText className="h-7 w-7 text-teal-700" />
                      <span className="line-clamp-2 text-[10px] font-medium text-slate-600">
                        {existingIdDoc?.name}
                      </span>
                    </div>
                  ) : (
                    <IdCard className="h-8 w-8 text-slate-300" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-700">{idFileLabel}</p>
                  <label className="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    <UploadCloud className="h-4 w-4 text-teal-700" />
                    {existingIdDoc || idFile ? "Replace ID" : "Upload ID"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,application/pdf"
                      className="sr-only"
                      onChange={onIdPick}
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Field label="Title" htmlFor="title">
              <Select value={form.title || undefined} onValueChange={(v) => setField("title", v)}>
                <SelectTrigger id="title" className={baseInput}>
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent>
                  {TENANT_TITLE_OPTIONS.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Full Name" htmlFor="displayName" required>
              <Input
                id="displayName"
                value={form.displayName}
                onChange={(e) => setField("displayName", e.target.value)}
                placeholder="Enter name"
                className={cn(baseInput, errors.displayName && "border-red-300")}
              />
              {errors.displayName && (
                <p className="text-xs text-red-600">{errors.displayName}</p>
              )}
            </Field>

            <Field label="Phone Number" htmlFor="contactPhone" required>
              <Input
                id="contactPhone"
                type="tel"
                value={form.contactPhone}
                onChange={(e) => setField("contactPhone", e.target.value)}
                placeholder="Enter phone number"
                className={cn(baseInput, errors.contactPhone && "border-red-300")}
              />
              {errors.contactPhone && (
                <p className="text-xs text-red-600">{errors.contactPhone}</p>
              )}
            </Field>

            <Field label="Gender" htmlFor="gender">
              <Select value={form.gender || undefined} onValueChange={(v) => setField("gender", v)}>
                <SelectTrigger id="gender" className={baseInput}>
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent>
                  {TENANT_GENDER_OPTIONS.map((g) => (
                    <SelectItem key={g} value={g}>{g}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="ID Type" htmlFor="idType">
              <Select value={form.idType || undefined} onValueChange={(v) => setField("idType", v)}>
                <SelectTrigger id="idType" className={baseInput}>
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent>
                  {TENANT_ID_TYPE_OPTIONS.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="ID Number" htmlFor="idNumber">
              <Input
                id="idNumber"
                value={form.idNumber}
                onChange={(e) => setField("idNumber", e.target.value)}
                placeholder="Enter ID number"
                className={baseInput}
              />
            </Field>

            <Field label="Date of Birth" htmlFor="dateOfBirth">
              <DateInput
                id="dateOfBirth"
                value={form.dateOfBirth}
                onChange={(e) => setField("dateOfBirth", e.target.value)}
                className={baseInput}
              />
            </Field>

            <Field label="Age" hint="Auto-calculated from date of birth">
              <Input value={age} readOnly disabled className={cn(baseInput, "bg-slate-50")} />
            </Field>

            <Field label="Nationality" htmlFor="nationality">
              <Select
                value={form.nationality || undefined}
                onValueChange={(v) => setField("nationality", v)}
              >
                <SelectTrigger id="nationality" className={baseInput}>
                  <SelectValue placeholder="Select Country" />
                </SelectTrigger>
                <SelectContent className="max-h-[min(22rem,70vh)]">
                  {NATIONALITIES.map((n) => (
                    <SelectItem key={n} value={n}>{n}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Email" htmlFor="contactEmail">
              <Input
                id="contactEmail"
                type="email"
                value={form.contactEmail}
                onChange={(e) => setField("contactEmail", e.target.value)}
                placeholder="Enter email"
                className={baseInput}
              />
            </Field>

            <div className="md:col-span-2">
              <Field label="Details" htmlFor="notes">
                <Textarea
                  id="notes"
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setField("notes", e.target.value)}
                  placeholder="Enter notes"
                  className="border-slate-200"
                />
              </Field>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6 md:p-8">
          <div className="mb-6 border-b border-slate-100 pb-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <Users className="h-5 w-5 text-slate-500" />
              2. References
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Field label="Full Name" htmlFor="ref1Name">
              <Input
                id="ref1Name"
                value={form.emergencyContactName}
                onChange={(e) => setField("emergencyContactName", e.target.value)}
                placeholder="Reference name"
                className={baseInput}
              />
            </Field>
            <Field label="Phone Number" htmlFor="ref1Phone">
              <Input
                id="ref1Phone"
                type="tel"
                value={form.emergencyContactPhone}
                onChange={(e) => setField("emergencyContactPhone", e.target.value)}
                placeholder="Reference phone"
                className={baseInput}
              />
            </Field>
            <Field label="Full Name" htmlFor="ref2Name">
              <Input
                id="ref2Name"
                value={form.reference2Name}
                onChange={(e) => setField("reference2Name", e.target.value)}
                placeholder="Reference name"
                className={baseInput}
              />
            </Field>
            <Field label="Phone Number" htmlFor="ref2Phone">
              <Input
                id="ref2Phone"
                type="tel"
                value={form.reference2Phone}
                onChange={(e) => setField("reference2Phone", e.target.value)}
                placeholder="Reference phone"
                className={baseInput}
              />
            </Field>
          </div>
        </section>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" className="border-slate-200" asChild>
            <Link href={isEdit && tenant ? `/dashboard/admin/tenants/${tenant.id}` : "/dashboard/admin/tenants"}>
              Cancel
            </Link>
          </Button>
          <Button
            type="button"
            className="bg-slate-900 hover:bg-slate-800"
            disabled={saveMutation.isPending}
            onClick={() => {
              if (validate()) saveMutation.mutate();
            }}
          >
            <Save className="mr-2 h-4 w-4" />
            {saveMutation.isPending ? "Saving…" : "Save Tenant"}
          </Button>
        </div>
      </div>
    </div>
  );
}
