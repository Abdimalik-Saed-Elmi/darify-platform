"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  Circle,
  History,
  Loader2,
  Lock,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { adminToast } from "@/lib/admin-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldCls, FormDialogContent, mutedLabel, Section, SkeletonBar, StatTile, StatusPill } from "@/components/business-kit";
import { cn } from "@/lib/utils";
import { AccountingShell } from "../_components/AccountingShell";
import { StartDatePicker } from "../_components/StartDatePicker";
import { SplitProblemsAlert } from "../_components/SplitProblemsAlert";
import { OpeningBalancesPanel } from "../_components/OpeningBalancesPanel";
import {
  ACCOUNTING_KEYS,
  accountingGet,
  accountingSend,
  CATCH_UP_LABEL,
  fmtDay,
  REPORT_KEYS,
  toDateInput,
  type BooksSettings,
  type CatchUp,
  type OpeningBalancesView,
  type SystemStartChangePreview,
  type SystemStartPreview,
  type TenantBalances,
} from "../_components/accounting-api";
import { Callout, money } from "../_components/report-kit";

/**
 * System Start (admin): the one place the books are switched on.
 *   1. The System Start Date — the day the books start.
 *   2. Records from that day on — each gets its own Journal Entry, including
 *      ones saved before the date was set (posted automatically on save).
 *   3. Balances brought forward — everything before it, summed from the
 *      records and confirmed once (the Opening Balances).
 * Below: where Tenant balances stand today.
 */
export default function SystemStartPage() {
  const settings = useQuery({
    queryKey: ACCOUNTING_KEYS.settings,
    queryFn: () => accountingGet<BooksSettings>("/settings"),
    // While the system brings records into the books, keep the page current.
    refetchInterval: (q) => (q.state.data?.syncing || q.state.data?.catchUp.total ? 4000 : false),
  });
  const opening = useQuery({
    queryKey: REPORT_KEYS.opening,
    queryFn: () => accountingGet<OpeningBalancesView>("/opening-balances"),
    enabled: !!settings.data?.booksStartDate,
  });

  const s = settings.data;
  const started = !!s?.booksStartDate;
  const waiting = s?.catchUp.total ?? 0;
  // Done when confirmed — or when nothing was recorded before the start (nothing to bring forward).
  const confirmed = opening.data?.status === "CONFIRMED" || (opening.data?.status === "DRAFT" && !opening.data.canConfirm);
  const steps: { id: string; title: string; hint: string; done: boolean }[] = [
    { id: "start", title: "System Start Date", hint: started ? fmtDay(s!.booksStartDate) : "Not set", done: started },
    {
      id: "records",
      title: "Records from that day",
      hint: !started ? "Waiting for the date" : waiting ? `${waiting} waiting` : "All posted",
      done: started && waiting === 0,
    },
    {
      id: "balances",
      title: "Balances brought forward",
      hint: !started ? "Waiting for the date" : opening.data?.status === "CONFIRMED" ? "Confirmed" : confirmed ? "Nothing to bring forward" : "To review",
      done: confirmed,
    },
  ];

  return (
    <AccountingShell
      title="System Start"
      subtitle="The day the system starts keeping your books. Everything before it is brought forward as balances; everything from it on is posted record by record, automatically."
    >
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <ProgressRail steps={steps} loading={settings.isLoading} />
        <div className="min-w-0 space-y-6">
          {settings.error ? (
            <Callout>{settings.error instanceof Error ? settings.error.message : "Could not load"}</Callout>
          ) : null}
          <StartDateStep settings={s} loading={settings.isLoading} />
          <SplitProblemsAlert />
          <RecordsStep settings={s} />
          <section id="balances" className="scroll-mt-6 space-y-3">
            <StepHeading
              n={3}
              title="Balances brought forward"
              description="What the Company held and owed on the start date, worked out from the records dated before it. Check each line, then confirm once."
            />
            {started ? (
              <OpeningBalancesPanel />
            ) : (
              <LockedStep text="Set the System Start Date first. The balances are then worked out from your records automatically." />
            )}
          </section>
          <TodayStep started={started} />
        </div>
      </div>
    </AccountingShell>
  );
}

// ---------------------------------------------------------------- layout

function ProgressRail({ steps, loading }: { steps: { id: string; title: string; hint: string; done: boolean }[]; loading: boolean }) {
  const current = steps.findIndex((s) => !s.done);
  return (
    <nav aria-label="System Start steps" className="hidden lg:block">
      <ol className="sticky top-6 space-y-1">
        {steps.map((step, i) => {
          const active = i === current;
          return (
            <li key={step.id}>
              <a
                href={`#${step.id}`}
                className={cn(
                  "group flex gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-white dark:hover:bg-card",
                  active && "bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:bg-card",
                )}
              >
                <span className="relative flex flex-col items-center">
                  {step.done ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <Circle className={cn("h-5 w-5", active ? "text-primary" : "text-slate-300")} />
                  )}
                  {i < steps.length - 1 ? <span className="mt-1 h-6 w-px bg-slate-200 dark:bg-border" aria-hidden /> : null}
                </span>
                <span className="min-w-0">
                  <span className={cn("block text-sm font-medium", active ? "text-slate-900 dark:text-foreground" : "text-slate-600 dark:text-muted-foreground")}>
                    {step.title}
                  </span>
                  <span className="block truncate text-xs text-slate-500">{loading ? <SkeletonBar className="mt-1 h-3 w-20" /> : step.hint}</span>
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function StepHeading({ n, title, description, right }: { n: number; title: string; description: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white dark:bg-foreground dark:text-background">
          {n}
        </span>
        <div>
          <h2 className="font-sans text-base font-semibold tracking-tight text-slate-900 dark:text-foreground">{title}</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-slate-500 dark:text-muted-foreground">{description}</p>
        </div>
      </div>
      {right}
    </div>
  );
}

function LockedStep({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white/60 px-5 py-6 text-sm text-slate-500 dark:border-border dark:bg-card/40">
      {text}
    </div>
  );
}

const kindsOf = (c: CatchUp | undefined) =>
  Object.entries(c?.counts ?? {})
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([kind, n]) => ({ kind, label: CATCH_UP_LABEL[kind] ?? kind, n: n ?? 0 }));

function KindChips({ catchUp }: { catchUp: CatchUp | undefined }) {
  const kinds = kindsOf(catchUp);
  if (!kinds.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {kinds.map((k) => (
        <li key={k.kind}>
          <StatusPill tone="neutral" dot={false} className="px-2.5 py-1 text-xs">
            {k.label} <span className="font-semibold tabular-nums text-slate-900 dark:text-foreground">{k.n}</span>
          </StatusPill>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------- 1. the date

function StartDateStep({ settings, loading }: { settings: BooksSettings | undefined; loading: boolean }) {
  const queryClient = useQueryClient();
  const saved = settings?.booksStartDate ? toDateInput(settings.booksStartDate) : "";
  const [date, setDate] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [changing, setChanging] = useState(false);
  useEffect(() => setDate(saved), [saved]);

  const changed = !!date && date !== saved;
  const preview = useQuery({
    queryKey: ACCOUNTING_KEYS.systemStartPreview(date),
    queryFn: () => accountingGet<SystemStartPreview>(`/system-start/preview?date=${date}`),
    enabled: changed && /^\d{4}-\d{2}-\d{2}$/.test(date),
  });

  const save = useMutation({
    mutationFn: () => accountingSend<BooksSettings>("/settings", "PUT", { booksStartDate: date }),
    onSuccess: (out) => {
      const posted = out.posted?.total ?? 0;
      adminToast({
        title: "System Start Date saved",
        description: posted
          ? `${posted} record${posted === 1 ? "" : "s"} from ${fmtDay(out.booksStartDate)} on were posted to the books.`
          : "Everything from this date on now posts to the books.",
      });
      setConfirmOpen(false);
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
    },
    onError: (e) =>
      adminToast({ title: "Could not save", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  const locked = !!settings?.locked;
  const showForm = !locked && (!saved || editing);
  const after = preview.data?.after;

  return (
    <section id="start" className="scroll-mt-6 space-y-3">
      <StepHeading
        n={1}
        title="System Start Date"
        description="Choose the day the books begin. Records dated before it become balances brought forward; records from it on are posted one by one."
      />
      <Section bodyClassName="space-y-5">
        {loading || !settings ? (
          <SkeletonBar className="h-16 w-full" />
        ) : !showForm ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10">
                {locked ? <Lock className="h-5 w-5" /> : <CalendarCheck2 className="h-5 w-5" />}
              </span>
              <div>
                <p className="text-[15px] font-semibold text-slate-900 dark:text-foreground">{fmtDay(settings.booksStartDate)}</p>
                <p className="mt-0.5 text-sm text-slate-500 dark:text-muted-foreground">
                  {locked
                    ? `${settings.entryCount.toLocaleString()} Journal ${settings.entryCount === 1 ? "Entry has" : "Entries have"} been posted from it. Changing it re-works the books for the new date.`
                    : "Saved. Nothing has posted yet, so it can still be changed."}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="border-slate-300 bg-white"
              onClick={() => (locked ? setChanging(true) : setEditing(true))}
            >
              <CalendarCheck2 className="h-4 w-4" /> Change date
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="grid gap-1.5">
                <Label htmlFor="system-start">Start date</Label>
                <StartDatePicker id="system-start" value={date} onChange={setDate} firstActivity={firstDay(settings)} current={saved} />
              </div>
              <div className="flex gap-2">
                <Button onClick={() => setConfirmOpen(true)} disabled={!changed || preview.isLoading || !!preview.error}>
                  Save start date <ArrowRight className="h-4 w-4" />
                </Button>
                {editing ? (
                  <Button variant="ghost" onClick={() => (setEditing(false), setDate(saved))}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </div>
            {changed ? (
              preview.error ? (
                <Callout>{preview.error instanceof Error ? preview.error.message : "Not a valid date"}</Callout>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-border dark:bg-muted/30">
                    <p className={mutedLabel}>Before {fmtDay(preview.data?.booksStartDate ?? null) || "the date"}</p>
                    <p className="mt-1.5 text-sm font-medium text-slate-900 dark:text-foreground">Brought forward as balances</p>
                    <p className="mt-1 text-sm text-slate-500">
                      {preview.isLoading ? (
                        <SkeletonBar className="h-4 w-40" />
                      ) : (
                        <>
                          {preview.data?.before.invoices ?? 0} Invoices and {preview.data?.before.payments ?? 0} Payments are summed into
                          Tenant Receivable, Security Deposits Held, Cash & Bank and the other balances.
                        </>
                      )}
                    </p>
                  </div>
                  <div className="rounded-xl border border-orange-200/70 bg-orange-50/50 p-4 dark:border-orange-500/30 dark:bg-orange-500/5">
                    <p className={mutedLabel}>From {fmtDay(preview.data?.booksStartDate ?? null) || "the date"} on</p>
                    <p className="mt-1.5 text-sm font-medium text-slate-900 dark:text-foreground">
                      {preview.isLoading ? "…" : `${after?.total ?? 0} records posted one by one`}
                    </p>
                    <div className="mt-2">
                      {preview.isLoading ? <SkeletonBar className="h-6 w-48" /> : <KindChips catchUp={after} />}
                    </div>
                  </div>
                </div>
              )
            ) : null}
          </>
        )}
      </Section>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <FormDialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Start the books on {fmtDay(preview.data?.booksStartDate ?? null)}?</DialogTitle>
            <DialogDescription>
              {after?.total
                ? `The ${after.total} record${after.total === 1 ? "" : "s"} dated from this day on will be posted to the books now. `
                : ""}
              Once anything is posted, the date is locked.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            <StatTile label="Brought forward" value={`${preview.data?.before.invoices ?? 0} Invoices`} sub={`${preview.data?.before.payments ?? 0} Payments`} />
            <StatTile label="Posted now" value={`${after?.total ?? 0} records`} sub="each with its own entry" />
          </div>
          {after?.warnings.length ? (
            <Callout>
              <ul className="space-y-1">
                {after.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Callout>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Save and post
            </Button>
          </DialogFooter>
        </FormDialogContent>
      </Dialog>
      <ChangeStartDateDialog open={changing} current={saved} firstActivity={firstDay(settings)} onClose={() => setChanging(false)} />
    </section>
  );
}

/**
 * Change a started System Start Date: preview what moves, give a reason,
 * confirm. Later → entries before it are reversed and become balances brought
 * forward; earlier → the records in between are posted. Nothing is deleted.
 */
/** The first recorded day as "YYYY-MM-DD" (business day), for the date pickers. */
const firstDay = (s: BooksSettings | undefined) =>
  s?.firstActivity ? { day: toDateInput(s.firstActivity.date), what: s.firstActivity.what } : null;

function ChangeStartDateDialog({
  open,
  current,
  firstActivity,
  onClose,
}: {
  open: boolean;
  current: string;
  firstActivity: { day: string; what: string } | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) {
      setDate(current);
      setReason("");
    }
  }, [open, current]);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date !== current;

  const preview = useQuery({
    queryKey: ACCOUNTING_KEYS.systemStartChangePreview(date),
    queryFn: () => accountingGet<SystemStartChangePreview>(`/system-start/change-preview?date=${date}`),
    enabled: open && valid,
  });
  const p = preview.data;
  const blocked = !!p?.blockingManualJournals.length;

  const change = useMutation({
    mutationFn: () => accountingSend<BooksSettings & { reversed?: number }>("/system-start/change", "POST", { date, reason: reason.trim() }),
    onSuccess: (out) => {
      const posted = out.posted?.total ?? 0;
      const reversed = out.reversed ?? 0;
      adminToast({
        title: `System Start Date changed to ${fmtDay(out.booksStartDate)}`,
        description:
          [reversed ? `${reversed} entr${reversed === 1 ? "y" : "ies"} moved into balances brought forward` : "", posted ? `${posted} record${posted === 1 ? "" : "s"} posted` : ""]
            .filter(Boolean)
            .join(" · ") || "Review the balances brought forward and confirm them.",
      });
      onClose();
      queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
    },
    onError: (e) => adminToast({ title: "Could not change the date", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Change the System Start Date</DialogTitle>
          <DialogDescription>
            Currently {fmtDay(current || null)}. Nothing is deleted: entries are reversed or posted so the books match the new date, and the balances brought forward
            are worked out again.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="change-start">New start date</Label>
          <StartDatePicker id="change-start" value={date} onChange={setDate} firstActivity={firstActivity} current={current} />
          {date === current ? (
            <p className="text-xs text-amber-700">This is already the start date — pick a different day to change it.</p>
          ) : null}
        </div>

        {valid ? (
          preview.error ? (
            <Callout>{preview.error instanceof Error ? preview.error.message : "Not a valid date"}</Callout>
          ) : preview.isLoading || !p ? (
            <SkeletonBar className="h-20 w-full" />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {p.direction === "LATER" ? (
                  <StatTile
                    label="Moved into balances"
                    value={`${p.toReverse} entr${p.toReverse === 1 ? "y" : "ies"}`}
                    sub={`dated before ${fmtDay(p.to)}, reversed`}
                    tone={p.toReverse ? "amber" : undefined}
                  />
                ) : (
                  <StatTile label="Posted one by one" value={`${p.after.total} records`} sub={`from ${fmtDay(p.to)} on`} tone={p.after.total ? "amber" : undefined} />
                )}
                <StatTile
                  label="Balances brought forward"
                  value={p.openingBalancesConfirmed ? "Re-opened" : "To review"}
                  sub={`worked out at ${fmtDay(p.to)}`}
                />
              </div>
              {blocked ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                  <p className="font-medium">Reverse these Manual Journals first — they are dated before {fmtDay(p.to)}:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {p.blockingManualJournals.slice(0, 5).map((m) => (
                      <li key={m.id}>
                        {m.number ? `MJ-${String(m.number).padStart(4, "0")} · ` : ""}
                        {m.memo} ({fmtDay(m.date)})
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )
        ) : null}

        <div className="grid gap-1.5">
          <Label htmlFor="change-reason">Reason</Label>
          <Input
            id="change-reason"
            className={fieldCls}
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. The accountant starts the books on 1 August"
          />
        </div>
        {(() => {
          const why = !/^\d{4}-\d{2}-\d{2}$/.test(date)
            ? "Pick the new start date."
            : date === current
              ? "Pick a date different from the current start date."
              : preview.isLoading
                ? "Checking what this date changes…"
                : preview.error || !p
                  ? "The preview could not load — see the message above, or restart the server and try again."
                  : blocked
                    ? "Reverse the Manual Journals listed above first."
                    : !reason.trim()
                      ? "Write a reason to continue."
                      : null;
          return why ? (
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              {preview.isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              {why}
            </p>
          ) : null;
        })()}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => change.mutate()}
            disabled={!valid || !p || blocked || !reason.trim() || change.isPending}
            title={
              !valid
                ? "Pick a date different from the current one"
                : blocked
                  ? "Reverse the Manual Journals listed above first"
                  : !reason.trim()
                    ? "Give a reason"
                    : undefined
            }
          >
            {change.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Change date
          </Button>
        </DialogFooter>
      </FormDialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------- 2. the records

function RecordsStep({ settings }: { settings: BooksSettings | undefined }) {
  const queryClient = useQueryClient();
  const [lastRun, setLastRun] = useState<CatchUp | null>(null);
  const started = !!settings?.booksStartDate;
  const waiting = settings?.catchUp;

  const [progress, setProgress] = useState<number | null>(null);
  const run = useMutation({
    // Each call posts for ~20 seconds; keep asking until nothing is left (or a call makes no progress).
    mutationFn: async () => {
      let total = 0;
      const failed: CatchUp["failed"] = [];
      let out: BooksSettings;
      setProgress(0);
      try {
        for (;;) {
          out = await accountingSend<BooksSettings>("/catch-up", "POST", {});
          total += out.posted?.total ?? 0;
          failed.push(...(out.posted?.failed ?? []));
          setProgress(total);
          const left = out.posted?.remaining ?? 0;
          if (!left || !(out.posted?.total || out.posted?.failed.length)) break;
        }
      } finally {
        setProgress(null);
      }
      return { ...out!, posted: { ...out!.posted!, total, failed } };
    },
    onSuccess: (out) => {
      setLastRun(out.posted ?? null);
      const n = out.posted?.total ?? 0;
      adminToast({
        title: n ? `${n} record${n === 1 ? "" : "s"} posted` : "Nothing was waiting",
        description: out.posted?.failed.length ? `${out.posted.failed.length} could not be posted — see below.` : undefined,
        variant: out.posted?.failed.length ? "destructive" : undefined,
      });
      queryClient.invalidateQueries({ queryKey: ACCOUNTING_KEYS.all });
    },
    onError: (e) =>
      adminToast({ title: "Could not post", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <section id="records" className="scroll-mt-6 space-y-3">
      <StepHeading
        n={2}
        title="Records from the start date"
        description="Every Invoice, Payment, Expense and other money record dated from the start date on gets its own Journal Entry. Records saved before the date was set are posted for you."
      />
      {!started ? (
        <LockedStep text="Set the System Start Date first." />
      ) : (
        <Section bodyClassName="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile label="Posted to the books" value={(settings?.entryCount ?? 0).toLocaleString()} sub="Journal Entries" tone="emerald" />
            <StatTile
              label="Waiting"
              value={(waiting?.total ?? 0).toLocaleString()}
              sub={waiting?.total ? "records not in the books yet" : "nothing waiting"}
              tone={waiting?.total ? "amber" : undefined}
            />
            <StatTile label="Started" value={fmtDay(settings?.booksStartDate ?? null)} sub="System Start Date" />
          </div>
          {waiting?.total ? (
            <div className="flex flex-col gap-3 rounded-xl border border-sky-200/80 bg-sky-50/70 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-sky-500/30 dark:bg-sky-500/10">
              <div className="space-y-2">
                <p className="flex items-center gap-2 text-sm font-medium text-sky-900 dark:text-sky-200">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Updating the books automatically — {waiting.total} record{waiting.total === 1 ? "" : "s"} to go
                </p>
                <p className="text-xs text-sky-800/80">
                  Nothing to do: the system reads them from your records and posts them in the background. This page refreshes by itself.
                </p>
                <KindChips catchUp={waiting} />
              </div>
              {lastRun?.failed.length || (!settings?.syncing && waiting.total) ? (
                <Button variant="outline" size="sm" className="shrink-0 border-slate-300 bg-white" onClick={() => run.mutate()} disabled={run.isPending}>
                  <RefreshCw className={cn("h-3.5 w-3.5", run.isPending && "animate-spin")} /> {run.isPending ? `Retrying… ${progress ?? 0}` : "Retry now"}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50/60 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" /> Every record from the start date on is in the books.
              </span>
              <Button variant="ghost" size="sm" className="text-emerald-800 hover:bg-emerald-100/60" onClick={() => run.mutate()} disabled={run.isPending}>
                <RefreshCw className={cn("h-3.5 w-3.5", run.isPending && "animate-spin")} /> Check again
              </Button>
            </div>
          )}
          {waiting?.warnings.length ? (
            <Callout>
              <ul className="space-y-1">
                {waiting.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Callout>
          ) : null}
          {lastRun?.failed.length ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              <p className="font-medium">{lastRun.failed.length} could not be posted</p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                {lastRun.failed.slice(0, 10).map((f) => (
                  <li key={`${f.kind}-${f.id}`}>
                    {CATCH_UP_LABEL[f.kind] ?? f.kind}: {f.error}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Section>
      )}
    </section>
  );
}

// ------------------------------------------------------------ today

function TodayStep({ started }: { started: boolean }) {
  const { data, isLoading } = useQuery({
    queryKey: ACCOUNTING_KEYS.tenantBalances,
    queryFn: () => accountingGet<TenantBalances>("/tenant-balances"),
  });
  const rows: { label: string; value: number }[] = data
    ? [
        { label: "Rent", value: data.owed.RENT },
        { label: "Security deposits", value: data.owed.SECURITY_DEPOSIT },
        { label: "Water", value: data.owed.WATER },
        { label: "Electricity", value: data.owed.ELECTRICITY },
        { label: "Waste", value: data.owed.WASTE },
      ]
    : [];
  return (
    <section id="today" className="scroll-mt-6 space-y-3">
      <div className="flex items-center gap-2">
        <History className="h-4 w-4 text-slate-400" />
        <h2 className="font-sans text-base font-semibold tracking-tight text-slate-900 dark:text-foreground">Where Tenant balances stand today</h2>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Section
          title={
            <span className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-orange-600" /> Tenant Receivable
            </span>
          }
          description={data ? `What Tenants still owe on ${data.openInvoices} Invoice${data.openInvoices === 1 ? "" : "s"}, by charge` : "What Tenants still owe, by charge"}
          flush
        >
          <dl className="divide-y divide-slate-100 dark:divide-border">
            {isLoading
              ? Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="px-5 py-3">
                    <SkeletonBar className="h-4 w-full" />
                  </div>
                ))
              : rows.map((r) => (
                  <div key={r.label} className="flex items-center justify-between px-5 py-2.5 text-sm">
                    <dt className="text-slate-600 dark:text-muted-foreground">{r.label}</dt>
                    <dd className={cn("tabular-nums", r.value ? "font-medium text-slate-900 dark:text-foreground" : "text-slate-400")}>{money(r.value)}</dd>
                  </div>
                ))}
            {data ? (
              <div className="flex items-center justify-between bg-slate-50/80 px-5 py-3 text-sm dark:bg-muted/40">
                <dt className="font-semibold text-slate-900 dark:text-foreground">Total owed</dt>
                <dd className="font-semibold tabular-nums text-slate-900 dark:text-foreground">{money(data.owed.total)}</dd>
              </div>
            ) : null}
          </dl>
        </Section>
        <Section
          title={
            <span className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-slate-500" /> Security Deposits
            </span>
          }
          description="Owed back to Tenants one day — a liability. Counted from the day it is invoiced."
        >
          <div className="grid grid-cols-3 gap-2">
            <StatTile label="Invoiced" value={data ? money(data.deposits.invoiced) : ""} loading={isLoading} />
            <StatTile label="Received" value={data ? money(data.deposits.received) : ""} loading={isLoading} tone="emerald" />
            <StatTile
              label="Not yet received"
              value={data ? money(data.deposits.notYetReceived) : ""}
              loading={isLoading}
              tone={data?.deposits.notYetReceived ? "amber" : undefined}
            />
          </div>
          <p className="mt-3 text-xs text-slate-500">
            The part not yet received is also inside Tenant Receivable, until the Tenant pays it.
            {!started ? " These figures come from the records; the books start once the System Start Date is set." : ""}
          </p>
        </Section>
      </div>
    </section>
  );
}
