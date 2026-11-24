"use client";

// Follows: app/dashboard/admin/financial/expense-categories/_components/List.tsx:188-234 (Dialog, Save, Cancel; catalogue row 2)
// Edit is PATCH /associations/:id, the verb the API names (pattern 10); the expense dialog's PUT would 404.
// Brief 16: the association's own Cash & Bank Account, picked with CashAndBankAccountSelect (as RecordPaymentForm's "Receive into");
// it is sent as `moneyAccountId` only when one is chosen, and once set it is shown by name (the API takes it out of the Company's list).

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { CashAndBankAccountSelect } from "@/app/dashboard/admin/financial/_components/CashAndBankAccountSelect";
import type { AccountRow } from "@/app/dashboard/admin/financial/_components/types";
import { APPORTIONMENT_LABELS, type AssociationDetail, type PeriodApportionment } from "./types";

export function EditAssociationDialog({
  association,
  open,
  onOpenChange,
}: {
  association: AssociationDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Association</DialogTitle>
        </DialogHeader>
        <EditAssociationFields association={association} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so its fields start from the association each time. */
function EditAssociationFields({
  association,
  onOpenChange,
}: {
  association: AssociationDetail;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(association.name);
  const [apportionment, setApportionment] = useState<PeriodApportionment>(association.periodApportionment);
  const [accountId, setAccountId] = useState("");

  // Once chosen, the account leaves the Company's list, so its name is read by id (GET /financial/accounts/:id).
  const ownAccount = useQuery({
    queryKey: ["cash-and-bank-account", association.moneyAccountId],
    enabled: !!association.moneyAccountId,
    queryFn: async () => {
      const res = await apiFetch<AccountRow>(`/api/v1/admin/financial/accounts/${association.moneyAccountId}`);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? null;
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Name is required");
      const res = await apiFetch(`/api/v1/admin/associations/${association.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: name.trim(), periodApportionment: apportionment, ...(accountId ? { moneyAccountId: accountId } : {}) }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      adminToast({ title: "Association updated" });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["association", association.id] }),
        queryClient.invalidateQueries({ queryKey: ["associations"] }),
        queryClient.invalidateQueries({ queryKey: ["cash-and-bank-accounts"] }),
      ]);
      onOpenChange(false);
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  return (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-sm font-medium text-slate-700">
              Name <span className="text-red-500">*</span>
            </Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-sm font-medium text-slate-700">Period apportionment</Label>
            <Select value={apportionment} onValueChange={(v) => setApportionment(v as PeriodApportionment)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(APPORTIONMENT_LABELS) as PeriodApportionment[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {APPORTIONMENT_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-slate-500">How a levy period is shared when an owner changes mid-period.</p>
          </div>
          <div className="space-y-1.5">
            <Label className="text-sm font-medium text-slate-700">Cash &amp; Bank Account</Label>
            {association.moneyAccountId ? (
              <>
                <Input
                  value={ownAccount.data?.name ?? (ownAccount.isLoading ? "Loading…" : "The association's own account")}
                  readOnly
                  className="bg-slate-50"
                />
                <p className="text-xs text-slate-500">The association&apos;s own account. Levy payments are received into it.</p>
              </>
            ) : (
              <>
                <CashAndBankAccountSelect
                  value={accountId}
                  onValueChange={setAccountId}
                  filter={(a) => a.balance === 0}
                  emptyText="No unused account. Create one on Cash & Bank with an opening balance of 0."
                />
                <p className="text-xs text-slate-500">
                  Levy payments are received into this account. Choose an account that has never been used. Create one on Cash &amp; Bank
                  with an opening balance of 0 if there is none.
                </p>
              </>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              className="bg-slate-900 hover:bg-slate-800"
              disabled={!name.trim() || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              Save
            </Button>
          </div>
        </div>
  );
}
