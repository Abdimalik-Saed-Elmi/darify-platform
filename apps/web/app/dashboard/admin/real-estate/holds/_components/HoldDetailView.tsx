"use client";

// Follows: app/dashboard/admin/units/_components/UnitDetailView.tsx (catalogue row 31, pattern 2): breadcrumb, hero with the status above
// the h1 and actions on the right, then two columns of Sections. `Section` and `DetailRow` are copied locally as every detail view does.
// The explained refusal follows CreateInvoiceForm.tsx FeedbackBlock (red block, API sentence, link); the uphold's weight follows
// hard-delete-confirm-dialog.tsx (typed confirmation). Everything shown is what the hold's own record says.

import Link from "@/lib/portal-link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileText, Gavel, Info, Printer, ShieldAlert, ShieldCheck, ShieldX, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/business-kit";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { cn } from "@/lib/utils";
import { holdHref, holdPaths } from "./hold-api";
import { useSalesUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { ResolveHoldDialog } from "./ResolveHoldDialog";
import { HOLD_STATE_LABEL, HOLD_STATE_PILL, holdKeys, holdState, matchLabel, type ChainBrief, type CounterpartDeal, type HoldRow } from "./hold-types";

function DetailRow({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">{value}</dd>
    </div>
  );
}

function Section({ title, description, icon: Icon, tone = "bg-slate-100 text-slate-600", children }: { title: string; description?: string; icon?: React.ElementType; tone?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        {Icon && (
          <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", tone)}>
            <Icon className="h-4 w-4" />
          </div>
        )}
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
          {description && <p className="truncate text-xs text-slate-500">{description}</p>}
        </div>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

const ids = (p: { identityNumbers: string[] } | null) => (p && p.identityNumbers.length ? `ID ${p.identityNumbers.join(", ")}` : "no identity number");

function DealLine({ d }: { d: CounterpartDeal }) {
  return (
    <li className="text-sm text-slate-700">
      Buyer <span className="font-medium text-slate-900">{d.buyer.name ?? "(no name)"}</span> ({ids(d.buyer)}), deal {d.state.toLowerCase().replace(/_/g, " ")}
      {d.events.length > 0 && <span className="text-slate-500">, last move {formatOwnerInvoiceDate(d.events[d.events.length - 1].occurredAt)}</span>}
    </li>
  );
}

function ChainCard({ chain, heading }: { chain: ChainBrief | null; heading: string }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{heading}</p>
      {!chain ? (
        <p className="mt-1 text-sm text-slate-500">No title evidence chain.</p>
      ) : (
        <div className="mt-1 space-y-1 text-sm text-slate-700">
          <p>
            Plot {chain.plotNumber ?? "—"} · Parcel {chain.parcelNumber ?? "—"} · completeness{" "}
            <Link href={`/dashboard/admin/real-estate/titles/${chain.unitId}`} className="font-medium text-slate-900 underline-offset-2 hover:underline">
              {chain.completenessScore} / 100
            </Link>
          </p>
          {chain.coordinates && (
            <p className="tabular-nums text-slate-600">
              {chain.coordinates.latitude}, {chain.coordinates.longitude}
              {chain.coordinates.accuracyM != null ? ` (± ${chain.coordinates.accuracyM} m)` : ""}
            </p>
          )}
          {chain.address && <p className="text-slate-600">{chain.address}</p>}
          <ol className="mt-1 space-y-0.5 text-xs text-slate-600">
            {chain.owners.map((o) => (
              <li key={o.sequence}>
                {o.sequence}. {o.name ?? "(no name)"} ({ids(o)}): {o.acquiredOn ? formatOwnerInvoiceDate(o.acquiredOn) : "?"} to {o.relinquishedOn ? formatOwnerInvoiceDate(o.relinquishedOn) : "now"}
              </li>
            ))}
            {chain.owners.length === 0 && <li>No owners recorded.</li>}
          </ol>
        </div>
      )}
    </div>
  );
}

export function HoldDetailView({ hold }: { hold: HoldRow }) {
  const { readOnly } = useSalesUse();
  const [resolve, setResolve] = useState<"CLEARED" | "UPHELD" | null>(null);
  const [showText, setShowText] = useState(false);
  const state = holdState(hold);
  const rec = hold.record;
  const open = state === "OPEN";

  const printable = useQuery({
    queryKey: holdKeys.print(hold.id),
    enabled: showText,
    queryFn: async () => {
      const res = await apiFetch<{ text: string }>(holdPaths.print(hold.id));
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to load the printable record");
      return res.data?.text ?? "";
    },
  });

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link href={holdHref.list} className="transition-colors hover:text-slate-900">
          Double-sale holds
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">Unit {rec?.thisSale.unitNumber ?? "—"}</span>
      </nav>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className={cn("h-1.5 bg-gradient-to-r", state === "CLEARED" ? "from-emerald-400 via-teal-500 to-cyan-400" : state === "UPHELD" ? "from-red-400 via-red-500 to-rose-500" : "from-amber-400 via-orange-500 to-red-400")} />
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100">
              {state === "CLEARED" ? <ShieldCheck className="h-6 w-6 text-emerald-600" /> : state === "UPHELD" ? <ShieldX className="h-6 w-6 text-red-600" /> : <ShieldAlert className="h-6 w-6 text-amber-600" />}
            </div>
            <div className="space-y-1">
              <StatusPill tone={HOLD_STATE_PILL[state]}>{HOLD_STATE_LABEL[state]}</StatusPill>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">Possible double sale: unit {rec?.thisSale.unitNumber ?? "—"}</h1>
              <p className="text-sm text-slate-500">
                {open
                  ? "The sale is held. The deal cannot close until this hold is resolved with the parties."
                  : state === "UPHELD"
                    ? "Upheld: the sale is blocked for good."
                    : "Cleared: the matched hits no longer block the sale."}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowText((v) => !v)}>
              <Printer className="mr-1.5 h-4 w-4" />
              {showText ? "Hide printable record" : "Printable record"}
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/dashboard/admin/real-estate/titles/${hold.unitId}`}>Title evidence</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section title="What it matched, and why" description={`${hold.matches.length} match${hold.matches.length === 1 ? "" : "es"} against other sales and titles`} icon={AlertTriangle} tone="bg-amber-50 text-amber-700">
            <ul className="space-y-3" data-testid="hold-matches">
              {hold.matches.map((m) => (
                <li key={m.key} className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">{matchLabel(m.kind)}</p>
                  <p className="mt-1 text-sm text-slate-900">{m.summary}</p>
                  {m.counterpart.unitNumber && (
                    <p className="mt-1 text-xs text-slate-600">
                      Against unit{" "}
                      {m.counterpart.unitId ? (
                        <Link href={`/dashboard/admin/real-estate/titles/${m.counterpart.unitId}`} className="font-medium text-slate-900 underline-offset-2 hover:underline">
                          {m.counterpart.unitNumber}
                        </Link>
                      ) : (
                        m.counterpart.unitNumber
                      )}
                    </p>
                  )}
                  {m.counterpart.deals.length > 0 && (
                    <ul className="mt-2 list-disc space-y-0.5 pl-5">
                      {m.counterpart.deals.map((d) => (
                        <DealLine key={d.dealId} d={d} />
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {hold.matches.length === 0 && <li className="text-sm text-slate-400">No matches recorded.</li>}
            </ul>
          </Section>

          <Section title="The sale and the other side" description="As they were when the hold was raised" icon={Users}>
            <div className="grid gap-3 md:grid-cols-2">
              <ChainCard heading="This sale: title chain" chain={rec?.thisSale.chain ?? null} />
              {(rec?.counterparts ?? []).map((c, i) => (
                <ChainCard key={i} heading={`Other side: unit ${c.unitNumber ?? "—"}`} chain={c.chain} />
              ))}
            </div>
          </Section>

          {showText && (
            <Section title="Printable record" description="Plain text to print and take to the parties" icon={FileText}>
              {printable.isLoading ? (
                <p className="text-sm text-slate-500">Loading…</p>
              ) : printable.error ? (
                <p className="text-sm text-red-600">{printable.error instanceof Error ? printable.error.message : "Failed"}</p>
              ) : (
                <>
                  <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-xs text-slate-800">{printable.data}</pre>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => window.print()}>
                    <Printer className="mr-1.5 h-4 w-4" />
                    Print
                  </Button>
                </>
              )}
            </Section>
          )}
        </div>

        <div className="space-y-6">
          <Section title="The sale" icon={FileText}>
            <dl>
              <DetailRow label="Buyer" value={rec?.thisSale.buyer?.name ? `${rec.thisSale.buyer.name} (${ids(rec.thisSale.buyer)})` : null} />
              <DetailRow label="Seller" value={rec?.thisSale.seller?.name ? `${rec.thisSale.seller.name} (${ids(rec.thisSale.seller)})` : null} />
              <DetailRow label="Deal state" value={rec?.thisSale.state ? rec.thisSale.state.toLowerCase().replace(/_/g, " ") : null} />
              <DetailRow label="Raised" value={formatOwnerInvoiceDate(hold.raisedAt)} />
            </dl>
          </Section>

          <Section title={open ? "Decide this hold" : "Resolution"} icon={Gavel} tone={open ? "bg-slate-100 text-slate-600" : state === "UPHELD" ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600"}>
            {open ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 p-3">
                  <p className="text-sm font-semibold text-slate-900">Clear the hold</p>
                  <p className="mt-1 text-xs text-slate-600">The parties established it is not a double sale. The matched hits stop blocking the deal.</p>
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500" data-testid="clear-rule">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Refused to anyone who opened the deal, moved it, raised this hold, or is its buyer or seller. Another administrator must clear it; if you are refused, the reason is shown.
                  </p>
                  {!readOnly ? (
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => setResolve("CLEARED")}>
                      <ShieldCheck className="mr-1.5 h-4 w-4" />
                      Clear hold
                    </Button>
                  ) : null}
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50/60 p-3">
                  <p className="text-sm font-semibold text-red-800">Uphold the hold</p>
                  <p className="mt-1 text-xs text-red-700">It is a double sale. The deal is blocked for good; this cannot be undone or resolved again.</p>
                  {!readOnly ? (
                    <Button variant="destructive" size="sm" className="mt-3" onClick={() => setResolve("UPHELD")}>
                      <ShieldX className="mr-1.5 h-4 w-4" />
                      Uphold hold
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <dl>
                <DetailRow label="Outcome" value={state === "UPHELD" ? "Upheld: the sale stays blocked" : "Cleared: not a double sale"} />
                <DetailRow label="Resolved with the parties on" value={formatOwnerInvoiceDate(hold.resolvedOn)} />
                <DetailRow label="Recorded" value={formatOwnerInvoiceDate(hold.resolvedAt)} />
                <DetailRow label="Note" value={hold.resolutionNote} />
              </dl>
            )}
          </Section>
        </div>
      </div>

      {resolve && <ResolveHoldDialog open onOpenChange={(v) => !v && setResolve(null)} hold={hold} outcome={resolve} />}
    </div>
  );
}
