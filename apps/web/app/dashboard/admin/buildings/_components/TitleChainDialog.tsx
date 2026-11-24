// Follows: app/dashboard/admin/real-estate/titles/_components/TitleLocationDialog.tsx (the dialog that opens a unit's chain; catalogue rows 27 and 32),
// AddOwnerDialog.tsx (the prior-owner fields) and TitleEvidenceUpload.tsx (the evidence fields: type, transfer, issued on, witness name, reference, issued by).
// Copied locally because those forms are not exported and post to one unit; here the same fields post ONCE to POST /sales/buildings/:id/title-chain,
// which writes them to each unit's own chain (D3). CoordinateFields, coordinateError, typedDecimals, EVIDENCE_KINDS, ACQUIRED_BY and titlePaths are
// imported unchanged. Evidence: each file is uploaded once on the first created chain (the existing multipart path), then attached to the building's
// other chains by its documentId. The fields are exactly those the unit title screens offer: an owner is a Person given by identity, or, Brief 16,
// ticked "The company itself" (the tick row of BusinessesStep.tsx shared parts, :493) and sent as owner: { companySelf: true } with no name or ID.
"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Paperclip, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { adminToast } from "@/lib/admin-toast";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { CoordinateFields, coordinateError, typedDecimals, type CoordinateText } from "@/app/dashboard/admin/real-estate/titles/_components/CoordinateFields";
import { titlePaths } from "@/app/dashboard/admin/real-estate/titles/_components/title-api";
import {
  ACQUIRED_BY,
  EVIDENCE_KINDS,
  type EvidenceKind,
  type TitleChainView,
} from "@/app/dashboard/admin/real-estate/titles/_components/title-types";
import { postTitleChain, postTitleChainEvidence } from "./businesses-api";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

type OwnerDraft = { key: string; company: boolean; name: string; nationalId: string; acquiredOn: string; relinquishedOn: string; acquiredBy: string; note: string };
type FileDraft = { key: string; file: File; kind: EvidenceKind; sequence: string; issuedOn: string; witnessName: string; reference: string; issuer: string };

const newKey = () => `k-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function TitleChainDialog({ open, onOpenChange, buildingId }: { open: boolean; onOpenChange: (v: boolean) => void; buildingId: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {/* Unmounts on close, so each opening starts empty. */}
        <Form buildingId={buildingId} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Form({ buildingId, onClose }: { buildingId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [plotNumber, setPlotNumber] = useState("");
  const [parcelNumber, setParcelNumber] = useState("");
  const [description, setDescription] = useState("");
  const [coords, setCoords] = useState<CoordinateText>({ latitude: "", longitude: "", accuracy: "" });
  const [owners, setOwners] = useState<OwnerDraft[]>([]);
  const [files, setFiles] = useState<FileDraft[]>([]);
  /** Set once the chains exist: a retry then sends only the evidence still to go. */
  const [made, setMade] = useState<{ chainId: string } | null>(null);

  const hasLat = coords.latitude.trim() !== "";
  const hasLng = coords.longitude.trim() !== "";
  const coordInvalid =
    !!coordinateError(coords.latitude, 90, "Latitude") || !!coordinateError(coords.longitude, 180, "Longitude") || hasLat !== hasLng;
  const ownerInvalid = owners.some((o) => !o.company && !o.name.trim());

  const patchOwner = (key: string, p: Partial<OwnerDraft>) => setOwners((all) => all.map((o) => (o.key === key ? { ...o, ...p } : o)));
  const patchFile = (key: string, p: Partial<FileDraft>) => setFiles((all) => all.map((f) => (f.key === key ? { ...f, ...p } : f)));

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    const next: FileDraft[] = [];
    for (const file of Array.from(list)) {
      if (file.size > MAX_FILE_SIZE) {
        adminToast({ title: "File too large", description: `${file.name} exceeds 10 MB`, variant: "destructive" });
        continue;
      }
      next.push({ key: newKey(), file, kind: "SALE_DEED", sequence: "", issuedOn: "", witnessName: "", reference: "", issuer: "" });
    }
    setFiles((f) => [...f, ...next]);
  };

  const save = useMutation({
    mutationFn: async () => {
      let chainId = made?.chainId ?? "";
      let created = 0;
      let skipped: { unitId: string; reason: string }[] = [];
      if (!made) {
        const body: Record<string, unknown> = {
          plotNumber: plotNumber.trim() || null,
          parcelNumber: parcelNumber.trim() || null,
          plotDescription: description.trim() || null,
          links: owners.map((o) => ({
            owner: o.company ? { companySelf: true } : { identity: { name: o.name.trim(), nationalId: o.nationalId.trim() || null } },
            acquiredOn: o.acquiredOn || null,
            relinquishedOn: o.relinquishedOn || null,
            acquiredBy: o.acquiredBy,
            note: o.note.trim() || null,
          })),
        };
        if (hasLat && hasLng) {
          body.latitude = coords.latitude.trim();
          body.longitude = coords.longitude.trim();
          // Counted from the text as typed, not from the parsed number (run decision 8).
          body.coordinateDecimals = typedDecimals(coords.latitude, coords.longitude);
          body.coordinateAccuracyM = coords.accuracy.trim() || null;
        }
        const res = await postTitleChain(buildingId, body);
        if (!res.success) throw new Error(formatApiError(res.error));
        created = res.data?.created.length ?? 0;
        skipped = res.data?.skipped ?? [];
        chainId = res.data?.created[0]?.chainId ?? "";
        setMade({ chainId });
      }

      // Evidence: upload each file once on the first created chain, then attach it to the building's other chains.
      let linkIds: Record<number, string> | null = null;
      const remaining = [...files];
      for (const item of files) {
        if (!chainId) break;
        if (item.sequence && !linkIds) {
          const chain = await apiFetch<TitleChainView>(titlePaths.chain(chainId));
          linkIds = Object.fromEntries((chain.data?.links ?? []).map((l) => [l.sequence, l.id]));
        }
        const person = item.kind === "WITNESS" && item.witnessName.trim() ? { identity: { name: item.witnessName.trim() } } : null;
        const fd = new FormData();
        fd.append("file", item.file);
        fd.append("kind", item.kind);
        if (item.sequence && linkIds?.[Number(item.sequence)]) fd.append("titleLinkId", linkIds[Number(item.sequence)]);
        if (person) fd.append("person", JSON.stringify(person));
        if (item.reference.trim()) fd.append("reference", item.reference.trim());
        if (item.issuer.trim()) fd.append("issuer", item.issuer.trim());
        if (item.issuedOn) fd.append("issuedOn", item.issuedOn);
        const up = await apiFetch<{ documentId?: string; document?: { id: string } }>(titlePaths.evidence(chainId), { method: "POST", body: fd });
        if (!up.success) throw new Error(`${item.file.name}: ${formatApiError(up.error) || "Failed to upload"}`);
        const documentId = up.data?.documentId ?? up.data?.document?.id;
        if (documentId) {
          const rest = await postTitleChainEvidence(buildingId, {
            documentId,
            kind: item.kind,
            ...(item.sequence ? { linkSequence: Number(item.sequence) } : {}),
            ...(person ? { person } : {}),
            ...(item.issuedOn ? { issuedOn: item.issuedOn } : {}),
            ...(item.reference.trim() ? { reference: item.reference.trim() } : {}),
            ...(item.issuer.trim() ? { issuer: item.issuer.trim() } : {}),
          });
          if (!rest.success) throw new Error(`${item.file.name}: ${formatApiError(rest.error) || "Failed to attach to the other units"}`);
        }
        remaining.shift();
        setFiles([...remaining]);
      }
      return { created, skipped };
    },
    onSuccess: async ({ created, skipped }) => {
      adminToast({
        title: "Title chain recorded",
        description: `${created} unit${created === 1 ? "" : "s"} now ${created === 1 ? "has" : "have"} this chain.${skipped.length ? ` ${skipped.length} skipped: ${[...new Set(skipped.map((s) => s.reason))].join("; ")}` : ""}`,
      });
      await queryClient.invalidateQueries({ queryKey: ["units"] });
      onClose();
    },
    onError: (e) =>
      adminToast({
        title: "Could not save",
        description: `${e instanceof Error ? e.message : "Failed"}${made ? " The chains are recorded; press Save to send the evidence still to go." : ""}`,
        variant: "destructive",
      }),
  });

  const locked = !!made;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Record the title chain for this building</DialogTitle>
        <DialogDescription>
          Entered once and written to the title chain of each unit that has none. A unit that already has a chain is left as it is.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Plot number</Label>
            <Input value={plotNumber} disabled={locked} onChange={(e) => setPlotNumber(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Parcel number</Label>
            <Input value={parcelNumber} disabled={locked} onChange={(e) => setParcelNumber(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Description</Label>
          <Textarea value={description} disabled={locked} onChange={(e) => setDescription(e.target.value)} rows={2} className="border-slate-200" />
        </div>
        <CoordinateFields value={coords} onChange={setCoords} disabled={save.isPending || locked} />
        {hasLat !== hasLng && <p className="text-xs text-red-600">Give both latitude and longitude, or neither.</p>}

        <div className="space-y-2">
          <Label>Owners, oldest first</Label>
          <p className="text-xs text-slate-500">Owners are kept in sequence, oldest first.</p>
          {owners.map((o, i) => (
            <div key={o.key} className="space-y-3 rounded-lg border border-slate-200 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Owner {i + 1}</p>
                {!locked && (
                  <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" onClick={() => setOwners((all) => all.filter((x) => x.key !== o.key))}>
                    <Trash2 className="mr-1.5 h-4 w-4" />
                    Remove
                  </Button>
                )}
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5">
                <Checkbox checked={o.company} disabled={locked} onCheckedChange={(v) => patchOwner(o.key, { company: !!v })} />
                <span className="text-sm text-slate-700">The company itself</span>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                {!o.company && (
                  <>
                    <div className="space-y-1.5">
                      <Label>Name</Label>
                      <Input value={o.name} disabled={locked} onChange={(e) => patchOwner(o.key, { name: e.target.value })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>National ID</Label>
                      <Input value={o.nationalId} disabled={locked} onChange={(e) => patchOwner(o.key, { nationalId: e.target.value })} />
                    </div>
                  </>
                )}
                <div className="space-y-1.5">
                  <Label>Acquired on</Label>
                  <DateInput value={o.acquiredOn} disabled={locked} onChange={(e) => patchOwner(o.key, { acquiredOn: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Relinquished on</Label>
                  <DateInput value={o.relinquishedOn} disabled={locked} onChange={(e) => patchOwner(o.key, { relinquishedOn: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Acquired by</Label>
                <Select value={o.acquiredBy} disabled={locked} onValueChange={(v) => patchOwner(o.key, { acquiredBy: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACQUIRED_BY.map((a) => (
                      <SelectItem key={a.value} value={a.value}>
                        {a.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Note</Label>
                <Textarea value={o.note} disabled={locked} onChange={(e) => patchOwner(o.key, { note: e.target.value })} rows={2} className="border-slate-200" />
              </div>
            </div>
          ))}
          {!locked && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-slate-200"
              onClick={() =>
                setOwners((all) => [...all, { key: newKey(), company: false, name: "", nationalId: "", acquiredOn: "", relinquishedOn: "", acquiredBy: "PURCHASE", note: "" }])
              }
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add an owner
            </Button>
          )}
        </div>

        <div className="space-y-2">
          <Label>Evidence</Label>
          <p className="text-xs text-slate-500">PDF or images up to 10 MB each. Kept private; each file is uploaded once.</p>
          {files.map((item) => (
            <div key={item.key} className="space-y-3 rounded-lg border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{item.file.name}</p>
                <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" onClick={() => setFiles((all) => all.filter((x) => x.key !== item.key))}>
                  <Trash2 className="mr-1.5 h-4 w-4" />
                  Remove
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-500">Type</Label>
                  <Select value={item.kind} onValueChange={(v) => patchFile(item.key, { kind: v as EvidenceKind })}>
                    <SelectTrigger className="h-9 border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EVIDENCE_KINDS.map((k) => (
                        <SelectItem key={k.value} value={k.value}>
                          {k.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-500">Transfer it belongs to</Label>
                  <Select value={item.sequence || "none"} onValueChange={(v) => patchFile(item.key, { sequence: v === "none" ? "" : v })}>
                    <SelectTrigger className="h-9 border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">The plot as a whole</SelectItem>
                      {owners.map((o, i) => (
                        <SelectItem key={o.key} value={String(i + 1)}>
                          To owner {i + 1}
                          {o.company ? ": the company itself" : o.name.trim() ? `: ${o.name.trim()}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-500">Issued on</Label>
                  <DateInput value={item.issuedOn} onChange={(e) => patchFile(item.key, { issuedOn: e.target.value })} />
                </div>
                {item.kind === "WITNESS" && (
                  <div className="space-y-1 sm:col-span-3">
                    <Label className="text-xs text-slate-500">Witness name</Label>
                    <Input value={item.witnessName} onChange={(e) => patchFile(item.key, { witnessName: e.target.value })} className="h-9 border-slate-200" />
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-xs text-slate-500">Reference</Label>
                  <Input value={item.reference} onChange={(e) => patchFile(item.key, { reference: e.target.value })} className="h-9 border-slate-200" />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs text-slate-500">Issued by</Label>
                  <Input value={item.issuer} onChange={(e) => patchFile(item.key, { issuer: e.target.value })} className="h-9 border-slate-200" />
                </div>
              </div>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" className="border-slate-200" onClick={() => inputRef.current?.click()}>
            <Paperclip className="mr-2 h-4 w-4" />
            Choose files
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" className="bg-slate-900" disabled={coordInvalid || ownerInvalid || save.isPending} onClick={() => save.mutate()}>
          {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save
        </Button>
      </DialogFooter>
    </>
  );
}
