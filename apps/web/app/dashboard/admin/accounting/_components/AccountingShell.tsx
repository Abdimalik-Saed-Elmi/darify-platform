"use client";

import type { ReactNode } from "react";
import Link from "@/lib/portal-link";
import { usePathname } from "next/navigation";
import { AlertTriangle, BookOpen, Landmark, ListChecks, NotebookPen, PieChart, Scale, Sunrise, TrendingUp } from "lucide-react";
import { BusinessPage, PageHeader } from "@/components/business-kit";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/dashboard/admin/accounting/system-start", label: "System Start", icon: Sunrise },
  { href: "/dashboard/admin/accounting/chart-of-accounts", label: "Chart of Accounts", icon: BookOpen },
  { href: "/dashboard/admin/accounting/manual-journals", label: "Manual Journals", icon: NotebookPen },
  { href: "/dashboard/admin/accounting/balance-sheet", label: "Balance Sheet", icon: Scale },
  { href: "/dashboard/admin/accounting/profit-and-loss", label: "Profit & Loss", icon: TrendingUp },
  { href: "/dashboard/admin/accounting/expenses", label: "Expenses", icon: PieChart },
  { href: "/dashboard/admin/accounting/account-balances", label: "Account balances", icon: ListChecks },
];

/** Page frame for the accounting pages: title, actions and the section tabs. */
export function AccountingShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  return (
    <BusinessPage width="6xl">
      <PageHeader
        icon={<Landmark />}
        breadcrumbs={[{ label: "Accounting", href: "/dashboard/admin/accounting/chart-of-accounts" }, { label: title }]}
        title={title}
        description={subtitle ? <span className="block max-w-2xl">{subtitle}</span> : undefined}
        actions={actions}
      />
      <nav
        className="-mt-1 flex gap-6 overflow-x-auto print:hidden border-b border-slate-200 [scrollbar-width:none]"
        aria-label="Accounting sections"
      >
        {TABS.map((tab) => {
          const active = pathname.includes(tab.href.replace("/dashboard/admin", ""));
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-11 shrink-0 items-center gap-2 text-sm font-medium transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors",
                active
                  ? "text-slate-900 after:bg-primary"
                  : "text-slate-500 after:bg-transparent hover:text-slate-900",
              )}
            >
              <Icon className={cn("h-4 w-4", active ? "text-primary" : "text-slate-400")} />
              {tab.label}
            </Link>
          );
        })}
      </nav>
      <div className="animate-in fade-in-0 slide-in-from-bottom-1 duration-300">{children}</div>
    </BusinessPage>
  );
}

/** Shown while the System Start Date is not set: nothing posts yet. */
export function BooksNotStartedNotice() {
  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-amber-200/80 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          <span className="font-semibold">The books have not started.</span> Nothing is posted until you set
          the System Start Date.
        </span>
      </p>
      <Link
        href="/dashboard/admin/accounting/system-start"
        className="shrink-0 font-medium text-amber-900 underline underline-offset-4 hover:text-amber-950"
      >
        Go to System Start
      </Link>
    </div>
  );
}
