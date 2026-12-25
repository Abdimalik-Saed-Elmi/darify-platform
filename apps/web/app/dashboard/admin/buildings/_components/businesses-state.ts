// Follows: app/dashboard/admin/associations/_components/AssociationForm.tsx:39-91 (form state held beside its mutation; catalogue rows 1 and 2)
// and app/dashboard/admin/units/_components/floor-utils.ts fetchAllUnits (the units of a building, as AssociationForm reads them).
// The state of the "Businesses" step and the calls that follow the building's own save. The wizard holds one of these,
// renders <BusinessesStep controller={...}/>, asks it `problem()` before saving and calls `saveAll(id, name)` after the
// building is saved, exactly where the image and gallery uploads are called today.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

import { fetchAllUnits } from "@/app/dashboard/admin/units/_components/floor-utils";
import { moduleUseFor, useModuleAccess, type ModuleUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { sortByUnit } from "@/lib/unit-order";
import { AttachmentRefusal, attachmentBase, businessKeys, postAttachment } from "./businesses-api";
import { OWNER_WORD, type OwnerDraft, emptyOwner, ownerBodyFor, ownerGiven, ownerRequiredFor } from "./building-owner-types";
import {
  BUSINESS_NAME,
  SHARED_PART_LABELS,
  basisPoints,
  cents,
  emptyDraft,
  isOpen,
  type AnyPeriod,
  type AssocDraft,
  type AssocPeriod,
  type BuildingUnitOption,
  type BusinessFailure,
  type BusinessKey,
  type BusinessesDraft,
  type PmDraft,
  type PmPeriod,
  type SalesDraft,
  type SalesPeriod,
  type SharedPartKind,
} from "./businesses-types";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";

/** "YYYY-MM-DD" in the viewer's calendar, for the date input (AssociationForm.tsx:28-31). */
const toDateInput = (value: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
};

type Periods = { sales: SalesPeriod[]; assoc: AssocPeriod[]; pm: PmPeriod[] };

export function useBusinessesStep({
  mode,
  buildingId,
  door,
  enabled = true,
}: {
  mode: "create" | "edit";
  buildingId: string | null;
  /**
   * THREE DOORS, ONE FORM (§10.1). The business the user came through: the association's "Add
   * building", Real Estate's, or Property Management's. The door ticks its own business and the step
   * shows that block alone. Undefined is the Buildings section's own door: all three rows, and
   * nothing ticked, because "a default is a decision taken on the user's behalf, and this one is
   * taken wrongly for two of our three customers" (section 1).
   */
  door?: BusinessKey;
  /** False for a manager: the step and every address it asks are the administrator's. */
  enabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const access = useModuleAccess(enabled);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const [draft, setDraft] = useState<BusinessesDraft>(() => {
    const empty = emptyDraft(toDateInput(new Date()));
    // The door answers "which business?" by itself: its tick starts on, and the user is never asked again.
    return door ? { ...empty, [door]: { ...empty[door], on: true } } : empty;
  });
  /**
   * "A COMPANY WITH ONE BUSINESS LINE NEVER SEES THE QUESTION AT ALL" (§4). A company that has only
   * Property Management - no Association Management and no Real Estate - is asked nothing: the one
   * line it has is its door, so the step shows that block alone, ticked. This is NOT the fault §1
   * names ("the business line defaults to Property Management"): it is read from what the company
   * actually has, so a company with two or three lines is still asked and still defaults to nothing.
   */
  const onlyLine = (): BusinessKey | undefined => {
    if (access.isLoading) return undefined;
    const usable = (["sales", "assoc", "pm"] as BusinessKey[]).filter((b) => (b === "pm" ? true : moduleUseFor(access.data, userId, b) !== "none"));
    return usable.length === 1 ? usable[0] : undefined;
  };
  /**
   * THE BUILDING'S OWNER, one per business (the owner's ruling of 18 November 2026, 21:10 section 5).
   * Beside the draft rather than inside it: there is ONE owner record and the kind is the attachment
   * it hangs on (§10.2), so the owner is its own subject here as it is in core, and the three
   * business drafts keep holding only what their own business asks for.
   */
  const [owners, setOwners] = useState<Record<BusinessKey, OwnerDraft>>(() => ({ sales: emptyOwner(), assoc: emptyOwner(), pm: emptyOwner() }));
  const patchOwner = (business: BusinessKey, p: Partial<OwnerDraft>) => setOwners((o) => ({ ...o, [business]: { ...o[business], ...p } }));

  const [failures, setFailures] = useState<BusinessFailure[]>([]);
  /** Read by the wizard's onSuccess, which runs from a closure older than the failures. */
  const failedRef = useRef(false);

  const use: Record<BusinessKey, ModuleUse> = {
    sales: moduleUseFor(access.data, userId, "sales"),
    assoc: moduleUseFor(access.data, userId, "assoc"),
    pm: "full", // not switched (ADR-027)
  };

  // What is in force and what has ended: loaded once the building exists, and never from a locked module.
  const queries = useQueries({
    queries: (["sales", "assoc", "pm"] as BusinessKey[]).map((business) => ({
      queryKey: businessKeys.periods(business, buildingId ?? ""),
      enabled: enabled && !!buildingId && use[business] !== "none" && !access.isLoading,
      staleTime: 0,
      queryFn: async () => {
        const res = await apiFetch<{ periods: unknown[] }>(`${attachmentBase(business, buildingId as string)}/attachments`);
        if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Failed to load the building's businesses");
        return res.data.periods;
      },
    })),
  });
  const periods: Periods = {
    sales: (queries[0].data ?? []) as SalesPeriod[],
    assoc: (queries[1].data ?? []) as AssocPeriod[],
    pm: (queries[2].data ?? []) as PmPeriod[],
  };
  const loading = { sales: queries[0].isLoading, assoc: queries[1].isLoading, pm: queries[2].isLoading };
  const loadError = { sales: queries[0].error as Error | null, assoc: queries[1].error as Error | null, pm: queries[2].error as Error | null };

  // The building's own units, for the quota picker and the unit multi-select (edit mode only: on create they do not exist yet).
  const unitsQuery = useQuery({
    queryKey: ["units", "all"],
    queryFn: fetchAllUnits,
    enabled: enabled && mode === "edit" && !!buildingId,
  });
  const units: BuildingUnitOption[] = useMemo(
    () =>
      sortByUnit(
        (unitsQuery.data ?? []).filter((u) => u.building?.id === buildingId),
        (u) => u.building?.name,
        (u) => u.unitNumber,
      ).map((u) => ({ id: u.id, unitNumber: u.unitNumber, floorNumber: u.floorNumber })),
    [unitsQuery.data, buildingId],
  );

  /** The door this form is on: the one it was entered by, or the company's only business line (§4). */
  const entryDoor = door ?? onlyLine();

  /**
   * The door's tick. A door given by the entry point is ticked from the first render (above); the
   * company's only business line is not known until the module read answers, so it is ticked here,
   * once, and only while nothing is ticked yet. It never un-ticks anything and never overrides a
   * choice the user has made: it answers the question §4 says such a company should never be asked.
   */
  const tickedOnce = useRef(false);
  useEffect(() => {
    if (tickedOnce.current || door || !entryDoor || mode !== "create") return;
    tickedOnce.current = true;
    setDraft((d) => (d.sales.on || d.assoc.on || d.pm.on ? d : { ...d, [entryDoor]: { ...d[entryDoor], on: true } }));
  }, [door, entryDoor, mode]);

  const openOf = (business: BusinessKey): AnyPeriod | null => (periods[business] as AnyPeriod[]).find(isOpen) ?? null;
  const endedOf = (business: BusinessKey): AnyPeriod[] => (periods[business] as AnyPeriod[]).filter((p) => !isOpen(p));

  const patchSales = (p: Partial<SalesDraft>) => setDraft((d) => ({ ...d, sales: { ...d.sales, ...p } }));
  const patchAssoc = (p: Partial<AssocDraft>) => setDraft((d) => ({ ...d, assoc: { ...d.assoc, ...p } }));
  const patchPm = (p: Partial<PmDraft>) => setDraft((d) => ({ ...d, pm: { ...d.pm, ...p } }));


  /** A business that will be started by this save: ticked, not locked, not read only, nothing in force. None for a manager. */
  const startsNow = (business: BusinessKey) =>
    enabled && draft[business].on && use[business] === "full" && !openOf(business) && (business !== "assoc" || mode === "edit");

  const quotaTotalBp = Object.entries(draft.assoc.quotas).reduce((sum, [, pct]) => sum + basisPoints(pct), 0);

  /** The first thing wrong with what was typed, or null. Shown as a toast, as every validation here is (pattern 10). */
  const problem = (): string | null => {
    // THE OWNER FIELD IS REQUIRED (the owner's point 2), for every business this save starts. Asked
    // first, because it is the one answer the building cannot be saved without, and because the one
    // click ("This company owns it") is right beside it for a company that owns its own building.
    for (const business of ["sales", "assoc", "pm"] as BusinessKey[]) {
      if (!ownerRequiredFor(business)) continue;
      if (startsNow(business) && !ownerGiven(owners[business])) {
        return `Name this building's ${OWNER_WORD[business]} for ${BUSINESS_NAME[business]}, or choose "This company owns it"`;
      }
    }
    if (startsNow("sales") && !draft.sales.from) return "Choose the day Real Estate starts for this building";
    if (startsNow("assoc")) {
      const a = draft.assoc;
      if (!a.from) return "Choose the day Association Management starts for this building";
      if (a.parts.OTHER && !a.otherName.trim()) return "Name the other shared part";
      if (a.committee.some((c) => !c.personId)) return "Choose a person for each committee member";
      if (mode === "edit") {
        const picked = Object.keys(a.quotas);
        if (picked.length === 0) return "Choose the units in the association and give each its quota";
        if (quotaTotalBp !== 10000) return `The quotas add up to ${(quotaTotalBp / 100).toFixed(2)}%. They must add up to exactly 100%.`;
      }
    }
    if (startsNow("pm")) {
      if (!draft.pm.from) return "Choose the day Property Management starts for this building";
      if (mode === "edit" && draft.pm.unitIds.length === 0) return "Choose the units Property Management takes in this building";
    }
    return null;
  };

  /**
   * The owner travels WITH the attachment, in one call and one transaction, so an attachment is never
   * written without the owner it requires (the API refuses one that names neither).
   *
   * ALL THREE DOORS NOW, INCLUDING THE ASSOCIATION (item AB, 23 November 2026). This comment used
   * to say the assoc door was excepted, because its attach schema is `.strict()` ("an unknown key is
   * refused, never ignored: a mistyped field must not look saved") and its service did not write a
   * head owner - so sending the key would have turned a working attach into a 400, and asking without
   * sending would have dropped the answer. It ended by naming the condition for coming back:
   * "when `src/business/assoc/building-attachment.service.ts` writes `ownerPersonId`". It does now.
   *
   * AND THE ASSOC SERVICE REQUIRES IT, so this is not merely permitted - it is demanded. Between the
   * API half of AB and the map being flipped, every association attach from this form was refused
   * `OWNER_REQUIRED`. The two halves travel together or the door is shut.
   */
  const ownerFor = (business: BusinessKey) => ownerBodyFor(business, owners[business]);

  const bodyFor = async (business: BusinessKey, buildingName: string, id: string): Promise<Record<string, unknown>> => {
    if (business === "sales") {
      const s = draft.sales;
      return {
        ...ownerFor("sales"),
        effectiveFrom: s.from,
        sellMode: s.sellMode,
        capacity: s.capacity,
        ...(s.cost.trim() ? { costMinor: cents(s.cost) } : {}),
        ...(s.asking.trim() ? { askingPriceMinor: cents(s.asking) } : {}),
        ...(s.offerTerms.trim() ? { offerTerms: s.offerTerms.trim() } : {}),
        ...(s.description.trim() ? { description: s.description.trim() } : {}),
        ...(s.viewing.trim() ? { viewingArrangements: s.viewing.trim() } : {}),
        // Real Estate defaults to every unit of the building: no unitIds sent.
      };
    }
    if (business === "assoc") {
      const a = draft.assoc;
      return {
        ...ownerFor("assoc"),
        effectiveFrom: a.from,
        association: { name: buildingName.trim() },
        ...(a.foundedOn ? { foundedOn: a.foundedOn } : {}),
        ...(a.bylawsDatedOn ? { bylawsDatedOn: a.bylawsDatedOn } : {}),
        votingRule: a.votingRule,
        ...(a.quorumPercent.trim() ? { quorumBasisPoints: basisPoints(a.quorumPercent) } : {}),
        sharedParts: (Object.keys(SHARED_PART_LABELS) as SharedPartKind[])
          .filter((k) => a.parts[k])
          .map((k) => ({ kind: k, name: k === "OTHER" ? a.otherName.trim() : SHARED_PART_LABELS[k] })),
        committee: a.committee.map((c) => ({
          personId: c.personId,
          office: c.office,
          ...(c.from ? { effectiveFrom: c.from } : {}),
          ...(c.to ? { effectiveTo: c.to } : {}),
        })),
        quotas: Object.entries(a.quotas).map(([unitId, pct]) => ({ unitId, basisPoints: basisPoints(pct) })),
      };
    }
    // Property Management: the units picked in edit mode; on create the building's units are read once the building exists.
    let unitIds = draft.pm.unitIds;
    if (mode === "create") {
      const all = await fetchAllUnits();
      unitIds = all.filter((u) => u.building?.id === id).map((u) => u.id);
    }
    return { ...ownerFor("pm"), effectiveFrom: draft.pm.from, unitIds };
  };

  /**
   * After the building is saved: start each ticked business, one call each. A call that fails does not stop the others and
   * does not undo the building; the failures are kept and shown on the step with the API's own sentence.
   */
  const saveAll = async (id: string, buildingName: string): Promise<BusinessFailure[]> => {
    const failed: BusinessFailure[] = [];
    for (const business of ["sales", "assoc", "pm"] as BusinessKey[]) {
      if (!startsNow(business)) continue;
      try {
        await postAttachment(business, id, await bodyFor(business, buildingName, id));
        setDraft((d) => ({ ...d, [business]: { ...emptyDraft(toDateInput(new Date()))[business] } }));
        setOwners((o) => ({ ...o, [business]: emptyOwner() }));
      } catch (e) {
        failed.push({
          business,
          message: e instanceof Error ? e.message : "Failed",
          code: e instanceof AttachmentRefusal ? e.code : undefined,
        });
      }
      await queryClient.invalidateQueries({ queryKey: businessKeys.periods(business, id) });
    }
    failed.forEach((f) =>
      adminToast({ title: `${BUSINESS_NAME[f.business]} not saved`, description: f.message, variant: "destructive" }),
    );
    failedRef.current = failed.length > 0;
    setFailures(failed);
    return failed;
  };

  const refresh = useCallback(
    async (business: BusinessKey) => {
      if (buildingId) await queryClient.invalidateQueries({ queryKey: businessKeys.periods(business, buildingId) });
    },
    [queryClient, buildingId],
  );

  return {
    mode,
    buildingId,
    door: entryDoor,
    draft,
    patchSales,
    patchAssoc,
    patchPm,
    owners,
    patchOwner,
    use,
    accessLoading: access.isLoading,
    periods,
    loading,
    loadError,
    openOf,
    endedOf,
    units,
    unitsLoading: unitsQuery.isLoading,
    quotaTotalBp,
    failures,
    failedRef,
    problem,
    saveAll,
    refresh,
  };
}

export type BusinessesController = ReturnType<typeof useBusinessesStep>;
