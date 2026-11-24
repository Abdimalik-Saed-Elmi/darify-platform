"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { ChevronDown, NotebookPen, Plus, Undo2 } from "lucide-react";
import { formatMoney } from "@/lib/money";
import { adminToast } from "@/lib/admin-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  EmptyState,
  FormDialogContent,
  SkeletonBar,
  StatusPill,
  num,
  surface,
  td,
  th,
  tr,
} from "@/components/business-kit";
import { cn } from "@/lib/utils";
import { AccountingShell } from "../../_components/AccountingShell";
import {
  ACCOUNTING_KEYS,
  accountingGet,
  accountingSend,
  fmtDay,
  manualJournalNo,
  type ManualJournal,
} from "../../_components/accounting-api";

const PAGE = 25;

export function ManualJournalList() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  // A link from account history ("…/manual-journals#<entryId>") opens that entry.
  useEffect(() => {
    const id = window.location.hash.replace("#", "");
    if (id) setOpen(id);
  }, []);
  const [reversing, setReversing] = useState<ManualJournal | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: [...ACCOUNTING_KEYS.manualJournals, page],
    queryFn: () =>
      accountingGet<{ total: number; entries: ManualJournal[] }>(`/manual-journals?skip=${page * PAGE}&take=${PAGE}`),
  });
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));

  return (
    <AccountingShell
      title="Manual Journals"
      subtitle="Entries an admin made by hand. Mistakes are reversed, never deleted."
      actions={
        <Button asChild size="sm">
          <Link href="/dashboard/admin/accounting/manual-journals/new">
            <Plus className="h-4 w-4" /> New Manual Journal
          </Link>
        </Button>
      }
    >
      {error ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error instanceof Error ? error.message : "Could not load Manual Journals"}
        </p>
      ) : isLoading ? (
        <div className={cn(surface, "divide-y divide-slate-100 overflow-hidden")} aria-busy>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3.5">
              <SkeletonBar className="h-4 w-20" />
              <SkeletonBar className="h-4 w-24" />
              <SkeletonBar className="h-4 flex-1" />
              <SkeletonBar className="h-4 w-20" />
            </div>
          ))}
        </div>
      ) : !data || data.entries.length === 0 ? (
        <div className={surface}>
          <EmptyState
            icon={<NotebookPen />}
            title="No Manual Journals yet"
            body="Record a loan received, capital put in, or a correction."
            action={
              <Button asChild size="sm">
                <Link href="/dashboard/admin/accounting/manual-journals/new">
                  <Plus className="h-4 w-4" /> New Manual Journal
                </Link>
              </Button>
            }
          />
        </div>
      ) : (
        <div className={cn(surface, "overflow-hidden")}>
          <div className="hidden h-9 grid-cols-[110px_120px_minmax(0,1fr)_140px_32px] items-center gap-3 border-b border-slate-200 bg-slate-50/95 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 sm:grid">
            <span>Number</span>
            <span>Date</span>
            <span>Memo</span>
            <span className="text-right">Amount</span>
            <span />
          </div>
          <ul className="divide-y divide-slate-100">
            {data.entries.map((entry) => {
              const expanded = open === entry.id;
              const reversed = !!entry.reversedAt;
              return (
                <li key={entry.id} id={entry.id} className={cn("transition-colors", expanded && "bg-slate-50/60")}>
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? null : entry.id)}
                    className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-slate-50/80 focus-visible:bg-orange-50/40 focus-visible:outline-none sm:grid-cols-[110px_120px_minmax(0,1fr)_140px_32px]"
                    aria-expanded={expanded}
                  >
                    <span className="font-mono text-sm font-medium text-slate-800">{manualJournalNo(entry.number)}</span>
                    <span className="text-sm text-slate-600 sm:order-none">{fmtDay(entry.date)}</span>
                    <span className="col-span-2 flex min-w-0 items-center gap-2 sm:col-span-1">
                      <span className={cn("truncate text-sm text-slate-800", reversed && "text-slate-400 line-through")}>
                        {entry.memo}
                      </span>
                      {reversed ? (
                        <StatusPill tone="neutral" className="shrink-0">Reversed</StatusPill>
                      ) : null}
                    </span>
                    <span className="text-right text-sm font-medium tabular-nums text-slate-900">
                      {formatMoney(entry.totalAmount)}
                    </span>
                    <ChevronDown
                      className={cn("hidden h-4 w-4 text-slate-400 transition-transform sm:block", expanded && "rotate-180")}
                    />
                  </button>
                  {expanded ? (
                    <div className="px-4 pb-4 animate-in fade-in-0 slide-in-from-top-1 duration-200">
                      <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white">
                        <table className="w-full min-w-[420px] text-sm">
                          <thead>
                            <tr>
                              <th className={th}>Account</th>
                              <th className={cn(th, "text-right")}>Debit</th>
                              <th className={cn(th, "text-right")}>Credit</th>
                            </tr>
                          </thead>
                          <tbody>
                            {entry.lines.map((l) => (
                              <tr key={l.id} className={tr}>
                                <td className={td}>
                                  <Link
                                    href={`/dashboard/admin/accounting/ledger-accounts/${l.ledgerAccountId}`}
                                    className="text-slate-800 hover:text-primary hover:underline"
                                  >
                                    {l.accountCode ? <span className="mr-1.5 font-mono text-xs text-slate-400">{l.accountCode}</span> : null}
                                    {l.accountName}
                                  </Link>
                                  {l.memo ? <p className="text-xs text-slate-400">{l.memo}</p> : null}
                                </td>
                                <td className={cn(td, num)}>{l.debit ? formatMoney(l.debit) : ""}</td>
                                <td className={cn(td, num)}>{l.credit ? formatMoney(l.credit) : ""}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-slate-500">
                          {reversed
                            ? `Reversed on ${fmtDay(entry.reversedAt)}${entry.reason ? ` — ${entry.reason}` : ""}`
                            : `Posted ${fmtDay(entry.createdAt)}`}
                        </p>
                        {!reversed ? (
                          <Button variant="outline" size="sm" className="border-slate-300 bg-white" onClick={() => setReversing(entry)}>
                            <Undo2 className="h-4 w-4" /> Reverse
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {pages > 1 ? (
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-4 py-2.5 text-xs text-slate-500">
              <span>
                Page {page + 1} of {pages}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <ReverseDialog
        entry={reversing}
        onClose={() => setReversing(null)}
        onDone={() => {
          queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
          queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
        }}
      />
    </AccountingShell>
  );
}

function ReverseDialog({
  entry,
  onClose,
  onDone,
}: {
  entry: ManualJournal | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const mutation = useMutation({
    mutationFn: () => accountingSend(`/manual-journals/${entry!.id}/reverse`, "POST", { reason: reason.trim() }),
    onSuccess: () => {
      adminToast({ title: `${manualJournalNo(entry?.number)} reversed` });
      setReason("");
      onDone();
      onClose();
    },
    onError: (e) =>
      adminToast({ title: "Could not reverse", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });
  return (
    <Dialog open={!!entry} onOpenChange={(o) => !o && onClose()}>
      <FormDialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reverse {manualJournalNo(entry?.number)}?</DialogTitle>
          <DialogDescription>
            This writes the opposite entry dated today. The original stays visible, marked Reversed.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="reverse-reason">Reason <span className="text-rose-500">*</span></Label>
          <Textarea
            id="reverse-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="resize-none"
            placeholder="e.g. Entered twice"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!reason.trim() || mutation.isPending}
            className="bg-rose-600 hover:bg-rose-700"
          >
            {mutation.isPending ? "Reversing…" : "Reverse"}
          </Button>
        </DialogFooter>
      </FormDialogContent>
    </Dialog>
  );
}
