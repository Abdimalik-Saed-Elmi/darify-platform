"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  ChevronLeft,
  Droplets,
  Save,
  Trash2,
  User,
  Users,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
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
import { invalidateUtilityCompanyCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";
import { BuyingRatesSection } from "./BuyingRatesSection";
import {
  isUtilityType,
  resolveUtilityTypeBadge,
  type AssignableUtilityUser,
  type UtilityCompanyRow,
  type UtilityType,
} from "./types";
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from "@/lib/password-rules";

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";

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

type BuildingOption = { id: string; name: string };

type Props = { mode: "create" | "edit"; companyId?: string };

export function UtilityCompanyForm({ mode, companyId }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [type, setType] = useState<UtilityType>("ELECTRICITY");
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [isOwnCompanyUtility, setIsOwnCompanyUtility] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [buyingRate, setBuyingRate] = useState("");
  const [sellingRate, setSellingRate] = useState("");

  const [createUserAccount, setCreateUserAccount] = useState(false);
  const [userMode, setUserMode] = useState<"new" | "existing">("new");
  const [assignExistingUserId, setAssignExistingUserId] = useState("");
  const [memberName, setMemberName] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberPhone, setMemberPhone] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const [loginEnabled, setLoginEnabled] = useState(true);
  const [selectedBuildingIds, setSelectedBuildingIds] = useState<string[]>([]);
  const [buildingsInitialized, setBuildingsInitialized] = useState(false);

  const { data: assignableUsers = [] } = useQuery({
    queryKey: ["utility-assignable-users"],
    enabled: mode === "create" && createUserAccount && userMode === "existing",
    queryFn: async () => {
      const res = await apiFetch<AssignableUtilityUser[]>(
        "/api/v1/admin/utility-companies/assignable-users",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });

  const { data: parentBuildings = [], isLoading: loadingBuildings } = useQuery({
    queryKey: ["buildings"],
    queryFn: async () => {
      const res = await apiFetch<BuildingOption[]>("/api/v1/admin/buildings");
      if (!res.success) throw new Error(formatApiError(res.error));
      return (res.data ?? []).filter((b) => (b as { isActive?: boolean }).isActive !== false);
    },
  });

  const { data: company } = useQuery({
    queryKey: ["utility-company", companyId],
    enabled: mode === "edit" && !!companyId,
    queryFn: async () => {
      const res = await apiFetch<UtilityCompanyRow>(
        `/api/v1/admin/utility-companies/${companyId}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  useEffect(() => {
    if (!company) return;
    // Only apply known types; unknown/empty values while loading or from API
    // must not clear state into an unmapped key (crashes the type badge).
    if (isUtilityType(company.type)) setType(company.type);
    setName(company.name);
    setContactPerson(company.contactPerson ?? "");
    setEmail(company.email ?? "");
    setPhone(company.phone ?? "");
    setAddress(company.address ?? "");
    setIsActive(company.isActive);
    setIsOwnCompanyUtility(company.isOwnCompanyUtility ?? false);
    setSupplierId(company.supplierId ?? "");
    setBuyingRate(company.buyingRate != null ? String(company.buyingRate) : "");
    const selling = company.type === "WASTE" ? company.fixedAmount : company.ratePerUnit;
    setSellingRate(selling != null ? String(selling) : "");
  }, [company]);

  useEffect(() => {
    if (buildingsInitialized || !parentBuildings.length) return;
    if (mode === "create") {
      setSelectedBuildingIds(parentBuildings.map((b) => b.id));
      setBuildingsInitialized(true);
      return;
    }
    if (company) {
      const assigned = company.assignedBuildingIds ?? [];
      setSelectedBuildingIds(
        assigned.length ? assigned : parentBuildings.map((b) => b.id),
      );
      setBuildingsInitialized(true);
    }
  }, [company, mode, parentBuildings, buildingsInitialized]);

  const allBuildingsSelected =
    parentBuildings.length > 0 &&
    selectedBuildingIds.length === parentBuildings.length;

  const toggleBuilding = (id: string, checked: boolean) => {
    setSelectedBuildingIds((prev) => {
      if (checked) return [...new Set([...prev, id])];
      return prev.filter((x) => x !== id);
    });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (mode === "create" && createUserAccount) {
        if (userMode === "existing") {
          if (!assignExistingUserId) {
            throw new Error("Select an existing service provider admin to assign");
          }
        } else {
          if (!memberName.trim() || !memberEmail.trim()) {
            throw new Error("Member name and email are required when creating an account");
          }
          if (memberPassword.length < PASSWORD_MIN) {
            throw new Error(PASSWORD_TOO_SHORT);
          }
        }
      }

      const body: Record<string, unknown> = {
        name: name.trim(),
        type,
        contactPerson: contactPerson.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        address: address.trim() || null,
        isOwnCompanyUtility,
      };

      // In-house only: the buying side and the selling rate (external providers set their own rates).
      if (isOwnCompanyUtility) {
        const toRate = (v: string, what: string) => {
          if (v.trim() === "") return null;
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0) throw new Error(`${what} must be zero or more`);
          return n;
        };
        body.buyingRate = toRate(buyingRate, "Buying rate");
        body.supplierId = supplierId || null;
        if (type === "WASTE") body.fixedAmount = toRate(sellingRate, "Selling rate");
        else body.ratePerUnit = toRate(sellingRate, "Selling rate");
      }

      if (!selectedBuildingIds.length) {
        throw new Error("Select at least one building for this service provider");
      }

      body.assignedBuildingIds = allBuildingsSelected
        ? []
        : selectedBuildingIds;

      if (mode === "create") {
        if (createUserAccount) {
          if (userMode === "existing") {
            body.assignExistingUserId = assignExistingUserId;
          } else {
            body.initialUser = {
              name: memberName.trim(),
              email: memberEmail.trim(),
              phone: memberPhone.trim() || undefined,
              password: memberPassword,
              loginEnabled,
            };
          }
        }
      } else {
        body.isActive = isActive;
      }

      const res =
        mode === "edit"
          ? await apiFetch(`/api/v1/admin/utility-companies/${companyId}`, {
              method: "PUT",
              body: JSON.stringify(body),
            })
          : await apiFetch("/api/v1/admin/utility-companies", {
              method: "POST",
              body: JSON.stringify(body),
            });

      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data as UtilityCompanyRow;
    },
    onSuccess: async (data) => {
      adminToast({
        title:
          mode === "edit"
            ? "Service provider updated"
            : createUserAccount
              ? userMode === "existing"
                ? "Company registered and user assigned"
                : "Company registered with user account"
              : "Service provider registered",
      });
      await invalidateUtilityCompanyCaches(queryClient, {
        companyId: mode === "edit" ? companyId : data?.id,
      });
      if (mode === "create" && data?.id) {
        router.push(`/dashboard/admin/utilities/${data.id}`);
      } else if (companyId) {
        router.push(`/dashboard/admin/utilities/${companyId}`);
      } else {
        router.push("/dashboard/admin/utilities");
      }
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const typeBadge = resolveUtilityTypeBadge(type);
  const pageTitle =
    mode === "edit" ? "Edit service provider" : "Register service provider";
  const typeChangedOnEdit =
    mode === "edit" &&
    !!company &&
    isUtilityType(company.type) &&
    company.type !== type;
  const switchingBillingModel =
    typeChangedOnEdit &&
    (company!.type === "WASTE") !== (type === "WASTE");

  const fillFromContact = () => {
    if (contactPerson) setMemberName(contactPerson);
    if (email) setMemberEmail(email);
    if (phone) setMemberPhone(phone);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href={
                mode === "edit" && companyId
                  ? `/dashboard/admin/utilities/${companyId}`
                  : "/dashboard/admin/utilities"
              }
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
                {mode === "create"
                  ? "Add an electricity, water, or waste provider"
                  : "Update company details, type, and status"}
              </p>
            </div>
          </div>
          {mode === "edit" && typeBadge ? (
            <span
              className={cn(
                "hidden rounded-full border px-2.5 py-0.5 text-xs font-semibold sm:inline-flex",
                typeBadge.className,
              )}
            >
              {typeBadge.label}
            </span>
          ) : null}
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 py-8 md:px-6">
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="p-6 md:p-8">
              <SectionHeader
                title="Company information"
                description="Core details for this service provider. It is automatically linked to your property company for shared integrations."
              />

              {mode === "edit" ? (
                <div className="mb-6 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <Label htmlFor="active">Active</Label>
                    <p className="text-xs text-slate-500">
                      Inactive companies cannot be used for new operations
                    </p>
                  </div>
                  <Switch
                    id="active"
                    checked={isActive}
                    onCheckedChange={setIsActive}
                  />
                </div>
              ) : null}

              <div className="grid gap-5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">
                    Service type <span className="text-red-500">*</span>
                  </Label>
                  <Select
                    value={type}
                    onValueChange={(v) => {
                      if (isUtilityType(v)) setType(v);
                    }}
                  >
                    <SelectTrigger className={cn(baseInput, "mt-1.5")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ELECTRICITY">
                        <span className="flex items-center gap-2">
                          <Zap className="h-4 w-4 text-amber-500" />
                          Electricity
                        </span>
                      </SelectItem>
                      <SelectItem value="WATER">
                        <span className="flex items-center gap-2">
                          <Droplets className="h-4 w-4 text-sky-500" />
                          Water
                        </span>
                      </SelectItem>
                      <SelectItem value="WASTE">
                        <span className="flex items-center gap-2">
                          <Trash2 className="h-4 w-4 text-emerald-600" />
                          Waste management
                        </span>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  {typeChangedOnEdit ? (
                    <p
                      className={cn(
                        "mt-2 rounded-md border px-3 py-2 text-xs",
                        switchingBillingModel
                          ? "border-amber-200 bg-amber-50 text-amber-900"
                          : "border-slate-200 bg-slate-50 text-slate-600",
                      )}
                    >
                      {switchingBillingModel
                        ? "Changing between waste and metered types switches how new bills are created (fixed fee vs meter readings). Existing bills are unchanged. Update rate or fixed amount in the service provider portal settings afterward."
                        : "Type will update for this company. Existing bills keep their original readings and amounts."}
                    </p>
                  ) : null}
                </div>

                <div className="sm:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">
                    Company name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    className={cn(baseInput, "mt-1.5")}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="e.g. City Power & Light"
                  />
                </div>

                <div className="sm:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">
                    Contact person
                  </Label>
                  <Input
                    className={cn(baseInput, "mt-1.5")}
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="Primary contact name"
                  />
                </div>

                <div>
                  <Label className="text-sm font-medium text-slate-700">Email</Label>
                  <Input
                    type="email"
                    className={cn(baseInput, "mt-1.5")}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="company@example.com"
                  />
                </div>

                <div>
                  <Label className="text-sm font-medium text-slate-700">Phone</Label>
                  <Input
                    className={cn(baseInput, "mt-1.5")}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 000 0000"
                  />
                </div>

                <div className="sm:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">Address</Label>
                  <Input
                    className={cn(baseInput, "mt-1.5")}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, city, region"
                  />
                </div>

                <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-4">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="isOwnCompanyUtility"
                      checked={isOwnCompanyUtility}
                      onCheckedChange={(v) => setIsOwnCompanyUtility(v === true)}
                    />
                    <div className="space-y-1">
                      <Label
                        htmlFor="isOwnCompanyUtility"
                        className="text-sm font-medium text-slate-900"
                      >
                        Own service (our company)
                      </Label>
                      <p className="text-xs text-slate-500">
                        When checked, this service uses the property company&apos;s integrations
                        and PDF settings. When unchecked, the service provider configures their
                        own Email, SMS, WhatsApp, and PDF settings.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {isOwnCompanyUtility ? (
            <div className="rounded-lg border border-slate-200 bg-white shadow-sm animate-in fade-in-0 slide-in-from-top-1 duration-200">
              <div className="p-6 md:p-8">
                <SectionHeader
                  title="Buying & selling"
                  description="Your own service: what the Supplier charges the Company, what Tenants pay, and the profit between them."
                />
                <BuyingRatesSection
                  type={type}
                  unitLabel={
                    company?.type === type && company?.unitLabel
                      ? company.unitLabel
                      : type === "WATER"
                        ? "m³"
                        : "kWh"
                  }
                  supplierId={supplierId}
                  onSupplierId={setSupplierId}
                  buyingRate={buyingRate}
                  onBuyingRate={setBuyingRate}
                  sellingRate={sellingRate}
                  onSellingRate={setSellingRate}
                />
              </div>
            </div>
          ) : null}

          <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="p-6 md:p-8">
              <SectionHeader
                title="Assigned buildings"
                description="Choose which buildings this service provider can bill. Select all for full portfolio access."
              />

              {loadingBuildings ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-12 w-full rounded-lg" />
                  ))}
                </div>
              ) : !parentBuildings.length ? (
                <p className="text-sm text-amber-700">
                  No active buildings found. Register buildings first.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        {allBuildingsSelected
                          ? "All buildings"
                          : `${selectedBuildingIds.length} of ${parentBuildings.length} buildings`}
                      </p>
                      <p className="text-xs text-slate-500">
                        {allBuildingsSelected
                          ? "This company can bill every building"
                          : "Only selected buildings appear in the service provider portal"}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-slate-200 text-xs"
                        onClick={() =>
                          setSelectedBuildingIds(parentBuildings.map((b) => b.id))
                        }
                      >
                        Select all
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-slate-200 text-xs"
                        onClick={() => setSelectedBuildingIds([])}
                      >
                        Clear
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    {parentBuildings.map((building) => {
                      const checked = selectedBuildingIds.includes(building.id);
                      return (
                        <label
                          key={building.id}
                          className={cn(
                            "flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition",
                            checked
                              ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                              : "border-slate-200 hover:border-slate-300",
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(v) =>
                              toggleBuilding(building.id, v === true)
                            }
                          />
                          <div className="flex items-center gap-2 min-w-0">
                            <Building2 className="h-4 w-4 shrink-0 text-slate-500" />
                            <span className="truncate text-sm font-medium text-slate-900">
                              {building.name}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {mode === "create" ? (
            <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
              <div className="p-6 md:p-8">
                <SectionHeader
                  title="Primary contact account"
                  description="Create a new login, or assign an existing service provider admin so one person can manage multiple services"
                />

                <div className="mb-6 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50">
                      <User className="h-4 w-4 text-indigo-600" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        Assign portal access
                      </p>
                      <p className="text-xs text-slate-500">
                        One admin can manage electricity, water, and waste
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={createUserAccount}
                    onCheckedChange={setCreateUserAccount}
                  />
                </div>

                {createUserAccount ? (
                  <div className="space-y-5">
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1">
                      <button
                        type="button"
                        onClick={() => setUserMode("new")}
                        className={cn(
                          "rounded-md px-3 py-2 text-sm font-medium transition",
                          userMode === "new"
                            ? "bg-white text-slate-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900",
                        )}
                      >
                        New user
                      </button>
                      <button
                        type="button"
                        onClick={() => setUserMode("existing")}
                        className={cn(
                          "rounded-md px-3 py-2 text-sm font-medium transition",
                          userMode === "existing"
                            ? "bg-white text-slate-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900",
                        )}
                      >
                        Existing admin
                      </button>
                    </div>

                    {userMode === "existing" ? (
                      <div className="space-y-3">
                        <div className="flex items-start gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2.5 text-xs text-blue-900">
                          <Users className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            Assign someone who already manages another service provider.
                            They will see all assigned services in one portal.
                          </span>
                        </div>
                        <Label className="text-sm font-medium text-slate-700">
                          Service provider admin <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={assignExistingUserId}
                          onValueChange={setAssignExistingUserId}
                        >
                          <SelectTrigger className={cn(baseInput, "mt-1.5")}>
                            <SelectValue placeholder="Select an existing service provider admin" />
                          </SelectTrigger>
                          <SelectContent>
                            {assignableUsers.length === 0 ? (
                              <SelectItem value="__none" disabled>
                                No other service provider admins yet
                              </SelectItem>
                            ) : (
                              assignableUsers.map((u) => (
                                <SelectItem key={u.id} value={u.id}>
                                  {u.name} ({u.email})
                                  {u.primaryCompany
                                    ? ` — ${u.primaryCompany.name}`
                                    : ""}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : (
                      <div className="space-y-5">
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-slate-200 text-xs"
                            onClick={fillFromContact}
                          >
                            Copy from company contact
                          </Button>
                        </div>

                        <div className="grid gap-5 sm:grid-cols-2">
                          <div className="sm:col-span-2">
                            <Label className="text-sm font-medium text-slate-700">
                              Member name <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              className={cn(baseInput, "mt-1.5")}
                              value={memberName}
                              onChange={(e) => setMemberName(e.target.value)}
                              required={createUserAccount && userMode === "new"}
                            />
                          </div>
                          <div>
                            <Label className="text-sm font-medium text-slate-700">
                              Member email <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              type="email"
                              className={cn(baseInput, "mt-1.5")}
                              value={memberEmail}
                              onChange={(e) => setMemberEmail(e.target.value)}
                              required={createUserAccount && userMode === "new"}
                            />
                          </div>
                          <div>
                            <Label className="text-sm font-medium text-slate-700">
                              Member phone
                            </Label>
                            <Input
                              className={cn(baseInput, "mt-1.5")}
                              value={memberPhone}
                              onChange={(e) => setMemberPhone(e.target.value)}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Label className="text-sm font-medium text-slate-700">
                              Password <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              type="password"
                              className={cn(baseInput, "mt-1.5")}
                              value={memberPassword}
                              onChange={(e) => setMemberPassword(e.target.value)}
                              required={createUserAccount && userMode === "new"}
                              minLength={PASSWORD_MIN}
                              placeholder={`Minimum ${PASSWORD_MIN} characters`}
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
                          <div>
                            <p className="text-sm font-medium text-slate-900">
                              Login access
                            </p>
                            <p className="text-xs text-slate-500">
                              Allow this member to sign in to the portal
                            </p>
                          </div>
                          <Switch
                            checked={loginEnabled}
                            onCheckedChange={setLoginEnabled}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6">
                    <Building2 className="h-8 w-8 text-slate-300" />
                    <p className="text-sm text-slate-500">
                      Enable the toggle above to create or assign the first admin user now, or
                      add users later from the company detail page.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-3 rounded-lg border border-slate-200 bg-white px-6 py-4 shadow-sm">
            <Button type="button" variant="outline" className="border-slate-200" asChild>
              <Link
                href={
                  mode === "edit" && companyId
                    ? `/dashboard/admin/utilities/${companyId}`
                    : "/dashboard/admin/utilities"
                }
              >
                Cancel
              </Link>
            </Button>
            <Button
              type="submit"
              className="bg-slate-900 hover:bg-slate-800"
              disabled={saveMutation.isPending || !name.trim()}
            >
              <Save className="mr-2 h-4 w-4" />
              {mode === "edit" ? "Save changes" : "Register company"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
