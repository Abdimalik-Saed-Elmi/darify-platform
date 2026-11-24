// Follows: app/dashboard/admin/owners/_components/BulkAssignUnitsDialog.tsx (unit multi-select table, :336-392), associations/_components/EditAssociationDialog.tsx
// (a PATCH form on an existing record) and the Businesses step's own rows (catalogue row 27). Edit mode only: change what is in force on an OPEN
// building attachment. Each save is its own call and shows the API's sentence on refusal; nothing is deleted, a part or a term is ended by date.
"use client";

import { useState } from "react";
import { Loader2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";

import { PersonSelect } from "./PersonSelect";
import { FeedbackBlock, Field, baseInput, useAttachmentCall } from "./businesses-parts";
import type { BusinessesController } from "./businesses-state";
import {
  OFFICE_LABELS,
  SHARED_PART_LABELS,
  VOTING_RULE_LABELS,
  basisPoints,
  type AssocPeriod,
  type Office,
  type PmPeriod,
  type SalesPeriod,
  type SharedPartKind,
  type VotingRule,
} from "./businesses-types";

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");
const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function Saving({ pending, children }: { pending: boolean; children: string }) {
  return (
    <>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {children}
    </>
  );
}

/** Property Management: attach or detach units on the open attachment (POST .../attachment/units). */
export function PmUnitsEditor({ c, period }: { c: BusinessesController; period: PmPeriod }) {
  const call = useAttachmentCall("pm", c);
  const [picked, setPicked] = useState<string[]>(period.unitIds);
  const [from, setFrom] = useState(today());
  const attach = picked.filter((id) => !period.unitIds.includes(id));
  const detach = period.unitIds.filter((id) => !picked.includes(id));
  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      {call.refusal && <FeedbackBlock message={call.refusal} />}
      <Field label="Change effective from" htmlFor="pm-change-from">
        <DateInput id="pm-change-from" value={from} onChange={(e) => setFrom(e.target.value)} required />
      </Field>
      <Field label="Units" hint="Tick the units of this building that Property Management takes; clear a tick to take one out.">
        {c.units.length === 0 ? (
          <p className="text-sm text-slate-500">No units match.</p>
        ) : (
          <div className="max-h-[45vh] overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <tbody>
                {c.units.map((u) => (
                  <tr key={u.id} className="border-b border-slate-50 last:border-0">
                    <td className="w-8 px-3 py-2">
                      <Checkbox
                        checked={picked.includes(u.id)}
                        onCheckedChange={(v) => setPicked(v ? [...picked, u.id] : picked.filter((id) => id !== u.id))}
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
        )}
      </Field>
      <Button
        type="button"
        className="bg-slate-900 hover:bg-slate-800"
        disabled={call.pending || !from || (attach.length === 0 && detach.length === 0)}
        onClick={() =>
          call.run({
            tail: "attachment/units",
            body: { effectiveFrom: from, ...(attach.length ? { attach } : {}), ...(detach.length ? { detach } : {}) },
            done: "Units changed",
          })
        }
      >
        <Saving pending={call.pending}>{`Save units (${attach.length} to add, ${detach.length} to remove)`}</Saving>
      </Button>
    </div>
  );
}

/** Association: PATCH the details; add and end shared parts and committee members. */
export function AssocEditor({ c, period }: { c: BusinessesController; period: AssocPeriod }) {
  const call = useAttachmentCall("assoc", c);
  const [founded, setFounded] = useState(day(period.foundedOn));
  const [bylaws, setBylaws] = useState(day(period.bylawsDatedOn));
  const [voting, setVoting] = useState<VotingRule>(period.votingRule);
  const [quorum, setQuorum] = useState(period.quorumBasisPoints != null ? String(period.quorumBasisPoints / 100) : "");
  const [endsOn, setEndsOn] = useState(today());
  const [partKind, setPartKind] = useState<SharedPartKind>("LIFT");
  const [partName, setPartName] = useState("");
  const [person, setPerson] = useState({ id: "", name: "" });
  const [office, setOffice] = useState<Office>("MEMBER");
  const [termFrom, setTermFrom] = useState("");
  const parts = period.sharedParts.filter((p) => !p.effectiveTo);
  const members = period.committee.filter((m) => !m.effectiveTo);

  return (
    <div className="space-y-6 rounded-lg border border-slate-200 bg-white p-4">
      {call.refusal && <FeedbackBlock message={call.refusal} />}

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Field label="Founded on" htmlFor="ae-founded">
          <DateInput id="ae-founded" value={founded} onChange={(e) => setFounded(e.target.value)} />
        </Field>
        <Field label="Bylaws dated" htmlFor="ae-bylaws">
          <DateInput id="ae-bylaws" value={bylaws} onChange={(e) => setBylaws(e.target.value)} />
        </Field>
        <Field label="Voting rule" htmlFor="ae-voting">
          <Select value={voting} onValueChange={(v) => setVoting(v as VotingRule)}>
            <SelectTrigger id="ae-voting" className={baseInput}>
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
        <Field label="Quorum" htmlFor="ae-quorum" hint="In percent.">
          <Input
            id="ae-quorum"
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            value={quorum}
            onChange={(e) => setQuorum(e.target.value)}
            className={baseInput}
          />
        </Field>
      </div>
      <Button
        type="button"
        className="bg-slate-900 hover:bg-slate-800"
        disabled={call.pending}
        onClick={() =>
          call.run({
            tail: "attachment",
            method: "PATCH",
            done: "Association details saved",
            body: {
              foundedOn: founded || null,
              bylawsDatedOn: bylaws || null,
              votingRule: voting,
              quorumBasisPoints: quorum.trim() ? basisPoints(quorum) : null,
            },
          })
        }
      >
        <Saving pending={call.pending}>Save details</Saving>
      </Button>

      <Field
        label="End day for a part or a term"
        htmlFor="ae-ends"
        hint="Used by the End buttons below. Nothing is deleted: the part or the term stays on record with this day."
      >
        <DateInput id="ae-ends" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
      </Field>

      <Field label="Shared parts">
        <ul className="space-y-2">
          {parts.map((p) => (
            <li key={p.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span>{p.name}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-slate-200"
                disabled={call.pending || !endsOn}
                onClick={() =>
                  call.run({ tail: "attachment/shared-parts", body: { end: [{ id: p.id, effectiveTo: endsOn }] }, done: "Shared part ended" })
                }
              >
                End
              </Button>
            </li>
          ))}
          <li className="flex flex-wrap items-center gap-2">
            <Select value={partKind} onValueChange={(v) => setPartKind(v as SharedPartKind)}>
              <SelectTrigger className={`${baseInput} w-40`} aria-label="Kind of shared part">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(SHARED_PART_LABELS) as SharedPartKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {SHARED_PART_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {partKind === "OTHER" && (
              <Input className={`${baseInput} w-48`} value={partName} onChange={(e) => setPartName(e.target.value)} placeholder="Name the shared part" />
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-slate-200"
              disabled={call.pending || (partKind === "OTHER" && !partName.trim())}
              onClick={() =>
                call.run({
                  tail: "attachment/shared-parts",
                  body: { add: [{ kind: partKind, name: partKind === "OTHER" ? partName.trim() : SHARED_PART_LABELS[partKind] }] },
                  done: "Shared part added",
                })
              }
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add
            </Button>
          </li>
        </ul>
      </Field>

      <Field label="Committee">
        <ul className="space-y-2">
          {members.map((m) => (
            <li key={m.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span>
                {m.name} ({OFFICE_LABELS[m.office]}){" "}
                <span className="text-xs text-slate-500">since {formatOwnerInvoiceDate(m.effectiveFrom)}</span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-slate-200"
                disabled={call.pending || !endsOn}
                onClick={() =>
                  call.run({ tail: "attachment/committee", body: { end: [{ id: m.id, effectiveTo: endsOn }] }, done: "Committee term ended" })
                }
              >
                End
              </Button>
            </li>
          ))}
          <li className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_9rem_9rem_auto]">
            <PersonSelect allowNew value={person.id} onChange={(id, name) => setPerson({ id, name })} />
            <Select value={office} onValueChange={(v) => setOffice(v as Office)}>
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
            <DateInput value={termFrom} aria-label="Term starts" placeholder="Term starts" onChange={(e) => setTermFrom(e.target.value)} />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-slate-200"
              disabled={call.pending || !person.id}
              onClick={() =>
                call.run({
                  tail: "attachment/committee",
                  body: { add: [{ personId: person.id, office, ...(termFrom ? { effectiveFrom: termFrom } : {}) }] },
                  done: "Committee member added",
                })
              }
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add
            </Button>
          </li>
        </ul>
      </Field>
    </div>
  );
}

/** Real Estate: PATCH the descriptive fields of the open attachment. */
export function SalesEditor({ c, period }: { c: BusinessesController; period: SalesPeriod }) {
  const call = useAttachmentCall("sales", c);
  const [terms, setTerms] = useState(period.offerTerms ?? "");
  const [description, setDescription] = useState(period.description ?? "");
  const [viewing, setViewing] = useState(period.viewingArrangements ?? "");
  const area = (id: string, label: string, value: string, set: (v: string) => void) => (
    <Field label={label} htmlFor={id}>
      <Textarea id={id} value={value} onChange={(e) => set(e.target.value)} rows={3} className="border-slate-200 bg-white focus-visible:ring-slate-900/10" />
    </Field>
  );
  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      {call.refusal && <FeedbackBlock message={call.refusal} />}
      {area("se-terms", "Offer terms", terms, setTerms)}
      {area("se-description", "Listing description", description, setDescription)}
      {area("se-viewing", "Viewing arrangements", viewing, setViewing)}
      <Button
        type="button"
        className="bg-slate-900 hover:bg-slate-800"
        disabled={call.pending}
        onClick={() =>
          call.run({
            tail: "attachment",
            method: "PATCH",
            done: "Real Estate details saved",
            body: { offerTerms: terms.trim() || null, description: description.trim() || null, viewingArrangements: viewing.trim() || null },
          })
        }
      >
        <Saving pending={call.pending}>Save details</Saving>
      </Button>
    </div>
  );
}
