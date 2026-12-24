"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2 } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { OWNER_INVOICE_API, ownerInvoiceKeys, type OwnerInvoiceRow } from "@/lib/owner-invoices";
import type { OwnerInvoiceRowAction } from "./OwnerInvoiceColumns";
import { CancelWithReasonDialog, RecordOwnerPaymentDialog } from "./OwnerInvoiceDialogs";
import { OwnerInvoicePreviewDialog } from "./OwnerInvoicePreviewDialog";
import { OwnerSendDialog } from "./OwnerSendDialog";
import { useOwnerInvoiceDetail } from "./owner-invoice-queries";

export type OwnerInvoiceRowActionState = { action: OwnerInvoiceRowAction; row: OwnerInvoiceRow } | null;

/** State + handler for list row action icons; pass `state`/`onClose` to OwnerInvoiceRowDialogs. */
export function useOwnerInvoiceRowActions() {
  const [state, setState] = useState<OwnerInvoiceRowActionState>(null);
  const onAction = (action: OwnerInvoiceRowAction, row: OwnerInvoiceRow) => {
    if (action === "cancel" && (row.paidAmount ?? 0) > 0) {
      adminToast({
        title: "Cancel the payments first",
        description: `${row.invoiceNumber} has payments recorded. Cancel them before cancelling the owner invoice.`,
        variant: "destructive",
      });
      return;
    }
    setState({ action, row });
  };
  return { state, onAction, onClose: () => setState(null) };
}

function LoadingDialog({ open, onClose, title, error }: { open: boolean; onClose: () => void; title: string; error?: Error | null }) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {error ? "The owner invoice could not be loaded." : "Loading the owner invoice…"}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center gap-2 py-6 text-sm">
          {error ? (
            <span className="inline-flex items-center gap-2 text-red-700">
              <AlertTriangle className="h-4 w-4" />
              {error.message}
            </span>
          ) : (
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Dialogs behind the list row icons: preview, send, record payment, cancel.
 * Send and payment need the full Owner Invoice, so it is fetched first.
 */
export function OwnerInvoiceRowDialogs({
  state,
  onClose,
  readOnly = false,
}: {
  state: OwnerInvoiceRowActionState;
  onClose: () => void;
  readOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const action = state?.action;
  const row = state?.row ?? null;
  const needsDetail = action === "send" || action === "pay";
  const detail = useOwnerInvoiceDetail(needsDetail ? row?.id : null, readOnly);

  const cancelInvoice = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await apiFetch(OWNER_INVOICE_API.cancel(id), {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      if (!res.success) throw new Error(formatApiError(res.error) || "Could not cancel");
    },
    onSuccess: () => {
      adminToast({ title: "Owner invoice cancelled" });
      queryClient.invalidateQueries({ queryKey: ownerInvoiceKeys.all });
      if (row) queryClient.invalidateQueries({ queryKey: ["owner-ledger", row.owner.id] });
      onClose();
    },
    onError: (e: Error) =>
      adminToast({ title: "Cannot cancel", description: e.message, variant: "destructive" }),
  });

  const close = (v: boolean) => {
    if (!v) onClose();
  };

  return (
    <>
      <OwnerInvoicePreviewDialog
        open={action === "preview"}
        onOpenChange={close}
        invoiceId={action === "preview" ? row?.id : null}
        readOnly={readOnly}
      />

      {!readOnly && needsDetail && !detail.data && (
        <LoadingDialog
          open
          onClose={onClose}
          title={action === "send" ? "Send owner invoice" : "Record payment"}
          error={detail.error as Error | null}
        />
      )}

      {!readOnly && action === "send" && detail.data && (
        <OwnerSendDialog open onOpenChange={close} kind="invoice" invoice={detail.data} />
      )}
      {!readOnly && action === "pay" && detail.data && (
        <RecordOwnerPaymentDialog open onOpenChange={close} invoice={detail.data} />
      )}

      {!readOnly && (
        <CancelWithReasonDialog
          open={action === "cancel"}
          onOpenChange={close}
          title={`Cancel ${row?.invoiceNumber ?? "owner invoice"}?`}
          description="Owner invoices are cancelled, never deleted. The owner can then be invoiced again for this month."
          confirmLabel="Cancel owner invoice"
          pending={cancelInvoice.isPending}
          onConfirm={(reason) => row && cancelInvoice.mutate({ id: row.id, reason })}
        />
      )}
    </>
  );
}
