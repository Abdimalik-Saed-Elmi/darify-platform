"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { usePortal } from "@/lib/portal";

const CHOICES = {
  payment: [
    { value: "TAKEN", label: "WaafiPay took the money" },
    { value: "NOT_TAKEN", label: "WaafiPay did not take the money" },
  ],
  refund: [
    { value: "RETURNED", label: "WaafiPay returned the money" },
    { value: "NOT_RETURNED", label: "WaafiPay did not return the money" },
  ],
} as const;

/**
 * Settle with WaafiPay: an administrator says what WaafiPay's own portal shows for a payment or a refund whose
 * outcome is not known. Shown to administrators only; the API refuses anyone else.
 */
export function WaafiSettleForm({
  invoiceId,
  referenceId,
  of,
  onSettled,
}: {
  invoiceId: string;
  referenceId: string;
  of: "payment" | "refund";
  onSettled?: (status: string) => void;
}) {
  const { kind } = usePortal();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<string>("");
  const [waafiTransactionId, setWaafiTransactionId] = useState("");
  const [reason, setReason] = useState("");
  const moved = outcome === "TAKEN" || outcome === "RETURNED";

  const settle = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<{ status: string }>(
        `/api/v1/admin/financial/invoices/${invoiceId}/waafi-settle/${referenceId}`,
        {
          method: "POST",
          body: JSON.stringify({
            outcome,
            reason: reason.trim(),
            ...(moved ? { waafiTransactionId: waafiTransactionId.trim() } : {}),
          }),
        },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Could not settle");
      }
      return res.data;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries();
      onSettled?.(data.status);
    },
  });

  if (kind !== "admin") return null;

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3 text-sm">
      <p className="font-medium text-slate-900">Settle with WaafiPay</p>
      <p className="text-xs text-slate-600">
        Look up {referenceId} in WaafiPay&apos;s portal first, then say what it shows.
      </p>
      <div className="space-y-1.5">
        {CHOICES[of].map((c) => (
          <label key={c.value} className="flex items-center gap-2">
            <input
              type="radio"
              name={`settle-${referenceId}`}
              value={c.value}
              checked={outcome === c.value}
              onChange={() => setOutcome(c.value)}
            />
            {c.label}
          </label>
        ))}
      </div>
      {moved && (
        <div className="space-y-1">
          <Label htmlFor={`settle-tx-${referenceId}`}>WaafiPay&apos;s transaction number</Label>
          <Input
            id={`settle-tx-${referenceId}`}
            value={waafiTransactionId}
            onChange={(e) => setWaafiTransactionId(e.target.value)}
          />
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor={`settle-reason-${referenceId}`}>Reason</Label>
        <Textarea
          id={`settle-reason-${referenceId}`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
        />
      </div>
      {settle.error && (
        <p className="text-xs text-red-700">{settle.error.message}</p>
      )}
      <Button
        size="sm"
        disabled={
          settle.isPending ||
          !outcome ||
          reason.trim().length < 3 ||
          (moved && !waafiTransactionId.trim())
        }
        onClick={() => settle.mutate()}
      >
        {settle.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Settle
      </Button>
    </div>
  );
}
