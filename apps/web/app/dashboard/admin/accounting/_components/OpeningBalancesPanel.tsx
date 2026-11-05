"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { CheckCircle2, ExternalLink, FileSearch, History, Info, Landmark, Loader2, Lock, RotateCcw, Scale, Wallet } from "lucide-react";
import { adminToast } from "@/lib/admin-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  DetailDialog,
  DialogBody,
  EmptyState,
  fieldCls,
  FormDialogContent,
  KpiCard,
  KpiGrid,
  mutedLabel,
  num,
  Section,
  StatTile,
  StatusPill,
  surface,
  td,
  tr,
} from "@/components/business-kit";
import { cn } from "@/lib/utils";

import {
  ACCOUNTING_KEYS,
  accountingGet,
  accountingSend,
  fmtDay,
  REPORT_KEYS,
  type OpeningBalancesView,
  type OpeningLine,
} from "./accounting-api";
import {
  AccountLink,
  Amount,
  BalancedPill,
  Callout,
  GrandTotalRow,
  money,
  ReportCard,
  ReportError,
  ReportSkeleton,
  ReportTable,
  SectionBand,
  Th,
} from "./report-kit";

const cents = (n: number) => Math.round(n * 100);
const cellX = "px-3 sm:px-5";

/**
 * Balances brought forward (the Opening Balances, admin): what the Company held
 * and owed on the System Start Date, pre-filled from its records. The admin
 * reviews and edits each line and confirms once — one balanced opening Journal
 * Entry, the difference on Opening Balances equity. Afterwards it is
 * read-only; re-opening reverses the entry (with a reason).
 */
export function OpeningBalancesPanel() {
  const { data, isLoading, error } = useQuery({
    queryKey: REPORT_KEYS.opening,
    queryFn: () => accountingGet<OpeningBalancesView>("/opening-balances"),
  });

  return (
      <div className="space-y-5">
        {isLoading ? (
          <>
            <KpiGrid cols={3}>
              <KpiCard label="Assets" loading value="" />
              <KpiCard label="Liabilities" loading value="" />
              <KpiCard label="Opening Balances equity" loading value="" className="col-span-2 sm:col-span-1" />
            </KpiGrid>
            <ReportSkeleton rows={12} />
          </>
        ) : error ? (
          <ReportError error={error} />
        ) : !data || data.status === "NOT_STARTED" ? null : data.status === "DRAFT" && !data.canConfirm ? (
          <NothingToBringForward view={data} />
        ) : data.status === "DRAFT" ? (
          <DraftView view={data} />
        ) : (
          <ConfirmedView view={data} />
        )}
        {data && data.history.length > 0 ? (
          <Section
            title={
              <span className="flex items-center gap-2">
                <History className="h-4 w-4 text-slate-400" /> Re-opened before
              </span>
            }
            flush
          >
            <ul className="divide-y divide-slate-100 dark:divide-border">
              {data.history.map((h) => (
                <li key={h.id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <span className="text-slate-700 dark:text-foreground">
                    Confirmed {fmtDay(h.createdAt)}, re-opened {fmtDay(h.reversedAt)}
                    {h.reason ? <span className="text-slate-500"> — “{h.reason}”</span> : null}
                  </span>
                  <Amount value={h.totalAmount} className="font-medium text-slate-900 dark:text-foreground" />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
  );
}

// ------------------------------------------------------- nothing to bring

/**
 * Every balance at the start is zero: the books begin on (or before) the first
 * day anything was recorded, so each bank balance, receivable and deposit is
 * built from the records themselves. Nothing to confirm.
 */
function NothingToBringForward({ view }: { view: Extract<OpeningBalancesView, { status: "DRAFT" }> }) {
  const cash = view.lines.filter((l) => l.key.startsWith("cash:"));
  return (
    <section className={cn(surface, "space-y-4 p-4 sm:p-5")}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10">
          <CheckCircle2 className="h-5 w-5" />
        </span>
        <div>
          <h3 className="font-sans text-[15px] font-semibold tracking-tight text-slate-900 dark:text-foreground">Nothing to bring forward — you are done</h3>
          <p className="mt-0.5 max-w-2xl text-sm text-slate-500 dark:text-muted-foreground">
            Nothing was recorded before {fmtDay(view.booksStartDate)}, so every balance starts at zero and is built from your records, one entry
            each. There is nothing to confirm.
          </p>
        </div>
      </div>
      {cash.length ? (
        <div className="overflow-hidden rounded-lg border border-slate-200/80 dark:border-border">
          <ReportTable>
            <thead>
              <tr>
                <Th>Cash &amp; Bank Account</Th>
                <Th right>Balance now</Th>
                <Th right>From your records</Th>
                <Th right>Brought forward</Th>
              </tr>
            </thead>
            <tbody>
              {cash.map((l) => {
                const now = l.sources.find((s) => s.id.endsWith(":now"))?.amount ?? 0;
                return (
                  <tr key={l.key} className={tr}>
                    <td className={cn(td, cellX, "font-medium text-slate-900 dark:text-foreground")}>{l.label}</td>
                    <td className={cn(td, cellX, num)}>
                      <Amount value={now} />
                    </td>
                    <td className={cn(td, cellX, num, "text-emerald-700")}>
                      <Amount value={now - l.amount} />
                    </td>
                    <td className={cn(td, cellX, num, "text-slate-400")}>
                      <Amount value={l.amount} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ReportTable>
        </div>
      ) : null}
      <p className="text-xs text-slate-500">
        Balances brought forward are only needed when the books start <i>after</i> some money was already recorded: everything before the start
        date is then summed here once. Change the System Start Date to a later day if you want that.
      </p>
    </section>
  );
}

// -------------------------------------------------------------------- draft

function DraftView({ view }: { view: Extract<OpeningBalancesView, { status: "DRAFT" }> }) {
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [details, setDetails] = useState<OpeningLine | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [memo, setMemo] = useState("");

  const valueOf = (line: OpeningLine) => {
    const raw = edits[line.key];
    if (raw === undefined || raw.trim() === "") return line.suggested;
    const n = Number(raw);
    return Number.isFinite(n) ? n : NaN;
  };

  const invalid = view.lines.some((l) => Number.isNaN(valueOf(l)));
  const totals = useMemo(() => {
    let assets = 0;
    let liabilities = 0;
    for (const l of view.lines) {
      const v = valueOf(l);
      if (Number.isNaN(v)) continue;
      if (l.group === "ASSET") assets += cents(v);
      else liabilities += cents(v);
    }
    return { assets: assets / 100, liabilities: liabilities / 100, equity: (assets - liabilities) / 100 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits, view.lines]);
  const allZero = view.lines.every((l) => cents(valueOf(l) || 0) === 0);
  const editedCount = view.lines.filter((l) => {
    const raw = edits[l.key];
    return raw !== undefined && raw.trim() !== "" && cents(Number(raw)) !== cents(l.suggested);
  }).length;

  const confirm = useMutation({
    mutationFn: () =>
      accountingSend<{ entryId: string }>("/opening-balances/confirm", "POST", {
        amounts: Object.fromEntries(view.lines.map((l) => [l.key, valueOf(l)])),
        memo: memo.trim() || undefined,
      }),
    onSuccess: () => {
      adminToast({ title: "Balances brought forward confirmed", description: "The opening Journal Entry is posted. Everything from the start date on now posts by itself." });
      setConfirmOpen(false);
      queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
    },
    onError: (e) =>
      adminToast({ title: "Could not confirm", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  const group = (g: "ASSET" | "LIABILITY") => view.lines.filter((l) => l.group === g);

  return (
    <>
      <Callout
        tone="neutral"
        icon={<Info />}
        action={
          <StatusPill tone="warning" className="px-2.5 py-1 text-xs">
            Draft
          </StatusPill>
        }
      >
        Worked out from your records as at <strong className="font-semibold text-slate-900 dark:text-foreground">{fmtDay(view.booksStartDate)}</strong>.
        Check each line, change any amount, then confirm once. The difference goes to Opening Balances equity.
      </Callout>

      {view.warnings.length > 0 ? (
        <Callout>
          <ul className="space-y-1">
            {view.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Callout>
      ) : null}

      <KpiGrid cols={3}>
        <KpiCard label="Assets" icon={<Wallet />} tone="brand" value={money(totals.assets)} sub={`${group("ASSET").length} lines`} />
        <KpiCard label="Liabilities" icon={<Scale />} value={money(totals.liabilities)} sub={`${group("LIABILITY").length} lines`} />
        <KpiCard
          label="Opening Balances equity"
          icon={<Landmark />}
          tone={totals.equity < 0 ? "rose" : undefined}
          value={money(totals.equity)}
          sub="Assets less liabilities"
          className="col-span-2 sm:col-span-1"
        />
      </KpiGrid>

      <section className={cn(surface, "overflow-hidden")}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-border">
          <div>
            <h2 className="font-sans text-[15px] font-semibold tracking-tight text-slate-900 dark:text-foreground">Balances brought forward</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-muted-foreground">
              As at {fmtDay(view.booksStartDate)} · edited amounts are marked
            </p>
          </div>
          {editedCount > 0 ? (
            <StatusPill tone="warning">
              {editedCount} edited
            </StatusPill>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <ReportTable className="min-w-[600px]">
            <thead>
              <tr>
                <Th>Opening Balance</Th>
                <Th right className="w-[150px]">
                  Suggested
                </Th>
                <Th right className="w-[190px]">
                  Amount
                </Th>
                <Th className="w-[104px] print:hidden" />
              </tr>
            </thead>
            <tbody>
              {(["ASSET", "LIABILITY"] as const).map((g) => (
                <GroupRows
                  key={g}
                  title={g === "ASSET" ? "Assets" : "Liabilities"}
                  lines={group(g)}
                  edits={edits}
                  setEdit={(key, v) => setEdits((e) => ({ ...e, [key]: v }))}
                  onDetails={setDetails}
                  total={g === "ASSET" ? totals.assets : totals.liabilities}
                />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 bg-slate-50/80 dark:border-border dark:bg-muted/50">
                <td className={cn(cellX, "border-t-2 border-slate-300 py-3 dark:border-border")}>
                  <div className="text-[15px] font-semibold text-slate-900 dark:text-foreground">Opening Balances equity</div>
                  <div className="text-xs text-slate-500">Assets less liabilities — what the Company owned net at the start</div>
                </td>
                <td className="border-t-2 border-slate-300 dark:border-border" />
                <td
                  className={cn(
                    cellX,
                    num,
                    "border-t-2 border-slate-300 py-3 text-[15px] font-semibold text-slate-900 dark:border-border dark:text-foreground",
                    totals.equity < 0 && "text-rose-600",
                  )}
                >
                  {money(totals.equity)}
                </td>
                <td className="border-t-2 border-slate-300 dark:border-border print:hidden" />
              </tr>
            </tfoot>
          </ReportTable>
        </div>
        <div className="flex flex-col gap-3 border-t border-slate-200/80 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-border dark:bg-muted/30 print:hidden">
          <p className="text-[13px] tabular-nums text-slate-500">
            Assets <span className="font-medium text-slate-800 dark:text-foreground">{money(totals.assets)}</span> = liabilities{" "}
            <span className="font-medium text-slate-800 dark:text-foreground">{money(totals.liabilities)}</span> + Opening Balances equity{" "}
            <span className="font-medium text-slate-800 dark:text-foreground">{money(totals.equity)}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {Object.keys(edits).length > 0 ? (
              <Button variant="ghost" onClick={() => setEdits({})}>
                <RotateCcw className="h-4 w-4" /> Reset to suggested
              </Button>
            ) : null}
            <Button onClick={() => setConfirmOpen(true)} disabled={invalid || allZero}>
              <CheckCircle2 className="h-4 w-4" /> Confirm balances
            </Button>
          </div>
        </div>
      </section>

      <SourcesDialog line={details} onClose={() => setDetails(null)} />

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <FormDialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Confirm the balances brought forward?</DialogTitle>
            <DialogDescription>
              This posts one Journal Entry dated {fmtDay(view.booksStartDate)}. You can change it later only by re-opening it, which
              reverses the entry.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2">
            <StatTile label="Assets" value={money(totals.assets)} />
            <StatTile label="Liabilities" value={money(totals.liabilities)} />
            <StatTile label="Equity" value={money(totals.equity)} tone={totals.equity < 0 ? "rose" : undefined} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ob-memo">Note (optional)</Label>
            <Input
              id="ob-memo"
              className={fieldCls}
              value={memo}
              maxLength={200}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="e.g. Agreed with the accountant"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => confirm.mutate()} disabled={confirm.isPending}>
              {confirm.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Confirm and post
            </Button>
          </DialogFooter>
        </FormDialogContent>
      </Dialog>
    </>
  );
}

function GroupRows({
  title,
  lines,
  edits,
  setEdit,
  onDetails,
  total,
}: {
  title: string;
  lines: OpeningLine[];
  edits: Record<string, string>;
  setEdit: (key: string, v: string) => void;
  onDetails: (l: OpeningLine) => void;
  total: number;
}) {
  return (
    <>
      <SectionBand title={title} colSpan={4} />
      {lines.map((line) => {
        const raw = edits[line.key];
        const edited = raw !== undefined && raw.trim() !== "" && cents(Number(raw)) !== cents(line.suggested);
        const bad = raw !== undefined && raw.trim() !== "" && !Number.isFinite(Number(raw));
        return (
          <tr key={line.key} className={cn(tr, edited && "bg-amber-50/40 dark:bg-amber-500/5")}>
            <td className={cn(td, cellX, "pl-6 sm:pl-9")}>
              <div className="font-medium text-slate-900 dark:text-foreground">{line.label}</div>
              <div className="text-xs text-slate-500">
                {line.sourceCount} source{line.sourceCount === 1 ? "" : "s"}
                {line.notes.length > 1 ? " · see notes" : ""}
              </div>
            </td>
            <td className={cn(td, cellX, num, "text-slate-500")}>
              <Amount value={line.suggested} />
            </td>
            <td className={cn(td, cellX)}>
              <div className="flex flex-col items-end gap-1">
                <Input
                  inputMode="decimal"
                  aria-label={`${line.label} amount`}
                  aria-invalid={bad || undefined}
                  className={cn(
                    fieldCls,
                    "h-8 w-full max-w-[160px] text-right tabular-nums focus-visible:border-primary focus-visible:ring-primary/15",
                    edited && "border-amber-400 ring-2 ring-amber-400/15",
                    bad && "border-rose-400 ring-2 ring-rose-400/15",
                  )}
                  value={raw ?? line.suggested.toFixed(2)}
                  onChange={(e) => setEdit(line.key, e.target.value)}
                />
                {bad ? (
                  <span className="text-[11px] font-medium text-rose-600">Not a number</span>
                ) : edited ? (
                  <span className="text-[11px] font-medium text-amber-700">Edited</span>
                ) : null}
              </div>
            </td>
            <td className={cn(td, "pr-3 text-right sm:pr-5 print:hidden")}>
              <Button variant="ghost" size="sm" className="h-8 text-slate-600" onClick={() => onDetails(line)}>
                <FileSearch className="h-3.5 w-3.5" /> Details
              </Button>
            </td>
          </tr>
        );
      })}
      <tr>
        <td className={cn(td, cellX, "border-t border-slate-200 font-semibold text-slate-900 dark:border-border dark:text-foreground")}>
          Total {title.toLowerCase()}
        </td>
        <td className="border-t border-slate-200 dark:border-border" />
        <td className={cn(td, cellX, num, "border-t border-slate-200 font-semibold text-slate-900 dark:border-border dark:text-foreground")}>
          <Amount value={total} />
        </td>
        <td className="border-t border-slate-200 dark:border-border print:hidden" />
      </tr>
    </>
  );
}

/** What one line is made of, in a centred dialog. */
function SourcesDialog({ line, onClose }: { line: OpeningLine | null; onClose: () => void }) {
  return (
    <DetailDialog
      open={!!line}
      onOpenChange={(o) => !o && onClose()}
      a11yTitle={line ? `${line.label} sources` : "Sources"}
      size="md"
      eyebrow={
        line ? (
          <StatusPill tone="neutral" dot={false}>
            {line.group === "ASSET" ? "Asset" : "Liability"} · {line.sourceCount} source{line.sourceCount === 1 ? "" : "s"}
          </StatusPill>
        ) : undefined
      }
      title={line?.label}
      subtitle={line ? <>Suggested <span className="font-medium tabular-nums text-slate-900 dark:text-foreground">{money(line.suggested)}</span> — how it was worked out</> : undefined}
    >
      {line ? (
        <DialogBody className="space-y-4">
          {line.notes.length ? (
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-4 py-3 dark:border-border dark:bg-muted/40">
              <p className={cn(mutedLabel, "mb-1.5")}>Notes</p>
              <ul className="list-disc space-y-1 pl-4 text-sm text-slate-600 dark:text-muted-foreground">
                {line.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {line.sources.length ? (
            <div className="overflow-hidden rounded-lg border border-slate-200/80 dark:border-border">
              <ReportTable>
                <thead>
                  <tr>
                    <Th>Source</Th>
                    <Th className="w-[120px]">Date</Th>
                    <Th right className="w-[130px]">
                      Amount
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {line.sources.map((s) => (
                    <tr key={s.id} className={tr}>
                      <td className={cn(td, cellX)}>
                        {s.href ? (
                          <Link href={s.href} className="font-medium text-slate-900 underline-offset-4 hover:text-primary hover:underline dark:text-foreground">
                            {s.label}
                          </Link>
                        ) : (
                          <span className="font-medium text-slate-900 dark:text-foreground">{s.label}</span>
                        )}
                        {s.detail ? <div className="text-xs text-slate-500">{s.detail}</div> : null}
                      </td>
                      <td className={cn(td, cellX, "tabular-nums text-slate-500")}>{s.date ? fmtDay(s.date) : "—"}</td>
                      <td className={cn(td, cellX, num)}>
                        <Amount value={s.amount} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          ) : (
            <EmptyState compact icon={<FileSearch />} title="Nothing to count for this line" />
          )}
          {line.sourceCount > line.sources.length ? (
            <p className="text-xs text-slate-500">
              Showing the {line.sources.length} largest of {line.sourceCount}.
            </p>
          ) : null}
        </DialogBody>
      ) : null}
    </DetailDialog>
  );
}

// ---------------------------------------------------------------- confirmed

function ConfirmedView({ view }: { view: Extract<OpeningBalancesView, { status: "CONFIRMED" }> }) {
  const queryClient = useQueryClient();
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reason, setReason] = useState("");
  const totals = view.lines.reduce((t, l) => ({ debit: t.debit + cents(l.debit), credit: t.credit + cents(l.credit) }), {
    debit: 0,
    credit: 0,
  });
  const equityLine = view.lines.find((l) => l.kind === "EQUITY");

  const reopen = useMutation({
    mutationFn: () => accountingSend("/opening-balances/reopen", "POST", { reason: reason.trim() }),
    onSuccess: () => {
      adminToast({ title: "Opening Balances re-opened", description: "The opening entry was reversed. Review and confirm again." });
      setReopenOpen(false);
      setReason("");
      queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
    },
    onError: (e) =>
      adminToast({ title: "Could not re-open", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <>
      <section className={cn(surface, "flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5")}>
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10">
            <Lock className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-sans text-[15px] font-semibold tracking-tight text-slate-900 dark:text-foreground">Confirmed</h2>
              <StatusPill tone="success">Posted</StatusPill>
            </div>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-muted-foreground">
              {view.entry.memo} · posted {fmtDay(view.entry.createdAt)} ·{" "}
              <span className="font-medium tabular-nums text-slate-700 dark:text-foreground">{money(view.entry.totalAmount)}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {equityLine ? (
            <Button variant="outline" size="sm" className="border-slate-300 bg-white" asChild>
              <Link href={`/dashboard/admin/accounting/ledger-accounts/${equityLine.ledgerAccountId}`}>
                View the entry <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          ) : null}
          <Button variant="outline" size="sm" className="border-slate-300 bg-white" onClick={() => setReopenOpen(true)}>
            <RotateCcw className="h-4 w-4" /> Re-open
          </Button>
        </div>
      </section>

      <ReportCard
        title="Opening Journal Entry"
        subtitle={`Dated ${fmtDay(view.booksStartDate)}`}
        right={<BalancedPill balanced={totals.debit === totals.credit} difference={(totals.debit - totals.credit) / 100} />}
      >
        <ReportTable className="min-w-[560px]">
          <thead>
            <tr>
              <Th>Ledger Account</Th>
              <Th className="hidden sm:table-cell">Memo</Th>
              <Th right className="w-[150px]">
                Debit
              </Th>
              <Th right className="w-[150px]">
                Credit
              </Th>
            </tr>
          </thead>
          <tbody>
            {view.lines.map((l, i) => (
              <tr key={`${l.ledgerAccountId}-${i}`} className={tr}>
                <td className={cn(td, cellX)}>
                  <AccountLink id={l.ledgerAccountId} code={l.code} name={l.name} className="font-medium text-slate-900" />
                  {l.memo ? <div className="mt-0.5 text-xs text-slate-500 sm:hidden">{l.memo}</div> : null}
                </td>
                <td className={cn(td, cellX, "hidden text-[13px] text-slate-500 sm:table-cell")}>{l.memo ?? ""}</td>
                <td className={cn(td, cellX, num)}>
                  <Amount value={l.debit} dashZero />
                </td>
                <td className={cn(td, cellX, num)}>
                  <Amount value={l.credit} dashZero />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <GrandTotalRow
              label="Total"
              labelSpan={2}
              values={[{ value: totals.debit / 100 }, { value: totals.credit / 100 }]}
            />
          </tfoot>
        </ReportTable>
      </ReportCard>

      {view.catchUps.length > 0 ? (
        <Section
          title="Added after confirming"
          description="Values from before the System Start Date that were only known later (a Stock Batch costed, a Cash & Bank Opening Balance), posted against Opening Balances on the start date."
          flush
        >
          <ul className="divide-y divide-slate-100 dark:divide-border">
            {view.catchUps.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm sm:px-5">
                <span className="min-w-0 text-slate-700 dark:text-foreground">{c.memo}</span>
                <Amount value={c.totalAmount} className="shrink-0 font-medium text-slate-900 dark:text-foreground" />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Dialog open={reopenOpen} onOpenChange={setReopenOpen}>
        <FormDialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Re-open the balances brought forward?</DialogTitle>
            <DialogDescription>
              The opening entry{view.catchUps.length ? " and the values added after it" : ""} are reversed on{" "}
              {fmtDay(view.booksStartDate)}. Nothing is deleted. You then review and confirm again.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="ob-reason">Reason</Label>
            <Textarea
              id="ob-reason"
              className="rounded-lg border-slate-300 bg-white bg-none text-sm dark:border-input dark:bg-input/30"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why the balances change"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReopenOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => reopen.mutate()} disabled={!reason.trim() || reopen.isPending}>
              {reopen.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Reverse and re-open
            </Button>
          </DialogFooter>
        </FormDialogContent>
      </Dialog>
    </>
  );
}
