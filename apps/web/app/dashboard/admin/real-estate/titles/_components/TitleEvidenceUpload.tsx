// Follows: app/dashboard/admin/leases/_components/LeaseAttachmentsSection.tsx:64-312 (catalogue row 28): drop zone, a "Ready to upload"
// list of pending files each with a name and a type, then the upload. The file goes to the private path: the API stores title
// evidence private and signs a link only when the chain is read (row 29), so no URL is built or kept here.
"use client";

import { useCallback, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { File, FileImage, FileText, Loader2, Paperclip, Trash2, UploadCloud } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/date-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { adminToast } from "@/lib/admin-toast";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { cn } from "@/lib/utils";
import { titlePaths } from "./title-api";
import { EVIDENCE_KINDS, titleKeys, type EvidenceKind, type TitleLink } from "./title-types";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

type Pending = {
  id: string;
  file: File;
  kind: EvidenceKind;
  linkId: string;
  witnessName: string;
  reference: string;
  issuer: string;
  issuedOn: string;
};

function fileIcon(file: File) {
  const mime = file.type.toLowerCase();
  if (mime.startsWith("image/")) return FileImage;
  if (mime.includes("pdf") || file.name.toLowerCase().endsWith(".pdf")) return FileText;
  return File;
}

const formatFileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function TitleEvidenceUpload({ unitId, chainId, links }: { unitId: string; chainId: string; links: TitleLink[] }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);

  const addFiles = useCallback((files: FileList | File[]) => {
    const next: Pending[] = [];
    for (const file of Array.from(files)) {
      if (file.size > MAX_FILE_SIZE) {
        adminToast({ title: "File too large", description: `${file.name} exceeds 10 MB`, variant: "destructive" });
        continue;
      }
      next.push({
        id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        kind: "SALE_DEED",
        linkId: "",
        witnessName: "",
        reference: "",
        issuer: "",
        issuedOn: "",
      });
    }
    if (next.length) setPending((p) => [...p, ...next]);
  }, []);

  const patch = (id: string, p: Partial<Pending>) => setPending((all) => all.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const upload = useMutation({
    mutationFn: async () => {
      for (const item of pending) {
        const fd = new FormData();
        fd.append("file", item.file);
        fd.append("kind", item.kind);
        if (item.linkId) fd.append("titleLinkId", item.linkId);
        if (item.kind === "WITNESS" && item.witnessName.trim()) fd.append("person", JSON.stringify({ identity: { name: item.witnessName.trim() } }));
        if (item.reference.trim()) fd.append("reference", item.reference.trim());
        if (item.issuer.trim()) fd.append("issuer", item.issuer.trim());
        if (item.issuedOn) fd.append("issuedOn", item.issuedOn);
        const res = await apiFetch(titlePaths.evidence(chainId), { method: "POST", body: fd });
        if (!res.success) throw new Error(formatApiError(res.error) || `Failed to upload ${item.file.name}`);
      }
    },
    onSuccess: async () => {
      adminToast({ title: pending.length === 1 ? "Evidence uploaded" : "Evidence uploaded", description: "Stored privately; opened only through a short-lived link." });
      setPending([]);
      await queryClient.invalidateQueries({ queryKey: titleKeys.chain(unitId) });
    },
    onError: (e) => adminToast({ title: "Upload failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e: DragEvent) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
        }}
        className={cn(
          "relative rounded-xl border-2 border-dashed transition-colors",
          dragOver ? "border-slate-900 bg-slate-50" : "border-slate-200 bg-slate-50/50 hover:border-slate-300",
        )}
      >
        <div className="flex flex-col items-center justify-center px-6 py-8 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-slate-200">
            <UploadCloud className="h-6 w-6 text-slate-500" />
          </div>
          <p className="text-sm font-medium text-slate-900">Drag & drop evidence here, or browse</p>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            PDF or images up to 10 MB each. Sale deeds, witness statements, approvals, tax receipts and survey sheets are kept private.
          </p>
          <Button type="button" variant="outline" size="sm" className="mt-4 border-slate-200 bg-white" onClick={() => inputRef.current?.click()}>
            <Paperclip className="mr-2 h-4 w-4" />
            Choose files
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            data-testid="title-evidence-input"
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              if (e.target.files?.length) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {pending.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Ready to upload ({pending.length})</p>
          </div>
          <ul className="divide-y divide-slate-100">
            {pending.map((item) => {
              const Icon = fileIcon(item.file);
              return (
                <li key={item.id} className="space-y-3 p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                      <Icon className="h-5 w-5 text-slate-500" />
                    </div>
                    <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">
                      {item.file.name} <span className="text-xs font-normal text-slate-400">· {formatFileSize(item.file.size)}</span>
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => setPending((p) => p.filter((x) => x.id !== item.id))}
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" />
                      Remove
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-500">Type</Label>
                      <Select value={item.kind} onValueChange={(v) => patch(item.id, { kind: v as EvidenceKind })}>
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
                      <Select value={item.linkId || "none"} onValueChange={(v) => patch(item.id, { linkId: v === "none" ? "" : v })}>
                        <SelectTrigger className="h-9 border-slate-200">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">The plot as a whole</SelectItem>
                          {links.map((l) => (
                            <SelectItem key={l.id} value={l.id}>
                              To owner {l.sequence}
                              {l.owner?.name ? `: ${l.owner.name}${l.owner.isCompanySelf ? " (the company itself)" : ""}` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-500">Issued on</Label>
                      <DateInput value={item.issuedOn} onChange={(e) => patch(item.id, { issuedOn: e.target.value })} />
                    </div>
                    {item.kind === "WITNESS" && (
                      <div className="space-y-1 sm:col-span-3">
                        <Label className="text-xs text-slate-500">Witness name</Label>
                        <Input value={item.witnessName} onChange={(e) => patch(item.id, { witnessName: e.target.value })} className="h-9 border-slate-200" />
                      </div>
                    )}
                    <div className="space-y-1 sm:col-span-1">
                      <Label className="text-xs text-slate-500">Reference</Label>
                      <Input value={item.reference} onChange={(e) => patch(item.id, { reference: e.target.value })} className="h-9 border-slate-200" />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs text-slate-500">Issued by</Label>
                      <Input value={item.issuer} onChange={(e) => patch(item.id, { issuer: e.target.value })} className="h-9 border-slate-200" />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-end border-t border-slate-100 px-4 py-3">
            <Button type="button" className="bg-slate-900" disabled={upload.isPending} onClick={() => upload.mutate()}>
              {upload.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Upload {pending.length} file{pending.length === 1 ? "" : "s"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
