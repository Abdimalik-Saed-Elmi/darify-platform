"use client";

import { useCallback, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  ExternalLink,
  File,
  FileImage,
  FileText,
  Paperclip,
  Trash2,
  UploadCloud,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { adminToast } from "@/lib/admin-toast";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { cn } from "@/lib/utils";

import {
  formatDate,
  formatFileSize,
  LEASE_DOCUMENT_TYPES,
  type DocumentRow,
  type LeaseDocumentType,
  type PendingLeaseAttachment,
} from "./types";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ACCEPT =
  ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

function fileIcon(file: File) {
  const mime = file.type.toLowerCase();
  if (mime.startsWith("image/")) return FileImage;
  if (mime.includes("pdf") || file.name.toLowerCase().endsWith(".pdf")) return FileText;
  return File;
}

function docTypeLabel(type: string): string {
  return LEASE_DOCUMENT_TYPES.find((t) => t.value === type)?.label ?? type;
}

function newPendingId() {
  return `pending-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

type Props = {
  pending: PendingLeaseAttachment[];
  onPendingChange: (items: PendingLeaseAttachment[]) => void;
  existing?: DocumentRow[];
  disabled?: boolean;
};

export function LeaseAttachmentsSection({
  pending,
  onPendingChange,
  existing = [],
  disabled,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      const next: PendingLeaseAttachment[] = [];
      for (const file of list) {
        if (file.size > MAX_FILE_SIZE) {
          adminToast({
            title: "File too large",
            description: `${file.name} exceeds 10 MB`,
            variant: "destructive",
          });
          continue;
        }
        next.push({
          id: newPendingId(),
          file,
          name: file.name.replace(/\.[^/.]+$/, ""),
          documentType: "OTHER",
        });
      }
      if (next.length > 0) {
        onPendingChange([...pending, ...next]);
      }
    },
    [onPendingChange, pending],
  );

  const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) addFiles(e.target.files);
    e.target.value = "";
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (disabled) return;
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  };

  const updatePending = (id: string, patch: Partial<PendingLeaseAttachment>) => {
    onPendingChange(
      pending.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const removePending = (id: string) => {
    onPendingChange(pending.filter((item) => item.id !== id));
  };

  return (
    <div className="space-y-6">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={cn(
          "relative rounded-xl border-2 border-dashed transition-colors",
          dragOver
            ? "border-slate-900 bg-slate-50"
            : "border-slate-200 bg-slate-50/50 hover:border-slate-300",
          disabled && "pointer-events-none opacity-60",
        )}
      >
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-slate-200">
            <UploadCloud className="h-6 w-6 text-slate-500" />
          </div>
          <p className="text-sm font-medium text-slate-900">
            Drag & drop files here, or browse
          </p>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            PDF, Word, or images up to 10 MB each. Lease agreements, IDs, and supporting documents.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4 border-slate-200 bg-white"
            onClick={() => inputRef.current?.click()}
          >
            <Paperclip className="mr-2 h-4 w-4" />
            Choose files
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={onInputChange}
          />
        </div>
      </div>

      {pending.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Ready to upload ({pending.length})
            </p>
          </div>
          <ul className="divide-y divide-slate-100">
            {pending.map((item) => {
              const Icon = fileIcon(item.file);
              return (
                <li key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                      <Icon className="h-5 w-5 text-slate-500" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="space-y-1">
                        <Label className="text-xs text-slate-500">Display name</Label>
                        <Input
                          value={item.name}
                          onChange={(e) => updatePending(item.id, { name: e.target.value })}
                          className="h-9 border-slate-200"
                          placeholder="Document name"
                        />
                      </div>
                      <p className="text-xs text-slate-400">
                        {item.file.name} · {formatFileSize(item.file.size)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-end gap-2 sm:w-52 sm:flex-col">
                    <div className="w-full space-y-1">
                      <Label className="text-xs text-slate-500">Type</Label>
                      <Select
                        value={item.documentType}
                        onValueChange={(v) =>
                          updatePending(item.id, { documentType: v as LeaseDocumentType })
                        }
                      >
                        <SelectTrigger className="h-9 border-slate-200">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {LEASE_DOCUMENT_TYPES.map((t) => (
                            <SelectItem key={t.value} value={t.value}>
                              {t.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => removePending(item.id)}
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" />
                      Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {existing.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Existing attachments ({existing.length})
            </p>
          </div>
          <ul className="divide-y divide-slate-100">
            {existing.map((doc) => (
              <li
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                    <FileText className="h-4 w-4 text-slate-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{doc.name}</p>
                    <p className="text-xs text-slate-500">
                      {docTypeLabel(doc.type)} · {formatDate(doc.uploadedAt)}
                      {doc.fileSize != null ? ` · ${formatFileSize(doc.fileSize)}` : ""}
                    </p>
                  </div>
                </div>
                {doc.url ? (
                  <Button variant="outline" size="sm" className="border-slate-200" asChild>
                    <a href={doc.url} target="_blank" rel="noreferrer">
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                      View
                    </a>
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pending.length === 0 && existing.length === 0 && (
        <p className="text-center text-sm text-slate-400">
          No attachments yet. Upload lease agreements, ID copies, or other supporting files.
        </p>
      )}
    </div>
  );
}

export async function uploadLeaseAttachments(
  leaseId: string,
  items: PendingLeaseAttachment[],
): Promise<void> {
  for (const item of items) {
    const fd = new FormData();
    fd.append("file", item.file);
    fd.append("name", item.name.trim() || item.file.name);
    fd.append("documentType", item.documentType);
    fd.append("description", "");
    fd.append("isRequired", "false");

    const res = await apiFetch(`/api/v1/admin/leases/${leaseId}/documents`, {
      method: "POST",
      body: fd,
    });
    if (!res.success) {
      throw new Error(
        formatApiError(res.error) || `Failed to upload ${item.name || item.file.name}`,
      );
    }
  }
}
