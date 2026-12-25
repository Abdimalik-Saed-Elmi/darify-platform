import {
  Boxes,
  DollarSign,
  FileText,
  Gauge,
  Home,
  Landmark,
  ListChecks,
  PieChart,
  Receipt,
  Scale,
  TrendingUp,
  UserRound,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

export type ReportCardDef = {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
  iconBg: string;
  iconColor: string;
  /** Only for Companies with an in-house Utility Provider. */
  requiresInHouseUtility?: boolean;
  /** Opens a page of the books, which only administrators have. */
  adminOnly?: boolean;
};

export const REPORT_CARDS: ReportCardDef[] = [
  {
    href: "/dashboard/admin/reports/rent-collection",
    title: "Rent Collection",
    description:
      "Rent and deposit breakdown with paid vs unpaid — filter by month, year, or all time",
    icon: DollarSign,
    iconBg: "bg-emerald-100",
    iconColor: "text-emerald-700",
  },
  {
    href: "/dashboard/admin/reports/meter-readings",
    title: "Meter Readings",
    description:
      "Monthly electricity and water sheet per unit — readings, consumption, tariff and charge. Print or export to Excel",
    icon: Gauge,
    iconBg: "bg-amber-100",
    iconColor: "text-amber-700",
  },
  {
    href: "/dashboard/admin/reports/expenses",
    title: "Expenses Report",
    description: "Detailed expense breakdown by category and date",
    icon: Receipt,
    iconBg: "bg-blue-100",
    iconColor: "text-blue-700",
  },
  {
    href: "/dashboard/admin/reports/occupancy-vacancy",
    title: "Occupancy & Vacancy",
    description: "View occupancy rates and vacant apartments",
    icon: Home,
    iconBg: "bg-violet-100",
    iconColor: "text-violet-700",
  },
  {
    href: "/dashboard/admin/reports/maintenance",
    title: "Maintenance Cost Analysis",
    description:
      "Analyze maintenance expenses by building, category, or date",
    icon: Wrench,
    iconBg: "bg-amber-100",
    iconColor: "text-amber-700",
  },
  {
    href: "/dashboard/admin/reports/tenant-history",
    title: "Tenant History",
    description: "View complete tenant payment and lease history",
    icon: UserRound,
    iconBg: "bg-cyan-100",
    iconColor: "text-cyan-700",
  },
  {
    href: "/dashboard/admin/reports/tenant-statement",
    title: "Tenant Statement",
    description: "Generate detailed statements for individual tenants",
    icon: FileText,
    iconBg: "bg-indigo-100",
    iconColor: "text-indigo-700",
  },
  {
    href: "/dashboard/admin/reports/account-statement",
    title: "Cash & Bank Statement",
    description:
      "Every transaction of a Cash & Bank Account, starting from its Opening Balance",
    icon: Landmark,
    iconBg: "bg-rose-100",
    iconColor: "text-rose-700",
  },
  {
    href: "/dashboard/admin/accounting/profit-and-loss",
    adminOnly: true,
    title: "Profit & Loss",
    description:
      "Read from the books for a period: revenue, cost of Shop sales, gross profit, expenses and net profit. Deposits and Owner rent are never income.",
    icon: TrendingUp,
    iconBg: "bg-slate-200",
    iconColor: "text-slate-800",
  },
  {
    href: "/dashboard/admin/accounting/balance-sheet",
    adminOnly: true,
    title: "Balance Sheet",
    description: "Assets, liabilities and equity as of a date, with profit to date in equity. It always balances.",
    icon: Scale,
    iconBg: "bg-slate-200",
    iconColor: "text-slate-800",
  },
  {
    href: "/dashboard/admin/accounting/expenses",
    adminOnly: true,
    title: "Expenses by Category",
    description: "Expenses for a period from the books, by Expense Category and by Building. Cancelled ones are left out.",
    icon: PieChart,
    iconBg: "bg-slate-200",
    iconColor: "text-slate-800",
  },
  {
    href: "/dashboard/admin/accounting/account-balances",
    adminOnly: true,
    title: "Account balances",
    description: "Every Ledger Account with its balance (Trial Balance), and a health check of the books against their records.",
    icon: ListChecks,
    iconBg: "bg-slate-200",
    iconColor: "text-slate-800",
  },
  {
    href: "/dashboard/admin/reports/stock-valuation",
    title: "Stock Valuation",
    description:
      "What Supplies are worth as of a date, item by item and Stock Batch by Stock Batch, with totals",
    icon: Boxes,
    iconBg: "bg-teal-100",
    iconColor: "text-teal-700",
  },
  {
    href: "/dashboard/admin/reports/utility-profit",
    title: "Service Profit",
    description:
      "In-house services per Building and month: bought vs billed to Tenants, lost on the meters, cost, income and profit",
    icon: Zap,
    iconBg: "bg-amber-100",
    iconColor: "text-amber-700",
    requiresInHouseUtility: true,
  },
];
