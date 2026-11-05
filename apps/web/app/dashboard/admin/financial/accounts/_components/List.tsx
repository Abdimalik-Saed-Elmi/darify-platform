"use client";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Banknote, Landmark, PlusIcon, Smartphone, Wallet } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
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
import {
  Dialog,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Card,
  EmptyState,
  ErrorState,
  FormDialogContent,
  KpiCard,
  KpiGrid,
  PageHeader,
} from "@/components/business-kit";
import { formatMoney } from "../../_components/types";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import type { AccountRow } from "../../_components/types";
import {
  ACCOUNT_TYPE_LABELS,
  MONEY_ACCOUNT_KIND_OPTIONS,
} from "../../_components/types";
import { ACTIVE_CASH_AND_BANK_QUERY_KEY } from "../../_components/CashAndBankAccountSelect";
import { filterOptions, getAccountColumns } from "./Column";
import { DateInput } from "@/components/ui/date-input";

const today = () => new Date().toISOString().slice(0, 10);

/** Opening Balance + opening date inputs (create form and set-once dialog). */
function OpeningBalanceFields({
  openingBalance,
  setOpeningBalance,
  openingDate,
  setOpeningDate,
}: {
  openingBalance: string;
  setOpeningBalance: (v: string) => void;
  openingDate: string;
  setOpeningDate: (v: string) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label className="text-sm font-medium text-slate-700">
          Opening Balance <span className="text-rose-500">*</span>
        </Label>
        <Input
          type="number"
          min={0}
          step="0.01"
          value={openingBalance}
          onChange={(e) => setOpeningBalance(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label className="text-sm font-medium text-slate-700">
          Opening date <span className="text-rose-500">*</span>
        </Label>
        <DateInput
          max={today()}
          value={openingDate}
          onChange={(e) => setOpeningDate(e.target.value)}
        />
      </div>
    </div>
  );
}

const openingValid = (balance: string, date: string) =>
  balance.trim() !== "" && Number(balance) >= 0 && !!date;

export function AccountList() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AccountRow | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [type, setType] = useState<AccountRow["type"]>("BANK");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [openingDate, setOpeningDate] = useState(today());
  const [openingFor, setOpeningFor] = useState<AccountRow | null>(null);

  const { data: accounts = [], isLoading, error } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: async () => {
      const res = await apiFetch<AccountRow[]>(
        "/api/v1/admin/financial/accounts?includeInactive=true",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
    queryClient.invalidateQueries({ queryKey: ACTIVE_CASH_AND_BANK_QUERY_KEY });
  };

  const resetForm = () => {
    setEditing(null);
    setName("");
    setCode("");
    setType("BANK");
    setBankName("");
    setAccountNumber("");
    setOpeningBalance("0");
    setOpeningDate(today());
  };

  const openCreate = () => {
    resetForm();
    setOpen(true);
  };

  const openEdit = (row: AccountRow) => {
    setEditing(row);
    setName(row.name);
    setCode(row.code || "");
    setType(row.type);
    setBankName(row.bankName || "");
    setAccountNumber(row.accountNumber || "");
    setOpen(true);
  };

  const openSetOpening = (row: AccountRow) => {
    setOpeningBalance("0");
    setOpeningDate(today());
    setOpeningFor(row);
  };

  const columns = useMemo(() => getAccountColumns(openEdit, openSetOpening), []);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const details = { name, code: code || undefined, type, bankName, accountNumber };
      const res = editing
        ? await apiFetch(`/api/v1/admin/financial/accounts/${editing.id}`, {
            method: "PUT",
            body: JSON.stringify(details),
          })
        : await apiFetch("/api/v1/admin/financial/accounts", {
            method: "POST",
            body: JSON.stringify({
              ...details,
              openingBalance: Number(openingBalance),
              openingDate,
            }),
          });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: () => {
      adminToast({
        title: editing ? "Cash & Bank Account updated" : "Cash & Bank Account created",
      });
      refresh();
      setOpen(false);
      resetForm();
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const openingMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/v1/admin/financial/accounts/${openingFor!.id}/opening-balance`,
        {
          method: "POST",
          body: JSON.stringify({ openingBalance: Number(openingBalance), openingDate }),
        },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: () => {
      adminToast({ title: "Opening Balance set" });
      refresh();
      setOpeningFor(null);
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const active = accounts.filter((a) => a.isActive);
  const sumOf = (kind: AccountRow["type"]) =>
    active.filter((a) => a.type === kind).reduce((t, a) => t + a.balance, 0);
  const countOf = (kind: AccountRow["type"]) => active.filter((a) => a.type === kind).length;
  const total = active.reduce((t, a) => t + a.balance, 0);

  if (error) {
    return (
      <Card>
        <ErrorState message={`Error loading Cash & Bank Accounts: ${(error as Error).message}`} />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<Wallet />}
        breadcrumbs={[{ label: "Financial" }, { label: "Cash & Bank" }]}
        title="Cash & Bank"
        description={
          <span className="block max-w-2xl">
            Where the company holds money — cash boxes, mobile-money wallets (EVC, eDahab) and bank accounts. Each
            starts from its Opening Balance; after that, balances change only through payments, expenses, payroll,
            owner payouts and top-ups, deposit refunds and transfers.
          </span>
        }
        actions={
          <Button size="sm" onClick={openCreate}>
            <PlusIcon className="h-4 w-4" />
            Add Cash &amp; Bank Account
          </Button>
        }
      />

      <KpiGrid>
        <KpiCard
          label="Total held"
          icon={<Wallet />}
          tone="brand"
          loading={isLoading}
          value={formatMoney(total)}
          sub={`across ${active.length} active account${active.length === 1 ? "" : "s"}`}
        />
        <KpiCard
          label="Cash"
          icon={<Banknote />}
          loading={isLoading}
          value={formatMoney(sumOf("CASH"))}
          sub={`${countOf("CASH")} cash box${countOf("CASH") === 1 ? "" : "es"}`}
        />
        <KpiCard
          label="Mobile money"
          icon={<Smartphone />}
          loading={isLoading}
          value={formatMoney(sumOf("MOBILE_MONEY"))}
          sub={`${countOf("MOBILE_MONEY")} wallet${countOf("MOBILE_MONEY") === 1 ? "" : "s"}`}
        />
        <KpiCard
          label="Bank"
          icon={<Landmark />}
          loading={isLoading}
          value={formatMoney(sumOf("BANK"))}
          sub={`${countOf("BANK")} bank account${countOf("BANK") === 1 ? "" : "s"}`}
        />
      </KpiGrid>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : accounts.length === 0 ? (
          <EmptyState
            icon={<Wallet />}
            title="No Cash & Bank Accounts yet"
            body="Add your cash box, mobile-money wallet or bank account to track balances and transfers."
            action={
              <Button size="sm" onClick={openCreate}>
                <PlusIcon className="h-4 w-4" />
                Add first Cash &amp; Bank Account
              </Button>
            }
          />
        ) : (
          <div className="p-2 sm:p-3">
            <DataTable
              columns={columns}
              data={accounts}
              searchColumn="name"
              filterColumn="isActive"
              filterOptions={filterOptions}
              filterTitle="Status"
              variant="clean"
            />
          </div>
        )}
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <FormDialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit Cash & Bank Account" : "New Cash & Bank Account"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Name <span className="text-rose-500">*</span>
              </Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Code</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">Kind</Label>
              <Select
                value={type}
                onValueChange={(v) => setType(v as AccountRow["type"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONEY_ACCOUNT_KIND_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                  {!MONEY_ACCOUNT_KIND_OPTIONS.some((o) => o.value === type) && (
                    <SelectItem value={type}>{ACCOUNT_TYPE_LABELS[type]}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Bank or provider
              </Label>
              <Input value={bankName} onChange={(e) => setBankName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700">
                Account / wallet number
              </Label>
              <Input
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
              />
            </div>
            {!editing && (
              <div className="space-y-1.5">
                <OpeningBalanceFields
                  openingBalance={openingBalance}
                  setOpeningBalance={setOpeningBalance}
                  openingDate={openingDate}
                  setOpeningDate={setOpeningDate}
                />
                <p className="text-xs text-slate-500">
                  What the account held on that date. It is the first line of
                  its statement and cannot be changed later.
                </p>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={
                  !name.trim() ||
                  (!editing && !openingValid(openingBalance, openingDate)) ||
                  saveMutation.isPending
                }
                onClick={() => saveMutation.mutate()}
              >
                {editing ? "Update" : "Create"}
              </Button>
            </div>
          </div>
        </FormDialogContent>
      </Dialog>

      <Dialog open={!!openingFor} onOpenChange={(v) => !v && setOpeningFor(null)}>
        <FormDialogContent>
          <DialogHeader>
            <DialogTitle>Set Opening Balance — {openingFor?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-slate-500">
              What this account held on its opening date, on or before its first
              transaction. Its history is kept and runs on from the Opening
              Balance. This can be set only once.
            </p>
            <OpeningBalanceFields
              openingBalance={openingBalance}
              setOpeningBalance={setOpeningBalance}
              openingDate={openingDate}
              setOpeningDate={setOpeningDate}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpeningFor(null)}>
                Cancel
              </Button>
              <Button
                disabled={
                  !openingValid(openingBalance, openingDate) || openingMutation.isPending
                }
                onClick={() => openingMutation.mutate()}
              >
                Set Opening Balance
              </Button>
            </div>
          </div>
        </FormDialogContent>
      </Dialog>
    </div>
  );
}
