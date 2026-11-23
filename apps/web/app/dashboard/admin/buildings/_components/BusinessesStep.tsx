// Follows: app/dashboard/admin/buildings/_components/BuildingFormWizard.tsx (the step body: SectionHeader, Field, the Switch rows at ~815 and ~1198,
// the amenities checklist at ~1059; catalogue row 3 shape 2). Locked state: app/dashboard/admin/accounting/system-start/page.tsx LockedStep (:181)
// with the lucide Lock icon. Refusal block: FeedbackBlock of financial/invoices/_components/CreateInvoiceForm.tsx:1629-1636, copied locally
// (pattern 16). Quota picker: associations/_components/AssociationForm.tsx:176-222. Unit multi-select: owners/_components/BulkAssignUnitsDialog.tsx:336-392.
// Three rows, one per business: a tick, a start date and that business's own fields. Nothing here deletes: clearing a tick ends the period.
"use client";

import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Lock, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { adminToast } from "@/lib/admin-toast";
import { useMoney } from "@/hooks/useCompanyCurrency";
import { formatOwnerInvoiceDate, formatOwnerInvoicePeriod } from "@/lib/owner-invoices";
import { minorToMajor } from "@/lib/association-statements";
import { cn } from "@/lib/utils";

import { endAttachment } from "./businesses-api";
import type { BusinessesController } from "./businesses-state";
import {
  BUSINESS_NAME,
  CAPACITY_LABELS,
  OFFICE_LABELS,
  SELL_MODE_LABELS,
  SHARED_PART_LABELS,
  VOTING_RULE_LABELS,
  type AssocPeriod,
  type BusinessKey,
  type Capacity,
  type Office,
  type PmPeriod,
  type SalesPeriod,
  type SellMode,
  type SharedPartKind,
  type VotingRule,
} from "./businesses-types";
import { ChangeStartDateDialog } from "./ChangeStartDateDialog";
import { EndAttachmentDialog } from "./EndAttachmentDialog";
import { AssocEditor, PmUnitsEditor, SalesEditor } from "./OpenAttachmentEditors";
import { BuildingOwnerField } from "./BuildingOwnerField";
import { OWNER_WORD, ownerFieldShown, ownerOnRecord, ownerRequiredFor } from "./building-owner-types";
import { FeedbackBlock, Field, baseInput } from "./businesses-parts";
import { PersonSelect } from "./PersonSelect";
import { TitleChainDialog } from "./TitleChainDialog";

/** Local copy of the wizard's SectionHeader (BuildingFormWizard.tsx:124). */
function SectionHeader({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-6 border-b border-slate-100 pb-5">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
    </div>
  );
}

/** Local copy of UnitDetailView's DetailRow: an empty datum disappears rather than printing a dash. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === "" || children === "—") return null;
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children}</dd>
    </div>
  );
}

/** LockedStep (system-start/page.tsx:181) with the Lock icon and the API's own sentence. */
function LockedRow({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white/60 px-5 py-4 text-sm text-slate-500">
      <Lock className="h-4 w-4 shrink-0 text-slate-400" />
      This needs the {name} module.
    </div>
  );
}

function Row({
  id,
  title,
  hint,
  checked,
  disabled,
  locked,
  onCheckedChange,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  locked?: boolean;
  onCheckedChange: (v: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <div>
          <Label htmlFor={id} className="flex items-center gap-1.5">
            {locked && <Lock className="h-3.5 w-3.5 text-slate-400" />}
            {title}
          </Label>
          <p className="text-xs text-slate-500">{hint}</p>
        </div>
        <Switch id={id} checked={checked} disabled={disabled || locked} onCheckedChange={onCheckedChange} />
      </div>
      {children}
    </div>
  );
}

const period = (p: { effectiveFrom: string; effectiveTo: string | null }) =>
  p.effectiveTo ? formatOwnerInvoicePeriod(p.effectiveFrom, p.effectiveTo) : `Since ${formatOwnerInvoiceDate(p.effectiveFrom)}`;

/** Ended periods stay listed, read only, with both dates: nothing is ever deleted from view. */
function EndedList({ rows }: { rows: { id: string; effectiveFrom: string; effectiveTo: string | null; unitCount: number }[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <p className="border-b border-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Ended</p>
      <ul className="divide-y divide-slate-100">
        {rows.map((p) => (
          <li key={p.id} className="flex items-center justify-between px-4 py-2 text-sm text-slate-600">
            <span className="tabular-nums">{period(p)}</span>
            <span className="text-xs text-slate-500">
              {p.unitCount} unit{p.unitCount === 1 ? "" : "s"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BusinessesStep({ controller: c, buildingName }: { controller: BusinessesController; buildingName: string }) {
  const { format } = useMoney();
  const [titleOpen, setTitleOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [endFor, setEndFor] = useState<BusinessKey | null>(null);
  const [editing, setEditing] = useState<Partial<Record<BusinessKey, boolean>>>({});
  const [refusal, setRefusal] = useState<Partial<Record<BusinessKey, string>>>({});
  const isEdit = c.mode === "edit";
  const exists = !!c.buildingId;

  const end = useMutation({
    mutationFn: async ({ business, effectiveTo }: { business: BusinessKey; effectiveTo: string }) => {
      await endAttachment(business, c.buildingId as string, effectiveTo);
      return business;
    },
    onSuccess: async (business) => {
      setRefusal((r) => ({ ...r, [business]: undefined }));
      setEndFor(null);
      adminToast({ title: `${BUSINESS_NAME[business]} ended for this building` });
      await c.refresh(business);
    },
    onError: (e, { business }) => {
      const message = e instanceof Error ? e.message : "Failed";
      // The refusal is the point here (BUILDING_HAS_OPEN_SALES and the rest): shown in the red block with the API's sentence, and as a toast.
      setRefusal((r) => ({ ...r, [business]: message }));
      setEndFor(null);
      adminToast({ title: "Could not end it", description: message, variant: "destructive" });
    },
  });

  const toggle = (business: BusinessKey, v: boolean) => {
    const open = c.openOf(business);
    if (open && !v) {
      setEndFor(business); // clearing the tick of an open attachment asks for the end date
      return;
    }
    if (business === "sales") c.patchSales({ on: v });
    else if (business === "assoc") c.patchAssoc({ on: v });
    else c.patchPm({ on: v });
  };

  const ticked = (business: BusinessKey) => !!c.openOf(business) || c.draft[business].on;
  // Two states (the owner, PLATFORM.md section 4): a business line is on for this company or it is
  // not. `readOnly` described a third that no longer exists, and every row that was disabled by it
  // is simply usable now - a company that should not be writing here does not reach this step.
  const rowState = (business: BusinessKey) => ({
    locked: c.use[business] === "none",
    open: c.openOf(business),
  });

  const money = (minor: number | null) => (minor == null ? null : format(minorToMajor(minor)));

  const s = c.draft.sales;
  const a = c.draft.assoc;
  const pm = c.draft.pm;
  const sales = rowState("sales");
  const assoc = rowState("assoc");
  const pmState = rowState("pm");
  const salesOpen = sales.open as SalesPeriod | null;
  const assocOpen = assoc.open as AssocPeriod | null;
  const pmOpen = pmState.open as PmPeriod | null;

  /**
   * ONE FORM, THREE DOORS (§10.1, the owner's point 1): "not three forms... the core facts always;
   * the business block beneath, decided by the door the user came through." A door is the entry point
   * the user came from: /associations/new-building or /real-estate/new-building. There is no ?for=
   * door - an earlier comment named one, and nothing here reads a query parameter. A door shows
   * ONE business block and nothing else - the question of which business is already answered by being
   * on that screen. With no door (the Buildings section's own "New building"), all three rows show and
   * NOTHING is ticked: the plan's first fault is a form that defaults to Property Management.
   * A door never hides a business the building is already in, so an edit never loses what is there.
   */
  const shows = (business: BusinessKey) => !c.door || c.door === business || !!c.openOf(business) || c.endedOf(business).length > 0;

  const newSales = !sales.locked && !salesOpen && s.on;
  const newAssoc = !assoc.locked && !assocOpen && a.on;
  const newPm = !pmOpen && pm.on;

  const changeButton = (business: BusinessKey) =>
    isEdit ? (
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-slate-200"
          onClick={() => setEditing((e) => ({ ...e, [business]: !e[business] }))}
        >
          {editing[business] ? "Close" : business === "pm" ? "Change units" : "Change details"}
        </Button>
        {business === "pm" && (
          <Button type="button" variant="outline" size="sm" className="border-slate-200" onClick={() => setStartOpen(true)}>
            Change start date
          </Button>
        )}
      </div>
    ) : null;

  const unitLabel = (id: string) => c.units.find((u) => u.id === id)?.unitNumber ?? id;

  return (
    <div className="p-6 md:p-8">
      <SectionHeader
        title={c.door ? BUSINESS_NAME[c.door] : "Businesses"}
        /*
         * The door's own sentence, and it must not promise what this save will do. An association is
         * attached once the building and its units exist (the quota schedule needs them), so on CREATE
         * through that door nothing is attached yet: the building is saved first and the association
         * from its own page. Saying "is being added" there would be the same kind of false line as the
         * owner asterisk over a field that was dropped.
         */
        description={
          c.door
            ? `${
                c.door === "assoc" && c.mode === "create"
                  ? `${BUSINESS_NAME.assoc} is the door you came through. Save the building and its units first, then add the association from the building's own page: its quotas need the units.`
                  : `This building is being added to ${BUSINESS_NAME[c.door]}, which is the door you came through.${ownerRequiredFor(c.door) ? ` Its ${OWNER_WORD[c.door]} is required.` : ""}`
              } Everything else below is what this business needs. Nothing is deleted.`
            : "Tick each business this building is in. A tick starts a dated attachment; clearing it ends one. Nothing is deleted."
        }
      />

      {c.failures.length > 0 && (
        <div className="mb-6 space-y-2">
          {c.failures.map((f) => (
            <FeedbackBlock
              key={f.business}
              message={`${BUSINESS_NAME[f.business]}: ${f.message}`}
              hint="The building itself was saved. Fix this and save again."
            />
          ))}
        </div>
      )}

      <div className="space-y-8">
        {shows("sales") && (
        <>
        {/* REAL ESTATE */}
        <Row
          id="biz-sales"
          title={BUSINESS_NAME.sales}
          hint="Sell the units of this building"
          checked={ticked("sales")}
          locked={sales.locked}
          onCheckedChange={(v) => toggle("sales", v)}
        >
          {sales.locked ? (
            <LockedRow name={BUSINESS_NAME.sales} />
          ) : (
            <>
              {c.loadError.sales && <FeedbackBlock message={c.loadError.sales.message} />}
              {refusal.sales && <FeedbackBlock message={refusal.sales} />}
              {salesOpen && (
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border border-slate-200 bg-white px-4 py-3 sm:grid-cols-2">
                  <Detail label="In force">{period(salesOpen)}</Detail>
                  {ownerFieldShown("sales") && <Detail label="Seller">{ownerOnRecord(salesOpen)}</Detail>}
                  <Detail label="Sell mode">{SELL_MODE_LABELS[salesOpen.sellMode]}</Detail>
                  <Detail label="Capacity">{CAPACITY_LABELS[salesOpen.capacity]}</Detail>
                  <Detail label="Units">{salesOpen.unitCount}</Detail>
                  <Detail label="Cost">{money(salesOpen.costMinor)}</Detail>
                  <Detail label="Asking price">{money(salesOpen.askingPriceMinor)}</Detail>
                  <Detail label="Sold">
                    {salesOpen.soldCount > 0 ? `${salesOpen.soldCount} for ${money(salesOpen.soldTotalMinor)}` : null}
                  </Detail>
                  <Detail label="Offer terms">{salesOpen.offerTerms}</Detail>
                  <Detail label="Listing description">{salesOpen.description}</Detail>
                  <Detail label="Viewing arrangements">{salesOpen.viewingArrangements}</Detail>
                </dl>
              )}
              {salesOpen && changeButton("sales")}
              {salesOpen && editing.sales && <SalesEditor key={salesOpen.id} c={c} period={salesOpen} />}
              {newSales && (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {/*
                    The owner, required, searched across the whole company (the owner's ruling of 18
                    November 2026, 21:10 section 5). Rendered from OWNER_ON_FORM, the same map that
                    decides whether the save demands it and whether the body carries it: a field that
                    is demanded with nothing on screen to satisfy it is the same coupling fault from
                    the other side.
                  */}
                  {ownerFieldShown("sales") && (
                    <div className="md:col-span-2">
                      <BuildingOwnerField business="sales" owner={c.owners.sales} onChange={(next) => c.patchOwner("sales", next)} />
                    </div>
                  )}
                  <Field label="Starts on" htmlFor="sales-from" hint="The day the units of this building join Real Estate.">
                    <DateInput id="sales-from" value={s.from} onChange={(e) => c.patchSales({ from: e.target.value })} required />
                  </Field>
                  <Field label="Sell mode" htmlFor="sales-mode" hint="Recorded only: units are always sold one by one.">
                    <Select value={s.sellMode} onValueChange={(v) => c.patchSales({ sellMode: v as SellMode })}>
                      <SelectTrigger id="sales-mode" className={baseInput}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(SELL_MODE_LABELS) as SellMode[]).map((k) => (
                          <SelectItem key={k} value={k}>
                            {SELL_MODE_LABELS[k]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <div className="md:col-span-2">
                    <Field label="Capacity" htmlFor="sales-capacity">
                      <Select value={s.capacity} onValueChange={(v) => c.patchSales({ capacity: v as Capacity })}>
                        <SelectTrigger id="sales-capacity" className={baseInput}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(CAPACITY_LABELS) as Capacity[]).map((k) => (
                            <SelectItem key={k} value={k}>
                              {CAPACITY_LABELS[k]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>
                  <Field label="Cost" htmlFor="sales-cost" hint="What the company paid for the building. Optional.">
                    <div className="relative">
                      <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        id="sales-cost"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={s.cost}
                        onChange={(e) => c.patchSales({ cost: e.target.value })}
                        placeholder="0.00"
                        className={cn(baseInput, "pl-9")}
                      />
                    </div>
                  </Field>
                  <Field label="Asking price" htmlFor="sales-asking" hint="For the building as a whole. Optional.">
                    <div className="relative">
                      <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        id="sales-asking"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={s.asking}
                        onChange={(e) => c.patchSales({ asking: e.target.value })}
                        placeholder="0.00"
                        className={cn(baseInput, "pl-9")}
                      />
                    </div>
                  </Field>
                  <div className="md:col-span-2">
                    <Field label="Offer terms" htmlFor="sales-terms">
                      <Textarea
                        id="sales-terms"
                        value={s.offerTerms}
                        onChange={(e) => c.patchSales({ offerTerms: e.target.value })}
                        rows={3}
                        className="border-slate-200 bg-white focus-visible:ring-slate-900/10"
                      />
                    </Field>
                  </div>
                  <div className="md:col-span-2">
                    <Field label="Listing description" htmlFor="sales-description">
                      <Textarea
                        id="sales-description"
                        value={s.description}
                        onChange={(e) => c.patchSales({ description: e.target.value })}
                        rows={3}
                        className="border-slate-200 bg-white focus-visible:ring-slate-900/10"
                      />
                    </Field>
                  </div>
                  <div className="md:col-span-2">
                    <Field label="Viewing arrangements" htmlFor="sales-viewing">
                      <Textarea
                        id="sales-viewing"
                        value={s.viewing}
                        onChange={(e) => c.patchSales({ viewing: e.target.value })}
                        rows={3}
                        className="border-slate-200 bg-white focus-visible:ring-slate-900/10"
                      />
                    </Field>
                  </div>
                  {!isEdit && (
                    <p className="text-xs text-slate-500 md:col-span-2">
                      A new building starts with all its units in Real Estate once it is saved.
                    </p>
                  )}
                </div>
              )}
              {(
                <div>
                  <Button type="button" variant="outline" className="border-slate-200" disabled={!exists} onClick={() => setTitleOpen(true)}>
                    Record the title chain for this building
                  </Button>
                  {!exists && <p className="mt-1.5 text-xs text-slate-500">Available once the building is saved.</p>}
                </div>
              )}
              <EndedList rows={c.endedOf("sales") as SalesPeriod[]} />
            </>
          )}
        </Row>
        </>
        )}

        {shows("assoc") && (
        <>
        {/* ASSOCIATION */}
        <Row
          id="biz-assoc"
          title={BUSINESS_NAME.assoc}
          hint={!isEdit ? "Available once the building is saved and has units." : "An owners' association for this building"}
          checked={ticked("assoc")}
          locked={assoc.locked}
          disabled={!isEdit}
          onCheckedChange={(v) => toggle("assoc", v)}
        >
          {!isEdit ? null : assoc.locked ? (
            <LockedRow name={BUSINESS_NAME.assoc} />
          ) : (
            <>
              {c.loadError.assoc && <FeedbackBlock message={c.loadError.assoc.message} />}
              {refusal.assoc && <FeedbackBlock message={refusal.assoc} />}
              {assocOpen && (
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border border-slate-200 bg-white px-4 py-3 sm:grid-cols-2">
                  <Detail label="Association">{assocOpen.associationName}</Detail>
                  <Detail label="In force">{period(assocOpen)}</Detail>
                  {/*
                    THE HEAD OWNER, SHOWN (section 10.4: "record them, SHOW them"), and found by the
                    independent review of item AB rather than by me. The map was flipped, so the
                    field drew, the save demanded it and the body carried it - and NO SCREEN IN THE
                    PRODUCT EVER SHOWED WHO IT WAS. My commit said the map had "three halves"; on the
                    two doors that already worked it has a FOURTH consumer, this row, and the
                    association had no call site for it. So the one fact the ruling added to this
                    door was write-only: pick the wrong "Hodan Y." out of a company-wide search of
                    900 persons and nothing in the product could tell you. The API was already
                    returning the name for exactly this, with that section cited beside it.
                  */}
                  {ownerFieldShown("assoc") && <Detail label="Head owner">{ownerOnRecord(assocOpen)}</Detail>}
                  <Detail label="Founded on">{assocOpen.foundedOn ? formatOwnerInvoiceDate(assocOpen.foundedOn) : null}</Detail>
                  <Detail label="Bylaws dated">{assocOpen.bylawsDatedOn ? formatOwnerInvoiceDate(assocOpen.bylawsDatedOn) : null}</Detail>
                  <Detail label="Voting rule">{VOTING_RULE_LABELS[assocOpen.votingRule]}</Detail>
                  <Detail label="Quorum">
                    {assocOpen.quorumBasisPoints != null ? `${(assocOpen.quorumBasisPoints / 100).toFixed(2)}%` : null}
                  </Detail>
                  <Detail label="Units">{assocOpen.unitCount}</Detail>
                  <Detail label="Shared parts">
                    {assocOpen.sharedParts.filter((p) => !p.effectiveTo).map((p) => p.name).join(", ") || null}
                  </Detail>
                  <Detail label="Committee">
                    {assocOpen.committee
                      .filter((m) => !m.effectiveTo)
                      .map((m) => `${m.name} (${OFFICE_LABELS[m.office]})`)
                      .join(", ") || null}
                  </Detail>
                </dl>
              )}
              {assocOpen && changeButton("assoc")}
              {assocOpen && editing.assoc && <AssocEditor key={assocOpen.id} c={c} period={assocOpen} />}
              {newAssoc && (
                <div className="space-y-5">
                  {/*
                    THE HEAD OWNER IS ASKED HERE NOW, as of 23 November 2026 (item AB; the owner,
                    17:00 section 2 - the owner is named at registration through every door, with no
                    exceptions, and this was the one exception).
                    Nothing in this file changed to turn it on. It has always rendered FROM the map in
                    building-owner-types.ts, and the comment that used to sit here said that the day
                    the assoc side wrote the field, flipping OWNER_ON_FORM.assoc would turn on all
                    three halves at once - the field, the refusal and the body - instead of two of
                    them. That is what happened: one line in the map, and this screen followed.
                  */}
                  {ownerFieldShown("assoc") && <BuildingOwnerField business="assoc" owner={c.owners.assoc} onChange={(next) => c.patchOwner("assoc", next)} />}
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <Field label="Starts on" htmlFor="assoc-from" hint="The day the units join and the first quota schedule takes effect.">
                      <DateInput id="assoc-from" value={a.from} onChange={(e) => c.patchAssoc({ from: e.target.value })} required />
                    </Field>
                    <Field label="Founded on" htmlFor="assoc-founded">
                      <DateInput id="assoc-founded" value={a.foundedOn} onChange={(e) => c.patchAssoc({ foundedOn: e.target.value })} />
                    </Field>
                    <Field label="Bylaws dated" htmlFor="assoc-bylaws">
                      <DateInput id="assoc-bylaws" value={a.bylawsDatedOn} onChange={(e) => c.patchAssoc({ bylawsDatedOn: e.target.value })} />
                    </Field>
                    <Field label="Voting rule" htmlFor="assoc-voting">
                      <Select value={a.votingRule} onValueChange={(v) => c.patchAssoc({ votingRule: v as VotingRule })}>
                        <SelectTrigger id="assoc-voting" className={baseInput}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(VOTING_RULE_LABELS) as VotingRule[]).map((k) => (
                            <SelectItem key={k} value={k}>
                              {VOTING_RULE_LABELS[k]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Quorum" htmlFor="assoc-quorum" hint="The share of votes that must be present, in percent.">
                      <div className="relative">
                        <Input
                          id="assoc-quorum"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.01"
                          value={a.quorumPercent}
                          onChange={(e) => c.patchAssoc({ quorumPercent: e.target.value })}
                          placeholder="0.00"
                          className={cn(baseInput, "pr-7 text-right font-mono tabular-nums")}
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                      </div>
                    </Field>
                  </div>

                  <Field label="Shared parts" hint="Owned by the association, which means all owners jointly.">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {(Object.keys(SHARED_PART_LABELS) as SharedPartKind[]).map((kind) => {
                        const checked = !!a.parts[kind];
                        return (
                          <label
                            key={kind}
                            className={cn(
                              "flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 transition-colors",
                              checked ? "border-slate-900 bg-slate-900/5" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50",
                            )}
                          >
                            <Checkbox checked={checked} onCheckedChange={(v) => c.patchAssoc({ parts: { ...a.parts, [kind]: !!v } })} />
                            <span className="text-sm text-slate-700">{SHARED_PART_LABELS[kind]}</span>
                          </label>
                        );
                      })}
                    </div>
                    {a.parts.OTHER && (
                      <Input
                        className={cn(baseInput, "mt-3")}
                        value={a.otherName}
                        onChange={(e) => c.patchAssoc({ otherName: e.target.value })}
                        placeholder="Name the other shared part"
                        aria-label="Name of the other shared part"
                      />
                    )}
                  </Field>

                  <Field label="Committee" hint="Each member holds an office for a term. Leave the end day empty while the term runs.">
                    <div className="space-y-2">
                      {a.committee.map((m) => (
                        <div key={m.key} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-[1fr_9rem_9rem_9rem_auto]">
                          <PersonSelect
                            allowNew
                            value={m.personId}
                            onChange={(personId, name) =>
                              c.patchAssoc({ committee: a.committee.map((x) => (x.key === m.key ? { ...x, personId, name } : x)) })
                            }
                          />
                          <Select
                            value={m.office}
                            onValueChange={(v) =>
                              c.patchAssoc({ committee: a.committee.map((x) => (x.key === m.key ? { ...x, office: v as Office } : x)) })
                            }
                          >
                            <SelectTrigger className={baseInput} aria-label="Office">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {(Object.keys(OFFICE_LABELS) as Office[]).map((k) => (
                                <SelectItem key={k} value={k}>
                                  {OFFICE_LABELS[k]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <DateInput
                            value={m.from}
                            aria-label="Term starts"
                            placeholder="Term starts"
                            onChange={(e) =>
                              c.patchAssoc({ committee: a.committee.map((x) => (x.key === m.key ? { ...x, from: e.target.value } : x)) })
                            }
                          />
                          <DateInput
                            value={m.to}
                            aria-label="Term ends"
                            placeholder="Term ends"
                            onChange={(e) =>
                              c.patchAssoc({ committee: a.committee.map((x) => (x.key === m.key ? { ...x, to: e.target.value } : x)) })
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Remove member"
                            onClick={() => c.patchAssoc({ committee: a.committee.filter((x) => x.key !== m.key) })}
                          >
                            <Trash2 className="h-4 w-4 text-slate-500" />
                          </Button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-slate-200"
                        onClick={() =>
                          c.patchAssoc({
                            committee: [
                              ...a.committee,
                              { key: `new-${crypto.randomUUID()}`, personId: "", name: "", office: "MEMBER", from: "", to: "" },
                            ],
                          })
                        }
                      >
                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                        Add a committee member
                      </Button>
                    </div>
                  </Field>

                  {isEdit ? (
                    <Field label="Units & participation quotas" hint="Tick each unit of this building and give its quota in percent; they must add up to 100%.">
                      {c.unitsLoading ? (
                        <p className="text-sm text-slate-500">Loading units…</p>
                      ) : c.units.length === 0 ? (
                        <p className="text-sm text-slate-500">No units to add yet.</p>
                      ) : (
                        <>
                          <ul className="max-h-[420px] space-y-2 overflow-auto">
                            {c.units.map((u) => {
                              const on = u.id in a.quotas;
                              return (
                                <li key={u.id} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
                                  <Checkbox
                                    checked={on}
                                    onCheckedChange={(v) => {
                                      const next = { ...a.quotas };
                                      if (v) next[u.id] = next[u.id] ?? "";
                                      else delete next[u.id];
                                      c.patchAssoc({ quotas: next });
                                    }}
                                    aria-label={`Include unit ${u.unitNumber}`}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-semibold text-slate-900">Unit {u.unitNumber}</p>
                                    <p className="truncate text-xs text-slate-500">Floor {u.floorNumber}</p>
                                  </div>
                                  <div className="relative w-28 shrink-0">
                                    <Input
                                      type="number"
                                      inputMode="decimal"
                                      min={0}
                                      step="0.01"
                                      disabled={!on}
                                      value={a.quotas[u.id] ?? ""}
                                      onChange={(e) => c.patchAssoc({ quotas: { ...a.quotas, [u.id]: e.target.value } })}
                                      placeholder="0.00"
                                      className="pr-7 text-right font-mono tabular-nums"
                                      aria-label={`Quota for unit ${u.unitNumber} in percent`}
                                    />
                                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                          <p
                            className={cn(
                              "mt-2 text-xs tabular-nums",
                              c.quotaTotalBp === 10000 ? "text-emerald-600" : "text-slate-500",
                            )}
                          >
                            Total {(c.quotaTotalBp / 100).toFixed(2)}% of 100%
                          </p>
                        </>
                      )}
                    </Field>
                  ) : (
                    <p className="text-xs text-slate-500">
                      The units do not exist until the building is saved. Save it, then open this step again to choose the units and their
                      quotas.
                    </p>
                  )}
                </div>
              )}
              <EndedList rows={c.endedOf("assoc") as AssocPeriod[]} />
            </>
          )}
        </Row>
        </>
        )}

        {shows("pm") && (
        <>
        {/* PROPERTY MANAGEMENT */}
        <Row
          id="biz-pm"
          title={BUSINESS_NAME.pm}
          hint="Manage and let the units of this building"
          checked={ticked("pm")}
          onCheckedChange={(v) => toggle("pm", v)}
        >
          {c.loadError.pm && <FeedbackBlock message={c.loadError.pm.message} />}
          {refusal.pm && <FeedbackBlock message={refusal.pm} />}
          {pmOpen && (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border border-slate-200 bg-white px-4 py-3 sm:grid-cols-2">
              <Detail label="In force">{period(pmOpen)}</Detail>
              {ownerFieldShown("pm") && <Detail label="Owner">{ownerOnRecord(pmOpen)}</Detail>}
              <Detail label="Units">{pmOpen.unitCount}</Detail>
              <Detail label="Which units">{c.units.length ? pmOpen.unitIds.map(unitLabel).join(", ") : null}</Detail>
            </dl>
          )}
          {pmOpen && changeButton("pm")}
          {pmOpen && editing.pm && <PmUnitsEditor key={pmOpen.id} c={c} period={pmOpen} />}
          {newPm && (
            <div className="space-y-5">
              {ownerFieldShown("pm") && <BuildingOwnerField business="pm" owner={c.owners.pm} onChange={(next) => c.patchOwner("pm", next)} />}
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <Field label="Starts on" htmlFor="pm-from" hint="The day the units of this building join Property Management.">
                  <DateInput id="pm-from" value={pm.from} onChange={(e) => c.patchPm({ from: e.target.value })} required />
                </Field>
              </div>
              {isEdit ? (
                <Field label="Units" hint="Tick the units of this building that Property Management takes. It may be some of them.">
                  {c.unitsLoading ? (
                    <p className="text-sm text-slate-500">Loading units…</p>
                  ) : c.units.length === 0 ? (
                    <p className="text-sm text-slate-500">No units match.</p>
                  ) : (
                    <div className="overflow-hidden rounded-lg border border-slate-200">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
                        <span className="text-xs text-slate-500">
                          {pm.unitIds.length} selected · {c.units.length} in this building
                        </span>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 border-slate-200 text-xs"
                            onClick={() => c.patchPm({ unitIds: c.units.map((u) => u.id) })}
                          >
                            Select all in this building
                          </Button>
                          {pm.unitIds.length > 0 && (
                            <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => c.patchPm({ unitIds: [] })}>
                              Clear
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="max-h-[45vh] overflow-y-auto">
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-white text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            <tr className="border-b border-slate-100">
                              <th className="w-8 px-3 py-2" />
                              <th className="px-3 py-2">Unit</th>
                            </tr>
                          </thead>
                          <tbody>
                            {c.units.map((u) => (
                              <tr key={u.id} className="border-b border-slate-50 last:border-0">
                                <td className="px-3 py-2">
                                  <Checkbox
                                    checked={pm.unitIds.includes(u.id)}
                                    onCheckedChange={(v) =>
                                      c.patchPm({ unitIds: v ? [...pm.unitIds, u.id] : pm.unitIds.filter((id) => id !== u.id) })
                                    }
                                    aria-label={`Select unit ${u.unitNumber}`}
                                  />
                                </td>
                                <td className="px-3 py-2">
                                  <span className="font-medium text-slate-900">{u.unitNumber}</span>
                                  <span className="ml-1.5 text-xs text-slate-400">Floor {u.floorNumber}</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </Field>
              ) : (
                <p className="text-xs text-slate-500">
                  The units do not exist until the building is saved: once it is, all of them join Property Management. Afterwards, edit the
                  building to choose which units it takes.
                </p>
              )}
            </div>
          )}
          <p className="text-xs text-slate-500">
            Mandate, fees and the manager are not set here: fee settings are under Owners, and the manager is assigned under Users.
          </p>
          <EndedList rows={c.endedOf("pm") as PmPeriod[]} />
        </Row>
        </>
        )}
      </div>

      {exists && (
        <TitleChainDialog open={titleOpen} onOpenChange={setTitleOpen} buildingId={c.buildingId as string} />
      )}

      {exists && pmOpen && (
        <ChangeStartDateDialog
          open={startOpen}
          onOpenChange={setStartOpen}
          buildingId={c.buildingId as string}
          currentStart={pmOpen.effectiveFrom}
          onChanged={() => c.refresh("pm")}
        />
      )}

      <EndAttachmentDialog
        open={endFor !== null}
        onOpenChange={(v) => {
          if (!v) setEndFor(null);
        }}
        title={endFor ? `End ${BUSINESS_NAME[endFor]} for ${buildingName || "this building"}?` : ""}
        description={
          <>
            The attachment stays on record with its end day. Nothing is deleted.
          </>
        }
        min={endFor ? c.openOf(endFor)?.effectiveFrom?.slice(0, 10) : undefined}
        pending={end.isPending}
        onConfirm={(effectiveTo) => endFor && end.mutate({ business: endFor, effectiveTo })}
      />
    </div>
  );
}
