"use client";

import Link from "@/lib/portal-link";
import { ArrowLeft, LucideIcon, Printer } from "lucide-react";
import { PrintedAt } from "@/components/print/PrintedAt";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ReportHeader({
  icon: Icon,
  iconClass,
  title,
  subtitle,
  backHref = "/dashboard/admin/reports",
  onExport,
  exportLabel = "Export",
}: {
  icon: LucideIcon;
  iconClass?: string;
  title: string;
  subtitle: string;
  backHref?: string;
  onExport?: () => void;
  exportLabel?: string;
}) {
  return (
    <>
    <header className="print:hidden flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex items-start gap-4">
        <div
          className={cn(
            "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl shadow-sm",
            iconClass ?? "bg-slate-100 text-slate-700",
          )}
        >
          <Icon className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {title}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">{subtitle}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="border-slate-200"
          onClick={() => window.print()}
        >
          <Printer className="mr-2 h-4 w-4" />
          Print
        </Button>
        {onExport ? (
          <Button
            type="button"
            className="bg-slate-900 text-white hover:bg-slate-800"
            onClick={onExport}
          >
            {exportLabel}
          </Button>
        ) : null}
        <Button
          asChild
          variant="outline"
          className="border-slate-200"
        >
          <Link href={backHref}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back
          </Link>
        </Button>
      </div>
    </header>
    <div className="hidden print:block print:mb-6">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
      <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
      <p className="mt-2 text-xs text-slate-400">
        <PrintedAt />
      </p>
    </div>
    </>
  );
}
