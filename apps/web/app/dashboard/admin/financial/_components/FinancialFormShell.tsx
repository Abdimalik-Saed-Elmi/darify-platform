"use client";

import Link from "@/lib/portal-link";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";

type Props = {
  backHref: string;
  backLabel?: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
  actions?: ReactNode;
};

export function FinancialFormShell({
  backHref,
  backLabel = "Back",
  title,
  subtitle,
  children,
  actions,
}: Props) {
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white shadow-sm">
        <div className="h-1 bg-linear-to-r from-slate-800 via-indigo-600 to-slate-800" />
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 md:px-6">
          <div className="flex items-center gap-3">
            <Link
              href={backHref}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-all hover:bg-slate-50 hover:text-slate-900 hover:shadow-sm"
              aria-label={backLabel}
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-bold leading-tight text-slate-900">
                {title}
              </h1>
              {subtitle ? (
                <p className="text-sm text-slate-500">{subtitle}</p>
              ) : null}
            </div>
          </div>
          {actions ? <div className="flex shrink-0 gap-2">{actions}</div> : null}
        </div>
      </div>
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-8">{children}</div>
    </div>
  );
}
