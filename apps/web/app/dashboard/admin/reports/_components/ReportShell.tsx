"use client";

import Link from "@/lib/portal-link";
import { ChevronRight } from "lucide-react";

type Crumb = { label: string; href?: string };

export function ReportShell({
  title,
  description,
  toolbar,
  children,
  crumbs,
}: {
  title: string;
  description?: string;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  crumbs?: Crumb[];
}) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-orange-50/80 via-white to-zinc-50 p-4 md:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {crumbs?.length ? (
          <nav className="flex flex-wrap items-center gap-1 text-xs text-zinc-500">
            {crumbs.map((c, i) => (
              <span key={`${c.label}-${i}`} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3" />}
                {c.href ? (
                  <Link href={c.href} className="hover:text-primary font-medium">
                    {c.label}
                  </Link>
                ) : (
                  <span className="text-zinc-800 font-medium">{c.label}</span>
                )}
              </span>
            ))}
          </nav>
        ) : null}

        <header className="flex flex-col gap-4 border-b border-zinc-200/80 pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 md:text-3xl">
              {title}
            </h1>
            {description ? (
              <p className="mt-2 max-w-3xl text-sm text-zinc-600">{description}</p>
            ) : null}
          </div>
          {toolbar ? <div className="flex flex-wrap items-center gap-2">{toolbar}</div> : null}
        </header>

        {children}
      </div>
    </div>
  );
}
