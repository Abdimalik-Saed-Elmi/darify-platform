"use client";

// Follows: app/dashboard/global/(pages)/overview/_components/PlatformDashboardPage.tsx (the same one
// read, the same fetcher and query key) for the data, and
// app/dashboard/admin/_components/AdminDashboardView.tsx (stat cards, list cards, the token idiom)
// for the look. The specification is docs/ui/platform-console.html in the docs repo.
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format } from "date-fns";
import { AlertTriangle, BarChart3, BellOff, Building2, ChevronRight, Clock3, Plus, RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusPill, type PillTone } from "@/components/business-kit";
import { formatMoney } from "@/lib/money";
import { useInBrowser } from "@/hooks/use-in-browser";
import { cn } from "@/lib/utils";
import { DashboardStatCard } from "@/app/dashboard/admin/_components/DashboardStatCard";
import {
  fetchPlatformDashboard,
  PLATFORM_DASHBOARD_KEY,
  type PlatformDashboard,
} from "../(pages)/overview/_components/platform-dashboard-api";

/**
 * THE PLATFORM CONSOLE (item F of the owner's order of 18 November 2026, 15:25; his ruling of 14:00,
 * section 10).
 *
 *   "No hero. A console is a place of work, not a showcase." One line instead.
 *   "Three columns are the heart of the morning": Needs attention, Opportunity, Health.
 *   "The table is what staff live in, and every column answers a question."
 *   "No celebratory badges. Staff are looking for what is wrong, not what is fine."
 *
 * THE RULE ABOUT DATA. Every figure here is a field of GET /api/v1/global/dashboard/platform, or a
 * count of that response's own rows. Nothing is priced in the browser. Where the mockup shows a
 * figure the response has no field for, the figure is NOT on the screen - not as a zero and not as
 * a dash: "a dashboard that shows a figure it cannot compute teaches people to distrust the ones it
 * can." What that leaves out, so nobody "finishes" it from memory:
 *
 *   - the twelve-month sparklines (there is no history, only this month and last);
 *   - "$450 outstanding - oldest 21 days", and a past-due invoice's amount and age (no subscription
 *     invoice exists yet); past due is a COUNT here because the response names no company for it;
 *   - "+$20, $200 -> $220": the opportunity list carries what a company pays now and the next plan's
 *     price, but not the extra-building charge or the pinned plan price, so the row shows the two
 *     figures it has and does not subtract one from the other;
 *   - the Modules and Last active columns, and "city - since": usage.perCompany has no field for
 *     any of them. Status is what the response can prove (a trial, silence, a module switched off)
 *     and is empty otherwise - never "Active";
 *   - the This month / Quarter / Year switch: the endpoint takes no period.
 */

/** The API slices each of these lists at 20. A list that long may be longer than it looks. */
const API_LIST_CAP = 20;
/** How many rows a column shows before "See all". */
const COLUMN_ROWS = 6;

const DETAIL_HREF = "/dashboard/global/overview";
const COMPANIES_HREF = "/dashboard/global/companies";
const ALARMS_HREF = "/dashboard/global/alarms";
const companyHref = (companyId: string) => `${COMPANIES_HREF}/${companyId}`;

const money = (n: number) => formatMoney(n);
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

const CARD = "overflow-hidden rounded-[10px] border border-[color:var(--line)] bg-[color:var(--card)]";
const CHIP = {
  warn: "bg-[color:var(--warn-bg)] text-[color:var(--warn)]",
  bad: "bg-[color:var(--bad-bg)] text-[color:var(--bad)]",
  brand: "bg-[color:var(--brand-tint)] text-[color:var(--brand)]",
  quiet: "bg-[color:var(--surface-trough)] text-[color:var(--ink-2)]",
} as const;
type ChipKey = keyof typeof CHIP;

type Item = {
  key: string;
  icon: React.ElementType;
  chip: ChipKey;
  title: string;
  sub: string;
  /** The full text of `sub` when it is likely to be cut short. */
  subTitle?: string;
  right?: string;
  rightSub?: string;
  href?: string;
};

function greeting(at: Date) {
  const hour = at.getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
}

function needsAttention(data: PlatformDashboard): Item[] {
  const byCompany = new Map(data.usage.perCompany.map((r) => [r.companyId, r]));
  const asOf = new Date(data.asOf);
  const items: Item[] = [];

  // Trials first, and the ones still running before the ones that have run out.
  const trials = data.companies.trials.filter((t) => t.daysLeft !== null && t.daysLeft <= 7);
  const running = trials.filter((t) => (t.daysLeft as number) >= 0);
  const ended = trials
    .filter((t) => (t.daysLeft as number) < 0)
    .sort((a, b) => (b.daysLeft as number) - (a.daysLeft as number));
  for (const t of [...running, ...ended]) {
    const days = t.daysLeft as number;
    items.push({
      key: `trial-${t.companyId}`,
      icon: Clock3,
      chip: days < 0 ? "bad" : "warn",
      title: t.name,
      sub:
        days < 0
          ? `Trial ended ${-days} ${plural(-days, "day", "days")} ago`
          : days === 0
            ? "Trial ends today"
            : `Trial ends in ${days} ${plural(days, "day", "days")}`,
      right: t.trialEndsOn ? format(new Date(t.trialEndsOn), "d MMM") : undefined,
      rightSub: byCompany.get(t.companyId)?.planName ?? undefined,
      href: companyHref(t.companyId),
    });
  }

  // Past due and expiring soon are counts: the response names no company for either.
  if (data.companies.pastDue > 0) {
    items.push({
      key: "past-due",
      icon: AlertTriangle,
      chip: "bad",
      title: `${data.companies.pastDue} ${plural(data.companies.pastDue, "company", "companies")} past due`,
      sub: "Membership expired or cancelled",
      href: COMPANIES_HREF,
    });
  }
  if (data.companies.expiringSoon > 0) {
    items.push({
      key: "expiring-soon",
      icon: Clock3,
      chip: "warn",
      title: `${data.companies.expiringSoon} ${plural(data.companies.expiringSoon, "membership", "memberships")} expiring soon`,
      sub: "Marked expiring soon on the membership record",
      href: COMPANIES_HREF,
    });
  }

  for (const s of data.health.silent30Days) {
    const usage = byCompany.get(s.companyId);
    const days = s.lastLogin ? differenceInCalendarDays(asOf, new Date(s.lastLogin)) : null;
    items.push({
      key: `silent-${s.companyId}`,
      icon: BellOff,
      chip: "quiet",
      title: s.name,
      sub: days === null ? "Nobody has ever signed in" : `Nobody signed in for ${days} ${plural(days, "day", "days")}`,
      right: usage ? money(usage.paysNow) : undefined,
      rightSub: s.lastLogin ? `since ${format(new Date(s.lastLogin), "d MMM")}` : undefined,
      href: companyHref(s.companyId),
    });
  }
  return items;
}

function opportunity(data: PlatformDashboard): Item[] {
  return data.opportunity.nearOrOverAllowance.map((r) => ({
    key: `allowance-${r.companyId}`,
    icon: r.over > 0 ? BarChart3 : Plus,
    chip: "brand" as const,
    title: r.name,
    sub:
      r.over > 0
        ? `${r.buildings} ${plural(r.buildings, "building", "buildings")} on a ${r.allowance} allowance`
        : `${r.buildings} of ${r.allowance} buildings used`,
    right: `${money(r.paysNow)} now`,
    rightSub: r.nextPlan ? `${r.nextPlan.name} ${money(r.nextPlan.monthlyPrice)}` : "no bigger plan on sale",
    href: companyHref(r.companyId),
  }));
}

function health(data: PlatformDashboard): Item[] {
  const companyName = new Map(data.usage.perCompany.map((r) => [r.companyId, r.name]));
  const alarms = data.health.alarms.map((a) => {
    const item: Item = {
      key: `alarm-${a.id}`,
      icon: AlertTriangle,
      chip: "bad",
      title: a.description ?? a.what ?? "Alarm",
      sub: a.companyName ?? "Platform",
      right: format(new Date(a.at), "HH:mm"),
      rightSub: format(new Date(a.at), "d MMM"),
      href: ALARMS_HREF,
    };
    return { at: a.at, item };
  });
  const jobs = data.health.failedJobs.map((f) => {
    const company = f.companyId ? companyName.get(f.companyId) : undefined;
    const item: Item = {
      key: `job-${f.id}`,
      icon: AlertTriangle,
      chip: "bad",
      title: "Scheduled job failed",
      sub: [f.source, company, f.message].filter(Boolean).join(" · "),
      subTitle: f.message,
      right: format(new Date(f.at), "HH:mm"),
      rightSub: format(new Date(f.at), "d MMM"),
      href: DETAIL_HREF,
    };
    return { at: f.at, item };
  });
  return [...alarms, ...jobs]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .map((x) => x.item);
}

function Column({
  title,
  tone,
  items,
  capped,
  empty,
  loading,
}: {
  title: string;
  tone: ChipKey;
  items: Item[];
  /** True when a list behind this column arrived at the API's own limit. */
  capped: boolean;
  empty: string;
  loading: boolean;
}) {
  const shown = items.slice(0, COLUMN_ROWS);
  return (
    <section className={CARD}>
      <div className="flex items-center gap-2 border-b border-[color:var(--line)] px-3.5 py-[11px]">
        <h2 className="font-sans text-[13px] leading-tight font-[650] tracking-[-0.01em] text-[color:var(--ink)]">{title}</h2>
        {!loading && items.length > 0 ? (
          <span className={cn("rounded-[9px] px-[7px] py-px text-[10.5px] font-bold tabular-nums", CHIP[tone])}>
            {items.length}
            {capped ? "+" : ""}
          </span>
        ) : null}
        <Link
          href={DETAIL_HREF}
          className="ml-auto flex shrink-0 items-center gap-[5px] text-[11.5px] font-semibold text-[color:var(--brand)] hover:underline"
        >
          See all
          <ChevronRight className="h-3 w-3" strokeWidth={2.5} />
        </Link>
      </div>
      {loading ? (
        <div className="space-y-2.5 px-3.5 py-3">
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="h-8 w-2/3 rounded-md" />
        </div>
      ) : shown.length === 0 ? (
        <p className="px-3.5 py-3 text-[12.5px] text-[color:var(--ink-3)]">{empty}</p>
      ) : (
        <ul>
          {shown.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.key}
                className="flex items-center gap-2.5 border-b border-[color:var(--line-soft)] px-3.5 py-[9px] last:border-b-0"
              >
                <div className={cn("flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px]", CHIP[item.chip])}>
                  <Icon className="h-[13px] w-[13px]" strokeWidth={2.2} />
                </div>
                <div className="min-w-0 flex-1">
                  {item.href ? (
                    <Link
                      href={item.href}
                      className="block truncate text-[12.5px] font-semibold text-[color:var(--ink)] hover:text-[color:var(--brand)]"
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <span className="block truncate text-[12.5px] font-semibold text-[color:var(--ink)]">{item.title}</span>
                  )}
                  <span className="mt-px block truncate text-[11px] text-[color:var(--ink-3)]" title={item.subTitle}>
                    {item.sub}
                  </span>
                </div>
                {item.right ? (
                  <div className="ml-auto shrink-0 text-right text-[11.5px] font-[650] whitespace-nowrap text-[color:var(--ink)] tabular-nums">
                    {item.right}
                    {item.rightSub ? (
                      <span className="mt-px block text-[10px] font-medium text-[color:var(--ink-3)]">{item.rightSub}</span>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type StatusMark = { key: string; tone: PillTone; label: string };

/** What the response can prove is wrong with one company. Nothing here says a company is fine. */
function statusMarks(
  row: PlatformDashboard["usage"]["perCompany"][number],
  trial: PlatformDashboard["companies"]["trials"][number] | undefined,
  silent: PlatformDashboard["health"]["silent30Days"][number] | undefined,
  asOf: Date,
): StatusMark[] {
  const marks: StatusMark[] = [];
  if (trial) {
    if (trial.daysLeft === null) {
      marks.push({ key: "trial", tone: "warning", label: "Trial" });
    } else if (trial.daysLeft >= 0) {
      marks.push({ key: "trial", tone: "warning", label: `Trial · ${trial.daysLeft} ${plural(trial.daysLeft, "day", "days")}` });
    } else if (trial.trialEndsOn) {
      marks.push({ key: "trial", tone: "danger", label: `Trial ended ${format(new Date(trial.trialEndsOn), "d MMM")}` });
    }
  }
  if (silent) {
    const days = silent.lastLogin ? differenceInCalendarDays(asOf, new Date(silent.lastLogin)) : null;
    marks.push({
      key: "silent",
      tone: "neutral",
      label: days === null ? "Never signed in" : `Silent ${days} ${plural(days, "day", "days")}`,
    });
  }
  for (const capability of row.switchedOffModules) {
    marks.push({ key: `off-${capability}`, tone: "neutral", label: `${capability.toUpperCase()} off` });
  }
  return marks;
}

const TH =
  "h-auto bg-[color:var(--bg)] px-3.5 py-[9px] text-[10px] font-bold tracking-[0.1em] text-[color:var(--ink-3)] uppercase";
const TD = "px-3.5 py-2.5 align-middle text-[12.5px]";

function CompaniesTable({ data }: { data: PlatformDashboard }) {
  const asOf = new Date(data.asOf);
  const trialBy = new Map(data.companies.trials.map((t) => [t.companyId, t]));
  const silentBy = new Map(data.health.silent30Days.map((s) => [s.companyId, s]));
  const rows = data.usage.perCompany;
  const statusMayBeShort =
    data.companies.trials.length >= API_LIST_CAP || data.health.silent30Days.length >= API_LIST_CAP;

  if (rows.length === 0) {
    return (
      <section className={CARD}>
        <p className="px-3.5 py-3 text-[12.5px] text-[color:var(--ink-3)]">No companies.</p>
      </section>
    );
  }

  return (
    <section className={CARD}>
      <Table>
        <TableHeader>
          <TableRow className="border-[color:var(--line)] hover:bg-transparent">
            <TableHead className={cn(TH, "w-[280px]")}>Company</TableHead>
            <TableHead className={TH}>Buildings</TableHead>
            <TableHead className={TH}>Status</TableHead>
            <TableHead className={cn(TH, "text-right")}>Monthly</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const over = !r.unlimitedBuildings && r.buildings > r.buildingAllowance;
            // The bar's length only; no figure is printed from it.
            const fill = r.unlimitedBuildings
              ? 0
              : r.buildingAllowance > 0
                ? Math.min(100, (r.buildings / r.buildingAllowance) * 100)
                : r.buildings > 0
                  ? 100
                  : 0;
            const marks = statusMarks(r, trialBy.get(r.companyId), silentBy.get(r.companyId), asOf);
            return (
              <TableRow key={r.companyId} className="border-[color:var(--line-soft)]">
                <TableCell className={TD}>
                  <div className="flex items-center gap-[9px]">
                    <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] bg-[color:var(--brand-tint)] text-[11px] font-bold text-[color:var(--brand)]">
                      {initials(r.name)}
                    </div>
                    <div className="min-w-0">
                      <Link
                        href={companyHref(r.companyId)}
                        className="block truncate text-[12.5px] font-[650] text-[color:var(--ink)] hover:text-[color:var(--brand)]"
                      >
                        {r.name}
                      </Link>
                      <span className="block truncate text-[10.5px] text-[color:var(--ink-3)]">
                        {r.planName ? `${r.planName}${r.pinnedVersion ? ` · v${r.pinnedVersion}` : ""}` : "No plan"}
                      </span>
                    </div>
                  </div>
                </TableCell>
                <TableCell className={TD}>
                  <span className={cn("tabular-nums", over ? "font-[650] text-[color:var(--warn)]" : "text-[color:var(--ink)]")}>
                    {r.buildings}
                  </span>{" "}
                  <span className="text-[color:var(--ink-3)] tabular-nums">
                    {r.unlimitedBuildings ? "· unlimited" : `/ ${r.buildingAllowance}`}
                  </span>
                  {r.unlimitedBuildings ? null : (
                    <div
                      className="mt-1 h-[5px] w-[70px] overflow-hidden rounded-[3px] bg-[color:var(--line)]"
                      role="img"
                      aria-label={
                        over
                          ? `${r.buildings} buildings, over the allowance of ${r.buildingAllowance}`
                          : `${r.buildings} of ${r.buildingAllowance} buildings`
                      }
                    >
                      <div
                        className={cn("h-full rounded-[3px]", over ? "bg-[color:var(--warn)]" : "bg-[color:var(--brand)]")}
                        style={{ width: `${fill}%` }}
                      />
                    </div>
                  )}
                </TableCell>
                <TableCell className={TD}>
                  {marks.length ? (
                    <div className="flex flex-wrap gap-1">
                      {marks.map((m) => (
                        <StatusPill key={m.key} tone={m.tone}>
                          {m.label}
                        </StatusPill>
                      ))}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className={cn(TD, "text-right font-[650] text-[color:var(--ink)] tabular-nums")}>
                  {money(r.paysNow)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {statusMayBeShort ? (
        <p className="border-t border-[color:var(--line-soft)] px-3.5 py-2 text-[11px] text-[color:var(--ink-3)]">
          Status is drawn from the first {API_LIST_CAP} trials and the first {API_LIST_CAP} silent companies; a company
          beyond those shows none.
        </p>
      ) : null}
    </section>
  );
}

export function PlatformConsole() {
  const { data: session } = useSession();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: PLATFORM_DASHBOARD_KEY,
    queryFn: fetchPlatformDashboard,
  });

  const firstName = session?.user?.name?.trim().split(/\s+/)[0];
  // The hour is the reader's, not the server's.
  const inBrowser = useInBrowser();
  const heading = inBrowser ? `${greeting(new Date())}${firstName ? `, ${firstName}` : ""}` : "\u00a0";

  // "2 trials end this week" is a count of the trial rows. The API sends at most twenty of them, so
  // at twenty the count cannot be trusted and the clause is left out rather than understated.
  const trialsKnown = data ? data.companies.trials.length < API_LIST_CAP : false;
  const endingThisWeek = data
    ? data.companies.trials.filter((t) => t.daysLeft !== null && t.daysLeft >= 0 && t.daysLeft <= 7).length
    : 0;

  const summary = data
    ? [
        `${data.companies.total} ${plural(data.companies.total, "company", "companies")}`,
        `${data.companies.newThisMonth} joined this month`,
        trialsKnown ? `${endingThisWeek} ${plural(endingThisWeek, "trial ends", "trials end")} this week` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : error
      ? "The platform's records could not be read."
      : "Reading the platform's own records…";

  const change = data?.money.changeOnLastMonth ?? 0;
  const attention = data ? needsAttention(data) : [];
  const upsell = data ? opportunity(data) : [];
  const faults = data ? health(data) : [];

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1400px] space-y-3.5 pb-8">
      <header>
        <h1 className="font-sans text-[19px] leading-tight font-bold tracking-[-0.02em] text-[color:var(--ink)]">{heading}</h1>
        <p className="mt-[3px] text-[12.5px] text-[color:var(--ink-2)] tabular-nums">{summary}</p>
      </header>

      {error ? (
        <section className={cn(CARD, "px-3.5 py-3")}>
          <p className="flex items-center gap-2 text-[13px] font-semibold text-[color:var(--bad)]">
            <AlertTriangle className="h-4 w-4" />
            Could not load the platform console
          </p>
          <p className="mt-1 text-[12.5px] text-[color:var(--ink-2)]">
            {error instanceof Error ? error.message : String(error)}
          </p>
          <Button onClick={() => refetch()} variant="outline" size="sm" className="mt-3" disabled={isFetching}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <DashboardStatCard
              label="Recurring revenue"
              value={data ? money(data.money.recurringThisMonth) : ""}
              icon={Wallet}
              tone="brand"
              loading={isLoading}
              context={
                data ? (
                  <>
                    <b
                      className={cn(
                        "font-[650]",
                        change > 0 && "text-[color:var(--good)]",
                        change < 0 && "text-[color:var(--bad)]",
                      )}
                    >
                      {change > 0 ? "+" : ""}
                      {money(change)}
                    </b>{" "}
                    on last month
                  </>
                ) : null
              }
            />
            <DashboardStatCard
              label="Companies"
              value={data ? data.companies.total : ""}
              icon={Building2}
              tone="grey"
              loading={isLoading}
              context={
                data ? (
                  <>
                    <b className="font-[650]">+{data.companies.newThisMonth}</b> this month ·{" "}
                    <b className="font-[650]">{data.companies.switchedOff}</b> switched off
                  </>
                ) : null
              }
            />
            <DashboardStatCard
              label="In trial"
              value={data ? data.companies.inTrial : ""}
              icon={Clock3}
              tone="amber"
              loading={isLoading}
              context={
                data && trialsKnown ? (
                  <>
                    <b className={cn("font-[650]", endingThisWeek > 0 && "text-[color:var(--bad)]")}>{endingThisWeek}</b>{" "}
                    {plural(endingThisWeek, "ends", "end")} within 7 days
                  </>
                ) : data ? (
                  "End dates are under Needs attention"
                ) : null
              }
            />
            <DashboardStatCard
              label="Past due"
              value={data ? data.companies.pastDue : ""}
              icon={AlertTriangle}
              tone="amber"
              loading={isLoading}
              context={
                data ? (
                  <>
                    Expired or cancelled · <b className="font-[650]">{data.companies.expiringSoon}</b> expiring soon
                  </>
                ) : null
              }
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            <Column
              title="Needs attention"
              tone="warn"
              items={attention}
              capped={
                !!data &&
                (data.companies.trials.length >= API_LIST_CAP || data.health.silent30Days.length >= API_LIST_CAP)
              }
              empty="No trial ending, nothing past due, nobody silent."
              loading={isLoading}
            />
            <Column
              title="Opportunity"
              tone="brand"
              items={upsell}
              capped={!!data && data.opportunity.nearOrOverAllowance.length >= API_LIST_CAP}
              empty="No company is at or over its building allowance."
              loading={isLoading}
            />
            <Column
              title="Health"
              tone="bad"
              items={faults}
              capped={
                !!data && (data.health.alarms.length >= API_LIST_CAP || data.health.failedJobs.length >= API_LIST_CAP)
              }
              empty="No alarms and no failed jobs."
              loading={isLoading}
            />
          </div>

          {isLoading ? (
            <section className={cn(CARD, "space-y-2.5 px-3.5 py-3")}>
              <Skeleton className="h-8 w-full rounded-md" />
              <Skeleton className="h-8 w-full rounded-md" />
              <Skeleton className="h-8 w-full rounded-md" />
            </section>
          ) : data ? (
            <CompaniesTable data={data} />
          ) : null}
        </>
      )}
    </div>
  );
}
