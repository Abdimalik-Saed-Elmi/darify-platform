"use client";

import { useEffect, useState } from "react";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  CircleDollarSign,
  FileText,
  Home,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Receipt,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusPill } from "@/components/ui/data-table-cells";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { ownerInvoiceMoney } from "@/lib/owner-invoices";
import { usePortal } from "@/lib/portal";
import { StatCard } from "../../financial/_components/StatCard";
import { BulkAssignUnitsDialog } from "../_components/BulkAssignUnitsDialog";
import { OwnerOverviewTab } from "./_components/OwnerOverviewTab";
import { OwnerUnitsTab } from "./_components/OwnerUnitsTab";
import { OwnerLedgerTab } from "./_components/OwnerLedgerTab";
import { OwnerInvoicesTable } from "../../financial/owner-invoices/_components/OwnerInvoicesTable";
import { OwnerInvoicePaymentsTable } from "../../financial/owner-invoices/_components/OwnerInvoicePaymentsTable";
import {
  PROFILE_TABS,
  ownerProfileKey,
  parseProfileTab,
  type OwnerSummary,
  type ProfileTab,
} from "./_components/types";
import {
  ACTIVE_CASH_AND_BANK_QUERY_KEY,
  CashAndBankAccountSelect,
} from "../../financial/_components/CashAndBankAccountSelect";

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?"
  );
}

export default function OwnerProfilePage() {
  const params = useParams();
  const ownerId = params?.id as string;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  // Owner top-ups and payouts are for administrators; the server refuses anyone else.
  const canMoveOwnerMoney = usePortal().kind === "admin";

  const tab = parseProfileTab(searchParams.get("tab"));
  const [unitsBuildingId, setUnitsBuildingId] = useState<string | undefined>();

  const [topUpOpen, setTopUpOpen] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [note, setNote] = useState("");
  const [assignUnitsOpen, setAssignUnitsOpen] = useState(false);

  const setTab = (next: ProfileTab) => {
    const sp = new URLSearchParams(searchParams.toString());
    if (next === "overview") sp.delete("tab");
    else sp.set("tab", next);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const { data: summary, isLoading, error } = useQuery({
    queryKey: ownerProfileKey(ownerId, "summary"),
    queryFn: async () => {
      const res = await apiFetch<OwnerSummary>(
        `/api/v1/admin/owners/${ownerId}/summary`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load owner");
      }
      return res.data;
    },
    enabled: !!ownerId,
  });

  useEffect(() => {
    if (!topUpOpen && !payoutOpen) {
      setAmount("");
      setAccountId("");
      setNote("");
    }
  }, [topUpOpen, payoutOpen]);

  const moneyMutation = useMutation({
    mutationFn: async (kind: "top-up" | "payout") => {
      const res = await apiFetch(`/api/v1/admin/owners/${ownerId}/${kind}`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(amount),
          accountId,
          note: note.trim() || undefined,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: (_d, kind) => {
      adminToast({
        title: kind === "top-up" ? "Owner top-up recorded" : "Owner payout recorded",
      });
      queryClient.invalidateQueries({ queryKey: ownerProfileKey(ownerId) });
      queryClient.invalidateQueries({ queryKey: ["owner-payments"] });
      queryClient.invalidateQueries({ queryKey: ACTIVE_CASH_AND_BANK_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      setTopUpOpen(false);
      setPayoutOpen(false);
    },
    onError: (e: Error) =>
      adminToast({
        title: "Action failed",
        description: e.message,
        variant: "destructive",
      }),
  });

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
      </main>
    );
  }

  if (error || !summary) {
    return (
      <main className="min-h-screen bg-slate-50 p-4 sm:p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {(error as Error)?.message || "Owner not found"}
        </div>
      </main>
    );
  }

  const { owner, balance, units, serviceCharge } = summary;
  const occupied = units.rented + units.ownerOccupied;

  return (
    <main className="min-h-screen bg-slate-50 pb-16">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
            <Link
              href="/dashboard/admin/owners"
              aria-label="Back to owners"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-base font-semibold text-white sm:flex">
              {initials(owner.name)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-bold tracking-tight text-slate-900">
                  {owner.name}
                </h1>
                <StatusPill
                  label={owner.isActive ? "Active" : "Inactive"}
                  tone={
                    owner.isActive
                      ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15"
                      : "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15"
                  }
                />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
                {owner.phone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    {owner.phone}
                  </span>
                )}
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">{owner.email}</span>
                </span>
                <span
                  className="font-mono text-xs text-slate-400"
                  title={owner.id}
                >
                  ID {owner.id.slice(-8).toUpperCase()}
                </span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
            <Button
              type="button"
              className="bg-slate-900 text-white hover:bg-slate-800"
              onClick={() => setAssignUnitsOpen(true)}
            >
              <UserPlus className="mr-1.5 h-4 w-4" />
              Assign units
            </Button>
            <Button asChild variant="outline" className="border-slate-200">
              <Link href={`/dashboard/admin/owners/${ownerId}/edit`}>
                <Pencil className="mr-1.5 h-4 w-4" />
                Edit
              </Link>
            </Button>
            {canMoveOwnerMoney ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="border-slate-200"
                  onClick={() => setTopUpOpen(true)}
                >
                  <ArrowDownToLine className="mr-1.5 h-4 w-4" />
                  Owner top-up
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="border-slate-200"
                  onClick={() => setPayoutOpen(true)}
                >
                  <ArrowUpFromLine className="mr-1.5 h-4 w-4" />
                  Owner payout
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* Stat cards */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <StatCard
            label="Units owned"
            value={units.total}
            sub={`${summary.buildings.length} building${summary.buildings.length === 1 ? "" : "s"}`}
            icon={Home}
            tone="default"
          />
          <StatCard
            label="Occupied / Vacant"
            value={`${occupied} / ${units.vacant}`}
            sub={`${units.rented} rented · ${units.ownerOccupied} owner-occ.`}
            icon={Users}
            tone="rent"
          />
          <StatCard
            label="Ledger balance"
            value={ownerInvoiceMoney(balance)}
            sub="Owner Ledger"
            icon={Wallet}
            tone={balance == null ? "default" : balance < 0 ? "overdue" : "collected"}
          />
          <StatCard
            label="Service charge due"
            value={ownerInvoiceMoney(serviceCharge.outstanding)}
            sub={`${serviceCharge.openInvoices ?? 0} unpaid · ${formatMoney(serviceCharge.monthlyTotal)}/mo`}
            icon={Receipt}
            tone="outstanding"
          />
          <StatCard
            label="Paid this year"
            value={ownerInvoiceMoney(serviceCharge.paidThisYear)}
            sub="Owner invoice payments"
            icon={CircleDollarSign}
            tone="paid"
          />
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(parseProfileTab(v))} className="gap-4">
          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <TabsList className="h-10 w-max border border-slate-200 bg-white shadow-sm">
              {PROFILE_TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value} className="group px-3">
                  {t.label}
                  {t.value === "units" && (
                    <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold tabular-nums text-slate-600 group-data-[state=active]:bg-white/20">
                      {units.total}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <TabsContent value="overview">
            <OwnerOverviewTab
              summary={summary}
              onAssignUnits={() => setAssignUnitsOpen(true)}
              onOpenBuilding={(buildingId) => {
                setUnitsBuildingId(buildingId);
                setTab("units");
              }}
            />
          </TabsContent>

          <TabsContent value="units">
            <OwnerUnitsTab
              key={unitsBuildingId ?? "_all"}
              ownerId={ownerId}
              ownerName={owner.name}
              buildings={summary.buildings}
              initialBuildingId={unitsBuildingId}
              onAssignUnits={() => setAssignUnitsOpen(true)}
            />
          </TabsContent>

          <TabsContent value="invoices">
            <OwnerInvoicesTable
              filters={{ ownerId }}
              hideOwner
              title="Owner invoices"
              description={`Monthly owner service charge invoices issued to ${owner.name}.`}
              actions={
                <Button asChild size="sm" className="bg-slate-900 text-white hover:bg-slate-800">
                  <Link href={`/dashboard/admin/financial/owner-invoices/new?ownerId=${ownerId}`}>
                    <FileText className="mr-1.5 h-4 w-4" />
                    New owner invoice
                  </Link>
                </Button>
              }
            />
          </TabsContent>

          <TabsContent value="payments">
            <OwnerInvoicePaymentsTable
              ownerId={ownerId}
              hideOwner
              title="Owner invoice payments"
              description="Payments settling this owner's invoices — into a Cash & Bank Account or from the owner ledger balance."
            />
          </TabsContent>

          <TabsContent value="ledger">
            <OwnerLedgerTab ownerId={ownerId} />
          </TabsContent>
        </Tabs>
      </div>

      <MoneyDialog
        open={topUpOpen}
        onOpenChange={setTopUpOpen}
        title="Owner top-up"
        description="Money the owner puts into their owner ledger, e.g. to cover repairs. It lands in the Cash & Bank Account you choose."
        amount={amount}
        setAmount={setAmount}
        accountLabel="Received into"
        accountId={accountId}
        setAccountId={setAccountId}
        note={note}
        setNote={setNote}
        pending={moneyMutation.isPending}
        onConfirm={() => moneyMutation.mutate("top-up")}
        confirmLabel="Record owner top-up"
      />
      <MoneyDialog
        open={payoutOpen}
        onOpenChange={setPayoutOpen}
        title="Owner payout"
        description={`Money the company pays out to the owner from their owner ledger. It leaves the Cash & Bank Account you choose. Current balance: ${ownerInvoiceMoney(balance)}.`}
        amount={amount}
        setAmount={setAmount}
        accountLabel="Paid from"
        accountId={accountId}
        setAccountId={setAccountId}
        note={note}
        setNote={setNote}
        pending={moneyMutation.isPending}
        onConfirm={() => moneyMutation.mutate("payout")}
        confirmLabel="Record owner payout"
      />

      <BulkAssignUnitsDialog
        open={assignUnitsOpen}
        onOpenChange={setAssignUnitsOpen}
        ownerId={ownerId}
        ownerName={owner.name}
      />
    </main>
  );
}

function MoneyDialog({
  open,
  onOpenChange,
  title,
  description,
  amount,
  setAmount,
  accountLabel,
  accountId,
  setAccountId,
  note,
  setNote,
  pending,
  onConfirm,
  confirmLabel,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description: string;
  amount: string;
  setAmount: (v: string) => void;
  accountLabel: string;
  accountId: string;
  setAccountId: (v: string) => void;
  note: string;
  setNote: (v: string) => void;
  pending: boolean;
  onConfirm: () => void;
  confirmLabel: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-slate-500">{description}</p>
        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label>Amount</Label>
            <Input
              type="number"
              inputMode="decimal"
              min={0.01}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="border-slate-200"
            />
          </div>
          <div className="space-y-1.5">
            <Label>
              {accountLabel} <span className="text-red-500">*</span>
            </Label>
            <CashAndBankAccountSelect value={accountId} onValueChange={setAccountId} />
          </div>
          <div className="space-y-1.5">
            <Label>Note (optional)</Label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="border-slate-200"
              rows={2}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={pending || !(Number(amount) > 0) || !accountId}
            onClick={onConfirm}
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
