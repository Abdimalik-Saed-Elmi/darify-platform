"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import {
  Ban,
  CheckCircle2,
  ExternalLink,
  History,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import { formatMoney } from "@/lib/money";
import { adminToast } from "@/lib/admin-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DetailDialog,
  FormDialogContent,
  KpiCard,
  KpiGrid,
  SearchField,
  StatusPill,
  sectionTitleCls,
  surface,
} from "@/components/business-kit";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { AccountingShell, BooksNotStartedNotice } from "../../_components/AccountingShell";
import { AccountHistory } from "../../_components/AccountHistory";
import {
  ACCOUNTING_KEYS,
  accountingGet,
  accountingSend,
  KIND_CONNECTION,
  KIND_LABEL,
  type ChartAccount,
  type ChartOfAccounts as ChartData,
  type LedgerAccountKind,
} from "../../_components/accounting-api";

const KIND_TONE: Record<LedgerAccountKind, string> = {
  ASSET: "bg-sky-500",
  LIABILITY: "bg-rose-500",
  EQUITY: "bg-violet-500",
  REVENUE: "bg-emerald-500",
  EXPENSE: "bg-amber-500",
};

export function ChartOfAccounts() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<ChartAccount | null>(null);
  const [viewing, setViewing] = useState<ChartAccount | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ACCOUNTING_KEYS.chart,
    queryFn: () => accountingGet<ChartData>("/chart"),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });

  const toggleActive = useMutation({
    mutationFn: (account: ChartAccount) =>
      accountingSend(`/ledger-accounts/${account.id}`, "PATCH", { isActive: !account.isActive }),
    onSuccess: (_d, account) => {
      adminToast({ title: account.isActive ? `“${account.name}” deactivated` : `“${account.name}” reactivated` });
      refresh();
    },
    onError: (e) =>
      adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.groups ?? []).map((g) => ({
      ...g,
      accounts: g.accounts.filter(
        (a) =>
          (showInactive || a.isActive) &&
          (!q ||
            a.name.toLowerCase().includes(q) ||
            (a.code ?? "").includes(q) ||
            a.connectedTo.toLowerCase().includes(q)),
      ),
    }));
  }, [data, search, showInactive]);

  return (
    <AccountingShell
      title="Chart of Accounts"
      subtitle="Every heading money is sorted under. Built-in accounts are filled automatically; the ones you add connect by their kind."
      actions={
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" /> Add account
        </Button>
      }
    >
      {data && !data.booksStartDate ? <BooksNotStartedNotice /> : null}

      <KpiGrid cols={5} className="mb-6">
        {(data?.groups ?? Array.from({ length: 5 }).map(() => null)).map((g, i) =>
          g ? (
            <KpiCard
              key={g.kind}
              label={g.label}
              icon={<span className={cn("h-2.5 w-2.5 rounded-full", KIND_TONE[g.kind])} />}
              value={formatMoney(g.total)}
              sub={`${g.accounts.length} account${g.accounts.length === 1 ? "" : "s"}`}
            />
          ) : (
            <KpiCard key={i} label="Loading" value="" loading />
          ),
        )}
      </KpiGrid>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchField value={search} onChange={setSearch} placeholder="Search accounts…" className="sm:max-w-xs" />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <Switch checked={showInactive} onCheckedChange={(v) => setShowInactive(!!v)} />
          Show deactivated
        </label>
      </div>

      {error ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error instanceof Error ? error.message : "Could not load the Chart of Accounts"}
        </p>
      ) : isLoading ? (
        <ChartSkeleton />
      ) : (
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group.kind} className={cn(surface, "overflow-hidden animate-in fade-in-0 duration-300")}>
              <header className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2">
                  <span className={cn("h-2.5 w-2.5 rounded-full", KIND_TONE[group.kind])} />
                  <h2 className={sectionTitleCls}>{group.label}</h2>
                  <span className="rounded-full bg-slate-200/70 px-1.5 text-[10px] font-semibold tabular-nums leading-4 text-slate-600">
                    {group.accounts.length}
                  </span>
                </div>
                <span className="text-sm font-semibold tabular-nums text-slate-900">
                  {formatMoney(group.total)}
                </span>
              </header>
              {group.accounts.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-slate-400">No accounts match.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {group.accounts.map((account) => (
                    <li
                      key={account.id}
                      className={cn(
                        "group flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50/80 sm:px-5",
                        !account.isActive && "opacity-60",
                      )}
                      onClick={() => setViewing(account)}
                    >
                      <span className="hidden w-12 shrink-0 font-mono text-xs text-slate-400 sm:block">
                        {account.code ?? ""}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-slate-900">{account.name}</span>
                          {account.isBuiltIn ? (
                            <StatusPill tone="neutral" dot={false}>Built-in</StatusPill>
                          ) : null}
                          {!account.isActive ? (
                            <StatusPill tone="warning">Deactivated</StatusPill>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          <span className="text-slate-400">Connected to</span> {account.connectedTo}
                          {account.kind === "EXPENSE" && account.expenseCategories.length > 0 ? (
                            <span className="text-slate-400"> · Categories: {account.expenseCategories.join(", ")}</span>
                          ) : null}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 text-right text-sm font-medium tabular-nums",
                          account.balance < 0 ? "text-rose-600" : "text-slate-900",
                          account.balance === 0 && "text-slate-400",
                        )}
                      >
                        {formatMoney(account.balance)}
                      </span>
                      <div onClick={(e) => e.stopPropagation()} data-no-row-click>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-400 hover:text-slate-700" aria-label={`Actions for ${account.name}`}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem onClick={() => setViewing(account)}>
                              <History className="mr-2 h-4 w-4" /> View history
                            </DropdownMenuItem>
                            {account.canRename ? (
                              <DropdownMenuItem onClick={() => setRenaming(account)}>
                                <Pencil className="mr-2 h-4 w-4" /> Rename
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem asChild>
                                <Link href="/dashboard/admin/financial/accounts">
                                  <ExternalLink className="mr-2 h-4 w-4" /> Open Cash &amp; Bank
                                </Link>
                              </DropdownMenuItem>
                            )}
                            {account.canDeactivate ? (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => toggleActive.mutate(account)}
                                  className={account.isActive ? "text-rose-600 focus:text-rose-700" : ""}
                                >
                                  {account.isActive ? (
                                    <><Ban className="mr-2 h-4 w-4" /> Deactivate</>
                                  ) : (
                                    <><CheckCircle2 className="mr-2 h-4 w-4" /> Reactivate</>
                                  )}
                                </DropdownMenuItem>
                              </>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      <AddAccountDialog open={adding} onOpenChange={setAdding} onDone={refresh} />
      <RenameAccountDialog account={renaming} onClose={() => setRenaming(null)} onDone={refresh} />

      <DetailDialog
        open={!!viewing}
        onOpenChange={(o) => !o && setViewing(null)}
        a11yTitle={viewing ? `${viewing.name} history` : "Account history"}
        size="xl"
        eyebrow={
          viewing ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <span className={cn("h-2 w-2 rounded-full", KIND_TONE[viewing.kind])} />
                {KIND_LABEL[viewing.kind]}
              </span>
              {viewing.isBuiltIn ? <StatusPill tone="neutral" dot={false}>Built-in</StatusPill> : null}
            </>
          ) : undefined
        }
        title={viewing?.name}
        subtitle={viewing ? <>Every line on this account, with the balance after each · <span className="text-slate-400">Connected to</span> {viewing.connectedTo}</> : undefined}
        actions={
          viewing ? (
            <Button variant="outline" size="sm" className="border-slate-300 bg-white" asChild>
              <Link href={`/dashboard/admin/accounting/ledger-accounts/${viewing.id}`}>
                Open full page <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          ) : undefined
        }
      >
        {viewing ? (
          <div className="px-5 py-5 sm:px-6">
            <AccountHistory ledgerAccountId={viewing.id} compact />
          </div>
        ) : null}
      </DetailDialog>
    </AccountingShell>
  );
}

function ChartSkeleton() {
  return (
    <div className="space-y-5">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className={cn(surface, "overflow-hidden")}>
          <Skeleton className="h-10 w-full rounded-none" />
          {Array.from({ length: 4 }).map((__, j) => (
            <div key={j} className="flex items-center gap-3 border-t border-slate-100 px-4 py-3">
              <Skeleton className="h-4 w-10" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-3 w-64" />
              </div>
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const KINDS: LedgerAccountKind[] = ["EXPENSE", "REVENUE", "ASSET", "LIABILITY", "EQUITY"];

function AddAccountDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<LedgerAccountKind>("EXPENSE");

  const mutation = useMutation({
    mutationFn: () => accountingSend("/ledger-accounts", "POST", { name: name.trim(), kind }),
    onSuccess: () => {
      adminToast({
        title: "Ledger Account added",
        description: kind === "EXPENSE" ? `“${name.trim()}” is now also an Expense Category.` : undefined,
      });
      onDone();
      onOpenChange(false);
      setName("");
      setKind("EXPENSE");
    },
    onError: (e) =>
      adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a Ledger Account</DialogTitle>
          <DialogDescription>The kind decides where the account can be used.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) mutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="ledger-name">Name</Label>
            <Input
              id="ledger-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Security guards"
              maxLength={80}
              autoFocus
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-slate-700">Kind</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {KINDS.map((k) => (
                <button
                  type="button"
                  key={k}
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded-lg border px-3 py-2.5 text-left transition-all",
                    kind === k
                      ? "border-primary/60 bg-orange-50/40 ring-1 ring-primary/40"
                      : "border-slate-200 hover:border-slate-300 hover:bg-slate-50",
                  )}
                  aria-pressed={kind === k}
                >
                  <span className="flex items-center gap-2 text-sm font-medium text-slate-900">
                    <span className={cn("h-2 w-2 rounded-full", KIND_TONE[k])} />
                    {KIND_LABEL[k]}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">{KIND_CONNECTION[k]}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || mutation.isPending}>
              {mutation.isPending ? "Adding…" : "Add account"}
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}

function RenameAccountDialog({
  account,
  onClose,
  onDone,
}: {
  account: ChartAccount | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [forId, setForId] = useState<string | null>(null);
  if (account && forId !== account.id) {
    setForId(account.id);
    setName(account.name);
  }

  const mutation = useMutation({
    mutationFn: () => accountingSend(`/ledger-accounts/${account!.id}`, "PATCH", { name: name.trim() }),
    onSuccess: () => {
      adminToast({ title: "Ledger Account renamed" });
      onDone();
      onClose();
    },
    onError: (e) =>
      adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <Dialog open={!!account} onOpenChange={(o) => !o && onClose()}>
      <FormDialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rename account</DialogTitle>
          <DialogDescription>
            {account?.isBuiltIn
              ? "Built-in accounts can be renamed; they keep filling from the same source."
              : "Past entries keep pointing at this account under its new name."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) mutation.mutate();
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}
