"use client";

import { compareUnitNumbers } from "@/lib/unit-order";
import Link from "@/lib/portal-link";
import { useState } from "react";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Receipt, Tag } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateExpenseRelatedCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Switch } from "@/components/ui/switch";
import { FinancialFormShell } from "../../_components/FinancialFormShell";
import type { ExpenseRow } from "../../_components/types";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { SupplierSelect } from "@/app/dashboard/admin/_components/SupplierSelect";
import { DateInput } from "@/components/ui/date-input";

const NONE_BUILDING = "__none__";
const NONE_ACCOUNT = "__none__";
const NONE_UNIT = "__none__";
const NONE_REQUEST = "__none__";

/** "YYYY-MM-DD" in the viewer's calendar, for the date input. */
const toDateInput = (value: string | Date) => {
  const d = typeof value === "string" ? new Date(value) : value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

type MaintenanceOption = {
  id: string;
  title: string;
  status: string;
  building?: { id: string; name: string } | null;
  unit?: { id: string; unitNumber: string } | null;
};

interface CategoryOption {
  id: string;
  name: string;
  isActive?: boolean;
  isDeleted?: boolean;
}

interface ExpenseFormProps {
  initialData?: Partial<ExpenseRow> & {
    buildingId?: string | null;
  };
  expenseId?: string;
  /** Pre-select a Maintenance Request (e.g. "Add expense" from its page). */
  defaultMaintenanceRequestId?: string;
}

/** A whole list, read in pages of 100 (the API's largest page), as fetchAllUnits reads the Units. */
async function fetchEveryPage<T>(path: string, params: Record<string, string> = {}): Promise<T[]> {
  const all: T[] = [];
  const limit = 100;
  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({ ...params, page: String(page), limit: String(limit) });
    const res = await apiFetch<T[]>(`${path}?${query}`);
    if (!res.success) throw new Error(formatApiError(res.error));
    const batch = res.data ?? [];
    all.push(...batch);
    if (batch.length < limit) return all;
  }
}

export function ExpenseForm({
  initialData,
  expenseId,
  defaultMaintenanceRequestId,
}: ExpenseFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isEditing = !!expenseId;

  const initialCategoryId =
    initialData?.categoryId ?? initialData?.category?.id ?? "";

  const [title, setTitle] = useState(initialData?.title ?? "");
  // expenseDate is stored as the UTC midnight of the day picked; older rows use createdAt.
  const [expenseDate, setExpenseDate] = useState(() =>
    initialData?.expenseDate
      ? initialData.expenseDate.slice(0, 10)
      : toDateInput(initialData?.createdAt ?? new Date()),
  );
  const [amount, setAmount] = useState(
    initialData?.amount !== undefined ? String(initialData.amount) : "",
  );
  const [description, setDescription] = useState(
    initialData?.description ?? "",
  );
  const [categoryId, setCategoryId] = useState(initialCategoryId);
  const [buildingId, setBuildingId] = useState<string>(
    initialData?.buildingId ? initialData.buildingId : NONE_BUILDING,
  );
  const initialAccountId = initialData?.accountId ?? initialData?.account?.id ?? NONE_ACCOUNT;
  const [accountId, setAccountId] = useState<string>(initialAccountId);
  // Only an old Expense saved without a Cash & Bank Account may stay without one.
  const allowNoAccount = isEditing && initialAccountId === NONE_ACCOUNT;
  const [unitId, setUnitId] = useState<string>(
    initialData?.unitId ?? initialData?.unit?.id ?? NONE_UNIT,
  );
  const [maintenanceRequestId, setMaintenanceRequestId] = useState<string>(
    initialData?.maintenanceRequestId ??
      initialData?.maintenanceRequest?.id ??
      defaultMaintenanceRequestId ??
      NONE_REQUEST,
  );
  const [isOwnerChargeable, setIsOwnerChargeable] = useState<boolean>(
    !!initialData?.isOwnerChargeable,
  );

  const [supplierId, setSupplierId] = useState<string>(
    initialData?.supplierId ?? initialData?.supplier?.id ?? "",
  );

  const selectedBuildingId = buildingId === NONE_BUILDING ? "" : buildingId;

  const { data: units = [] } = useQuery({
    queryKey: ["units", "expense-form", selectedBuildingId],
    queryFn: async () => {
      const all = await fetchEveryPage<{ id: string; unitNumber: string }>("/api/v1/admin/units", { buildingId: selectedBuildingId });
      return all.sort((a, b) => compareUnitNumbers(a.unitNumber, b.unitNumber));
    },
    enabled: !!selectedBuildingId,
    staleTime: 60_000,
  });

  const { data: maintenanceRequests = [] } = useQuery({
    queryKey: ["maintenance-requests", "expense-form"],
    queryFn: () => fetchEveryPage<MaintenanceOption>("/api/v1/admin/maintenance-requests"),
    staleTime: 60_000,
  });

  const handleBuildingChange = (next: string) => {
    if (next !== buildingId) {
      setUnitId(NONE_UNIT);
      setIsOwnerChargeable(false);
      const request = maintenanceRequests.find(
        (r) => r.id === maintenanceRequestId,
      );
      if (request?.building?.id && request.building.id !== next) {
        setMaintenanceRequestId(NONE_REQUEST);
      }
    }
    setBuildingId(next);
  };

  const handleMaintenanceRequestChange = (next: string) => {
    setMaintenanceRequestId(next);
    const request = maintenanceRequests.find((r) => r.id === next);
    if (!request?.building?.id) return;
    if (request.building.id !== buildingId) {
      setBuildingId(request.building.id);
      setUnitId(request.unit?.id ?? NONE_UNIT);
      setIsOwnerChargeable(false);
    } else if (unitId === NONE_UNIT && request.unit?.id) {
      setUnitId(request.unit.id);
    }
  };

  const handleUnitChange = (next: string) => {
    setUnitId(next);
    if (next === NONE_UNIT) setIsOwnerChargeable(false);
  };

  const { data: buildings = [] } = useQuery({
    queryKey: ["branches"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/buildings",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const { data: categories = [] } = useQuery({
    queryKey: ["expense-categories", "active"],
    queryFn: async () => {
      const res = await apiFetch<CategoryOption[]>(
        "/api/v1/admin/expenses/categories?includeInactive=true",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/financial/accounts",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const activeCategories = categories.filter(
    (category) => !category.isDeleted && category.isActive,
  );
  const selectedCategoryExists = activeCategories.some(
    (category) => category.id === categoryId,
  );

  const mutation = useMutation({
    mutationFn: async () => {
      const amountNum = parseFloat(amount);
      if (!title.trim()) throw new Error("Title is required");
      if (!categoryId) throw new Error("Category is required");
      if (!expenseDate) throw new Error("Expense date is required");
      if (accountId === NONE_ACCOUNT && !allowNoAccount) {
        throw new Error("Choose the Cash & Bank Account it was paid from");
      }
      if (!selectedCategoryExists) {
        throw new Error("Please select an active category");
      }
      if (Number.isNaN(amountNum) || amountNum < 0) {
        throw new Error("Valid amount is required");
      }

      const body = {
        title: title.trim(),
        amount: amountNum,
        description: description.trim() || null,
        categoryId,
        expenseDate,
        branchId: buildingId === NONE_BUILDING ? null : buildingId,
        accountId: accountId === NONE_ACCOUNT ? null : accountId,
        unitId: unitId === NONE_UNIT ? null : unitId,
        maintenanceRequestId:
          maintenanceRequestId === NONE_REQUEST ? null : maintenanceRequestId,
        isOwnerChargeable: unitId !== NONE_UNIT && isOwnerChargeable,
        supplierId: supplierId || null,
      };

      const res = isEditing
        ? await apiFetch(`/api/v1/admin/expenses/${expenseId}`, {
            method: "PUT",
            body: JSON.stringify(body),
          })
        : await apiFetch("/api/v1/admin/expenses", {
            method: "POST",
            body: JSON.stringify(body),
          });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async (res) => {
      adminToast({
        title: isEditing ? "Expense updated" : "Expense recorded",
        description: res.warning?.message,
      });
      await invalidateExpenseRelatedCaches(queryClient);
      router.push("/dashboard/admin/financial/expenses");
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  return (
    <FinancialFormShell
      backHref="/dashboard/admin/financial/expenses"
      backLabel="Back to expenses"
      title={isEditing ? "Edit Expense" : "New Expense"}
      subtitle={
        isEditing
          ? "Update amount, category, Cash & Bank Account, building, unit, or owner charge."
          : "Log an operating cost for your company."
      }
    >
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-1">
          <div className="border-b border-slate-100 bg-linear-to-r from-orange-50 to-amber-50 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-100">
                <Tag className="h-4 w-4 text-orange-600" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Classification
                </h2>
                <p className="text-xs text-slate-500">Category & allocation</p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-5">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Category <span className="text-red-500">*</span>
              </Label>
              <SearchableSelect
                value={categoryId}
                onValueChange={setCategoryId}
                placeholder="Select category"
                searchPlaceholder="Search categories…"
                emptyText="No active categories — create one first."
                options={activeCategories.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
              {activeCategories.length === 0 && (
                <p className="text-xs text-slate-500">
                  Create categories from{" "}
                  <Link
                    href="/dashboard/admin/financial/expense-categories"
                    className="font-medium text-sky-600 hover:underline"
                  >
                    Expense Categories
                  </Link>
                  .
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Paid from Cash & Bank Account <span className="text-red-500">*</span>
              </Label>
              <SearchableSelect
                value={accountId === NONE_ACCOUNT && !allowNoAccount ? "" : accountId}
                onValueChange={setAccountId}
                placeholder="Choose Cash & Bank Account"
                searchPlaceholder="Search Cash & Bank Accounts…"
                emptyText="No Cash & Bank Accounts found."
                options={[
                  ...(allowNoAccount
                    ? [{ value: NONE_ACCOUNT, label: "No Cash & Bank Account (old expense)" }]
                    : []),
                  ...accounts.map((a) => ({
                    value: a.id,
                    label: a.name,
                  })),
                ]}
              />
              <p className="text-xs text-slate-500">
                The expense is paid out of this Cash & Bank Account.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-supplier" className="text-sm font-medium text-slate-700">
                Supplier (optional)
              </Label>
              <SupplierSelect id="expense-supplier" value={supplierId} onValueChange={setSupplierId} />
              <p className="text-xs text-slate-500">
                Shown on the Supplier&apos;s profile as paid at purchase. Bought on credit? Add a Supplier Bill instead.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Building (optional)
              </Label>
              <SearchableSelect
                value={buildingId}
                onValueChange={handleBuildingChange}
                placeholder="Company-wide"
                searchPlaceholder="Search buildings…"
                emptyText="No buildings found."
                options={[
                  {
                    value: NONE_BUILDING,
                    label: "Company-wide (no building)",
                  },
                  ...buildings.map((b) => ({
                    value: b.id,
                    label: b.name,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Unit (optional)
              </Label>
              <SearchableSelect
                value={unitId}
                onValueChange={handleUnitChange}
                disabled={!selectedBuildingId}
                placeholder={
                  selectedBuildingId ? "Whole building" : "Select a building first"
                }
                searchPlaceholder="Search units…"
                emptyText="No units found."
                options={[
                  { value: NONE_UNIT, label: "Whole building (no unit)" },
                  ...units.map((u) => ({ value: u.id, label: u.unitNumber })),
                ]}
              />
            </div>
            <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div>
                <Label
                  htmlFor="expense-charge-owner"
                  className="text-sm font-medium text-slate-700"
                >
                  Charge to owner
                </Label>
                <p className="mt-0.5 text-xs text-slate-500">
                  {unitId === NONE_UNIT
                    ? "Pick a unit to charge its owner."
                    : "Posts an owner charge to the unit owner's ledger, reducing their balance."}
                </p>
              </div>
              <Switch
                id="expense-charge-owner"
                checked={unitId !== NONE_UNIT && isOwnerChargeable}
                onCheckedChange={(v) => setIsOwnerChargeable(!!v)}
                disabled={unitId === NONE_UNIT}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Maintenance request (optional)
              </Label>
              <SearchableSelect
                value={maintenanceRequestId}
                onValueChange={handleMaintenanceRequestChange}
                placeholder="Not for a maintenance request"
                searchPlaceholder="Search maintenance requests…"
                emptyText="No maintenance requests found."
                options={[
                  {
                    value: NONE_REQUEST,
                    label: "Not for a maintenance request",
                  },
                  ...maintenanceRequests
                    .filter(
                      (r) =>
                        !selectedBuildingId ||
                        r.building?.id === selectedBuildingId ||
                        r.id === maintenanceRequestId,
                    )
                    .map((r) => ({
                      value: r.id,
                      label: [
                        r.title,
                        r.building?.name,
                        r.unit ? `Unit ${r.unit.unitNumber}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    })),
                ]}
              />
              <p className="text-xs text-slate-500">
                Shows this cost on the maintenance request.
              </p>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
          <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-indigo-50 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                <Receipt className="h-4 w-4 text-slate-600" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Expense Details
                </h2>
                <p className="text-xs text-slate-500">Title, amount, and notes</p>
              </div>
            </div>
          </div>
          <div className="p-5">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                mutation.mutate();
              }}
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5 md:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">
                    Title <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. January rent"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="expense-date" className="text-sm font-medium text-slate-700">
                    Expense date <span className="text-red-500">*</span>
                  </Label>
                  <DateInput
                    id="expense-date"
                    value={expenseDate}
                    max={toDateInput(new Date())}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    required
                  />
                  <p className="text-xs text-slate-500">The day the money was spent.</p>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Amount <span className="text-red-500">*</span>
                  </Label>
                  <div className="relative">
                    <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      className="pl-9 font-mono tabular-nums"
                      required
                    />
                  </div>
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">
                    Notes (optional)
                  </Label>
                  <Textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={4}
                    className="resize-none"
                    placeholder="Invoice reference, vendor, period covered…"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
                <Button
                  type="submit"
                  className="bg-slate-900 hover:bg-slate-800"
                  disabled={
                    mutation.isPending ||
                    activeCategories.length === 0 ||
                    !selectedCategoryExists
                  }
                >
                  {mutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving…
                    </>
                  ) : isEditing ? (
                    "Save changes"
                  ) : (
                    "Save expense"
                  )}
                </Button>
                <Button type="button" variant="outline" asChild>
                  <Link href="/dashboard/admin/financial/expenses">Cancel</Link>
                </Button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </FinancialFormShell>
  );
}