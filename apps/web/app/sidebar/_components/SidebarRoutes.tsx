"use client";
import {
    Home,
    Users,
    DollarSign,
    UserCog,
    FileText,
    Settings,
    Group,
    UserPlus,
    TrendingUp,
    Shield,
    Inbox,
    Building,
    Building2,
    Layers,
    Wrench,
    Receipt,
    BarChart3,
    Zap,
    CreditCard,
    Package,
    ShoppingCart,
    BookOpen,
    Lock,
    Landmark,
    Scale,
    Wallet,
    Store,
    BadgeCheck,
    PlusCircle,
    MinusCircle,
    HandCoins,
    MessageSquare,
    Workflow,
} from "lucide-react";
import SidebarItem from './SidebarItem'
import SidebarDropdown, { hasActiveSubItem, type SidebarSubItem } from './SidebarDropdown'
import { ChevronDown, LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useSidebarContext } from './SidebarContextProvider'
import { cn } from '@/lib/utils'
import { useBulkBillContext } from '@/app/dashboard/admin/utilities/bulk-bills/_components/bulk-bill-api'
import { useSession } from 'next-auth/react'
import { anyModuleOn, moduleUseFor, useModuleAccess, type ModuleAccessData } from '@/app/dashboard/admin/module-access/_components/module-access-api'

interface RouteType {
    id: number;
    icon: LucideIcon;
    label: string;
    href: string;
    isShare: boolean;
    isDropdown?: boolean;
    isCategory?: boolean;
    subItems?: {
        id: number;
        label: string;
        href: string;
    }[];
}

interface SectionType {
    title: string;
    routes: RouteType[];
    /** Marks a section that belongs to a switched module (Brief 13); emitted as data-module on the wrapper. */
    dataModule?: string;
    /**
     * Brief 14 nav2 (the owner's design): the section is drawn as one closed dropdown line with this icon, below a
     * thin divider; its sub-groups become small grey labels inside it. One such section is open at a time.
     */
    dropdownIcon?: LucideIcon;
    /**
     * The owner's addition of 15 November 2026, 08:00, section A: the label drawn above this module. A heading is a
     * label and nothing else — it never opens, closes or navigates — and it is drawn only where it changes, so one
     * heading can cover two neighbouring modules without repeating itself.
     */
    heading?: string;
}

/** A dropdown section's contents: plain entries as links, each sub-group as its label followed by its links. */
function sectionSubItems(section: SectionType): SidebarSubItem[] {
    return section.routes.flatMap((route): SidebarSubItem[] =>
        route.isDropdown
            ? [{ id: route.id, label: route.label, href: "", isLabel: true }, ...(route.subItems ?? [])]
            : [{ id: route.id, label: route.label, href: route.href }],
    )
}

// Professional section divider (dark sidebar)
const SectionDivider = ({
    title,
    first = false,
    collapsible = false,
    open = true,
    onToggle,
}: {
    title: string
    /** No hairline above the first heading (the owner, 14:10). */
    first?: boolean
    /** A business line, where the company has more than one (the owner, 23:05). */
    collapsible?: boolean
    open?: boolean
    onToggle?: (open: boolean) => void
}) => {
    const { isCollapsed, isMobileOpen } = useSidebarContext()
    const showCollapsed = isCollapsed && !isMobileOpen

    if (showCollapsed) return null;

    /*
     * THE OWNER'S 14:10 TYPOGRAPHY, applied after the 23:05 collapse, in his order.
     *
     *   "A heading belongs to what comes after it, so it must sit closer to the module below it
     *    than to the one above: 16px above, 4px below." — pt-4 pb-1, exactly.
     *   "A hairline above each heading, the full width of the nav, rgba(255,255,255,.07). None
     *    above the first heading." — the rule is drawn outside the heading's own padding, so it
     *    runs edge to edge as he asked, and `first` turns it off.
     *   "Heading: 10px, uppercase, tracking .14em, weight 600." — and the colour stays
     *    --ink-on-navy; it is the modules that brighten (--ink-on-navy-strong), not the heading.
     *
     * This costs height — a hairline and 16px per heading — which is why it waited for the
     * collapse. The measurement after both is in the report, not in an estimate here.
     */
    const label = (
        <span className="text-[10px] font-semibold tracking-[0.14em] uppercase text-[var(--ink-on-navy)]">
            {title}
        </span>
    )

    if (collapsible) {
        return (
            <>
                {!first && <div className="border-t border-white/[0.07]" />}
                <button
                    type="button"
                    onClick={() => onToggle?.(!open)}
                    aria-expanded={open}
                    className="flex w-full items-center justify-between px-3 pt-4 pb-1 text-left hover:text-white/90"
                >
                    {label}
                    <ChevronDown
                        size={13}
                        className={cn("shrink-0 text-[var(--ink-on-navy)] transition-transform duration-200", open ? "rotate-180" : "")}
                    />
                </button>
            </>
        )
    }

    return (
        <>
        {!first && <div className="border-t border-white/[0.07]" />}
        <div className="px-3 pt-4 pb-1">
            {/*
              * The owner's ruling of 15 November 2026, 11:10: "Slim the heading: drop its top padding
              * and its rule, keep the letter-spacing and the muted colour." Seven headings at 38px left
              * the list 33px over one screen; this shape is what buys the room back. Nothing else was
              * slimmed to make the number — no smaller module rows, no tighter line height — because he
              * ruled that out in the same breath.
              *
              * The colour is his supplied token, --ink-on-navy (#A8BAC9): 6.82:1 on --navy-deep,
              * 7.64:1 on --navy-ink, 4.88:1 on --navy. Never on --navy-lift, where it is 3.61:1.
              */}
            {label}
        </div>
        </>
    )
}


//////////////////////////////
// 🔷 GLOBAL ADMIN - Platform Level
//////////////////////////////
const GlobalRoutes: SectionType[] = [
    {
        title: "Platform",
        routes: [
            {
                id: 1,
                icon: Home,
                label: "Dashboard",
                href: "dashboard/global",
                isShare: false,
            },
            {
                id: 2,
                icon: Group,
                label: "Companies",
                href: "dashboard/global/companies",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 1, label: "All Companies", href: "dashboard/global/companies" },
                    { id: 2, label: "New Company", href: "dashboard/global/companies/new" },
                ]
            },
            {
                id: 3,
                icon: UserPlus,
                label: "Users",
                href: "dashboard/global/user",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 1, label: "All Users", href: "dashboard/global/user" },
                    { id: 2, label: "New User", href: "dashboard/global/user/new" },
                ]
            },
        ]
    },
    {
        title: "Analytics & Support",
        routes: [
            {
                id: 6,
                icon: TrendingUp,
                label: "Reports",
                href: "dashboard/global/reports",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 1, label: "Companies Report", href: "dashboard/global/reports/companies" },
                ]
            },
            {
                id: 7,
                icon: Shield,
                label: "Audit Logs",
                href: "dashboard/global/audit-logs",
                isShare: false,
            },
            {
                id: 10,
                icon: Inbox,
                label: "Messages",
                href: "dashboard/global/admin/messages",
                isShare: false,
            },
        ]
    },
    {
        title: "Configuration",
        routes: [
            {
                id: 8,
                icon: Settings,
                label: "Settings",
                href: "dashboard/global/settings",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 1, label: "Integrations", href: "dashboard/global/settings" },
                    { id: 2, label: "Email templates", href: "dashboard/global/settings/email-templates" },
                ],
            },
        ]
    },
    {
        title: "Modules",
        dataModule: "platform-modules",
        routes: [
            {
                id: 880,
                icon: Package,
                label: "Company Modules",
                href: "dashboard/global/modules",
                isShare: false,
            },
        ],
    },
];

//////////////////////////////
// 🟢 ADMIN - Company Owner
//////////////////////////////
// Brief 14 nav (the owner's instruction): three equal business lines, then what they share. Navigation only:
// every href is the route it was before; only the grouping and the labels change.
const adminRoutes: SectionType[] = [
    {
        title: "Overview",
        routes: [
            {
                id: 1,
                icon: Home,
                label: "Dashboard",
                href: "dashboard/admin",
                isShare: false,
            },
        ],
    },
    {
        title: "Reports",
        dropdownIcon: BarChart3,
        routes: [
            {
                id: 6,
                icon: BarChart3,
                label: "Property",
                href: "dashboard/admin/reports/rent-collection",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 62, label: "Rent Collection", href: "dashboard/admin/reports/rent-collection" },
                    { id: 64, label: "Occupancy & Vacancy", href: "dashboard/admin/reports/occupancy-vacancy" },
                    { id: 66, label: "Tenant History", href: "dashboard/admin/reports/tenant-history" },
                    { id: 67, label: "Tenant Statement", href: "dashboard/admin/reports/tenant-statement" },
                    { id: 65, label: "Maintenance Costs", href: "dashboard/admin/reports/maintenance" },
                    { id: 70, label: "Meter Readings", href: "dashboard/admin/reports/meter-readings" },
                ],
            },
            {
                id: 14,
                icon: Wallet,
                label: "Money",
                href: "dashboard/admin/reports/account-statement",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 68, label: "Cash & Bank Statement", href: "dashboard/admin/reports/account-statement" },
                    { id: 63, label: "Expenses", href: "dashboard/admin/reports/expenses" },
                ],
            },
            {
                id: 16,
                icon: Store,
                label: "Shop",
                href: "dashboard/admin/reports/stock-valuation",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 79, label: "Stock Valuation", href: "dashboard/admin/reports/stock-valuation" },
                ],
            },
        ],
    },
    {
        title: "Property Management",
        routes: [
            {
                id: 2,
                icon: Building,
                label: "Register",
                href: "dashboard/admin/buildings",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 21, label: "Properties", href: "dashboard/admin/buildings" },
                    { id: 23, label: "Units", href: "dashboard/admin/units" },
                    { id: 24, label: "Unit Types", href: "dashboard/admin/unit-types" },
                    { id: 25, label: "Owners", href: "dashboard/admin/owners" },
                    { id: 26, label: "Unit Assignment", href: "dashboard/admin/unit-assignments" },
                ],
            },
            {
                id: 3,
                icon: Users,
                label: "Letting",
                href: "dashboard/admin/tenants",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 31, label: "Tenants", href: "dashboard/admin/tenants" },
                    { id: 33, label: "Leases", href: "dashboard/admin/leases" },
                    // Stays: the catalogue has no archived-view pattern to fold it into (Brief 14 nav report).
                    { id: 34, label: "Archived Leases", href: "dashboard/admin/leases/archived" },
                    { id: 51, label: "Maintenance", href: "dashboard/admin/maintenance" },
                ],
            },
            {
                id: 4,
                icon: DollarSign,
                label: "Rent & charges",
                href: "dashboard/admin/financial/invoices",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 43, label: "Invoices", href: "dashboard/admin/financial/invoices" },
                    { id: 41, label: "Payments", href: "dashboard/admin/financial/payments" },
                    { id: 49, label: "Service Bills", href: "dashboard/admin/financial/utility-charges" },
                ],
            },
            {
                id: 10,
                icon: CreditCard,
                label: "Owners",
                href: "dashboard/admin/financial/owner-invoices",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 50, label: "Owner Invoices", href: "dashboard/admin/financial/owner-invoices" },
                    { id: 48, label: "Owner Payments", href: "dashboard/admin/financial/owner-payments" },
                ],
            },
        ],
    },
    {
        title: "Money & Books",
        dropdownIcon: Landmark,
        routes: [
            {
                id: 11,
                icon: Landmark,
                label: "Cash",
                href: "dashboard/admin/financial/accounts",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 46, label: "Cash & Bank", href: "dashboard/admin/financial/accounts" },
                    { id: 47, label: "Bank Deposits", href: "dashboard/admin/financial/bank-deposits" },
                    // Not in the owner's shape; kept because no other screen links to it (Brief 14 nav report).
                    { id: 42, label: "Payment Methods", href: "dashboard/admin/financial/payment-methods" },
                ],
            },
            {
                // The books — admins only (not in the Building Manager routes).
                id: 750,
                icon: BookOpen,
                label: "Books",
                href: "dashboard/admin/accounting/chart-of-accounts",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 73, label: "System Start", href: "dashboard/admin/accounting/system-start" },
                    { id: 71, label: "Chart of Accounts", href: "dashboard/admin/accounting/chart-of-accounts" },
                    { id: 72, label: "Manual Journals", href: "dashboard/admin/accounting/manual-journals" },
                ],
            },
            {
                id: 12,
                icon: Scale,
                label: "Statements",
                href: "dashboard/admin/accounting/balance-sheet",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 752, label: "Balance Sheet", href: "dashboard/admin/accounting/balance-sheet" },
                    { id: 753, label: "Profit & Loss", href: "dashboard/admin/accounting/profit-and-loss" },
                    { id: 755, label: "Account Balances", href: "dashboard/admin/accounting/account-balances" },
                ],
            },
            {
                id: 13,
                icon: Receipt,
                label: "Costs",
                href: "dashboard/admin/financial/expenses",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 44, label: "Expenses", href: "dashboard/admin/financial/expenses" },
                    { id: 756, label: "Suppliers", href: "dashboard/admin/suppliers" },
                    { id: 45, label: "Expense Categories", href: "dashboard/admin/financial/expense-categories" },
                ],
            },
        ],
    },
    {
        title: "Communication",
        dropdownIcon: MessageSquare,
        routes: [
            { id: 52, icon: MessageSquare, label: "SMS", href: "dashboard/admin/notifications", isShare: false },
            { id: 53, icon: Inbox, label: "Messages", href: "dashboard/admin/messages", isShare: false },
        ],
    },
    {
        title: "Services",
        dropdownIcon: Zap,
        routes: [
            { id: 58, icon: Zap, label: "Service Providers", href: "dashboard/admin/utilities", isShare: false },
        ],
    },
    {
        title: "Shop & Stock",
        dropdownIcon: ShoppingCart,
        routes: [
            {
                id: 700,
                icon: ShoppingCart,
                label: "Sales",
                href: "dashboard/admin/pos",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 701, label: "Terminal", href: "dashboard/admin/pos" },
                    { id: 702, label: "Sales", href: "dashboard/admin/pos?tab=sales" },
                    { id: 705, label: "Products", href: "dashboard/admin/pos/products" },
                    { id: 706, label: "Shop Accounts", href: "dashboard/admin/pos?tab=ledger" },
                ],
            },
            {
                id: 600,
                icon: Package,
                label: "Stock",
                href: "dashboard/admin/inventory",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 602, label: "Inventory", href: "dashboard/admin/inventory" },
                    { id: 603, label: "Stock In", href: "dashboard/admin/inventory/stock-in" },
                    { id: 604, label: "Usage", href: "dashboard/admin/inventory/usage" },
                ],
            },
        ],
    },
    {
        title: "Staff",
        dropdownIcon: UserCog,
        routes: [
            { id: 91, icon: UserCog, label: "Staff", href: "dashboard/admin/hrm/staff", isShare: false },
            { id: 92, icon: BadgeCheck, label: "Designations", href: "dashboard/admin/hrm/designations", isShare: false },
            { id: 93, icon: Layers, label: "Salary Structures", href: "dashboard/admin/hrm/salary-structures", isShare: false },
            { id: 94, icon: PlusCircle, label: "Allowances", href: "dashboard/admin/hrm/allowances", isShare: false },
            { id: 95, icon: MinusCircle, label: "Deductions", href: "dashboard/admin/hrm/deductions", isShare: false },
            { id: 96, icon: HandCoins, label: "Advances", href: "dashboard/admin/hrm/advances", isShare: false },
            { id: 97, icon: Wallet, label: "Payrolls", href: "dashboard/admin/hrm/payrolls", isShare: false },
            { id: 98, icon: FileText, label: "Payslips", href: "dashboard/admin/hrm/payslips", isShare: false },
        ],
    },
    {
        title: "System",
        dropdownIcon: Settings,
        routes: [
            { id: 71, icon: Users, label: "Users", href: "dashboard/admin/users", isShare: false },
            { id: 72, icon: Shield, label: "Audit Logs", href: "dashboard/admin/audit", isShare: false },
            { id: 73, icon: Workflow, label: "Automation", href: "dashboard/admin/settings/automation", isShare: false },
            {
                id: 8,
                icon: Settings,
                label: "Settings",
                href: "dashboard/admin/settings",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 81, label: "General", href: "dashboard/admin/settings" },
                    { id: 82, label: "Email Templates", href: "dashboard/admin/settings/email-templates" },
                    { id: 83, label: "PDF Documents", href: "dashboard/admin/settings/pdf" },
                ],
            },
        ],
    },
];

//////////////////////////////
// 🟡 MANAGER — Building (property)
//////////////////////////////
// Brief 14 nav2 (the owner's design): the administrator's treatment. Property Management is the open line; the
// rest are one-line dropdowns under a thin divider. Create actions are off the menu (each list page has its own
// create button); "Apartments" reads Units and "Utility" reads Service. Every href is the route it was before.
const managerRoutes: SectionType[] = [
    {
        title: "Overview",
        routes: [
            {
                id: 1,
                icon: Home,
                label: "Dashboard",
                href: "dashboard/building_manager",
                isShare: false,
            },
        ],
    },
    {
        title: "Property Management",
        routes: [
            {
                id: 2,
                icon: Building,
                label: "Register",
                href: "dashboard/building_manager/buildings",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 21, label: "Buildings", href: "dashboard/building_manager/buildings" },
                    { id: 23, label: "Units", href: "dashboard/building_manager/units" },
                    { id: 24, label: "Unit Types", href: "dashboard/building_manager/unit-types" },
                    { id: 25, label: "Owners", href: "dashboard/building_manager/owners" },
                    { id: 26, label: "Unit Assignment", href: "dashboard/building_manager/unit-assignments" },
                ],
            },
            {
                id: 3,
                icon: Users,
                label: "Letting",
                href: "dashboard/building_manager/tenants",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 31, label: "All Tenants", href: "dashboard/building_manager/tenants" },
                    { id: 33, label: "Leases", href: "dashboard/building_manager/leases" },
                    { id: 34, label: "Archived Leases", href: "dashboard/building_manager/leases/archived" },
                    { id: 51, label: "Maintenance", href: "dashboard/building_manager/maintenance" },
                ],
            },
            {
                id: 4,
                icon: DollarSign,
                label: "Rent & charges",
                href: "dashboard/building_manager/financial/invoices",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 43, label: "Invoices", href: "dashboard/building_manager/financial/invoices" },
                    { id: 41, label: "Payments", href: "dashboard/building_manager/financial/payments" },
                    { id: 49, label: "Service Bills", href: "dashboard/building_manager/financial/utility-charges" },
                ],
            },
            {
                id: 10,
                icon: CreditCard,
                label: "Owners",
                href: "dashboard/building_manager/financial/owner-invoices",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 50, label: "Owner Invoices", href: "dashboard/building_manager/financial/owner-invoices" },
                    { id: 48, label: "Owner Payments", href: "dashboard/building_manager/financial/owner-payments" },
                ],
            },
        ],
    },
    {
        title: "Money & Books",
        dropdownIcon: Landmark,
        routes: [
            {
                id: 11,
                icon: Landmark,
                label: "Cash",
                href: "dashboard/building_manager/financial/accounts",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 46, label: "Cash & Bank", href: "dashboard/building_manager/financial/accounts" },
                    { id: 47, label: "Bank Deposits", href: "dashboard/building_manager/financial/bank-deposits" },
                    { id: 42, label: "Payment Methods", href: "dashboard/building_manager/financial/payment-methods" },
                ],
            },
            {
                id: 13,
                icon: Receipt,
                label: "Costs",
                href: "dashboard/building_manager/financial/expenses",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 44, label: "Expenses", href: "dashboard/building_manager/financial/expenses" },
                    { id: 45, label: "Expense Categories", href: "dashboard/building_manager/financial/expense-categories" },
                ],
            },
        ],
    },
    {
        title: "Reports",
        dropdownIcon: BarChart3,
        routes: [
            { id: 61, icon: BarChart3, label: "All Reports", href: "dashboard/building_manager/reports", isShare: false },
            {
                id: 6,
                icon: BarChart3,
                label: "Property",
                href: "dashboard/building_manager/reports/rent-collection",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 62, label: "Rent Collection", href: "dashboard/building_manager/reports/rent-collection" },
                    { id: 64, label: "Occupancy & Vacancy", href: "dashboard/building_manager/reports/occupancy-vacancy" },
                    { id: 66, label: "Tenant History", href: "dashboard/building_manager/reports/tenant-history" },
                    { id: 67, label: "Tenant Statement", href: "dashboard/building_manager/reports/tenant-statement" },
                    { id: 65, label: "Maintenance Costs", href: "dashboard/building_manager/reports/maintenance" },
                    { id: 70, label: "Meter Readings", href: "dashboard/building_manager/reports/meter-readings" },
                ],
            },
            {
                id: 14,
                icon: Wallet,
                label: "Money",
                href: "dashboard/building_manager/reports/account-statement",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 68, label: "Cash & Bank Statement", href: "dashboard/building_manager/reports/account-statement" },
                    { id: 63, label: "Expenses", href: "dashboard/building_manager/reports/expenses" },
                ],
            },
            {
                id: 16,
                icon: Store,
                label: "Shop",
                href: "dashboard/building_manager/reports/stock-valuation",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 79, label: "Stock Valuation", href: "dashboard/building_manager/reports/stock-valuation" },
                ],
            },
        ],
    },
    {
        title: "Shop & Stock",
        dropdownIcon: ShoppingCart,
        routes: [
            {
                id: 700,
                icon: ShoppingCart,
                label: "Sales",
                href: "dashboard/building_manager/pos",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 701, label: "Terminal", href: "dashboard/building_manager/pos" },
                    { id: 702, label: "All sales", href: "dashboard/building_manager/pos?tab=sales" },
                    { id: 705, label: "All products", href: "dashboard/building_manager/pos/products" },
                    { id: 706, label: "Shop accounts", href: "dashboard/building_manager/pos?tab=ledger" },
                ],
            },
            {
                id: 600,
                icon: Package,
                label: "Stock",
                href: "dashboard/building_manager/inventory",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 602, label: "All inventory", href: "dashboard/building_manager/inventory" },
                    { id: 604, label: "Use Inventory", href: "dashboard/building_manager/inventory/usage" },
                ],
            },
        ],
    },
    {
        title: "Communication",
        dropdownIcon: MessageSquare,
        routes: [
            { id: 52, icon: MessageSquare, label: "SMS", href: "dashboard/building_manager/notifications", isShare: false },
        ],
    },
    {
        title: "System",
        dropdownIcon: Settings,
        routes: [
            { id: 71, icon: UserCog, label: "Users", href: "dashboard/building_manager/users", isShare: false },
            { id: 8, icon: Settings, label: "Settings", href: "dashboard/building_manager/settings", isShare: true },
        ],
    },
];

//////////////////////////////
// 🏠 PROPERTY OWNER — Personal portal
//////////////////////////////
const propertyOwnerRoutes: SectionType[] = [
    {
        title: "Home",
        routes: [
            {
                id: 1,
                icon: Home,
                label: "Dashboard",
                href: "dashboard/property_owner",
                isShare: false,
            },
            {
                id: 2,
                icon: Building,
                label: "My Units",
                href: "dashboard/property_owner/my-unit",
                isShare: false,
            },
            {
                id: 3,
                icon: Wrench,
                label: "My Requests",
                href: "dashboard/property_owner/maintenance",
                isShare: false,
            },
            {
                id: 4,
                icon: CreditCard,
                label: "Owner Invoices",
                href: "dashboard/property_owner/owner-invoices",
                isShare: false,
            },
        ],
    },
];

//////////////////////////////
// ⚡ UTILITY — Provider portal
//////////////////////////////
const utilityRoutes: SectionType[] = [
    {
        title: "Home",
        routes: [
            {
                id: 1,
                icon: Home,
                label: "Dashboard",
                href: "dashboard/utility",
                isShare: false,
            },
            {
                id: 3,
                icon: Receipt,
                label: "Bills",
                href: "dashboard/utility/bills",
                isShare: false,
            },
            {
                id: 6,
                icon: Building2,
                label: "Units",
                href: "dashboard/utility/units",
                isShare: false,
            },
            {
                id: 4,
                icon: Settings,
                label: "Settings",
                href: "dashboard/utility/settings",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 41, label: "General", href: "dashboard/utility/settings" },
                    { id: 43, label: "Integrations", href: "dashboard/utility/settings/integrations" },
                    { id: 42, label: "PDF documents", href: "dashboard/utility/settings/pdf" },
                ],
            },
        ],
    },
];

//////////////////////////////
// 🧾 TENANT — Resident portal
//////////////////////////////
const tenantRoutes: SectionType[] = [
    {
        title: "Overview",
        routes: [
            {
                id: 1,
                icon: Home,
                label: "Dashboard",
                href: "dashboard/tenant",
                isShare: false,
            },
        ],
    },
    {
        title: "Management",
        routes: [
            {
                id: 2,
                icon: FileText,
                label: "Leases",
                href: "dashboard/tenant/leases",
                isShare: false,
            },
            {
                id: 6,
                icon: CreditCard,
                label: "Invoices",
                href: "dashboard/tenant/invoices",
                isShare: false,
            },
            {
                id: 7,
                icon: DollarSign,
                label: "Payments",
                href: "dashboard/tenant/payments",
                isShare: false,
            },
            {
                id: 3,
                icon: Wrench,
                label: "Maintenance",
                href: "dashboard/tenant/maintenance",
                isShare: false,
            },
            {
                id: 5,
                icon: Zap,
                label: "Service Bills",
                href: "dashboard/tenant/utility-bills",
                isShare: false,
            },
        ],
    },
    {
        title: "System",
        routes: [
            {
                id: 8,
                icon: Settings,
                label: "Settings",
                href: "dashboard/tenant/settings",
                isShare: true,
            },
        ],
    },
];

/**
 * Admin entries that exist only for a Company with an in-house Service Provider (code name: utility):
 * Bulk Bills under Services, and a "Services" group with Service Profit under Reports, after "Money".
 */
function withInHouseUtilityRoutes(sections: SectionType[]): SectionType[] {
    return sections.map((section) => {
        if (section.title === "Services") {
            return {
                ...section,
                routes: [...section.routes, { id: 583, icon: Receipt, label: "Bulk Bills", href: "dashboard/admin/utilities/bulk-bills", isShare: false }],
            }
        }
        if (section.title === "Reports") {
            const at = section.routes.findIndex((route) => route.id === 14) + 1
            const serviceReports: RouteType = {
                id: 15,
                icon: Zap,
                label: "Services",
                href: "dashboard/admin/reports/utility-profit",
                isShare: false,
                isDropdown: true,
                subItems: [{ id: 791, label: "Service Profit", href: "dashboard/admin/reports/utility-profit" }],
            }
            return { ...section, routes: [...section.routes.slice(0, at), serviceReports, ...section.routes.slice(at)] }
        }
        return section
    })
}

/**
 * The Association Management section (Brief 13 section 2). Hrefs are the routes the association screens use:
 * the screens that belong to one association take it as `?association=<id>`.
 */
const associationSection: SectionType = {
    title: "Association Management",
    dataModule: "assoc",
    routes: [
        {
            id: 810,
            icon: Building2,
            label: "Register",
            href: "dashboard/admin/associations",
            isShare: false,
            isDropdown: true,
            subItems: [
                { id: 8101, label: "Associations", href: "dashboard/admin/associations" },
            ],
        },
        {
            id: 811,
            icon: Receipt,
            label: "Levies",
            href: "dashboard/admin/associations/budgets",
            isShare: false,
            isDropdown: true,
            subItems: [
                { id: 8111, label: "Budgets", href: "dashboard/admin/associations/budgets" },
                { id: 8112, label: "Levy Run", href: "dashboard/admin/associations/levy-runs" },
                { id: 8113, label: "Payments", href: "dashboard/admin/associations/payments" },
                { id: 8114, label: "Arrears", href: "dashboard/admin/associations/arrears" },
            ],
        },
        {
            id: 812,
            icon: BarChart3,
            label: "Statements",
            href: "dashboard/admin/associations/statements",
            isShare: false,
            isDropdown: true,
            subItems: [
                { id: 8121, label: "Owner Statements", href: "dashboard/admin/associations/statements" },
                { id: 8122, label: "Reconciliation", href: "dashboard/admin/associations/reconciliation" },
            ],
        },
    ],
}

/** The company administrator's grant entry (Brief 13 section 9), under System after Users. */
const moduleAccessRoute: RouteType = { id: 881, icon: Shield, label: "Module Access", href: "dashboard/admin/module-access", isShare: false }

/**
 * The Real Estate section (Brief 13 section 5). Not called "Sales": id 700 is the shop terminal.
 * Hrefs are the fixed paths of the real estate screens (listings, deals, titles, holds).
 */
const realEstateSection: SectionType = {
    title: "Real Estate",
    dataModule: "sales",
    routes: [
        { id: 820, icon: Home, label: "Listings", href: "dashboard/admin/real-estate/listings", isShare: false },
        { id: 821, icon: TrendingUp, label: "Deals", href: "dashboard/admin/real-estate/deals", isShare: false },
        { id: 822, icon: FileText, label: "Titles", href: "dashboard/admin/real-estate/titles", isShare: false },
        { id: 823, icon: Shield, label: "Holds", href: "dashboard/admin/real-estate/holds", isShare: false },
    ],
}

/**
 * A business line the Company has not been sold, or the signed-in user may not enter, is shown locked, not hidden
 * (ADR-008 as amended by R7-SW-2: the module is shown locked; its data is not reachable). Every entry keeps its
 * route and takes the Lock icon (the one System Start already uses); the route answers with the API's own
 * "This needs the … module" refusal, as a typed URL does.
 */
function lockedSection(section: SectionType): SectionType {
    return { ...section, routes: section.routes.map((route) => ({ ...route, icon: Lock })) }
}

/**
 * Inserts the two switched business lines after Property Management, so the three lines read as equals. Nothing is
 * added until the module-access read has answered (decision 9: "none" until known); then a line the user may use is
 * shown in full (read_only screens remove their own write actions), and one they may not is shown locked.
 */
function withBusinessLines(sections: SectionType[], access: ModuleAccessData | undefined, userId: string | undefined): SectionType[] {
    if (!access || !userId) return sections
    const line = (section: SectionType, capability: "assoc" | "sales") =>
        moduleUseFor(access, userId, capability) === "none" ? lockedSection(section) : section
    const at = sections.findIndex((section) => section.title === "Property Management") + 1
    return [...sections.slice(0, at), line(associationSection, "assoc"), line(realEstateSection, "sales"), ...sections.slice(at)]
}

/** Module Access sits under System, after Users, when any switched module is on for the Company (Brief 13 section 9). */
function withModuleAccessRoute(sections: SectionType[], access: ModuleAccessData | undefined): SectionType[] {
    if (!anyModuleOn(access)) return sections
    return sections.map((section) =>
        section.title === "System"
            ? { ...section, routes: [section.routes[0], moduleAccessRoute, ...section.routes.slice(1)] }
            : section,
    )
}

/**
 * THE THREE BUSINESS LINES (the owner's ruling of 15 November 2026, 23:05).
 *
 * He reversed one of his own rules here, and said why: "headings are labels" still holds for
 * OVERVIEW, FINANCE, SERVICES & SUPPLY and COMPANY - "they are not businesses; they are always
 * there" - but a company with all three business lines "has three whole businesses in one column,
 * and nobody works in three businesses at once".
 *
 * So these three headings, and only these three, carry a chevron - and only where there is more
 * than one of them: "a company with one business line never sees this. The extra level appears only
 * where there is something to choose between."
 */
const BUSINESS_LINES = new Set(["Property Management", "Association Management", "Real Estate"])

/**
 * The sidebar's headings, final (the owner's ruling of 15 November 2026, 11:10, replacing his own
 * 08:00 table once the measurement came back).
 *
 * Seven headings, every module under one, none orphaned: OVERVIEW, PROPERTY MANAGEMENT,
 * ASSOCIATION MANAGEMENT, REAL ESTATE, FINANCE, SERVICES & SUPPLY, COMPANY.
 *
 * TWO MODULES MOVED, and he moved them himself, knowing he was changing his own law that "which
 * item sits under which group… is structure":
 *
 *  - **Reports is now beside Dashboard under OVERVIEW.** The measured fact — six of nine reports
 *    are property, one is the shop — killed FINANCE for it, and then said what Reports is: the only
 *    other module that looks at the whole business at once.
 *  - **Communication is now beside Money & Books under FINANCE**, on the measured contents: six of
 *    its ten related-record types are money documents, and its senders are the invoice-reminder
 *    service, the receipt service and the lease-expiry job.
 *
 * COMPANY takes Staff and System, which retires a heading over a single module twice over.
 */
const SECTION_HEADINGS: Record<string, string> = {
    // Reports joins Dashboard: "the dashboard is that view live; Reports is that view in detail.
    // They are the same job at two speeds." Written with the Overview section's own title, so the
    // heading above Dashboard covers Reports too and is not drawn twice.
    "Reports": "Overview",
    "Money & Books": "FINANCE",
    "Communication": "FINANCE",
    "Services": "SERVICES & SUPPLY",
    "Shop & Stock": "SERVICES & SUPPLY",
    "Staff": "COMPANY",
    "System": "COMPANY",
}

/**
 * The administrator's list only. The smaller role lists carry a handful of these modules each, so the same map would
 * put one heading over every single line — "a heading with one item under it is usually noise", in his own words, and
 * five of them over a manager's five modules is the noise, not the cure. Reported to him as a decision to reverse in
 * one line if he wants the headings everywhere.
 */
function withSectionHeadings(sections: SectionType[]): SectionType[] {
    return sections.map((section) =>
        section.dropdownIcon && SECTION_HEADINGS[section.title]
            ? { ...section, heading: SECTION_HEADINGS[section.title] }
            : section,
    )
}

const SidebarRoutes = ({ role }: { role: string }) => {
    const { isCollapsed, isMobileOpen } = useSidebarContext()
    const inHouseUtility = useBulkBillContext(role === "ADMIN")
    const moduleAccess = useModuleAccess(role === "ADMIN")
    const { data: session } = useSession()
    const sessionUserId = (session?.user as { id?: string } | undefined)?.id
    const showCollapsed = isCollapsed && !isMobileOpen

    let sections: SectionType[] = [];

    if (role === "GLOBAL_ADMIN") {
        sections = GlobalRoutes;
    } else if (role === "ADMIN") {
        sections = inHouseUtility.data?.enabled ? withInHouseUtilityRoutes(adminRoutes) : adminRoutes;
        sections = withBusinessLines(sections, moduleAccess.data, sessionUserId);
        sections = withModuleAccessRoute(sections, moduleAccess.data);
        sections = withSectionHeadings(sections);
    } else if (role === "PROPERTY_OWNER") {
        sections = propertyOwnerRoutes;
    } else if (role === "MANAGER") {
        sections = managerRoutes;
    } else if (role === "TENANT") {
        sections = tenantRoutes;
    } else if (role === "UTILITY_ADMIN") {
        sections = utilityRoutes;
    }

    // An accordion across every group header (the business lines' sub-groups and the seven dropdown sections): every
    // group starts closed, opening one closes the rest, and the group holding the current page is open without a click.
    // The open group is derived from the route, never stored: the only state is the user's last click, tagged with the
    // route it was made on, so it lapses the moment the route changes. Collapsed rail: no group opens by itself; a click
    // opens that group's flyout, one at a time.
    const pathName = usePathname()
    const searchParams = useSearchParams()
    const routeKey = `${pathName}?${searchParams.toString()}`
    const groups: { key: string; items: SidebarSubItem[] }[] = sections.flatMap((section) =>
        section.dropdownIcon
            ? [{ key: section.title, items: sectionSubItems(section) }]
            : section.routes.filter((route) => route.isDropdown).map((route) => ({ key: `${section.title}/${route.id}`, items: route.subItems ?? [] })),
    )
    const activeKey = groups.find((group) => hasActiveSubItem(group.items, pathName, searchParams))?.key ?? null
    const [choice, setChoice] = useState<{ route: string; key: string | null } | null>(null)
    const clicked = choice && choice.route === routeKey ? choice : null
    const openKey = clicked ? clicked.key : showCollapsed ? null : activeKey

    // The same accordion, one level up (the owner, 23:05): one business line open at a time, the one
    // holding the current page opens itself, and the choice is tagged with the route so it lapses
    // when the route changes - exactly as the module groups do. It is a SEPARATE piece of state on
    // purpose: a module group opening inside a business line must not close the line around it.
    const businessSections = sections.filter((section) => !section.dropdownIcon && BUSINESS_LINES.has(section.title))
    const manyBusinessLines = businessSections.length > 1
    const lineItems = (section: SectionType): SidebarSubItem[] =>
        section.routes.flatMap((route) => (route.isDropdown ? route.subItems ?? [] : [{ label: route.label, href: route.href } as SidebarSubItem]))
    const activeLine = businessSections.find((section) => hasActiveSubItem(lineItems(section), pathName, searchParams))?.title ?? null
    const [lineChoice, setLineChoice] = useState<{ route: string; key: string | null } | null>(null)
    const lineClicked = lineChoice && lineChoice.route === routeKey ? lineChoice : null
    const openLine = lineClicked ? lineClicked.key : activeLine
    const lineIsOpen = (title: string) => !manyBusinessLines || openLine === title
    const lineProps = (title: string) => ({
        collapsible: manyBusinessLines,
        open: lineIsOpen(title),
        onToggle: (open: boolean) => setLineChoice({ route: routeKey, key: open ? title : null }),
    })
    const groupProps = (key: string) => ({
        open: openKey === key,
        onOpenChange: (open: boolean) => setChoice({ route: routeKey, key: open ? key : null }),
    })
    const firstDropdownSection = sections.findIndex((section) => section.dropdownIcon)
    // "None above the first heading" (the owner, 14:10).
    const firstHeadingIndex = sections.findIndex(
        (section) => (section.dropdownIcon ? !!section.heading : section.title !== "__dashboard__" && section.title !== "__nav__"),
    )

    const renderRoute = (route: RouteType, groupKey?: string) => (
        route.isDropdown ? (
            <SidebarDropdown
                id={route.id}
                icon={route.icon}
                label={route.label}
                href={route.href}
                isShare={route.isShare}
                isCategory={route.isCategory}
                subItems={route.subItems || []}
                {...(groupKey ? groupProps(groupKey) : {})}
            />
        ) : (
            <SidebarItem
                id={route.id}
                icon={route.icon}
                label={route.label}
                href={route.href}
                isShare={route.isShare}
            />
        )
    );

    return (
        <nav className="w-full py-2">
            {sections.map((section, index) => {
                const isDashboardSection = section.title === "__dashboard__";
                const isNavSection = section.title === "__nav__";

                if (isDashboardSection || isNavSection) {
                    return (
                        <div key={`section-${index}`}>
                            <div className={cn("space-y-0.5 px-2", isDashboardSection && "pt-2")}>
                                {section.routes.map((route) => (
                                    <div key={route.id}>{renderRoute(route, route.isDropdown ? `${section.title}/${route.id}` : undefined)}</div>
                                ))}
                            </div>
                            {isDashboardSection && !showCollapsed && (
                                <div className="mx-4 my-3 border-b border-white/10" />
                            )}
                        </div>
                    );
                }

                if (section.dropdownIcon) {
                    // A heading is drawn only where it changes, so SERVICES & SUPPLY labels Services and Shop & Stock
                    // once between them. Where a heading is drawn it also does the separating, so the plain rule that
                    // used to open the modules is not drawn twice.
                    // A plain section draws its own title as its heading (Overview, Property
                    // Management, …), so a dropdown section carrying that same title sits under it
                    // and draws nothing: that is how Reports joins Dashboard under OVERVIEW.
                    const headingOf = (s?: SectionType) => (s ? s.heading ?? (s.dropdownIcon ? undefined : s.title) : undefined);
                    const showHeading = !!section.heading && section.heading !== headingOf(sections[index - 1]);
                    return (
                        <div key={`section-${index}`} data-module={section.dataModule} data-nav-section={section.title} data-nav-heading={showHeading ? section.heading : undefined}>
                            {index === firstDropdownSection && !section.heading && !showCollapsed && (
                                <div className="mx-4 my-3 border-b border-white/10" />
                            )}
                            {showHeading && <SectionDivider title={section.heading as string} first={index === firstHeadingIndex} />}
                            <div className="px-2">
                                <SidebarDropdown
                                    id={index}
                                    icon={section.dropdownIcon}
                                    label={section.title}
                                    href=""
                                    isShare={false}
                                    subItems={sectionSubItems(section)}
                                    {...groupProps(section.title)}
                                />
                            </div>
                        </div>
                    );
                }

                // In the collapsed rail there are no headings at all, so a business line cannot be
                // opened or closed there: every module keeps its icon, as it does today.
                const isBusinessLine = BUSINESS_LINES.has(section.title) && !showCollapsed
                const open = isBusinessLine ? lineIsOpen(section.title) : true
                return (
                    <div key={`section-${index}`} className="mb-2" data-module={section.dataModule} data-nav-section={section.title} data-business-line={isBusinessLine ? (open ? "open" : "closed") : undefined}>
                        <SectionDivider
                            title={section.title}
                            first={index === firstHeadingIndex}
                            {...(isBusinessLine ? lineProps(section.title) : {})}
                        />
                        {open && (
                            <div className="space-y-0.5 px-2">
                                {section.routes.map((route) => (
                                    <div key={route.id}>{renderRoute(route, route.isDropdown ? `${section.title}/${route.id}` : undefined)}</div>
                                ))}
                            </div>
                        )}
                    </div>
                );
            })}
        </nav>
    )
}

export default SidebarRoutes
