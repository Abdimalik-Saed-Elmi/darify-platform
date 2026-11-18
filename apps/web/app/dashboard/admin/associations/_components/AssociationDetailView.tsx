"use client";

// Follows: app/dashboard/admin/buildings/_components/BuildingDetailView.tsx:272-690 (catalogue rows 2 and 4)
// Section, DetailRow and StatTile are copied locally, as every detail view does (pattern 2).
// The roster table is hand-written with a <tfoot> total, as accounting/_components/TenantReceivablePanel.tsx:215-311
// does, because DataTable has no footer (pattern 6). Quotas are shown as the API returns them (R9-12).

import { Fragment, useState } from "react";
import Link from "@/lib/portal-link";
import { Building2, Calendar, CheckCircle2, Edit, Layers, Percent, UserCheck, Users, UserCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { num, StatusPill, surface, td, th, tr } from "@/components/business-kit";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { formatPercent } from "@/app/dashboard/admin/reports/_components/types";
import { EditAssociationDialog } from "./EditAssociationDialog";
import { AssociationBuildingBlock } from "./AssociationBuildingBlock";
import {
  OFFICE_LABELS,
  VOTING_RULE_LABELS,
  useAssociationBuildingAttachments,
  useBuildingsById,
} from "./association-building-api";
import { useAssociationUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { APPORTIONMENT_LABELS, FULL_QUOTA, quotaPercent, type AssociationDetail, type AssociationUnit } from "./types";

function DetailRow({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">{value}</dd>
    </div>
  );
}

type StatColor = "indigo" | "amber" | "violet" | "emerald";

const STAT_COLORS: Record<StatColor, { icon: string; text: string }> = {
  indigo: { icon: "bg-indigo-50 text-indigo-600", text: "text-indigo-600" },
  amber: { icon: "bg-amber-50 text-amber-600", text: "text-amber-600" },
  violet: { icon: "bg-violet-50 text-violet-600", text: "text-violet-600" },
  emerald: { icon: "bg-emerald-50 text-emerald-600", text: "text-emerald-600" },
};

function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  color = "indigo",
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ElementType;
  color?: StatColor;
}) {
  const c = STAT_COLORS[color];
  return (
    <div className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-1.5 text-3xl font-bold tabular-nums text-slate-900">{value}</p>
          {sub && <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>}
        </div>
        <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-lg", c.icon)}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

function Section({
  title,
  description,
  icon: Icon,
  iconColor = "text-slate-600",
  iconBg = "bg-slate-100",
  badge,
  action,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ElementType;
  iconColor?: string;
  iconBg?: string;
  badge?: string | number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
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
        <div className="flex shrink-0 items-center gap-2">
          {badge != null && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {badge}
            </span>
          )}
          {action}
        </div>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

export function AssociationDetailView({ association }: { association: AssociationDetail }) {
  const [editOpen, setEditOpen] = useState(false);

  const initials = association.name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const complete = association.quotaSum === FULL_QUOTA;
  const ownerCount = new Set(
    association.units.flatMap((u) => u.owners.map((o) => o.personId ?? o.ownershipId)),
  ).size;
  const unownedCount = association.units.filter((u) => u.owners.length === 0).length;

  // Building-level attachments (Brief 16 item 7). Everything built from them renders nothing while
  // loading, on error, and when the association has no attachment.
  const attachmentsQuery = useAssociationBuildingAttachments(association.id);
  const openPeriods = (attachmentsQuery.data ?? []).filter((p) => !p.effectiveTo);
  const hasAttachment = openPeriods.length > 0;
  const buildingIds = Array.from(
    new Set([
      ...association.units.map((u) => u.buildingId).filter((b): b is string => !!b),
      ...openPeriods.map((p) => p.buildingId),
    ]),
  );
  const buildingQueries = useBuildingsById(buildingIds);
  const buildingById = new Map(buildingIds.map((id, i) => [id, buildingQueries[i]?.data] as const));
  const buildingName = (id: string) => buildingById.get(id)?.name ?? "Building";

  // The roster is grouped under its building when any unit is in one; units with no building are "Plots".
  const grouped = association.units.some((u) => u.buildingId);
  const rosterGroups: { id: string; name: string; units: AssociationUnit[] }[] = [];
  if (grouped) {
    const byBuilding = new Map<string, AssociationUnit[]>();
    const plots: AssociationUnit[] = [];
    for (const u of association.units) {
      if (!u.buildingId) plots.push(u);
      else byBuilding.set(u.buildingId, [...(byBuilding.get(u.buildingId) ?? []), u]);
    }
    for (const [id, units] of byBuilding) rosterGroups.push({ id, name: buildingName(id), units });
    rosterGroups.sort((a, b) => a.name.localeCompare(b.name));
    if (plots.length > 0) rosterGroups.push({ id: "plots", name: "Plots", units: plots });
  }

  const committeeRows = openPeriods.flatMap((p) => p.committee);

  const renderUnitRow = (u: AssociationUnit) => (
    <tr key={u.unitId} className={tr}>
      <td className={cn(td, "min-w-[140px]")}>
        <span className="block truncate font-medium text-slate-900">Unit {u.unitNumber ?? "—"}</span>
        {u.floorNumber != null ? (
          <span className="block truncate text-xs text-slate-500">Floor {u.floorNumber}</span>
        ) : null}
      </td>
      {/*
        THE BUILDING IS A COLUMN, NOT A GROUP HEADER (the owner, 18 November 2026, item 4):
        "grouping is navigation, the column is the fact". The roster is grouped under the building
        above, and before this the building was a property of WHERE a row sat rather than of the row
        - lost the moment a row is read on its own, copied, or sorted. A unit with no building said
        so only by landing in a group called "Plots"; it says so here.
      */}
      <td className={td}>
        {u.buildingId ? (
          <span className="block truncate text-slate-900">{buildingName(u.buildingId)}</span>
        ) : (
          <span className="text-slate-400">No building</span>
        )}
      </td>
      <td className={td}>
        {u.owners.length === 0 ? (
          <span className="text-slate-400">No owner</span>
        ) : (
          u.owners.map((o) => (
            <span key={o.ownershipId} className="block truncate">
              <span className="font-medium text-slate-900">{o.name ?? "Unnamed owner"}</span>
              {u.owners.length > 1 ? (
                <span className="text-xs text-slate-500"> · {quotaPercent(o.ownerShare)} of unit</span>
              ) : null}
              <span className="block text-[11px] text-slate-400">Since {formatOwnerInvoiceDate(o.since)}</span>
            </span>
          ))
        )}
      </td>
      <td className={cn(td, num, "whitespace-nowrap font-semibold text-slate-900")}>
        {quotaPercent(u.quotaBasisPoints)}
      </td>
    </tr>
  );

  return (
    <div className="space-y-6 pb-10">
      {/* Breadcrumb */}
      <nav className="text-sm text-slate-500">
        <Link href="/dashboard/admin/associations" className="transition-colors hover:text-slate-900">
          Associations
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{association.name}</span>
      </nav>

      {/* Profile header */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />

        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1.5 shadow-sm md:h-[72px] md:w-[72px]">
              <span className="text-lg font-bold text-slate-400">{initials}</span>
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  className={cn(
                    "border-0 px-2.5 text-[11px] font-medium",
                    complete
                      ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                      : "bg-amber-100 text-amber-800 hover:bg-amber-100",
                  )}
                >
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  {complete ? "Quotas complete" : `Quotas ${quotaPercent(association.quotaSum)}`}
                </Badge>
                <Badge className="border-0 bg-slate-900 px-2.5 text-[11px] font-medium text-white hover:bg-slate-900">
                  {APPORTIONMENT_LABELS[association.periodApportionment]}
                </Badge>
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">{association.name}</h1>

              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  Added {formatOwnerInvoiceDate(association.createdAt)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  As of {formatOwnerInvoiceDate(association.asOf)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <Button size="sm" variant="outline" className="border-slate-200" asChild>
              <Link href={`/dashboard/admin/associations/${association.id}/owners`}>
                <Users className="mr-1.5 h-4 w-4" />
                Owners
              </Link>
            </Button>
            <Button size="sm" className="bg-slate-900 hover:bg-slate-800" onClick={() => setEditOpen(true)}>
                <Edit className="mr-1.5 h-4 w-4" />
                Edit association
              </Button>
          </div>
        </div>
      </div>

      {/* The building, as the building page presents it */}
      {openPeriods.map((p) => {
        const b = buildingById.get(p.buildingId);
        if (!b) return null;
        return (
          <AssociationBuildingBlock
            key={p.id}
            building={b}
            period={p}
            unitCount={association.units.filter((u) => u.buildingId === p.buildingId).length}
          />
        );
      })}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Units" value={association.units.length} icon={Layers} color="indigo" />
        <StatTile
          label="Owners"
          value={ownerCount}
          sub={unownedCount > 0 ? `${unownedCount} ${unownedCount === 1 ? "unit has" : "units have"} no owner` : undefined}
          icon={Users}
          color="violet"
        />
        <StatTile
          label="Quota total"
          value={quotaPercent(association.quotaSum)}
          sub={complete ? "Adds up to 100%" : "Does not add up to 100%"}
          icon={Percent}
          color={complete ? "emerald" : "amber"}
        />
        <StatTile
          label="Apportionment"
          value={APPORTIONMENT_LABELS[association.periodApportionment]}
          icon={Building2}
          color="amber"
        />
      </div>

      {/* Main grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section
            title="Unit roster"
            description="Each unit, its owner and its participation quota"
            icon={Layers}
            iconBg="bg-indigo-50"
            iconColor="text-indigo-600"
            badge={association.units.length}
          >
            {hasAttachment ? (
              <div className="mb-3 space-y-1 text-sm text-slate-500">
                <p>Each unit belongs to its own owner, named here.</p>
                <p>An original owner who has sold the units is in the title chain, not listed here as a current owner.</p>
              </div>
            ) : null}
            <div className={cn(surface, "overflow-hidden")}>
              <div className="scroll-nice max-h-[560px] overflow-auto">
                <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr>
                      <th className={th}>Unit</th>
                      <th className={th}>Building</th>
                      <th className={th}>Owner</th>
                      <th className={cn(th, "text-right")}>Quota</th>
                    </tr>
                  </thead>
                  <tbody>
                    {association.units.length === 0 ? (
                      <tr>
                        <td colSpan={4} className={cn(td, "py-8 text-center text-slate-500")}>
                          No units in this association yet.
                        </td>
                      </tr>
                    ) : grouped ? (
                      rosterGroups.map((g) => (
                        <Fragment key={g.id}>
                          <tr className="border-b border-slate-200 bg-slate-100/70">
                            <td colSpan={3} className="px-4 py-1.5 text-xs font-semibold text-slate-700">
                              <span className="inline-flex items-center gap-1.5">
                                <Building2 className="size-3.5 text-slate-400" />
                                {g.name}
                                <span className="font-normal text-slate-400">
                                  · {g.units.length} unit{g.units.length !== 1 ? "s" : ""}
                                </span>
                              </span>
                            </td>
                            <td className="px-4 py-1.5 text-right text-xs font-semibold tabular-nums text-slate-700">
                              {quotaPercent(g.units.reduce((sum, u) => sum + (u.quotaBasisPoints ?? 0), 0))}
                            </td>
                          </tr>
                          {g.units.map(renderUnitRow)}
                        </Fragment>
                      ))
                    ) : (
                      association.units.map(renderUnitRow)
                    )}
                  </tbody>
                  {association.units.length > 0 ? (
                    <tfoot>
                      <tr className="sticky bottom-0 bg-slate-50/95 backdrop-blur">
                        <td colSpan={2} className={cn(td, "border-t border-slate-200 font-semibold text-slate-900")}>
                          Total · {association.units.length} unit{association.units.length === 1 ? "" : "s"}
                        </td>
                        <td className={cn(td, "border-t border-slate-200")}>
                          <StatusPill tone={complete ? "success" : "warning"}>
                            {complete ? "Adds up to 100%" : "Does not add up to 100%"}
                          </StatusPill>
                        </td>
                        <td
                          className={cn(
                            td,
                            num,
                            "whitespace-nowrap border-t border-slate-200 text-[15px] font-semibold text-slate-900",
                          )}
                        >
                          {quotaPercent(association.quotaSum)}
                        </td>
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
            </div>
          </Section>

          {association.history.quotaSchedules.length > 0 && (
            <Section
              title="Quota schedules"
              description="Every schedule since the association was set up"
              icon={Percent}
              iconBg="bg-violet-50"
              iconColor="text-violet-600"
              badge={association.history.quotaSchedules.length}
            >
              <ul className="space-y-2">
                {association.history.quotaSchedules.map((s) => (
                  <li
                    key={s.version}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">Schedule {s.version}</p>
                      <p className="truncate text-xs text-slate-500">
                        From {formatOwnerInvoiceDate(s.effectiveFrom)}
                        {s.effectiveTo ? ` to ${formatOwnerInvoiceDate(s.effectiveTo)}` : " · in force"}
                        {" · "}
                        {s.quotas.length} unit{s.quotas.length === 1 ? "" : "s"}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        s.sum === FULL_QUOTA ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800",
                      )}
                    >
                      {quotaPercent(s.sum)}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {hasAttachment ? (
            <Section
              title="Committee"
              description="Who holds office, and for what term"
              icon={UserCheck}
              iconBg="bg-emerald-50"
              iconColor="text-emerald-600"
              badge={committeeRows.length}
            >
              <div className={cn(surface, "overflow-hidden")}>
                <div className="scroll-nice max-h-[560px] overflow-auto">
                  <table className="w-full min-w-[520px] border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr>
                        <th className={th}>Name</th>
                        <th className={th}>Office</th>
                        <th className={th}>Term</th>
                      </tr>
                    </thead>
                    <tbody>
                      {committeeRows.length === 0 ? (
                        <tr>
                          <td colSpan={3} className={cn(td, "py-8 text-center text-slate-500")}>
                            No committee recorded yet.
                          </td>
                        </tr>
                      ) : (
                        committeeRows.map((m) => (
                          <tr key={m.id} className={tr}>
                            <td className={cn(td, "font-medium text-slate-900")}>{m.name ?? "Unnamed member"}</td>
                            <td className={td}>{OFFICE_LABELS[m.office]}</td>
                            <td className={cn(td, "whitespace-nowrap")}>
                              {formatOwnerInvoiceDate(m.effectiveFrom)}
                              {m.effectiveTo ? ` – ${formatOwnerInvoiceDate(m.effectiveTo)}` : " · in office"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </Section>
          ) : null}
        </div>

        <div className="space-y-6">
          <Section
            title="Association details"
            description="How this association is set up"
            icon={UserCircle}
            iconBg="bg-blue-50"
            iconColor="text-blue-600"
          >
            <dl>
              <DetailRow label="Name" value={association.name} />
              <DetailRow label="Apportionment" value={APPORTIONMENT_LABELS[association.periodApportionment]} />
              <DetailRow label="Units" value={association.units.length} />
              <DetailRow label="Quota total" value={quotaPercent(association.quotaSum)} />
              {openPeriods.map((p) => {
                const suffix = openPeriods.length > 1 ? ` (${buildingName(p.buildingId)})` : "";
                return (
                  <Fragment key={p.id}>
                    <DetailRow
                      label={`Bylaws dated${suffix}`}
                      value={p.bylawsDatedOn ? formatOwnerInvoiceDate(p.bylawsDatedOn) : null}
                    />
                    <DetailRow
                      label={`Founded${suffix}`}
                      value={p.foundedOn ? formatOwnerInvoiceDate(p.foundedOn) : null}
                    />
                    <DetailRow label={`Voting rule${suffix}`} value={VOTING_RULE_LABELS[p.votingRule]} />
                    <DetailRow
                      label={`Quorum${suffix}`}
                      value={p.quorumBasisPoints != null ? formatPercent(p.quorumBasisPoints / FULL_QUOTA) : null}
                    />
                  </Fragment>
                );
              })}
            </dl>
          </Section>

          <Section title="Timeline" icon={Calendar} iconBg="bg-slate-100" iconColor="text-slate-600">
            <dl>
              <DetailRow label="Created" value={formatOwnerInvoiceDate(association.createdAt)} />
              <DetailRow label="Read as of" value={formatOwnerInvoiceDate(association.asOf)} />
            </dl>
          </Section>
        </div>
      </div>

      <EditAssociationDialog association={association} open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}
