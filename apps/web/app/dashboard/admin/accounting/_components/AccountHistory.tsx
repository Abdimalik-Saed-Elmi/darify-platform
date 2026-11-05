"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { ArrowUpRight, Loader2, NotebookText, RotateCcw } from "lucide-react";
import { adminToast } from "@/lib/admin-toast";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatMoney } from "@/lib/money";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  FormDialogContent,
  SkeletonBar,
  SkeletonRows,
  StatusPill,
  fieldCls,
  num,
  surface,
  td,
  th,
  tr,
} from "@/components/business-kit";
import {
  ACCOUNTING_KEYS,
  accountingGet,
  accountingSend,
  fmtDay,
  KIND_LABEL,
  manualJournalNo,
  sourceHref,
  sourceLabel,
  type AccountHistory as AccountHistoryData,
} from "./accounting-api";
import { TenantReceivablePanel } from "./TenantReceivablePanel";
import { DateInput } from "@/components/ui/date-input";

const money = (n: number) => formatMoney(n);

/**
 * Every line on one Ledger Account with its running balance, oldest first.
 * Each line links back to the record that made it. Used in the chart's detail
 * dialog and on the account's own page.
 */
export function AccountHistory({ ledgerAccountId, compact = false }: { ledgerAccountId: string; compact?: boolean }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ACCOUNTING_KEYS.history(ledgerAccountId, from, to),
    queryFn: () => {
      const q = new URLSearchParams();
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      const qs = q.toString();
      return accountingGet<AccountHistoryData>(
        `/ledger-accounts/${ledgerAccountId}/history${qs ? `?${qs}` : ""}`,
      );
    },
  });

  return (
    <div className="space-y-4">
      {data ? <HistoryHeader data={data} /> : <HeaderSkeleton />}
      {data?.account.systemKey === "RENT_RECEIVABLE" ? (
        <TenantReceivablePanel />
      ) : data?.parties?.rows.length ? (
        <PartiesTable parties={data.parties} />
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="history-from" className="text-xs text-slate-500">From</Label>
          <DateInput id="history-from" value={from} onChange={(e) => setFrom(e.target.value)} className={cn(fieldCls, "w-40")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="history-to" className="text-xs text-slate-500">To</Label>
          <DateInput id="history-to" value={to} onChange={(e) => setTo(e.target.value)} className={cn(fieldCls, "w-40")} />
        </div>
        {(from || to) && (
          <Button variant="ghost" size="sm" className="h-9 text-slate-600" onClick={() => { setFrom(""); setTo(""); }}>
            <RotateCcw className="h-3.5 w-3.5" /> All dates
          </Button>
        )}
      </div>

      {error ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          {error instanceof Error ? error.message : "Could not load the history"}
        </p>
      ) : isLoading || !data ? (
        <div className={cn(surface, "overflow-hidden")}>
          <table className="w-full text-sm">
            <tbody aria-busy>
              <SkeletonRows rows={6} cols={5} widths={["w-20", "w-48", "w-16 ml-auto", "w-16 ml-auto", "w-20 ml-auto"]} />
            </tbody>
          </table>
        </div>
      ) : (
        <HistoryTable data={data} compact={compact} />
      )}
    </div>
  );
}

/** The account Owner by Owner, or Supplier by Supplier, each with a link to their profile. */
function PartiesTable({ parties }: { parties: NonNullable<AccountHistoryData["parties"]> }) {
  const label = parties.by === "OWNER" ? "Owner" : parties.by === "SUPPLIER" ? "Supplier" : "Tenant";
  const total = parties.rows.reduce((s, r) => s + Math.round(r.balance * 100), 0) / 100;
  return (
    <div className={cn(surface, "overflow-hidden")}>
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
        <h3 className="text-sm font-semibold text-slate-900">By {label.toLowerCase()}</h3>
        <span className="text-xs text-slate-500">
          {parties.rows.length} {label.toLowerCase()}
          {parties.rows.length === 1 ? "" : "s"}
        </span>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={th}>{label}</th>
            <th className={cn(th, "text-right")}>Entries</th>
            <th className={cn(th, "text-right")}>Balance</th>
          </tr>
        </thead>
        <tbody>
          {parties.rows.map((r) => (
            <tr key={r.id ?? "none"} className={tr}>
              <td className={td}>
                {r.href ? (
                  <Link href={r.href} className="inline-flex items-center gap-1 font-medium text-slate-900 hover:text-primary hover:underline">
                    {r.name} <ArrowUpRight className="h-3 w-3 text-slate-400" />
                  </Link>
                ) : (
                  <span className="text-slate-500">{r.name}</span>
                )}
                {r.detail ? <span className="block text-xs text-slate-500">{r.detail}</span> : null}
              </td>
              <td className={cn(td, num, "text-slate-500")}>{r.lines}</td>
              <td className={cn(td, num, "font-medium", r.balance ? "text-slate-900" : "text-slate-400")}>{money(r.balance)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-200 bg-slate-50/80">
            <td className={cn(td, "font-semibold text-slate-900")} colSpan={2}>
              Total
            </td>
            <td className={cn(td, num, "font-semibold text-slate-900")}>{money(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function HeaderSkeleton() {
  return (
    <div className={cn(surface, "flex items-start justify-between gap-3 p-4")} aria-busy>
      <div className="space-y-2">
        <SkeletonBar className="h-5 w-48" />
        <SkeletonBar className="h-3 w-64" />
      </div>
      <div className="space-y-2">
        <SkeletonBar className="ml-auto h-3 w-14" />
        <SkeletonBar className="h-6 w-28" />
      </div>
    </div>
  );
}

function HistoryHeader({ data }: { data: AccountHistoryData }) {
  const { account } = data;
  const opening = data.accountOpening;
  const [editing, setEditing] = useState(false);
  const balanceSheet = account.kind === "ASSET" || account.kind === "LIABILITY" || account.kind === "EQUITY";
  return (
    <div className={cn(surface, "p-4")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {account.code ? <span className="font-mono text-xs text-slate-400">{account.code}</span> : null}
            <h2 className="truncate font-sans text-base font-semibold text-slate-900">{account.name}</h2>
            <StatusPill tone="neutral" dot={false}>{KIND_LABEL[account.kind]}</StatusPill>
            {account.isBuiltIn ? <StatusPill tone="neutral" dot={false}>Built-in</StatusPill> : null}
          </div>
          <p className="mt-1 text-xs text-slate-500">Connected to: {account.connectedTo}</p>
        </div>
        <div className="text-right">
          <p className="text-xs font-medium text-slate-500">Balance</p>
          <p className="text-xl font-semibold tracking-tight tabular-nums text-slate-900">{money(data.closingBalance)}</p>
        </div>
      </div>

      {opening && balanceSheet ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="text-slate-500">Opening balance</span>
            <b className="tabular-nums text-slate-900">{money(opening.amount)}</b>
            {opening.date ? <span className="text-xs text-slate-400">on {fmtDay(opening.date)}</span> : null}
            <span className="text-slate-300">+</span>
            <span className="text-slate-500">From records</span>
            <b className="tabular-nums text-slate-900">{money(Math.round((data.closingBalance - opening.amount) * 100) / 100)}</b>
            <span className="text-slate-300">=</span>
            <b className="tabular-nums text-slate-900">{money(data.closingBalance)}</b>
          </div>
          {opening.editable ? (
            <Button variant="outline" size="sm" className="h-8 border-slate-300 bg-white" onClick={() => setEditing(true)}>
              {opening.amount ? "Change opening balance" : "Set opening balance"}
            </Button>
          ) : opening.cashAndBankAccountId ? (
            <Button variant="outline" size="sm" className="h-8 border-slate-300 bg-white" asChild>
              <Link href="/dashboard/admin/financial/accounts">
                Set it on the Cash &amp; Bank Account <ArrowUpRight className="h-3 w-3" />
              </Link>
            </Button>
          ) : (
            <span className="max-w-sm text-right text-[11px] text-slate-400">{opening.why}</span>
          )}
        </div>
      ) : null}
      {opening?.editable ? (
        <OpeningDialog open={editing} onClose={() => setEditing(false)} ledgerAccountId={account.id} name={account.name} current={opening.amount} date={opening.date} />
      ) : null}
    </div>
  );
}

/** Set, change or clear (0) an account's opening balance — posted on the System Start Date. */
function OpeningDialog({
  open,
  onClose,
  ledgerAccountId,
  name,
  current,
  date,
}: {
  open: boolean;
  onClose: () => void;
  ledgerAccountId: string;
  name: string;
  current: number;
  date: string | null;
}) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  useEffect(() => {
    if (open) setAmount(current ? String(current) : "");
  }, [open, current]);
  const value = amount.trim() === "" ? 0 : Number(amount);
  const save = useMutation({
    mutationFn: () => accountingSend(`/ledger-accounts/${ledgerAccountId}/opening`, "PUT", { amount: value }),
    onSuccess: async () => {
      adminToast({ title: "Opening balance saved", description: `${name}: ${money(value)}` });
      onClose();
      await queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
    },
    onError: (e) => adminToast({ title: "Could not save", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Opening balance — {name}</DialogTitle>
          <DialogDescription>
            What this account held on {date ? fmtDay(date) : "the System Start Date"}, before any record in the system. It is posted on that day against
            Opening Balances, and the account&apos;s balance becomes this plus everything recorded since. Enter 0 to clear it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="opening-amount">Amount</Label>
          <Input
            id="opening-amount"
            type="number"
            step="0.01"
            inputMode="decimal"
            className={cn(fieldCls, "tabular-nums")}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            autoFocus
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !Number.isFinite(value)}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save opening balance
          </Button>
        </DialogFooter>
      </FormDialogContent>
    </Dialog>
  );
}

function HistoryTable({ data, compact }: { data: AccountHistoryData; compact: boolean }) {
  if (data.lines.length === 0 && data.openingBalance === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-white">
        <EmptyState
          icon={<NotebookText />}
          title="No entries yet"
          body="Lines appear here as events post to this account."
        />
      </div>
    );
  }
  return (
    <div className={cn(surface, "overflow-hidden")}>
      <div className={cn("scroll-nice overflow-x-auto", !compact && "max-h-[70vh] overflow-y-auto")}>
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr>
              <th className={th}>Date</th>
              <th className={th}>Description</th>
              <th className={cn(th, "text-right")}>Debit</th>
              <th className={cn(th, "text-right")}>Credit</th>
              <th className={cn(th, "text-right")}>Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-100 bg-slate-50/50 text-slate-500">
              <td className={td} />
              <td className={cn(td, "italic text-slate-500")}>Opening balance</td>
              <td />
              <td />
              <td className={cn(td, num, "text-slate-600")}>{money(data.openingBalance)}</td>
            </tr>
            {data.lines.map((line) => {
              const href = sourceHref(line);
              return (
                <tr key={line.id} className={cn(tr, line.isReversal && "text-slate-500")}>
                  <td className={cn(td, "whitespace-nowrap text-slate-600")}>{fmtDay(line.date)}</td>
                  <td className={td}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={cn("text-slate-800", compact && "line-clamp-1")}>{line.memo}</span>
                      {line.isReversal ? (
                        <StatusPill tone="warning">Reversal</StatusPill>
                      ) : line.isReversed ? (
                        <StatusPill tone="neutral">Reversed</StatusPill>
                      ) : null}
                    </div>
                    {line.tenant || line.unit || line.party ? (
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-600">
                        {line.tenant ? <span className="font-medium text-slate-700">{line.tenant}</span> : null}
                        {line.tenant && line.unit ? <span className="text-slate-300">·</span> : null}
                        {line.unit ? <span>{line.unit}</span> : null}
                        {(line.tenant || line.unit) && line.party ? <span className="text-slate-300">·</span> : null}
                        {line.party ? <span className="text-slate-500">{line.party}</span> : null}
                      </div>
                    ) : null}
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                      {line.isManual ? manualJournalNo(line.number) : sourceLabel(line.sourceType)}
                      {href ? (
                        <Link href={href} className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
                          View <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      ) : null}
                    </div>
                  </td>
                  <td className={cn(td, num, "whitespace-nowrap text-slate-700")}>
                    {line.debit ? money(line.debit) : ""}
                  </td>
                  <td className={cn(td, num, "whitespace-nowrap text-slate-700")}>
                    {line.credit ? money(line.credit) : ""}
                  </td>
                  <td className={cn(td, num, "whitespace-nowrap font-medium text-slate-900")}>
                    {money(line.runningBalance)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.truncated ? (
        <p className="border-t border-slate-100 bg-slate-50/50 px-4 py-2.5 text-xs text-slate-500">
          Showing the first 2,000 lines. Narrow the dates to see the rest.
        </p>
      ) : null}
    </div>
  );
}
