"use client";

// Follows: app/dashboard/admin/owners/_components/BulkAssignUnitsDialog.tsx `BulkAssignConflictsDialog` (pattern 16, the
// confirm-then-resend refusal: a 409 with a `code` opens an AlertDialog over the first dialog, whose amber action calls the
// first request again) and app/dashboard/admin/owners/new/page.tsx (the Email and Password fields of a new owner, with their
// rules: a valid email, a password of the length lib/password-rules.ts names). The refusal block is FeedbackBlock from
// financial/invoices/_components/CreateInvoiceForm.tsx:1597-1636, copied locally (pattern 16 rule).
// Brief 15 B: the handover refuses BUYER_HAS_NO_OWNER_LOGIN; this gives the buyer's EXISTING Person an owner login
// (POST /persons/:personId/owner-login), then hands over again. The name and phone come from the Person on the API side.

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from "@/lib/password-rules";

/** The handover's refusal for a buyer with no owner login (API: business/core/ownership.service.ts, R6-I-2). */
export const BUYER_HAS_NO_OWNER_LOGIN = "BUYER_HAS_NO_OWNER_LOGIN";

export type NoOwnerLogin = { message: string; personId: string | null };

const ownerLoginPath = (personId: string) => `/api/v1/admin/persons/${encodeURIComponent(personId)}/owner-login`;

/** The inline red block (FeedbackBlock, CreateInvoiceForm.tsx) with the API sentence and the action that clears it. */
export function NoOwnerLoginBlock({ refusal, onGive }: { refusal: NoOwnerLogin; onGive: () => void }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-3" data-testid="handover-no-owner-login">
      <p className="flex items-start gap-1.5 text-xs font-medium text-red-700">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {refusal.message}
      </p>
      {refusal.personId ? (
        <>
          <p className="mt-1 text-[11px] text-red-600/80">Give the buyer an owner login, then the unit is handed over to them.</p>
          <Button type="button" size="sm" variant="outline" className="mt-2 border-red-200 text-red-700 hover:bg-red-100" onClick={onGive}>
            Give the buyer an owner login
          </Button>
        </>
      ) : null}
    </div>
  );
}

function GiveOwnerLoginBody({
  personId,
  buyerName,
  onCancel,
  onGiven,
}: {
  personId: string;
  buyerName: string;
  onCancel: () => void;
  onGiven: () => void;
}) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const give = useMutation({
    mutationFn: async () => {
      const next: Record<string, string> = {};
      if (!email.trim()) next.email = "Email is required";
      if (!password || password.length < PASSWORD_MIN) next.password = PASSWORD_TOO_SHORT;
      setErrors(next);
      if (Object.keys(next).length) throw new Error("Validation failed");
      const res = await apiFetch(ownerLoginPath(personId), { method: "POST", body: JSON.stringify({ email: email.trim(), password }) });
      if (!res.success) throw new Error(formatApiError(res.error) || "Could not create the owner login");
      return res;
    },
    onSuccess: async () => {
      adminToast({ title: "Owner login created", description: `${buyerName || "The buyer"} can now sign in as an owner. Handing over the unit…` });
      await queryClient.invalidateQueries({ queryKey: ["owners"] });
      onGiven();
    },
    onError: (error: Error) => {
      if (error.message === "Validation failed") return;
      adminToast({ title: "Error", description: error.message || "Could not create the owner login", variant: "destructive" });
    },
  });

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          Give {buyerName || "the buyer"} an owner login
        </AlertDialogTitle>
        <AlertDialogDescription>
          Nothing was handed over yet. This creates a property owner login for {buyerName || "the buyer"}&apos;s existing record, not a
          new person, and then hands the unit over to them.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="grid gap-4">
        <div className="space-y-2">
          <Label htmlFor="owner-login-email">Email</Label>
          <Input
            id="owner-login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@example.com"
            className="rounded-xl"
          />
          {errors.email && <p className="text-xs text-red-600">{errors.email}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="owner-login-password">Password</Label>
          <Input
            id="owner-login-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={`Min. ${PASSWORD_MIN} characters`}
            className="rounded-xl"
          />
          {errors.password && <p className="text-xs text-red-600">{errors.password}</p>}
        </div>
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={give.isPending} onClick={onCancel}>
          Cancel
        </AlertDialogCancel>
        <Button type="button" className="bg-amber-600 text-white hover:bg-amber-700" disabled={give.isPending} onClick={() => give.mutate()}>
          {give.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Create login and hand over
        </Button>
      </AlertDialogFooter>
    </>
  );
}

export function GiveOwnerLoginDialog({
  personId,
  buyerName,
  onCancel,
  onGiven,
}: {
  /** Open while set: the buyer's Person, from the refusal's details. */
  personId: string | null;
  buyerName: string;
  onCancel: () => void;
  onGiven: () => void;
}) {
  // The body mounts when the dialog opens, so its fields start fresh each time (as HandoverDialog does).
  return (
    <AlertDialog
      open={!!personId}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
    >
      <AlertDialogContent>
        {personId ? <GiveOwnerLoginBody personId={personId} buyerName={buyerName} onCancel={onCancel} onGiven={onGiven} /> : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}
