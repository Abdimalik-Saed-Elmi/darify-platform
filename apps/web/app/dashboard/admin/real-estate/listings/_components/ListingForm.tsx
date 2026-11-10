"use client";

// Follows: app/dashboard/admin/financial/expenses/_components/ExpenseForm.tsx:277-569 (catalogue row 21)
// Shape 1 of pattern 3: a section card in FinancialFormShell. Save is POST /sales/listings; edit is PATCH
// /sales/listings/:id (the API's verbs; ExpenseForm's PUT would 404). Money is typed in major units and sent in cents
// with a local Math.round(n * 100) (pattern 10). Two steps: add the unit to sales inventory, then list it. The
// API's own refusal ("This unit is not in sales inventory...") reaches the screen as the red toast (pattern 16).

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Tag } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { FinancialFormShell } from "@/app/dashboard/admin/financial/_components/FinancialFormShell";
import { fetchAllUnits } from "@/app/dashboard/admin/units/_components/floor-utils";
import { useUnitInventory } from "./listing-api";
import { centsToInput, toCents, type ListingRow } from "./types";

const LIST_HREF = "/dashboard/admin/real-estate/listings";

/** The stored day of a UTC-midnight date, as "YYYY-MM-DD" (R9-13: read the ISO day). */
const isoDayInput = (value: string | null | undefined) => (value ? value.slice(0, 10) : "");

export function ListingForm({ initialData }: { initialData?: ListingRow }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isEditing = !!initialData;

  const [unitId, setUnitId] = useState(initialData?.unitId ?? "");
  const [price, setPrice] = useState(initialData ? centsToInput(initialData.askingPriceMinor) : "");
  const [availableFrom, setAvailableFrom] = useState(isoDayInput(initialData?.availableFrom));
  const [state, setState] = useState<"DRAFT" | "LISTED">("DRAFT");
  const [notes, setNotes] = useState(initialData?.notes ?? "");

  const { data: units = [] } = useQuery({ queryKey: ["units", "all"], queryFn: fetchAllUnits, staleTime: 30 * 1000 });
  const inventory = useUnitInventory(isEditing ? "" : unitId);

  const unitOptions = useMemo(
    () =>
      [...units]
        .sort((a, b) =>
          `${a.building?.name ?? ""} ${a.unitNumber}`.localeCompare(`${b.building?.name ?? ""} ${b.unitNumber}`, undefined, { numeric: true }),
        )
        .map((u) => ({
          value: u.id,
          label: [u.building?.name, u.unitNumber].filter(Boolean).join(" · "),
        })),
    [units],
  );
  const editedUnit = units.find((u) => u.id === initialData?.unitId);

  const inventoryMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/sales/units/${unitId}/inventory-item`, { method: "POST", body: JSON.stringify({}) });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      adminToast({ title: "Added to sales inventory" });
      await queryClient.invalidateQueries({ queryKey: ["sales-inventory", unitId] });
    },
    onError: (e) =>
      adminToast({
        title: "Could not add to sales inventory",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const mutation = useMutation({
    mutationFn: async () => {
      const cents = toCents(price);
      if (!isEditing && !unitId) throw new Error("Unit is required");
      if (cents <= 0) throw new Error("Valid asking price is required");

      const res = isEditing
        ? await apiFetch<ListingRow>(`/api/v1/admin/sales/listings/${initialData.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              // The price is sent only when it changed: the API refuses a price change on a sold listing.
              ...(cents !== initialData.askingPriceMinor ? { askingPriceMinor: cents } : {}),
              availableFrom: availableFrom || null,
              notes: notes.trim() || null,
            }),
          })
        : await apiFetch<ListingRow>("/api/v1/admin/sales/listings", {
            method: "POST",
            body: JSON.stringify({
              unitId,
              askingPriceMinor: cents,
              state,
              ...(availableFrom ? { availableFrom } : {}),
              ...(notes.trim() ? { notes: notes.trim() } : {}),
            }),
          });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async (res) => {
      adminToast({ title: isEditing ? "Listing updated" : "Listing created" });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["listings"] }),
        isEditing ? queryClient.invalidateQueries({ queryKey: ["listing", initialData.id] }) : Promise.resolve(),
      ]);
      router.push(isEditing ? `${LIST_HREF}/${initialData.id}` : res.data?.id ? `${LIST_HREF}/${res.data.id}` : LIST_HREF);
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
      backHref={isEditing ? `${LIST_HREF}/${initialData.id}` : LIST_HREF}
      backLabel={isEditing ? "Back to listing" : "Back to listings"}
      title={isEditing ? "Edit Listing" : "New Listing"}
      subtitle={
        isEditing
          ? "Update the asking price, availability or notes."
          : "Offer a unit for sale: add it to sales inventory, then list it at an asking price."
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
                <h2 className="text-sm font-semibold text-slate-900">Listing</h2>
                <p className="text-xs text-slate-500">Unit & asking price</p>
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
                    Unit <span className="text-red-500">*</span>
                  </Label>
                  {isEditing ? (
                    <Input value={editedUnit ? [editedUnit.building?.name, editedUnit.unitNumber].filter(Boolean).join(" · ") : ""} disabled readOnly />
                  ) : (
                    <SearchableSelect
                      value={unitId}
                      onValueChange={setUnitId}
                      placeholder="Select unit"
                      searchPlaceholder="Search units…"
                      emptyText="No units found."
                      options={unitOptions}
                    />
                  )}
                  {!isEditing && unitId && inventory.data === false ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
                      <span>This unit is not in sales inventory yet.</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={inventoryMutation.isPending}
                        onClick={() => inventoryMutation.mutate()}
                      >
                        {inventoryMutation.isPending ? "Adding…" : "Add to sales inventory"}
                      </Button>
                    </div>
                  ) : null}
                  {!isEditing && unitId && inventory.data === true ? (
                    <p className="text-xs text-slate-500">In sales inventory.</p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-slate-700">
                    Asking price <span className="text-red-500">*</span>
                  </Label>
                  <div className="relative">
                    <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="listing-price"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="0.00"
                      className="pl-9 font-mono tabular-nums"
                      required
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="listing-available" className="text-sm font-medium text-slate-700">
                    Available from
                  </Label>
                  <DateInput id="listing-available" value={availableFrom} onChange={(e) => setAvailableFrom(e.target.value)} />
                  <p className="text-xs text-slate-500">The day the unit is offered from.</p>
                </div>
                {!isEditing ? (
                  <div className="space-y-1.5 md:col-span-2">
                    <Label className="text-sm font-medium text-slate-700">Start as</Label>
                    <Select value={state} onValueChange={(v) => setState(v as "DRAFT" | "LISTED")}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="DRAFT">Draft</SelectItem>
                        <SelectItem value="LISTED">Listed</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-slate-500">A draft is not offered to buyers until you list it.</p>
                  </div>
                ) : null}
                <div className="space-y-1.5 md:col-span-2">
                  <Label className="text-sm font-medium text-slate-700">Notes (optional)</Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={4}
                    className="resize-none"
                    placeholder="Viewing arrangements, what is included…"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
                <Button type="submit" className="bg-slate-900 hover:bg-slate-800" disabled={mutation.isPending}>
                  {mutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving…
                    </>
                  ) : isEditing ? (
                    "Save changes"
                  ) : (
                    "Save listing"
                  )}
                </Button>
                <Button type="button" variant="outline" asChild>
                  <Link href={isEditing ? `${LIST_HREF}/${initialData.id}` : LIST_HREF}>Cancel</Link>
                </Button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </FinancialFormShell>
  );
}
