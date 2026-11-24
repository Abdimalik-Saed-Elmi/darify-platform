// Follows: the owner field is PersonSelect (this folder) with allowNew, which is the company-wide
// Persons search over GET /admin/persons plus the inline NewPersonDialog - both already here, so
// nothing is invented. The label, hint and button classes are BusinessesStep.tsx's own (the local
// Field of businesses-parts.tsx; the red asterisk of the wizard's own Field, BuildingFormWizard.tsx :90).
//
// THE BUILDING'S OWNER (the owner's ruling of 18 November 2026, 21:10 section 5; docs/plans/
// BUILDINGS-AND-OWNERS.md section 10):
//   - the field is on the building form and it is REQUIRED (point 2);
//   - the search is across the WHOLE COMPANY, never within one business: "the reason a company ends up
//     with the same person three times is always a search that only looked in one place" (section 3);
//   - if the search finds nothing the owner is created INLINE, without leaving the form - name,
//     contact, ID, and nothing else at that moment, which is exactly what NewPersonDialog asks;
//   - ONE owner record. The kind is the attachment, so the only thing this component changes per
//     business is the word (OWNER_WORD), never the record;
//   - "THIS COMPANY OWNS IT" is one click (point 4) and attaches the company's own Person. That is
//     what keeps a required field from being a daily annoyance for a company that owns its buildings.
"use client";

import { Building2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PersonSelect } from "./PersonSelect";
import { BUSINESS_NAME, type BusinessKey } from "./businesses-types";
import { OWNER_IS_DATED, OWNER_WORD, type OwnerDraft } from "./building-owner-types";

const sentence: Record<BusinessKey, string> = {
  pm: "The party the rent belongs to. The fee terms come out of their money, which is why this one is dated.",
  assoc: "The party above the unit owners: the developer, or whoever sold the building.",
  sales: "The party the company sells for. A building the company owns is sold for itself.",
};

export function BuildingOwnerField({
  business,
  owner,
  onChange,
  disabled,
}: {
  business: BusinessKey;
  owner: OwnerDraft;
  onChange: (next: Partial<OwnerDraft>) => void;
  disabled?: boolean;
}) {
  const word = OWNER_WORD[business];
  const hint = `${sentence[business]} Search the whole company by name, phone or ID; if they are not on record yet, add them here.${
    OWNER_IS_DATED[business] ? "" : ` ${BUSINESS_NAME[business]} records and shows it without dates.`
  }`;

  return (
    <div className="space-y-1.5">
      <Label className="text-sm font-medium text-slate-700">
        {word.charAt(0).toUpperCase() + word.slice(1)}
        <span className="ml-0.5 text-red-500">*</span>
      </Label>
      {owner.companyOwnsIt ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <span className="flex min-w-0 items-center gap-2 text-sm text-slate-900">
            <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
            This company owns it
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 text-xs"
            disabled={disabled}
            onClick={() => onChange({ companyOwnsIt: false })}
          >
            <X className="mr-1 h-3.5 w-3.5" />
            Choose a person instead
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <PersonSelect
            allowNew
            disabled={disabled}
            value={owner.ownerPersonId}
            onChange={(ownerPersonId, ownerName) => onChange({ ownerPersonId, ownerName, companyOwnsIt: false })}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-slate-200"
            disabled={disabled}
            onClick={() => onChange({ companyOwnsIt: true, ownerPersonId: "", ownerName: "" })}
          >
            <Building2 className="mr-1.5 h-3.5 w-3.5" />
            This company owns it
          </Button>
        </div>
      )}
      <p className="text-xs text-slate-500">{hint}</p>
    </div>
  );
}
