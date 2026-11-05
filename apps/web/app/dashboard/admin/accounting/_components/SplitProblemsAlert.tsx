"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { AlertOctagon, ArrowUpRight, Loader2, Wand2 } from "lucide-react";
import { formatMoney } from "@/lib/money";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldCls, FormDialogContent } from "@/components/business-kit";
import { ACCOUNTING_KEYS, accountingGet, accountingSend, fmtDay } from "./accounting-api";

const money = (n: number) => formatMoney(n);
type Charges = { RENT: number; SECURITY_DEPOSIT: number; WATER: number; ELECTRICITY: number; WASTE: number };
type Problem = {
  invoiceId: string;
  invoiceNumber: string;
  tenant: string;
  billed: Charges;
  over: { type: keyof Charges; label: string; billed: number; paid: number }[];
  payments: { id: string; receiptNumber: string; paidAt: string; amount: number; split: Charges; gateway: boolean }[];
  suggestion: Record<string, Charges>;
};
const KEYS: { key: keyof Charges; label: string }[] = [
  { key: "RENT", label: "Rent" },
  { key: "SECURITY_DEPOSIT", label: "Security deposit" },
  { key: "WATER", label: "Water" },
  { key: "ELECTRICITY", label: "Electricity" },
  { key: "WASTE", label: "Waste" },
];
const splitText = (s: Charges) =>
  KEYS.filter((k) => s[k.key] > 0)
    .map((k) => `${k.label} ${money(s[k.key])}`)
    .join(" · ") || "—";

/**
 * Payments split so that a charge was paid more than its Invoice billed (e.g.
 * "deposit" chosen twice). Shown as an error — the figures by charge are wrong
 * until fixed — with each Payment's split and a Fix split dialog.
 */
export function SplitProblemsAlert({ className }: { className?: string }) {
  const { data } = useQuery({
    queryKey: ["accounting", "split-problems"],
    queryFn: () => accountingGet<Problem[]>("/split-problems"),
  });
  const [fixing, setFixing] = useState<{ problem: Problem; paymentId: string } | null>(null);
  if (!data?.length) return null;

  return (
    <div className={cn("overflow-hidden rounded-xl border border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/10", className)}>
      <div className="flex items-start gap-3 px-4 py-3">
        <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
            {data.length} invoice{data.length === 1 ? " has" : "s have"} payments split wrongly
          </p>
          <p className="mt-0.5 text-xs text-rose-800/90 dark:text-rose-300">
            A charge was paid more than the invoice billed, so the amounts owed by charge (rent, deposit, utilities) are wrong. The total paid is right — fix
            which charge each payment settled. New payments can no longer be split this way.
          </p>
        </div>
      </div>
      <ul className="divide-y divide-rose-100 border-t border-rose-100 bg-white dark:divide-border dark:border-border dark:bg-card">
        {data.map((p) => (
          <li key={p.invoiceId} className="px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm">
                <Link href={`/dashboard/admin/financial/invoices/${p.invoiceId}`} className="font-semibold text-slate-900 hover:text-primary hover:underline">
                  {p.invoiceNumber} <ArrowUpRight className="inline h-3 w-3 text-slate-400" />
                </Link>{" "}
                <span className="text-slate-500">· {p.tenant}</span>
              </span>
              <span className="text-xs font-medium text-rose-700">
                {p.over.map((o) => `${o.label}: paid ${money(o.paid)} of ${money(o.billed)} billed`).join(" · ")}
              </span>
            </div>
            <table className="mt-2 w-full text-xs">
              <tbody>
                {p.payments.map((pay) => (
                  <tr key={pay.id} className="border-t border-slate-100 first:border-0">
                    <td className="py-1.5 pr-3 font-mono text-slate-700">{pay.receiptNumber}</td>
                    <td className="py-1.5 pr-3 text-slate-500">{fmtDay(pay.paidAt)}</td>
                    <td className="py-1.5 pr-3 tabular-nums text-slate-900">{money(pay.amount)}</td>
                    <td className="py-1.5 pr-3 text-slate-600">{splitText(pay.split)}</td>
                    <td className="py-1.5 text-right">
                      {pay.gateway ? (
                        <span className="text-[11px] text-slate-400">Online payment</span>
                      ) : (
                        <Button size="sm" variant="outline" className="h-7 border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => setFixing({ problem: p, paymentId: pay.id })}>
                          Fix split
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </li>
        ))}
      </ul>
      <FixSplitDialog value={fixing} onClose={() => setFixing(null)} />
    </div>
  );
}

function FixSplitDialog({ value, onClose }: { value: { problem: Problem; paymentId: string } | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const payment = value?.problem.payments.find((p) => p.id === value.paymentId);
  const [parts, setParts] = useState<Record<keyof Charges, string>>({ RENT: "", SECURITY_DEPOSIT: "", WATER: "", ELECTRICITY: "", WASTE: "" });
  useEffect(() => {
    if (!payment) return;
    setParts(Object.fromEntries(KEYS.map((k) => [k.key, String(payment.split[k.key] || "")])) as Record<keyof Charges, string>);
  }, [payment]);
  const amounts = Object.fromEntries(KEYS.map((k) => [k.key, Number(parts[k.key] || 0)])) as Charges;
  const total = Math.round(KEYS.reduce((s, k) => s + (amounts[k.key] || 0), 0) * 100) / 100;
  const diff = payment ? Math.round((payment.amount - total) * 100) / 100 : 0;

  const save = useMutation({
    mutationFn: () => accountingSend(`/payments/${value!.paymentId}/split`, "POST", amounts),
    onSuccess: async () => {
      adminToast({ title: "Payment split fixed", description: "The owner share and the books were redone on the payment's own date." });
      onClose();
      await queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
    },
    onError: (e) => adminToast({ title: "Could not fix the split", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  const suggestion = value ? value.problem.suggestion[value.paymentId] : undefined;
  return (
    <Dialog open={!!value} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Fix the split of {payment?.receiptNumber}</DialogTitle>
          <DialogDescription>
            {payment ? (
              <>
                {money(payment.amount)} paid on {fmtDay(payment.paidAt)} for {value?.problem.invoiceNumber}. Choose which charges it settled; the parts
                must add up to {money(payment.amount)}, and no charge may be paid more than the invoice billed.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        {value ? (
          <div className="space-y-3">
            <div className="grid grid-cols-[1fr_auto_8rem] items-center gap-x-3 gap-y-2 text-sm">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Charge</span>
              <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Billed</span>
              <span className="text-xs font-medium uppercase tracking-wide text-slate-400">This payment</span>
              {KEYS.filter((k) => value.problem.billed[k.key] > 0 || (payment?.split[k.key] ?? 0) > 0).map((k) => (
                <div key={k.key} className="contents">
                  <Label htmlFor={`split-${k.key}`} className="text-slate-700">
                    {k.label}
                  </Label>
                  <span className="text-right tabular-nums text-slate-500">{money(value.problem.billed[k.key])}</span>
                  <Input
                    id={`split-${k.key}`}
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    className={cn(fieldCls, "h-8 text-right tabular-nums")}
                    value={parts[k.key]}
                    onChange={(e) => setParts((p) => ({ ...p, [k.key]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <span className={cn(diff ? "text-rose-600" : "text-emerald-700")}>
                {diff ? `${money(Math.abs(diff))} ${diff > 0 ? "still to place" : "too much"}` : "Adds up to the payment"}
              </span>
              {suggestion ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-primary"
                  onClick={() => setParts(Object.fromEntries(KEYS.map((k) => [k.key, String(suggestion[k.key] || "")])) as Record<keyof Charges, string>)}
                >
                  <Wand2 className="h-3.5 w-3.5" /> Use suggestion
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !!diff}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save split
          </Button>
        </DialogFooter>
      </FormDialogContent>
    </Dialog>
  );
}
