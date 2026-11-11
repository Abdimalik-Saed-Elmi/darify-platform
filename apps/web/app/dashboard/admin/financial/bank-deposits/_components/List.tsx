"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, Landmark } from "lucide-react";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import type { AccountRow, BankDepositRow } from "../../_components/types";
import { columns } from "./Column";
import { DateInput } from "@/components/ui/date-input";

const NONE = "__none__";

export function BankDepositList() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [depositedAt, setDepositedAt] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [fromAccountId, setFromAccountId] = useState(NONE);
  const [toAccountId, setToAccountId] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");

  const { data: accounts = [] } = useQuery({
    queryKey: ["financial-accounts", "active"],
    queryFn: async () => {
      const res = await apiFetch<AccountRow[]>("/api/v1/admin/financial/accounts");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const { data: deposits = [], isLoading, error } = useQuery({
    queryKey: ["financial-bank-deposits"],
    queryFn: async () => {
      const res = await apiFetch<BankDepositRow[]>(
        "/api/v1/admin/financial/bank-deposits",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch("/api/v1/admin/financial/bank-deposits", {
        method: "POST",
        body: JSON.stringify({
          amount: parseFloat(amount),
          depositedAt: new Date(depositedAt).toISOString(),
          fromAccountId,
          toAccountId,
          referenceNumber: referenceNumber || undefined,
          notes: notes || undefined,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: () => {
      setConfirmOpen(false);
      adminToast({ title: "Transfer recorded" });
      queryClient.invalidateQueries({ queryKey: ["financial-bank-deposits"] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      setOpen(false);
      setAmount("");
      setReferenceNumber("");
      setNotes("");
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  // A Transfer can move money into any Cash & Bank Account except the one it leaves.
  const toAccounts = accounts.filter((a) => a.id !== fromAccountId);

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading transfers: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Bank Deposits
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Move money between Cash & Bank Accounts — e.g. banking the cash box or
            moving EVC funds to the bank.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Record Transfer
        </button>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : deposits.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Landmark className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">
              No transfers yet
            </h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Record your first transfer between Cash & Bank Accounts.
            </p>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Record first transfer
            </button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={deposits}
            searchColumn="referenceNumber"
            variant="clean"
          />
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Transfer</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Amount <span className="text-red-500">*</span>
              </Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Transfer date <span className="text-red-500">*</span>
              </Label>
              <DateInput
                value={depositedAt}
                onChange={(e) => setDepositedAt(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                From Cash & Bank Account <span className="text-red-500">*</span>
              </Label>
              <SearchableSelect
                value={fromAccountId === NONE ? "" : fromAccountId}
                onValueChange={(v) => {
                  setFromAccountId(v);
                  if (v === toAccountId) setToAccountId("");
                }}
                placeholder="Select Cash & Bank Account"
                searchPlaceholder="Search Cash & Bank Accounts…"
                emptyText="No Cash & Bank Accounts found."
                options={accounts.map((a) => ({
                  value: a.id,
                  label: a.name,
                }))}
              />
              <p className="text-xs text-slate-500">
                Money coming from outside the Company (capital, a loan) is a Manual Journal in Accounting.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                To Cash & Bank Account <span className="text-red-500">*</span>
              </Label>
              <SearchableSelect
                value={toAccountId}
                onValueChange={setToAccountId}
                placeholder="Select Cash & Bank Account"
                searchPlaceholder="Search Cash & Bank Accounts…"
                emptyText="No Cash & Bank Accounts found."
                options={toAccounts.map((a) => ({
                  value: a.id,
                  label: a.name,
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Reference</Label>
              <Input
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Notes</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                className="bg-slate-900 hover:bg-slate-800"
                disabled={
                  !amount ||
                  !toAccountId ||
                  !fromAccountId ||
                  fromAccountId === NONE ||
                  createMutation.isPending
                }
                onClick={() => setConfirmOpen(true)}
              >
                Record Transfer
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        description={
          <>
            <p>
              Record a transfer of{" "}
              <span className="font-semibold text-slate-900">{amount || "0"}</span>
              ? Both Cash & Bank Account balances will be updated.
            </p>
            <p className="text-xs text-slate-500">
              This cannot be undone from this screen.
            </p>
          </>
        }
        confirmLabel="Yes, record transfer"
        tone="warning"
        loading={createMutation.isPending}
        loadingLabel="Recording…"
        preventAutoClose
        onConfirm={() => createMutation.mutate()}
      />
    </div>
  );
}
