"use client";

// Follows: app/dashboard/admin/units/_components/UnitDetailView.tsx (catalogue rows 27-31, pattern 2): breadcrumb, hero with the
// status above the h1 and actions on the right, a StatCard grid, then a two-column layout of Sections. The chain's dated rows follow
// leases/_components/ScheduleTable.tsx:150-215 (hand-written table, status pills); `Section` and `DetailRow` are copied locally as every
// detail view does (catalogue section 0, finding 3). Documents are shown from the signed `url` the API returns (row 29): a null url
// reads "Not available", and the page refetches on open (R9-14).

import Link from "@/lib/portal-link";
import { useState } from "react";
import { AlertTriangle, ExternalLink, FileText, FileSearch, MapPin, Pencil, PlusIcon, ScrollText, ShieldCheck, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/business-kit";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { cn } from "@/lib/utils";
import { AddOwnerDialog } from "./AddOwnerDialog";
import { CompletenessPanel } from "./CompletenessPanel";
import { TitleEvidenceUpload } from "./TitleEvidenceUpload";
import { useSalesUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { TitleLocationDialog } from "./TitleLocationDialog";
import { titleHref } from "./title-api";
import { ACQUIRED_BY, GRADE_LABEL, GRADE_TONE, evidenceKindLabel, type TitleChainView, type TitleEvidence } from "./title-types";

function DetailRow({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">{value}</dd>
    </div>
  );
}

function Section({
  title,
  description,
  icon: Icon,
  badge,
  action,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ElementType;
  badge?: string | number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">
              <Icon className="h-4 w-4 text-slate-600" />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
            {description && <p className="truncate text-xs text-slate-500">{description}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {badge != null && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{badge}</span>
          )}
          {action}
        </div>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

const acquiredByLabel = (v: string | null) => ACQUIRED_BY.find((a) => a.value === v)?.label ?? v ?? "—";

function DocumentCell({ doc }: { doc: TitleEvidence["document"] }) {
  if (!doc || doc.isDeleted) return <span className="text-xs text-slate-400">No paper attached</span>;
  // A null link is "not available"; a file:// link (demo storage) cannot open in a browser tab, so it is stated, not offered.
  if (!doc.url || doc.url.startsWith("file:")) {
    return (
      <span className="text-xs text-slate-400" title={doc.name}>
        {doc.name} · not available to preview
      </span>
    );
  }
  return (
    <Button variant="outline" size="sm" className="border-slate-200" asChild>
      <a href={doc.url} target="_blank" rel="noreferrer">
        <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
        View
      </a>
    </Button>
  );
}

function EvidenceTable({ rows, linkLabel }: { rows: TitleEvidence[]; linkLabel: (linkId: string | null) => string }) {
  if (rows.length === 0) return <p className="text-sm text-slate-400">None recorded.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
          <tr>
            <th className="px-3 py-2">Kind</th>
            <th className="px-3 py-2">Who / reference</th>
            <th className="px-3 py-2">Issued</th>
            <th className="px-3 py-2">For</th>
            <th className="px-3 py-2">Paper</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className="border-t border-slate-100 align-top">
              <td className="px-3 py-2 font-medium text-slate-900">{evidenceKindLabel(e.kind)}</td>
              <td className="px-3 py-2">
                {e.person?.name && <p className="text-slate-900">{e.person.name}</p>}
                {e.reference && <p className="font-mono text-xs text-slate-600">{e.reference}</p>}
                {e.issuer && <p className="text-xs text-slate-500">{e.issuer}</p>}
                {!e.person?.name && !e.reference && !e.issuer && <span className="text-slate-400">—</span>}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">{formatOwnerInvoiceDate(e.issuedOn)}</td>
              <td className="px-3 py-2 text-slate-600">{linkLabel(e.titleLinkId)}</td>
              <td className="px-3 py-2">
                <DocumentCell doc={e.document} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TitleDetailView({ unitId, unitLabel, view }: { unitId: string; unitLabel: string; view: TitleChainView }) {
  const { readOnly } = useSalesUse();
  const [locationOpen, setLocationOpen] = useState(false);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const { chain, links, evidence, completeness } = view;

  const linkLabel = (linkId: string | null) => {
    if (!linkId) return "The plot as a whole";
    const l = links.find((x) => x.id === linkId);
    return l ? `Transfer to owner ${l.sequence}${l.owner?.name ? `: ${l.owner.name}${l.owner.isCompanySelf ? " (the company itself)" : ""}` : ""}` : "—";
  };
  const hasReading = chain.latitude != null && chain.longitude != null;
  const coarse = hasReading && (chain.coordinateDecimals ?? 0) < 4;
  const addressLine = [view.address?.line, view.address?.street, view.address?.locality, view.address?.city, view.address?.state, view.address?.country]
    .filter(Boolean)
    .join(", ");

  const byKind = (...kinds: string[]) => evidence.filter((e) => kinds.includes(e.kind));

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link href={titleHref.list} className="transition-colors hover:text-slate-900">
          Titles
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{unitLabel}</span>
      </nav>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-gradient-to-r from-slate-700 via-slate-500 to-slate-300" />
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100">
              <ScrollText className="h-6 w-6 text-slate-600" />
            </div>
            <div className="space-y-1">
              <StatusPill tone={GRADE_TONE[completeness.grade]}>{GRADE_LABEL[completeness.grade]}</StatusPill>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">Title evidence: {unitLabel}</h1>
              <p className="text-sm text-slate-500">
                {[chain.plotNumber && `Plot ${chain.plotNumber}`, chain.parcelNumber && `Parcel ${chain.parcelNumber}`].filter(Boolean).join(" · ") ||
                  "Plot number not recorded"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/dashboard/admin/units/${unitId}`}>View unit</Link>
            </Button>
            {!readOnly ? (
              <>
                <Button variant="outline" size="sm" onClick={() => setLocationOpen(true)}>
                  <Pencil className="mr-1.5 h-4 w-4" />
                  Edit location
                </Button>
                <Button size="sm" onClick={() => setOwnerOpen(true)}>
                  <PlusIcon />
                  Add owner
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Completeness"
          value={`${completeness.score} / ${completeness.outOf}`}
          sub={completeness.missing.length ? `${completeness.missing.length} item${completeness.missing.length === 1 ? "" : "s"} missing` : "Nothing missing"}
          icon={ShieldCheck}
          tone={completeness.missing.length ? "outstanding" : "paid"}
        />
        <StatCard label="Owners" value={links.length} sub="In sequence, oldest first" icon={Users} tone="default" />
        <StatCard label="Papers" value={evidence.length} sub="Stored privately" icon={FileText} tone="default" />
        <StatCard
          label="Location"
          value={hasReading ? `${chain.coordinateDecimals ?? "?"} dp` : "None"}
          sub={!hasReading ? "No reading yet" : coarse ? "Too coarse to match" : "Counts as location evidence"}
          icon={MapPin}
          tone={coarse || !hasReading ? "pending" : "paid"}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <CompletenessPanel completeness={completeness} />

          <Section title="Chain of owners" description="Prior owners in sequence, with the dates each held the plot" icon={Users} badge={links.length}>
            {links.length === 0 ? (
              <p className="text-sm text-slate-400">No owner recorded yet. Add the first owner on the chain.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Owner</th>
                      <th className="px-3 py-2">Held from</th>
                      <th className="px-3 py-2">Until</th>
                      <th className="px-3 py-2">Acquired by</th>
                      <th className="px-3 py-2">Papers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {links.map((l, i) => (
                      <tr key={l.id} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-2 tabular-nums text-slate-500">{l.sequence}</td>
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-900">{l.owner?.name ?? "—"}</p>
                          {l.owner?.isCompanySelf && <p className="text-xs text-slate-500">The company itself</p>}
                          {!l.owner?.isCompanySelf && (l.owner?.nationalId || l.owner?.passportNumber) && (
                            <p className="font-mono text-xs text-slate-500">{l.owner.nationalId ?? l.owner.passportNumber}</p>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatOwnerInvoiceDate(l.acquiredOn)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {l.relinquishedOn ? formatOwnerInvoiceDate(l.relinquishedOn) : i === links.length - 1 ? <StatusPill tone="success">Current owner</StatusPill> : "—"}
                        </td>
                        <td className="px-3 py-2">{acquiredByLabel(l.acquiredBy)}</td>
                        <td className="px-3 py-2 tabular-nums">{evidence.filter((e) => e.titleLinkId === l.id).length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="Transfers and witnesses" description="Sale deeds, and the witnesses with their papers" icon={FileSearch} badge={byKind("SALE_DEED", "WITNESS").length}>
            <EvidenceTable rows={byKind("SALE_DEED", "WITNESS")} linkLabel={linkLabel} />
          </Section>

          <Section title="Approvals and tax receipts" description="Elders' and municipal approvals, tax receipts" icon={ScrollText} badge={byKind("ELDERS_APPROVAL", "MUNICIPAL_APPROVAL", "TAX_RECEIPT").length}>
            <EvidenceTable rows={byKind("ELDERS_APPROVAL", "MUNICIPAL_APPROVAL", "TAX_RECEIPT")} linkLabel={linkLabel} />
          </Section>

          <Section title="Survey and other papers" description="Coordinate surveys, identity documents, anything else" icon={MapPin} badge={byKind("COORDINATE_SURVEY", "IDENTITY_DOCUMENT", "OTHER").length}>
            <EvidenceTable rows={byKind("COORDINATE_SURVEY", "IDENTITY_DOCUMENT", "OTHER")} linkLabel={linkLabel} />
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Plot and location" icon={MapPin}>
            <dl>
              <DetailRow label="Plot number" value={chain.plotNumber} />
              <DetailRow label="Parcel number" value={chain.parcelNumber} />
              <DetailRow label="Description" value={chain.plotDescription} />
              <DetailRow label="Address" value={addressLine} />
              <DetailRow label="Latitude" value={chain.latitude} />
              <DetailRow label="Longitude" value={chain.longitude} />
              <DetailRow label="Accuracy" value={chain.coordinateAccuracyM != null ? `± ${chain.coordinateAccuracyM} m` : null} />
              <DetailRow label="Typed to" value={hasReading && chain.coordinateDecimals != null ? `${chain.coordinateDecimals} decimal places` : null} />
            </dl>
            {coarse && (
              <p className={cn("mt-3 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800")}>
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                This reading was entered to fewer than four decimal places, so it cannot count as location evidence or match another sale.
              </p>
            )}
            {!hasReading && <p className="text-sm text-slate-400">No coordinates recorded.</p>}
          </Section>

          {!readOnly ? (
            <Section title="Add evidence" description="Uploaded privately; opened by a short-lived link" icon={FileText}>
              <TitleEvidenceUpload unitId={unitId} chainId={chain.id} links={links} />
            </Section>
          ) : null}
        </div>
      </div>

      <TitleLocationDialog open={locationOpen} onOpenChange={setLocationOpen} unitId={unitId} chain={view} />
      <AddOwnerDialog open={ownerOpen} onOpenChange={setOwnerOpen} unitId={unitId} chainId={chain.id} />
    </div>
  );
}
