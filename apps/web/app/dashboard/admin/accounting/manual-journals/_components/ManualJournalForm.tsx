"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@/lib/portal-nav";
import Link from "@/lib/portal-link";
import { CheckCircle2, Info, Loader2, Plus, Trash2 } from "lucide-react";
import { formatMoney } from "@/lib/money";
import { adminToast } from "@/lib/admin-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { cn } from "@/lib/utils";
import { AccountingShell, BooksNotStartedNotice } from "../../_components/AccountingShell";
import {
  ACCOUNTING_KEYS,
  accountingGet,
  accountingSend,
  KIND_LABEL,
  toDateInput,
  type BooksSettings,
  type PostableAccount,
} from "../../_components/accounting-api";
import { DateInput } from "@/components/ui/date-input";

type Row = { key: number; ledgerAccountId: string; debit: string; credit: string; memo: string };

let nextKey = 1;
const blankRow = (): Row => ({ key: nextKey++, ledgerAccountId: "", debit: "", credit: "", memo: "" });

const cents = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

/**
 * An admin's Manual Journal: a dated, balanced entry with a memo, for what the
 * system does not record itself (a loan received, capital put in…).
 */
export function ManualJournalForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(toDateInput(new Date()));
  const [memo, setMemo] = useState("");
  const [rows, setRows] = useState<Row[]>([blankRow(), blankRow()]);

  const { data: accounts, isLoading } = useQuery({
    queryKey: ACCOUNTING_KEYS.postable,
    queryFn: () => accountingGet<PostableAccount[]>("/ledger-accounts"),
  });
  const { data: settings } = useQuery({
    queryKey: ACCOUNTING_KEYS.settings,
    queryFn: () => accountingGet<BooksSettings>("/settings"),
  });

  const byId = useMemo(() => new Map((accounts ?? []).map((a) => [a.id, a])), [accounts]);
  const options = useMemo(
    () =>
      (accounts ?? []).map((a) => ({
        value: a.id,
        label: `${a.code ? `${a.code} · ` : ""}${a.name}`,
        keywords: `${KIND_LABEL[a.kind]} ${a.cashAndBankAccountId ? "cash bank" : ""}`,
      })),
    [accounts],
  );

  const totalDebit = rows.reduce((s, r) => s + cents(r.debit), 0);
  const totalCredit = rows.reduce((s, r) => s + cents(r.credit), 0);
  const difference = totalDebit - totalCredit;
  const filled = rows.filter((r) => r.ledgerAccountId && (cents(r.debit) || cents(r.credit)));
  const missingAccount = rows.some((r) => !r.ledgerAccountId && (cents(r.debit) || cents(r.credit)));
  const balanced = totalDebit > 0 && difference === 0;
  const canPost = balanced && filled.length >= 2 && !missingAccount && memo.trim() !== "" && !!date;
  const touchesCash = filled.some((r) => byId.get(r.ledgerAccountId)?.cashAndBankAccountId);

  const update = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const mutation = useMutation({
    mutationFn: () =>
      accountingSend("/manual-journals", "POST", {
        date,
        memo: memo.trim(),
        lines: filled.map((r) => ({
          ledgerAccountId: r.ledgerAccountId,
          debit: cents(r.debit) / 100,
          credit: cents(r.credit) / 100,
          memo: r.memo.trim() || undefined,
        })),
      }),
    onSuccess: async () => {
      adminToast({ title: "Manual Journal posted" });
      await queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
      await queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      router.push("/dashboard/admin/accounting/manual-journals");
    },
    onError: (e) =>
      adminToast({ title: "Could not post", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <AccountingShell
      title="New Manual Journal"
      subtitle="For what the system does not record itself, such as a loan received or capital put in. Debits must equal credits."
    >
      {settings && !settings.booksStartDate ? <BooksNotStartedNotice /> : null}
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (canPost) mutation.mutate();
        }}
      >
        <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-[180px_1fr] md:p-5">
          <div className="space-y-1.5">
            <Label htmlFor="mj-date">Date <span className="text-rose-500">*</span></Label>
            <DateInput id="mj-date" value={date} max={toDateInput(new Date())} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mj-memo">Memo <span className="text-rose-500">*</span></Label>
            <Textarea
              id="mj-memo"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              rows={2}
              className="resize-none"
              placeholder="e.g. Loan received from Salaam Bank, 12 months"
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_1px_3px_rgba(15,23,42,0.06)]">
          <div className="hidden grid-cols-[minmax(0,1fr)_140px_140px_minmax(0,0.7fr)_40px] gap-3 border-b border-slate-100 bg-slate-50/95 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 md:grid">
            <span>Account</span>
            <span className="text-right">Debit</span>
            <span className="text-right">Credit</span>
            <span>Line note</span>
            <span />
          </div>
          {isLoading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {rows.map((row, index) => {
                const account = byId.get(row.ledgerAccountId);
                return (
                  <li
                    key={row.key}
                    className="grid grid-cols-2 gap-3 px-4 py-3 animate-in fade-in-0 slide-in-from-top-1 duration-200 md:grid-cols-[minmax(0,1fr)_140px_140px_minmax(0,0.7fr)_40px] md:items-start"
                  >
                    <div className="col-span-2 space-y-1 md:col-span-1">
                      <Label className="text-xs text-slate-500 md:sr-only">Account {index + 1}</Label>
                      <SearchableSelect
                        value={row.ledgerAccountId}
                        onValueChange={(v) => update(row.key, { ledgerAccountId: v })}
                        options={options}
                        placeholder="Choose account"
                        searchPlaceholder="Search accounts…"
                        emptyText="No account found."
                      />
                      {account ? (
                        <p className="text-[11px] text-slate-400">
                          {KIND_LABEL[account.kind]}
                          {account.cashAndBankAccountId ? " · moves this Cash & Bank Account too" : ""}
                        </p>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-500 md:sr-only">Debit</Label>
                      <Input
                        inputMode="decimal"
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.debit}
                        onChange={(e) => update(row.key, { debit: e.target.value, credit: e.target.value ? "" : row.credit })}
                        className="text-right tabular-nums"
                        placeholder="0.00"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-500 md:sr-only">Credit</Label>
                      <Input
                        inputMode="decimal"
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.credit}
                        onChange={(e) => update(row.key, { credit: e.target.value, debit: e.target.value ? "" : row.debit })}
                        className="text-right tabular-nums"
                        placeholder="0.00"
                      />
                    </div>
                    <Input
                      value={row.memo}
                      onChange={(e) => update(row.key, { memo: e.target.value })}
                      placeholder="Optional"
                      className="col-span-2 md:col-span-1"
                      aria-label={`Note for line ${index + 1}`}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="col-span-2 h-9 w-full text-slate-400 hover:text-rose-600 md:col-span-1 md:w-9"
                      disabled={rows.length <= 2}
                      onClick={() => setRows((rs) => rs.filter((r) => r.key !== row.key))}
                      aria-label={`Remove line ${index + 1}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t border-slate-100 px-4 py-2.5">
            <Button type="button" variant="ghost" size="sm" onClick={() => setRows((rs) => [...rs, blankRow()])}>
              <Plus className="mr-1.5 h-4 w-4" /> Add line
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-sm md:grid-cols-[minmax(0,1fr)_140px_140px_minmax(0,0.7fr)_40px]">
            <div className="col-span-2 flex items-center gap-2 md:col-span-1">
              {balanced ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" /> Balanced
                </span>
              ) : (
                <span className={cn("font-medium", difference === 0 ? "text-slate-500" : "text-amber-700")}>
                  {difference === 0 ? "Enter amounts" : `Out by ${formatMoney(Math.abs(difference) / 100)}`}
                </span>
              )}
            </div>
            <span className="text-right font-semibold tabular-nums text-slate-900">
              {formatMoney(totalDebit / 100)}
            </span>
            <span className="text-right font-semibold tabular-nums text-slate-900">
              {formatMoney(totalCredit / 100)}
            </span>
          </div>
        </section>

        {touchesCash ? (
          <p className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            Lines on a Cash &amp; Bank account also move that account&apos;s balance, so the two keep agreeing.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!canPost || mutation.isPending}>
            {mutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Posting…</> : "Post Manual Journal"}
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link href="/dashboard/admin/accounting/manual-journals">Cancel</Link>
          </Button>
          {missingAccount ? <span className="text-sm text-amber-700">Choose an account on every line with an amount.</span> : null}
        </div>
      </form>
    </AccountingShell>
  );
}
