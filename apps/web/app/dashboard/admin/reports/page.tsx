"use client";

import Link from "@/lib/portal-link";
import { usePortal } from "@/lib/portal";
import { BarChart3 } from "lucide-react";
import { ReportLayout } from "./_components/ReportLayout";
import { REPORT_CARDS } from "./_components/reportDefinitions";
import { useBulkBillContext } from "@/app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api";

export default function ReportsHubPage() {
  const isAdmin = usePortal().kind === "admin";
  // Administrators only, as the Service Profit page its card opens.
  const inHouse = useBulkBillContext(isAdmin);
  const cards = REPORT_CARDS.filter((c) => (isAdmin || !c.adminOnly) && (!c.requiresInHouseUtility || inHouse.data?.enabled));
  return (
    <ReportLayout>
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Insights
            </h1>
            <p className="text-sm text-slate-500">
              Choose a report to generate insights, then export to PDF or Excel.
            </p>
          </div>
        </div>
      </div>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Available Reports
          </h2>
          <p className="text-sm text-slate-500">
            Use filters inside each report to refine results.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <Link key={card.href} href={card.href} className="group block h-full">
              <article className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300 hover:shadow-md">
                <div
                  className={`mb-4 flex h-11 w-11 items-center justify-center rounded-lg ${card.iconBg}`}
                >
                  <card.icon className={`h-5 w-5 ${card.iconColor}`} />
                </div>
                <h3 className="font-semibold text-slate-900 group-hover:text-slate-700">
                  {card.title}
                </h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-500">
                  {card.description}
                </p>
              </article>
            </Link>
          ))}
        </div>
      </section>
    </ReportLayout>
  );
}
