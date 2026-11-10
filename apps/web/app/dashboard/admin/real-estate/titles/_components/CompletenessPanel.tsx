// Follows: app/dashboard/admin/accounting/account-balances/page.tsx:235-340 (HealthCheckPanel) and
// app/dashboard/admin/accounting/_components/report-kit.tsx:178-188 (BalancedPill). Catalogue row 30.
// The panel is declared inside that page and not exported, so it is copied as a local file, in its business-kit vocabulary:
// one row per check, a tick or a cross, the unmet rows in rose with the API's own sentence saying what is missing,
// and a headline pill (the grade) beside the score. Nothing is scored here; every figure and sentence is the API's.
"use client";

import { Check, ShieldCheck, X } from "lucide-react";
import { Section, StatusPill } from "@/components/business-kit";
import { cn } from "@/lib/utils";
import { GRADE_LABEL, GRADE_TONE, type Completeness } from "./title-types";

export function CompletenessPanel({ completeness }: { completeness: Completeness }) {
  const met = completeness.checks.filter((c) => c.met).length;
  return (
    <Section
      title={
        <span className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-slate-400" />
          Completeness
          <StatusPill tone={GRADE_TONE[completeness.grade]}>{GRADE_LABEL[completeness.grade]}</StatusPill>
          <span className="text-sm font-semibold tabular-nums text-slate-700" data-testid="completeness-score">
            {completeness.score} / {completeness.outOf}
          </span>
        </span>
      }
      description={`${met} of ${completeness.checks.length} checks met. Each missing item is named below, so a buyer can see what to ask for.`}
      flush
    >
      <div className="px-4 pb-1 pt-3 sm:px-5" aria-hidden>
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-100">
          {completeness.checks.map((c) => (
            <div
              key={c.key}
              title={c.asks}
              className={cn("h-full", c.met ? "bg-emerald-500" : "bg-rose-200")}
              style={{ width: `${c.weight}%` }}
            />
          ))}
        </div>
      </div>
      <ul className="divide-y divide-slate-100">
        {completeness.checks.map((c) => (
          <li
            key={c.key}
            className={cn(
              "flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5",
              c.met ? "hover:bg-slate-50/80" : "bg-rose-50/50",
            )}
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span
                className={cn(
                  "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                  c.met ? "bg-emerald-50 text-emerald-600" : "bg-rose-100 text-rose-600",
                )}
                aria-label={c.met ? "Met" : "Missing"}
              >
                {c.met ? <Check className="h-3.5 w-3.5" strokeWidth={2.75} /> : <X className="h-3.5 w-3.5" strokeWidth={2.75} />}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-800">{c.asks}</p>
                {!c.met && c.missing && <p className="mt-0.5 text-[13px] text-rose-700">{c.missing}</p>}
              </div>
            </div>
            <span className={cn("pl-9 text-[13px] font-semibold tabular-nums sm:w-16 sm:pl-0 sm:text-right", c.met ? "text-emerald-700" : "text-rose-700")}>
              {c.earned} / {c.weight}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
