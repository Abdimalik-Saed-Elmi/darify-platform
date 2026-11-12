// Follows: app/dashboard/admin/buildings/_components/BuildingFormWizard.tsx (Field :90) and financial/invoices/_components/CreateInvoiceForm.tsx
// FeedbackBlock :1629-1636 (pattern 16). Local copies shared by the Businesses step and its editors, as the wizard's own are not exported.
"use client";

import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";

import { Label } from "@/components/ui/label";
import { adminToast } from "@/lib/admin-toast";
import { postAttachment } from "./businesses-api";
import type { BusinessesController } from "./businesses-state";
import { BUSINESS_NAME, type BusinessKey } from "./businesses-types";

export const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function FeedbackBlock({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-3" role="alert">
      <p className="flex items-start gap-1.5 text-xs font-medium text-red-700">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {message}
      </p>
      {hint ? <p className="mt-1 text-[11px] text-red-600/80">{hint}</p> : null}
    </div>
  );
}

/** One change to an open attachment: the call, the API's sentence on refusal (block and toast), a refresh on success. */
export function useAttachmentCall(business: BusinessKey, c: BusinessesController) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (v: { tail: string; body: Record<string, unknown>; method?: "POST" | "PATCH"; done?: string }) =>
      postAttachment(business, c.buildingId as string, v.body, v.tail, v.method ?? "POST"),
    onSuccess: async (_r, v) => {
      setRefusal(null);
      adminToast({ title: v.done ?? `${BUSINESS_NAME[business]} saved for this building` });
      await c.refresh(business);
    },
    onError: (e) => {
      const message = e instanceof Error ? e.message : "Failed";
      setRefusal(message);
      adminToast({ title: "Could not save", description: message, variant: "destructive" });
    },
  });
  return { run: m.mutate, pending: m.isPending, refusal };
}
