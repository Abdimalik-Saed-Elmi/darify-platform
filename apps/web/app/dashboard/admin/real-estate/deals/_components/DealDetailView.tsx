"use client";

// Follows: app/dashboard/admin/financial/invoices/_components/InvoiceDetailView.tsx:285-381 (catalogue rows 22-26, 33): breadcrumb,
// hero card with the status badge above the h1 and right-aligned actions (destructive last and red), a StatCard grid, local
// Section / DetailRow copies. The stages are ProgressRail (system-start/page.tsx:125-160) in its own two-column layout (row 23), and
// the dated, attributed history is the StockHistorySection table shape (Date, What badge, Details, By).
// Refusals: the API's own sentence in the red toast (pattern 16); a refused close (a possible double sale) is the inline red block
// of CreateInvoiceForm's FeedbackBlock instead, because the refusal is the point of that screen.

import Link from "@/lib/portal-link";
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  Coins,
  FileText,
  Flag,
  Handshake,
  History,
  KeyRound,
  Pencil,
  Undo2,
  User,
  Wallet,
  XCircle,
} from "lucide-react";

import { useSalesUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { DateInput } from "@/components/ui/date-input";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { todayLocal } from "@/lib/local-day";
import { cn } from "@/lib/utils";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import {
  CashAndBankAccountSelect,
  useActiveCashAndBankAccounts,
} from "@/app/dashboard/admin/financial/_components/CashAndBankAccountSelect";
import { CorrectDepositDialog } from "./CorrectDepositDialog";
import { HandoverDialog } from "./HandoverDialog";
import { ProgressRail } from "./ProgressRail";
import { dealPaths, unitLabel, useCompanyUserNames, useDealParties, useDeals, useDealHandover, useListing, usePartyNames, useUnitLabels, userName } from "./deal-api";
import {
  dealHref,
  dealKeys,
  dealOccurredAt,
  dealStatus,
  eventLabel,
  moneyMinor,
  TERMINAL_STATES,
  type DealEventRow,
  type DealView,
} from "./deal-types";

function DetailRow({ label, value }: { label: string; value?: React.ReactNode }) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">{value}</dd>
    </div>
  );
}

function Section({
  id,
  title,
  description,
  icon: Icon,
  iconColor = "text-slate-600",
  iconBg = "bg-slate-100",
  badge,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  icon?: React.ElementType;
  iconColor?: string;
  iconBg?: string;
  badge?: string | number;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", iconBg)}>
              <Icon className={cn("h-4 w-4", iconColor)} />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
            {description && <p className="truncate text-xs text-slate-500">{description}</p>}
          </div>
        </div>
        {badge != null && (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{badge}</span>
        )}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Local copy of CreateInvoiceForm.tsx FeedbackBlock (1597-1626): the API sentence in a red block. */
function FeedbackBlock({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
      <div className="min-w-0">
        <p className="text-xs font-medium text-red-700">{message}</p>
        <p className="mt-1 text-xs text-red-600">The deal stays in closing. Resolve the hold with the parties, then close again.</p>
      </div>
    </div>
  );
}

const when = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const day = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";

const transitionTo = (deal: DealView, state: string) => deal.events.find((e) => e.kind === "TRANSITION" && e.toState === state);

/** What the History "Details" column says about one event, from the event's own note and facts. */
function eventDetails(e: DealEventRow): string {
  const f = (e.facts ?? {}) as Record<string, number | string | boolean | undefined>;
  const parts: string[] = [];
  if (e.kind === "DEPOSIT_CORRECTED") {
    parts.push(`${moneyMinor(Number(f.fromMinor))} → ${moneyMinor(Number(f.toMinor))}`);
    if (f.acknowledgeShortfall) parts.push("shortfall acknowledged");
  } else if (e.kind === "TRANSITION") {
    if (e.toState === "RESERVATION" && f.amountMinor != null) {
      parts.push(`Deposit ${moneyMinor(Number(f.amountMinor))}`);
      if (f.agreedPriceMinor != null) parts.push(`agreed price ${moneyMinor(Number(f.agreedPriceMinor))}`);
    } else if (f.effect === "REFUND" && f.amountMinor != null) parts.push(`Deposit ${moneyMinor(Number(f.amountMinor))} refunded`);
    else if (f.effect === "FORFEIT" && f.amountMinor != null) parts.push(`Deposit ${moneyMinor(Number(f.amountMinor))} forfeited, owed to the seller`);
    else if (f.effect === "APPLY" && f.amountMinor != null) parts.push(`Deposit ${moneyMinor(Number(f.amountMinor))} applied to the price`);
  }
  if (e.note) parts.push(e.note);
  return parts.join(" · ");
}

export function DealDetailView({ deal }: { deal: DealView }) {
  const { readOnly } = useSalesUse();
  const queryClient = useQueryClient();
  const users = useCompanyUserNames();
  const units = useUnitLabels([deal.unitId]);
  const allDeals = useDeals();
  // Names come from the owners of every unit in a deal (a buyer in one deal may own another deal's unit) and association owners (R9-2).
  const parties = usePartyNames([deal.unitId, ...(allDeals.data ?? []).map((d) => d.unitId)]);
  const dealParties = useDealParties([deal.id]);
  const listing = useListing(deal.listingId);
  const handover = useDealHandover(deal.unitId, deal.id);
  const accounts = useActiveCashAndBankAccounts();

  const [confirm, setConfirm] = useState<null | "closing" | "close" | "withdraw" | "fall" | "forfeit">(null);
  const [correctOpen, setCorrectOpen] = useState(false);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [refundAccountId, setRefundAccountId] = useState("");
  const [moveOn, setMoveOn] = useState(todayLocal());
  const [closeRefusal, setCloseRefusal] = useState<string | null>(null);

  const unitText = unitLabel(units.data?.[deal.unitId]) || dealParties.data?.[deal.id]?.unitNumber || "";
  const buyer = dealParties.data?.[deal.id]?.buyer || (parties.names.get(deal.buyerPersonId) ?? "");
  const seller = deal.sellerPersonId ? dealParties.data?.[deal.id]?.seller || (parties.names.get(deal.sellerPersonId) ?? "") : "";
  const status = dealStatus(deal.state);
  const terminal = TERMINAL_STATES.includes(deal.state);
  const holding = (deal.state === "RESERVATION" || deal.state === "CLOSING") && !deal.depositOutcome && deal.depositMinor > 0;
  const by = (e?: DealEventRow) => (e ? userName(users.data, e.byUserId) : "");
  const accountName = (id: string | null) => accounts.data?.find((a) => a.id === id)?.name ?? "";

  const eOffer = transitionTo(deal, "OFFER");
  const eReserve = transitionTo(deal, "RESERVATION");
  const eClosing = transitionTo(deal, "CLOSING");
  const eClosed = transitionTo(deal, "CLOSED");
  const eExit = deal.events.find((e) => e.kind === "TRANSITION" && ["WITHDRAWN", "FALLEN_THROUGH", "FORFEITED"].includes(e.toState));

  const hint = (e?: DealEventRow, pending = "Not yet") => (e ? [day(e.occurredAt), by(e)].filter(Boolean).join(" · ") : pending);
  const steps = [
    { id: "offer", title: "Offer", hint: hint(eOffer), done: !!eOffer },
    { id: "reservation", title: "Reservation", hint: hint(eReserve, deal.state === "OFFER" ? "Waiting for the deposit" : "Not reached"), done: !!eReserve },
    { id: "closing", title: "Closing", hint: eClosed ? `Closed ${hint(eClosed)}` : eClosing ? `Started ${hint(eClosing)}` : "Not yet", done: !!eClosed },
  ];

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: dealKeys.one(deal.id) }),
      queryClient.invalidateQueries({ queryKey: dealKeys.list }),
      queryClient.invalidateQueries({ queryKey: ["cash-and-bank-accounts"] }),
      queryClient.invalidateQueries({ queryKey: ["sales-listing", deal.listingId] }),
    ]);
  };

  const move = useMutation({
    mutationFn: async (a: { path: string; body?: Record<string, unknown>; kind: string }) => {
      const res = await apiFetch<unknown>(a.path, { method: "POST", body: JSON.stringify(a.body ?? {}) });
      if (!res.success) {
        const hold = (res as { data?: { hold?: unknown } }).data?.hold;
        if (a.kind === "close" && res.status === 409 && hold) {
          setCloseRefusal(formatApiError(res.error));
          throw Object.assign(new Error(formatApiError(res.error)), { flagged: true });
        }
        throw new Error(formatApiError(res.error));
      }
      return a.kind;
    },
    onSuccess: async (kind) => {
      setConfirm(null);
      setCloseRefusal(null);
      const title = { closing: "Closing started", close: "Sale closed", withdraw: "Deal withdrawn", fall: "Deal fell through", forfeit: "Deposit forfeited" }[kind];
      adminToast({ title: title ?? "Deal updated" });
      await invalidate();
    },
    onError: (e: Error & { flagged?: boolean }, a) => {
      setConfirm(null);
      if (e.flagged) return;
      const title = {
        closing: "Could not start closing",
        close: "Could not close the sale",
        withdraw: "Withdraw failed",
        fall: "Fall-through failed",
        forfeit: "Forfeit failed",
      }[a.kind];
      adminToast({ title: title ?? "Error", description: e.message, variant: "destructive" });
    },
  });

  const correct = useMutation({
    mutationFn: async (input: { depositMinor: number; note: string }) => {
      const res = await apiFetch(dealPaths.depositCorrection(deal.id), { method: "POST", body: JSON.stringify(input) });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      setCorrectOpen(false);
      adminToast({ title: "Deposit corrected" });
      await invalidate();
    },
    onError: (e) => {
      adminToast({ title: "Correction failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" });
    },
  });

  const heldText = moneyMinor(deal.depositMinor);
  const handedOver = handover.data;
  const events = useMemo(() => [...deal.events].reverse(), [deal.events]);

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link href={dealHref.list} className="transition-colors hover:text-slate-900">
          Deals
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{unitText || "Deal"}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-teal-500 via-emerald-500 to-cyan-500" />
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-teal-50 to-emerald-50 shadow-sm ring-1 ring-teal-100 md:h-[72px] md:w-[72px]">
              <Handshake className="h-8 w-8 text-teal-500" />
            </div>
            <div className="min-w-0 space-y-2">
              <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide", status.tone)}>{status.label}</span>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">{unitText || "Deal"}</h1>
              <p className="text-sm text-slate-500">
                Buyer {buyer || <span className="italic text-slate-400">name not available</span>} · Seller{" "}
                {seller || <span className="italic text-slate-400">name not available</span>}
              </p>
            </div>
          </div>

          {!readOnly ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            {deal.state === "OFFER" && (
              <Button size="sm" asChild className="bg-linear-to-r from-emerald-600 to-teal-600 shadow-sm hover:from-emerald-500 hover:to-teal-500">
                <Link href={dealHref.reserve(deal.id)}>
                  <Wallet className="mr-1.5 h-4 w-4" />
                  Take deposit
                </Link>
              </Button>
            )}
            {deal.state === "RESERVATION" && (
              <Button size="sm" onClick={() => { setMoveOn(todayLocal()); setConfirm("closing"); }}>
                <KeyRound className="mr-1.5 h-4 w-4" />
                Start closing
              </Button>
            )}
            {deal.state === "CLOSING" && (
              <Button size="sm" className="bg-emerald-600 shadow-sm hover:bg-emerald-700" onClick={() => { setMoveOn(todayLocal()); setConfirm("close"); }}>
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                Close sale
              </Button>
            )}
            {holding && (
              <Button variant="outline" size="sm" className="border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100" onClick={() => setCorrectOpen(true)}>
                <Pencil className="mr-1.5 h-4 w-4" />
                Correct deposit
              </Button>
            )}
            {deal.state === "CLOSED" && !handedOver && !handover.isLoading && (
              <Button size="sm" className="bg-slate-900 shadow-sm hover:bg-slate-800" onClick={() => setHandoverOpen(true)}>
                <ArrowRightLeft className="mr-1.5 h-4 w-4" />
                Hand over unit
              </Button>
            )}
            {!terminal && (
              <>
                <Button variant="outline" size="sm" disabled={move.isPending} onClick={() => setConfirm("withdraw")}>
                  <Undo2 className="mr-1.5 h-4 w-4" />
                  Withdraw
                </Button>
                <Button variant="outline" size="sm" className="border-red-200 text-red-700 hover:bg-red-50" disabled={move.isPending} onClick={() => setConfirm("fall")}>
                  <XCircle className="mr-1.5 h-4 w-4" />
                  Fall through
                </Button>
                <Button variant="destructive" size="sm" disabled={move.isPending} onClick={() => setConfirm("forfeit")}>
                  <Flag className="mr-1.5 h-4 w-4" />
                  Forfeit deposit
                </Button>
              </>
            )}
          </div>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Offer price" value={moneyMinor(deal.offerPriceMinor)} icon={CurrencyIcon} iconClass="bg-slate-100 [&_svg]:text-slate-600" />
        <StatCard
          label="Agreed price"
          value={deal.agreedPriceMinor != null ? moneyMinor(deal.agreedPriceMinor) : "—"}
          icon={CurrencyIcon}
          iconClass="bg-blue-50 [&_svg]:text-blue-600"
        />
        <StatCard
          label={deal.depositOutcome ? "Deposit" : "Deposit held"}
          value={deal.depositMinor > 0 ? heldText : "—"}
          sub={deal.depositOutcome ? deal.depositOutcome.replace(/_/g, " ").toLowerCase() : undefined}
          icon={Coins}
          iconClass="bg-violet-50 [&_svg]:text-violet-600"
        />
        <StatCard label="Since" value={day(deal.stateChangedAt)} sub={status.label} icon={Calendar} iconClass="bg-emerald-50 [&_svg]:text-emerald-600" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <ProgressRail steps={steps} loading={users.isLoading || parties.isLoading} />
        <div className="min-w-0 space-y-6">
          {closeRefusal ? <FeedbackBlock message={closeRefusal} /> : null}

          {eExit ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
              <span className="font-semibold">{dealStatus(eExit.toState).label}</span> on {day(eExit.occurredAt)}
              {by(eExit) ? ` by ${by(eExit)}` : ""}.{eExit.note ? ` ${eExit.note}` : ""}
            </div>
          ) : null}

          <Section id="offer" title="Offer" description={hint(eOffer)} icon={FileText} iconBg="bg-amber-50" iconColor="text-amber-600">
            <dl>
              <DetailRow label="Offer price" value={moneyMinor(deal.offerPriceMinor)} />
              <DetailRow label="Buyer" value={buyer || <span className="font-normal italic text-slate-400">Name not available</span>} />
              <DetailRow label="Seller" value={seller || <span className="font-normal italic text-slate-400">Name not available</span>} />
              <DetailRow label="Listing" value={listing.data ? `Asking ${listing.data.askingPrice} · ${listing.data.state.replace(/_/g, " ").toLowerCase()}` : undefined} />
              <DetailRow label="Offered on" value={when(eOffer?.occurredAt)} />
              <DetailRow label="Recorded by" value={by(eOffer)} />
            </dl>
          </Section>

          <Section id="reservation" title="Reservation and deposit" description={hint(eReserve, "Not reached")} icon={Wallet} iconBg="bg-violet-50" iconColor="text-violet-600">
            {eReserve ? (
              <dl>
                <DetailRow label="Agreed price" value={deal.agreedPriceMinor != null ? moneyMinor(deal.agreedPriceMinor) : undefined} />
                <DetailRow label="Deposit" value={heldText} />
                <DetailRow label="Paid into" value={accountName(deal.depositAccountId)} />
                <DetailRow label="Received on" value={when(deal.depositReceivedAt)} />
                <DetailRow label="Reserved by" value={by(eReserve)} />
                <DetailRow
                  label="Deposit outcome"
                  value={deal.depositOutcome ? `${deal.depositOutcome.replace(/_/g, " ").toLowerCase()} on ${day(deal.depositSettledAt)}` : "Held for the buyer"}
                />
                <DetailRow label="Refunded from" value={accountName(deal.depositSettledAccountId)} />
              </dl>
            ) : (
              <p className="text-sm text-slate-500">No deposit yet. Taking the deposit reserves the unit for the buyer.</p>
            )}
          </Section>

          <Section id="closing" title="Closing" description={eClosed ? hint(eClosed) : eClosing ? `Started ${hint(eClosing)}` : "Not reached"} icon={KeyRound} iconBg="bg-teal-50" iconColor="text-teal-600">
            {eClosing || eClosed ? (
              <dl>
                <DetailRow label="Closing started" value={when(eClosing?.occurredAt)} />
                <DetailRow label="Started by" value={by(eClosing)} />
                <DetailRow label="Sale closed" value={when(eClosed?.occurredAt)} />
                <DetailRow label="Closed by" value={by(eClosed)} />
                <DetailRow
                  label="Handover"
                  value={
                    handedOver
                      ? `Handed over ${day(handedOver.transferDate)} ${handedOver.to === "pm" ? "into Property Management" : handedOver.to === "none" ? "to the buyer, in no business yet" : "into an owners' association"}`
                      : eClosed && !handover.isLoading
                        ? "Not handed over yet"
                        : undefined
                  }
                />
              </dl>
            ) : (
              <p className="text-sm text-slate-500">Closing starts once the deposit is taken. Closing checks the title for a possible double sale.</p>
            )}
          </Section>

          <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_1px_3px_rgba(15,23,42,0.06)]">
            <div className="border-b border-slate-100 px-6 py-4">
              <h2 className="font-sans text-[15px] font-semibold tracking-tight text-slate-900">History</h2>
              <p className="mt-1 text-sm text-slate-600">Every change to this deal and its deposit, newest first, with who.</p>
            </div>
            {events.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
                <History className="h-8 w-8 text-slate-300" />
                <p className="text-sm text-slate-500">Nothing recorded yet.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                      <th className="h-9 px-5 py-2">Date</th>
                      <th className="h-9 px-5 py-2">What</th>
                      <th className="h-9 px-5 py-2">Details</th>
                      <th className="h-9 px-5 py-2">By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {events.map((e) => {
                      const l = eventLabel(e);
                      const name = by(e);
                      return (
                        <tr key={e.id} className="hover:bg-slate-50/60">
                          <td className="whitespace-nowrap px-5 py-3 text-slate-700">{when(e.occurredAt)}</td>
                          <td className="px-5 py-3">
                            <Badge variant="outline" className={l.cls}>
                              {l.label}
                            </Badge>
                          </td>
                          <td className="px-5 py-3 text-slate-600">{eventDetails(e) || "—"}</td>
                          <td className="px-5 py-3">
                            {name ? (
                              <span className="inline-flex items-center gap-1.5 text-slate-700">
                                <User className="h-3.5 w-3.5 text-slate-400" />
                                {name}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirm === "closing"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Start closing?"
        description={
          <>
            <p>The deal moves from reservation to closing. No money moves.</p>
            <MoveDate label="Closing started on" value={moveOn} onChange={setMoveOn} />
          </>
        }
        confirmLabel="Start closing"
        confirmDisabled={!moveOn}
        loading={move.isPending}
        loadingLabel="Starting…"
        preventAutoClose
        onConfirm={() => move.mutate({ kind: "closing", path: dealPaths.startClosing(deal.id), body: { occurredAt: dealOccurredAt(moveOn) } })}
      />
      <ConfirmActionDialog
        open={confirm === "close"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Close the sale?"
        description={
          <>
            <p>The title is checked for a possible double sale. If it passes, the deposit of {heldText} is applied to the price and the buyer becomes the unit&apos;s title holder.</p>
            <MoveDate label="Sale closed on" value={moveOn} onChange={setMoveOn} />
            <p className="text-xs text-slate-500">After closing, hand the unit over to give the buyer the ownership.</p>
          </>
        }
        confirmLabel="Close sale"
        confirmDisabled={!moveOn}
        loading={move.isPending}
        loadingLabel="Closing…"
        preventAutoClose
        onConfirm={() => move.mutate({ kind: "close", path: dealPaths.close(deal.id), body: { occurredAt: dealOccurredAt(moveOn) } })}
      />
      <ConfirmActionDialog
        open={confirm === "withdraw"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Withdraw this deal?"
        tone="warning"
        description={
          <>
            <p>A party withdraws. {holding ? `The deposit of ${heldText} is refunded to the buyer.` : "No deposit is held."}</p>
            {holding ? <RefundFrom value={refundAccountId} onChange={setRefundAccountId} /> : null}
          </>
        }
        confirmLabel="Yes, withdraw"
        loading={move.isPending}
        loadingLabel="Withdrawing…"
        preventAutoClose
        onConfirm={() => move.mutate({ kind: "withdraw", path: dealPaths.withdraw(deal.id), body: { refundAccountId: refundAccountId || undefined } })}
      />
      <ConfirmActionDialog
        open={confirm === "fall"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Record this deal as fallen through?"
        tone="destructive"
        description={
          <>
            <p>The deal fails for a reason that is not the buyer&apos;s default (title, finance, the seller). {holding ? `The deposit of ${heldText} is refunded to the buyer.` : "No deposit is held."}</p>
            {holding ? <RefundFrom value={refundAccountId} onChange={setRefundAccountId} /> : null}
            <p className="text-xs text-slate-500">This action cannot be undone.</p>
          </>
        }
        confirmLabel="Yes, fall through"
        loading={move.isPending}
        loadingLabel="Recording…"
        preventAutoClose
        onConfirm={() => move.mutate({ kind: "fall", path: dealPaths.fallThrough(deal.id), body: { refundAccountId: refundAccountId || undefined } })}
      />
      <ConfirmActionDialog
        open={confirm === "forfeit"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Forfeit the deposit?"
        tone="destructive"
        description={
          <>
            <p>The buyer defaults. {holding ? `The deposit of ${heldText} is kept and owed to the seller; the buyer gets nothing back.` : "No deposit is held."}</p>
            <p className="text-xs text-slate-500">This action cannot be undone.</p>
          </>
        }
        confirmLabel="Yes, forfeit deposit"
        loading={move.isPending}
        loadingLabel="Forfeiting…"
        preventAutoClose
        onConfirm={() => move.mutate({ kind: "forfeit", path: dealPaths.forfeit(deal.id) })}
      />

      <CorrectDepositDialog
        open={correctOpen}
        onOpenChange={setCorrectOpen}
        currentMinor={deal.depositMinor}
        pending={correct.isPending}
        onConfirm={(v) => correct.mutate(v)}
      />
      <HandoverDialog
        open={handoverOpen}
        onOpenChange={setHandoverOpen}
        dealId={deal.id}
        unitId={deal.unitId}
        unitText={unitText}
        buyerName={buyer}
      />
    </div>
  );
}

/** The date of a deal move: the day it happened (a DateInput as RecordPaymentForm "Payment date"; the API's `occurredAt`), in the shape of RefundFrom below. */
function MoveDate({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5 pt-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <DateInput value={value} onChange={(e) => onChange(e.target.value)} max={todayLocal()} />
      <p className="text-xs text-slate-500">Not before the deal&apos;s previous step, not in the future.</p>
    </div>
  );
}

/** The money choice of TerminationWizard's deposit settlement (a Cash & Bank select), optional here: the API refunds from the account the deposit was paid into. */
function RefundFrom({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5 pt-1">
      <span className="text-sm font-medium text-slate-700">Refund paid from (Cash &amp; Bank)</span>
      <CashAndBankAccountSelect value={value} onValueChange={onChange} />
      <p className="text-xs text-slate-500">Leave empty to refund from the account the deposit was paid into.</p>
    </div>
  );
}
