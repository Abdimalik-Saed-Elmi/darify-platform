"use client";

// Follows: app/dashboard/admin/financial/payments/_components/RecordPaymentForm.tsx and the section-card form of
// financial/expenses/_components/ExpenseForm.tsx (catalogue rows 22 and 24): a section card in FinancialFormShell, "Are you
// sure?" confirm, toast, then the new record. Save is POST. The buyer is any recorded Person (GET /admin/persons through the
// building wizard's PersonSelect, searched by typing); the seller is a unit's owner on record. The offer's date is a DateInput
// (RecordPaymentForm.tsx "Payment date"), sent as `occurredAt`. Brief 16: when the unit's title chain ends in the company itself
// (last link, isCompanySelf, not relinquished) the seller is that company: shown read-only and no sellerPersonId is sent.

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText, Loader2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/date-input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { todayLocal } from "@/lib/local-day";
import { FinancialFormShell } from "@/app/dashboard/admin/financial/_components/FinancialFormShell";
import { PersonSelect } from "@/app/dashboard/admin/buildings/_components/PersonSelect";
import { useUnitChain } from "@/app/dashboard/admin/real-estate/titles/_components/title-api";
import { dealPaths, unitLabel, useOpenListings, useUnitLabels, useUnitOwners } from "./deal-api";
import { dealHref, dealKeys, dealOccurredAt, moneyMinor, toCents, type DealRow } from "./deal-types";

export function OfferForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const listings = useOpenListings();
  const units = useUnitLabels((listings.data ?? []).map((l) => l.unitId));

  const [listingId, setListingId] = useState("");
  const [buyerPersonId, setBuyerPersonId] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [offeredOn, setOfferedOn] = useState(todayLocal());
  const [sellerPersonId, setSellerPersonId] = useState("");
  const [price, setPrice] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const listing = listings.data?.find((l) => l.id === listingId);
  const unitOwners = useUnitOwners(listing ? [listing.unitId] : []);
  const unitChain = useUnitChain(listing?.unitId ?? "");
  const lastLink = [...(unitChain.data?.chain?.links ?? [])].sort((a, b) => a.sequence - b.sequence).pop();
  /** The company itself holds the title and the unit has no owner on record (the API's rule): it is the seller, and there is nothing to pick. */
  const hasRecordedOwner = (unitOwners.data ?? []).some((o) => o.current);
  const companySeller =
    unitOwners.isSuccess && !hasRecordedOwner && lastLink?.owner?.isCompanySelf && !lastLink.relinquishedOn ? lastLink.owner : null;

  const sellers = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of unitOwners.data ?? []) m.set(p.personId, p.name);
    return [...m].map(([personId, name]) => ({ personId, name }));
  }, [unitOwners.data]);

  const cents = toCents(price);

  const offerMutation = useMutation({
    mutationFn: async () => {
      if (!listingId) throw new Error("Listing is required");
      if (!buyerPersonId) throw new Error("Buyer is required");
      if (!cents) throw new Error("Valid offer price is required");
      if (!offeredOn) throw new Error("Offer date is required");
      const res = await apiFetch<DealRow>(dealPaths.deals, {
        method: "POST",
        body: JSON.stringify({
          listingId,
          buyerPersonId,
          sellerPersonId: companySeller ? undefined : sellerPersonId || undefined,
          offerPriceMinor: cents,
          occurredAt: dealOccurredAt(offeredOn),
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data as DealRow;
    },
    onSuccess: async (deal) => {
      setConfirmOpen(false);
      adminToast({ title: "Offer recorded" });
      await queryClient.invalidateQueries({ queryKey: dealKeys.list });
      router.push(dealHref.detail(deal.id));
    },
    onError: (e) => {
      setConfirmOpen(false);
      adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" });
    },
  });

  return (
    <FinancialFormShell backHref={dealHref.list} backLabel="Back to deals" title="New Offer" subtitle="A buyer's offer on a listed unit opens a deal">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-teal-50 to-emerald-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-100">
              <FileText className="h-4 w-4 text-teal-600" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Offer</h2>
              <p className="text-xs text-slate-500">The listing, the buyer and the price offered.</p>
            </div>
          </div>
        </div>
        <div className="p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5 md:col-span-2">
              <Label className="text-sm font-medium text-slate-700">
                Listing <span className="text-red-500">*</span>
              </Label>
              <SearchableSelect
                value={listingId}
                onValueChange={(v) => {
                  setListingId(v);
                  setSellerPersonId("");
                }}
                placeholder={listings.isLoading ? "Loading listings…" : "Select listed unit"}
                searchPlaceholder="Search listings…"
                emptyText="No listed units found."
                options={(listings.data ?? []).map((l) => ({
                  value: l.id,
                  label: `${unitLabel(units.data?.[l.unitId]) || "Unit"} · asking ${l.askingPrice}`,
                  keywords: unitLabel(units.data?.[l.unitId]),
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Buyer <span className="text-red-500">*</span>
              </Label>
              <PersonSelect
                allowNew
                value={buyerPersonId}
                onChange={(personId, name) => {
                  setBuyerPersonId(personId);
                  setBuyerName(name);
                }}
              />
              <p className="text-xs text-slate-500">Any person on record can be chosen. Search by name, phone or ID number.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Offer price <span className="text-red-500">*</span></Label>
              <div className="relative">
                <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="pl-9"
                  placeholder="0.00"
                />
              </div>
              {listing ? <p className="text-xs text-slate-500">Asking {listing.askingPrice}</p> : null}
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Seller</Label>
              {companySeller ? (
                <>
                  <Input value={`${companySeller.name ?? "The company"} (the company itself)`} readOnly className="bg-slate-50" />
                  <p className="text-xs text-slate-500">The company holds the title of this unit, so it is the seller. There is nothing to pick.</p>
                </>
              ) : (
                <>
                  <SearchableSelect
                    value={sellerPersonId}
                    onValueChange={setSellerPersonId}
                    placeholder="The unit's one recorded owner"
                    searchPlaceholder="Search owners…"
                    emptyText="Choose a listing first."
                    options={sellers.map((p) => ({ value: p.personId, label: p.name }))}
                  />
                  <p className="text-xs text-slate-500">Leave empty when the unit has exactly one owner on record; joint owners must be named.</p>
                </>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Offer date <span className="text-red-500">*</span>
              </Label>
              <DateInput value={offeredOn} onChange={(e) => setOfferedOn(e.target.value)} max={todayLocal()} />
              <p className="text-xs text-slate-500">The day the offer was made. Not in the future.</p>
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-6">
            <Button variant="outline" asChild>
              <Link href={dealHref.list}>Cancel</Link>
            </Button>
            <Button
              className="bg-slate-900 shadow-sm hover:bg-slate-800"
              disabled={!listingId || !buyerPersonId || !cents || !offeredOn || offerMutation.isPending}
              onClick={() => setConfirmOpen(true)}
            >
              {offerMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Record offer
            </Button>
          </div>
        </div>
      </section>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p>Are you sure you want to record this offer?</p>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">Unit</span>
                    <span className="font-medium text-slate-900">{listing ? unitLabel(units.data?.[listing.unitId]) : "—"}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Buyer</span>
                    <span className="font-medium text-slate-900">{buyerName || "—"}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Offer date</span>
                    <span className="font-medium text-slate-900">{offeredOn}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-4 border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Offer price</span>
                    <span className="font-semibold tabular-nums text-slate-900">{moneyMinor(cents)}</span>
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={offerMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                offerMutation.mutate();
              }}
            >
              {offerMutation.isPending ? "Recording…" : "Yes, record offer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FinancialFormShell>
  );
}
