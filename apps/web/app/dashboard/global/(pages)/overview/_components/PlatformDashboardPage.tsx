"use client";

// Follows: app/dashboard/global/(pages)/plans/_components/PlansPage.tsx (catalogue row 36: header
// and breadcrumb, cards, tables of the platform's own records).
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlertTriangle, Building2, Clock, LineChart, TrendingUp } from "lucide-react";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink,
  BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { allowanceWords, fetchPlatformDashboard, PLATFORM_DASHBOARD_KEY } from "./platform-dashboard-api";

/**
 * THE PLATFORM DASHBOARD, MADE ADVANCED (item 4; the owner, PLATFORM.md section 6).
 *
 * The blocks are in the order he set them, and the order is the argument: money, then who the
 * companies are, then **opportunity** - "the one that pays for the rest" - then health, then usage.
 *
 * FOUR FIGURES HE ASKED FOR ARE NOT ON THIS SCREEN, by his later ruling once the measurement found
 * they had no source: "Not zero, not '—', not a card saying 'coming soon'. A dashboard that shows a
 * figure it cannot compute teaches people to distrust the ones it can." So there is no Invoiced, no
 * Collected, no Outstanding and no Revenue-by-plan here, and no space held for them. Recurring
 * revenue is here, because it has a source.
 */
const money = (n: number) => formatMoney(n);
const day = (value: string | null) => (value ? format(new Date(value), "d MMM yyyy") : "never");

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {note ? <p className="mt-0.5 text-xs text-slate-500">{note}</p> : null}
    </div>
  );
}

export function PlatformDashboardPage() {
  const { data, isLoading, error } = useQuery({ queryKey: PLATFORM_DASHBOARD_KEY, queryFn: fetchPlatformDashboard });

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/dashboard/global">Platform</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>How the business is doing</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-slate-900">
            <LineChart className="h-5 w-5 text-slate-500" />
            How the business is doing
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {data ? `As at ${format(new Date(data.asOf), "d MMM yyyy, HH:mm")}` : "Reading the platform's own records…"}
          </p>
        </div>

        {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}
        {error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : null}

        {data ? (
          <>
            {/* ---- Money, first (his order) ---- */}
            <section className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Money</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Figure label="Recurring this month" value={money(data.money.recurringThisMonth)} note="Every company's plan and overrides, as they stand today" />
                <Figure label="Last month" value={money(data.money.recurringLastMonth)} />
                <Figure
                  label="Change"
                  value={`${data.money.changeOnLastMonth >= 0 ? "+" : ""}${money(data.money.changeOnLastMonth)}`}
                />
              </div>
              <p className="text-xs text-slate-500">
                Invoiced, collected and outstanding are not shown: there is no subscription invoice yet, so there is
                nothing to compute them from.
              </p>
            </section>

            {/* ---- Companies ---- */}
            <section className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Companies</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <Figure label="Total" value={String(data.companies.total)} />
                <Figure label="New this month" value={String(data.companies.newThisMonth)} note={`${data.companies.newLastMonth} last month`} />
                <Figure label="In trial" value={String(data.companies.inTrial)} />
                <Figure label="Past due" value={String(data.companies.pastDue)} />
                <Figure label="Switched off" value={String(data.companies.switchedOff)} />
              </div>

              {data.companies.trials.length ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Trials, soonest first</CardTitle>
                    <CardDescription>A trial nobody notices ending is a client lost in silence. Nothing switches itself off: a person decides.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Company</TableHead>
                          <TableHead>Ends</TableHead>
                          <TableHead className="text-right">Days left</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.companies.trials.map((t) => (
                          <TableRow key={t.companyId}>
                            <TableCell className="font-medium text-slate-900">{t.name}</TableCell>
                            <TableCell>{day(t.trialEndsOn)}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {t.daysLeft === null ? "—" : t.daysLeft < 0 ? <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">Ended {Math.abs(t.daysLeft)}d ago</Badge> : t.daysLeft}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              ) : null}
            </section>

            {/* ---- Opportunity: "the one that pays for the rest" ---- */}
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
                <TrendingUp className="h-4 w-4" />
                Opportunity
              </h2>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">At or over their building allowance</CardTitle>
                  <CardDescription>What they pay now, and what the next plan would cost. This list writes itself.</CardDescription>
                </CardHeader>
                <CardContent>
                  {data.opportunity.nearOrOverAllowance.length === 0 ? (
                    <p className="text-sm text-slate-500">Nobody is near their allowance.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Company</TableHead>
                          <TableHead>Plan</TableHead>
                          <TableHead className="text-right">Buildings</TableHead>
                          <TableHead className="text-right">Allowance</TableHead>
                          <TableHead className="text-right">Pays now</TableHead>
                          <TableHead>Next plan</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.opportunity.nearOrOverAllowance.map((r) => (
                          <TableRow key={r.companyId}>
                            <TableCell className="font-medium text-slate-900">{r.name}</TableCell>
                            <TableCell>{r.planName ?? "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {r.buildings}
                              {r.over > 0 ? <Badge variant="outline" className="ml-2 border-amber-200 bg-amber-50 text-amber-800">{r.over} over</Badge> : null}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{r.allowance}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(r.paysNow)}</TableCell>
                            <TableCell>{r.nextPlan ? `${r.nextPlan.name} · ${money(r.nextPlan.monthlyPrice)} · ${allowanceWords(r.nextPlan.maxBuildings, "building")}` : "No bigger plan on sale"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              {data.opportunity.noNewBuildingIn90Days.length ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">No new building in 90 days</CardTitle>
                    <CardDescription>The other kind of conversation.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-1 text-sm text-slate-600">
                      {data.opportunity.noNewBuildingIn90Days.map((r) => (
                        <li key={r.companyId}>
                          <span className="font-medium text-slate-900">{r.name}</span> · {r.buildings} buildings · last added {day(r.newestBuildingAt)}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ) : null}
            </section>

            {/* ---- Health ---- */}
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
                <AlertTriangle className="h-4 w-4" />
                Health
              </h2>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Alarms</CardTitle>
                    <CardDescription>Newest first.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {data.health.alarms.length === 0 ? (
                      <p className="text-sm text-slate-500">Nothing raised.</p>
                    ) : (
                      <ul className="space-y-2 text-sm">
                        {data.health.alarms.map((a) => (
                          <li key={a.id}>
                            <p className="font-medium text-slate-900">{a.companyName ?? "Platform"}</p>
                            <p className="text-slate-600">{a.description ?? a.what}</p>
                            <p className="text-xs text-slate-500">{format(new Date(a.at), "d MMM, HH:mm")}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Failed scheduled jobs</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {data.health.failedJobs.length === 0 ? (
                      <p className="text-sm text-slate-500">None.</p>
                    ) : (
                      <ul className="space-y-2 text-sm">
                        {data.health.failedJobs.map((f) => (
                          <li key={f.id}>
                            <p className="font-medium text-slate-900">{f.source}</p>
                            <p className="text-slate-600">{f.message}</p>
                            <p className="text-xs text-slate-500">{format(new Date(f.at), "d MMM, HH:mm")}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Clock className="h-4 w-4 text-slate-500" />
                      Nobody signed in for 30 days
                    </CardTitle>
                    <CardDescription>A client who stopped using it cancels three months later. This is the only warning we get.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {data.health.silent30Days.length === 0 ? (
                      <p className="text-sm text-slate-500">Everyone has been in.</p>
                    ) : (
                      <ul className="space-y-1 text-sm text-slate-600">
                        {data.health.silent30Days.map((r) => (
                          <li key={r.companyId}>
                            <span className="font-medium text-slate-900">{r.name}</span> · {day(r.lastLogin)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </div>
            </section>

            {/* ---- Usage ---- */}
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
                <Building2 className="h-4 w-4" />
                Usage
              </h2>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Every company, biggest first</CardTitle>
                  <CardDescription>Buildings and logins against what they are entitled to.</CardDescription>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Company</TableHead>
                        <TableHead>Plan</TableHead>
                        <TableHead className="text-right">Buildings</TableHead>
                        <TableHead>Allowance</TableHead>
                        <TableHead className="text-right">Staff logins</TableHead>
                        <TableHead className="text-right">Pays now</TableHead>
                        <TableHead>Given</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.usage.perCompany.map((r) => (
                        <TableRow key={r.companyId}>
                          <TableCell className="font-medium text-slate-900">{r.name}</TableCell>
                          <TableCell>
                            {r.planName ?? "—"}
                            {r.pinnedVersion ? <span className="text-slate-500"> v{r.pinnedVersion}</span> : null}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{r.buildings}</TableCell>
                          <TableCell>{r.unlimitedBuildings ? "Unlimited" : r.buildingAllowance}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {r.staffLogins}
                            {r.staffAllowance >= 0 ? <span className="text-slate-500"> / {r.staffAllowance}</span> : null}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{money(r.paysNow)}</TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {[
                              r.extraBuildingsGranted ? `${r.extraBuildingsGranted} buildings` : null,
                              r.discountPercent ? `${r.discountPercent}% off` : null,
                              r.discountAmount ? `${money(r.discountAmount)} off` : null,
                              r.switchedOffModules.length ? `${r.switchedOffModules.join(", ")} off` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
