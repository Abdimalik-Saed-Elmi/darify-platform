"use client";

// Follows: app/dashboard/admin/accounting/system-start/page.tsx:125-160 (ProgressRail, catalogue row 23). Copied unchanged
// apart from the aria-label; it is not exported there. Sticky in-page anchor nav, hidden below lg as the original is (R9-20).

import { CheckCircle2, Circle } from "lucide-react";
import { SkeletonBar } from "@/components/business-kit";
import { cn } from "@/lib/utils";

export function ProgressRail({ steps, loading }: { steps: { id: string; title: string; hint: string; done: boolean }[]; loading: boolean }) {
  const current = steps.findIndex((s) => !s.done);
  return (
    <nav aria-label="Deal stages" className="hidden lg:block">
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
