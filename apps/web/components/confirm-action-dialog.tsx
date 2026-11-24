"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

export type ConfirmTone = "destructive" | "warning" | "default";

const toneClass: Record<ConfirmTone, string> = {
  destructive: "bg-red-600 text-white hover:bg-red-700",
  warning: "bg-amber-600 text-white hover:bg-amber-700",
  default: "",
};

type SharedConfirmProps = {
  title?: React.ReactNode;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  confirmDisabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  tone?: ConfirmTone;
  /** Keep the dialog open so the caller can close it after an async mutation. */
  preventAutoClose?: boolean;
};

export type ConfirmActionDialogProps = SharedConfirmProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function ConfirmBody({
  title = "Are you sure?",
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  confirmDisabled,
  loading,
  loadingLabel = "Working…",
  tone = "default",
  preventAutoClose = false,
}: SharedConfirmProps) {
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="space-y-2 text-sm text-slate-600">{description}</div>
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={loading}>{cancelLabel}</AlertDialogCancel>
        <AlertDialogAction
          className={cn(toneClass[tone])}
          disabled={confirmDisabled || loading}
          onClick={(event) => {
            if (preventAutoClose || loading) {
              event.preventDefault();
            }
            onConfirm();
          }}
        >
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {loadingLabel}
            </>
          ) : (
            confirmLabel
          )}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

/** Controlled “Are you sure?” dialog built on shadcn AlertDialog. */
export function ConfirmActionDialog({
  open,
  onOpenChange,
  ...props
}: ConfirmActionDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <ConfirmBody {...props} />
    </AlertDialog>
  );
}

export type ConfirmActionButtonProps = SharedConfirmProps & {
  children: React.ReactElement;
};

/**
 * Wraps a trigger element so the action only runs after confirmation.
 * Pass a single React element (e.g. Button) as children.
 */
export function ConfirmActionButton({
  children,
  onConfirm,
  preventAutoClose,
  loading,
  ...props
}: ConfirmActionButtonProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <ConfirmBody
        {...props}
        loading={loading}
        preventAutoClose={preventAutoClose}
        onConfirm={() => {
          onConfirm();
          if (!preventAutoClose && !loading) {
            setOpen(false);
          }
        }}
      />
    </AlertDialog>
  );
}

type ConfirmRequest = {
  title?: React.ReactNode;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
};

/**
 * Imperative confirm helper for one-off handlers:
 * `if (await confirm({ description: "…" })) { … }`
 */
export function useConfirmDialog() {
  const [request, setRequest] = React.useState<
    (ConfirmRequest & { resolve: (ok: boolean) => void }) | null
  >(null);

  const confirm = React.useCallback((opts: ConfirmRequest) => {
    return new Promise<boolean>((resolve) => {
      setRequest({ ...opts, resolve });
    });
  }, []);

  const dialog = request ? (
    <ConfirmActionDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          request.resolve(false);
          setRequest(null);
        }
      }}
      title={request.title}
      description={request.description}
      confirmLabel={request.confirmLabel}
      cancelLabel={request.cancelLabel}
      tone={request.tone}
      onConfirm={() => {
        request.resolve(true);
        setRequest(null);
      }}
    />
  ) : null;

  return { confirm, dialog };
}
