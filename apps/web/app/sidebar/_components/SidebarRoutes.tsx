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
} from "lucide-react";
import SidebarItem from './SidebarItem'
import SidebarDropdown from './SidebarDropdown'
import { LucideIcon } from 'lucide-react'
import { useSidebarContext } from './SidebarContextProvider'
import { useCompanyTheme } from '@/hooks/useCompanyTheme'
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
}

// Professional section divider (dark sidebar)
const SectionDivider = ({ title }: { title: string }) => {
    const { isCollapsed, isMobileOpen } = useSidebarContext()
    const { primary } = useCompanyTheme()
    const showCollapsed = isCollapsed && !isMobileOpen

    if (showCollapsed) return null;

    return (
        <div className="px-4 pt-5 pb-2">
            <p
                className="text-[10px] font-bold tracking-[0.18em] uppercase text-zinc-500 pb-2 border-b border-dashed border-white/[0.06]"
                style={{ borderBottomColor: `${primary}30` }}
            >
                {title}
            </p>
        </div>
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
        title: "Management",
        routes: [
            {
                id: 2,
                icon: Building,
                label: "Property",
                href: "dashboard/admin/buildings",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 21, label: "Buildings", href: "dashboard/admin/buildings" },
                    { id: 23, label: "Apartments", href: "dashboard/admin/units" },
                    { id: 24, label: "Unit Types", href: "dashboard/admin/unit-types" },
                    { id: 25, label: "Owners", href: "dashboard/admin/owners" },
                    { id: 26, label: "Unit Assignment", href: "dashboard/admin/unit-assignments" },
                ],
            },
            {
                id: 3,
                icon: Users,
                label: "Tenants",
                href: "dashboard/admin/tenants",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 31, label: "All Tenants", href: "dashboard/admin/tenants" },
                    { id: 33, label: "Leases", href: "dashboard/admin/leases" },
                    { id: 34, label: "Archived Leases", href: "dashboard/admin/leases/archived" },
                ],
            },
            {
                id: 4,
                icon: DollarSign,
                label: "Financial",
                href: "dashboard/admin/financial/payments",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 41, label: "Payments", href: "dashboard/admin/financial/payments" },
                    { id: 42, label: "Payment Methods", href: "dashboard/admin/financial/payment-methods" },
                    { id: 43, label: "Invoices", href: "dashboard/admin/financial/invoices" },
                    { id: 50, label: "Owner Invoices", href: "dashboard/admin/financial/owner-invoices" },
                    { id: 44, label: "Expenses", href: "dashboard/admin/financial/expenses" },
                    { id: 756, label: "Suppliers", href: "dashboard/admin/suppliers" },
                    { id: 45, label: "Expense Categories", href: "dashboard/admin/financial/expense-categories" },
                    { id: 46, label: "Cash & Bank", href: "dashboard/admin/financial/accounts" },
                    { id: 47, label: "Transfers", href: "dashboard/admin/financial/bank-deposits" },
                    { id: 48, label: "Owner Payments", href: "dashboard/admin/financial/owner-payments" },
                    { id: 49, label: "Utility Charges", href: "dashboard/admin/financial/utility-charges" },
                ],
            },
            {
                // The books — admins only (not in the Building Manager routes).
                id: 750,
                icon: BookOpen,
                label: "Accounting",
                href: "dashboard/admin/accounting/chart-of-accounts",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 73, label: "System Start", href: "dashboard/admin/accounting/system-start" },
                    { id: 71, label: "Chart of Accounts", href: "dashboard/admin/accounting/chart-of-accounts" },
                    { id: 72, label: "Manual Journals", href: "dashboard/admin/accounting/manual-journals" },
                    { id: 752, label: "Balance Sheet", href: "dashboard/admin/accounting/balance-sheet" },
                    { id: 753, label: "Profit & Loss", href: "dashboard/admin/accounting/profit-and-loss" },
                    { id: 754, label: "Expenses by Category", href: "dashboard/admin/accounting/expenses" },
                    { id: 755, label: "Account balances", href: "dashboard/admin/accounting/account-balances" },
                ],
            },
            {
                id: 9,
                icon: UserCog,
                label: "HRM",
                href: "dashboard/admin/hrm/staff",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 91, label: "Staff", href: "dashboard/admin/hrm/staff" },
                    { id: 92, label: "Designations", href: "dashboard/admin/hrm/designations" },
                    { id: 93, label: "Salary Structures", href: "dashboard/admin/hrm/salary-structures" },
                    { id: 94, label: "Allowances", href: "dashboard/admin/hrm/allowances" },
                    { id: 95, label: "Deductions", href: "dashboard/admin/hrm/deductions" },
                    { id: 96, label: "Advances", href: "dashboard/admin/hrm/advances" },
                    { id: 97, label: "Payrolls", href: "dashboard/admin/hrm/payrolls" },
                    { id: 98, label: "Payslips", href: "dashboard/admin/hrm/payslips" },
                ],
            },
            {
                id: 5,
                icon: Wrench,
                label: "Operations",
                href: "dashboard/admin/maintenance",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 51, label: "Maintenance", href: "dashboard/admin/maintenance" },
                    { id: 52, label: "SMS", href: "dashboard/admin/notifications" },
                    { id: 53, label: "Messages", href: "dashboard/admin/messages" },
                ],
            },
            {
                id: 58,
                icon: Zap,
                label: "Utilities",
                href: "dashboard/admin/utilities",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 581, label: "Utility Companies", href: "dashboard/admin/utilities" },
                    { id: 582, label: "New Utility Company", href: "dashboard/admin/utilities/new" },
                ],
            },
            {
                id: 6,
                icon: BarChart3,
                label: "Reports",
                href: "dashboard/admin/reports",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 61, label: "All Reports", href: "dashboard/admin/reports" },
                    { id: 62, label: "Rent Collection", href: "dashboard/admin/reports/rent-collection" },
                    { id: 70, label: "Meter Readings", href: "dashboard/admin/reports/meter-readings" },
                    { id: 63, label: "Expenses", href: "dashboard/admin/reports/expenses" },
                    { id: 64, label: "Occupancy & Vacancy", href: "dashboard/admin/reports/occupancy-vacancy" },
                    { id: 65, label: "Maintenance Costs", href: "dashboard/admin/reports/maintenance" },
                    { id: 66, label: "Tenant History", href: "dashboard/admin/reports/tenant-history" },
                    { id: 67, label: "Tenant Statement", href: "dashboard/admin/reports/tenant-statement" },
                    { id: 68, label: "Cash & Bank Statement", href: "dashboard/admin/reports/account-statement" },
                    { id: 69, label: "Profit & Loss", href: "dashboard/admin/accounting/profit-and-loss" },
                    { id: 79, label: "Stock Valuation", href: "dashboard/admin/reports/stock-valuation" },
                ],
            },
        ],
    },
    {
        title: "Inventory & Sales",
        routes: [
            {
                id: 600,
                icon: Package,
                label: "Inventory",
                href: "dashboard/admin/inventory",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 601, label: "Add new inventory", href: "dashboard/admin/inventory/new" },
                    { id: 602, label: "All inventory", href: "dashboard/admin/inventory" },
                    { id: 603, label: "Add new stock", href: "dashboard/admin/inventory/stock-in" },
                    { id: 604, label: "Use Inventory", href: "dashboard/admin/inventory/usage" },
                    { id: 605, label: "Stock valuation", href: "dashboard/admin/reports/stock-valuation" },
                ],
            },
       
            {
                id: 700,
                icon: ShoppingCart,
                label: "Sales",
                href: "dashboard/admin/pos",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 701, label: "Terminal", href: "dashboard/admin/pos" },
                    { id: 702, label: "All sales", href: "dashboard/admin/pos?tab=sales" },
                    { id: 705, label: "All products", href: "dashboard/admin/pos/products" },
                    { id: 706, label: "Shop accounts", href: "dashboard/admin/pos?tab=ledger" },
                    { id: 703, label: "New product", href: "dashboard/admin/pos/products/new" },
                    { id: 704, label: "Add stock", href: "dashboard/admin/pos/products/stock-in" },
                ],
            },
        ],
    },
    {
        title: "System",
        routes: [
            {
                id: 7,
                icon: Shield,
                label: "Admin",
                href: "dashboard/admin/users",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 71, label: "Users", href: "dashboard/admin/users" },
                    { id: 72, label: "Audit Logs", href: "dashboard/admin/audit" },
                    { id: 73, label: "Automation", href: "dashboard/admin/settings/automation" },
                ],
            },
            {
                id: 8,
                icon: Settings,
                label: "Settings",
                href: "dashboard/admin/settings",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 81, label: "General", href: "dashboard/admin/settings" },
                    { id: 82, label: "Email templates", href: "dashboard/admin/settings/email-templates" },
                    { id: 83, label: "PDF documents", href: "dashboard/admin/settings/pdf" },
                    // TEMP — remove later (job-demo)
                ],
            },
        ],
    },
];

//////////////////////////////
// 🟡 MANAGER — Building (property)
//////////////////////////////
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
        title: "Management",
        routes: [
            {
                id: 2,
                icon: Building,
                label: "Property",
                href: "dashboard/building_manager/buildings",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 21, label: "Buildings", href: "dashboard/building_manager/buildings" },
                    { id: 23, label: "Apartments", href: "dashboard/building_manager/units" },
                    { id: 24, label: "Unit Types", href: "dashboard/building_manager/unit-types" },
                    { id: 25, label: "Owners", href: "dashboard/building_manager/owners" },
                    { id: 26, label: "Unit Assignment", href: "dashboard/building_manager/unit-assignments" },
                ],
            },
            {
                id: 3,
                icon: Users,
                label: "Tenants",
                href: "dashboard/building_manager/tenants",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 31, label: "All Tenants", href: "dashboard/building_manager/tenants" },
                    { id: 33, label: "Leases", href: "dashboard/building_manager/leases" },
                    { id: 34, label: "Archived Leases", href: "dashboard/building_manager/leases/archived" },
                ],
            },
            {
                id: 4,
                icon: DollarSign,
                label: "Financial",
                href: "dashboard/building_manager/financial/payments",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 41, label: "Payments", href: "dashboard/building_manager/financial/payments" },
                    { id: 42, label: "Payment Methods", href: "dashboard/building_manager/financial/payment-methods" },
                    { id: 43, label: "Invoices", href: "dashboard/building_manager/financial/invoices" },
                    { id: 50, label: "Owner Invoices", href: "dashboard/building_manager/financial/owner-invoices" },
                    { id: 44, label: "Expenses", href: "dashboard/building_manager/financial/expenses" },
                    { id: 45, label: "Expense Categories", href: "dashboard/building_manager/financial/expense-categories" },
                    { id: 46, label: "Cash & Bank", href: "dashboard/building_manager/financial/accounts" },
                    { id: 47, label: "Transfers", href: "dashboard/building_manager/financial/bank-deposits" },
                    { id: 48, label: "Owner Payments", href: "dashboard/building_manager/financial/owner-payments" },
                    { id: 49, label: "Utility Charges", href: "dashboard/building_manager/financial/utility-charges" },
                ],
            },
            {
                id: 5,
                icon: Wrench,
                label: "Operations",
                href: "dashboard/building_manager/maintenance",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 51, label: "Maintenance", href: "dashboard/building_manager/maintenance" },
                    { id: 52, label: "SMS", href: "dashboard/building_manager/notifications" },
                ],
            },
            {
                id: 6,
                icon: BarChart3,
                label: "Reports",
                href: "dashboard/building_manager/reports",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 61, label: "All Reports", href: "dashboard/building_manager/reports" },
                    { id: 62, label: "Rent Collection", href: "dashboard/building_manager/reports/rent-collection" },
                    { id: 70, label: "Meter Readings", href: "dashboard/building_manager/reports/meter-readings" },
                    { id: 63, label: "Expenses", href: "dashboard/building_manager/reports/expenses" },
                    { id: 64, label: "Occupancy & Vacancy", href: "dashboard/building_manager/reports/occupancy-vacancy" },
                    { id: 65, label: "Maintenance Costs", href: "dashboard/building_manager/reports/maintenance" },
                    { id: 66, label: "Tenant History", href: "dashboard/building_manager/reports/tenant-history" },
                    { id: 67, label: "Tenant Statement", href: "dashboard/building_manager/reports/tenant-statement" },
                    { id: 68, label: "Cash & Bank Statement", href: "dashboard/building_manager/reports/account-statement" },
                    { id: 79, label: "Stock Valuation", href: "dashboard/building_manager/reports/stock-valuation" },
                ],
            },
        ],
    },
    {
        title: "Inventory",
        routes: [
            {
                id: 600,
                icon: Package,
                label: "Inventory",
                href: "dashboard/building_manager/inventory",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 601, label: "Add new inventory", href: "dashboard/building_manager/inventory/new" },
                    { id: 602, label: "All inventory", href: "dashboard/building_manager/inventory" },
                    { id: 603, label: "Add new stock", href: "dashboard/building_manager/inventory/stock-in" },
                    { id: 604, label: "Use Inventory", href: "dashboard/building_manager/inventory/usage" },
                ],
            },
        ],
    },
    {
        title: "Sales",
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
                    { id: 703, label: "New product", href: "dashboard/building_manager/pos/products/new" },
                    { id: 704, label: "Add stock", href: "dashboard/building_manager/pos/products/stock-in" },
                ],
            },
        ],
    },
    {
        title: "System",
        routes: [
            {
                id: 7,
                icon: UserCog,
                label: "Users",
                href: "dashboard/building_manager/users",
                isShare: false,
                isDropdown: true,
                subItems: [
                    { id: 71, label: "All Users", href: "dashboard/building_manager/users" },
                    { id: 72, label: "New User", href: "dashboard/building_manager/users/new" },
                ],
            },
        ],
    },
    {
        title: "Account",
        routes: [
            {
                id: 8,
                icon: Settings,
                label: "Settings",
                href: "dashboard/building_manager/settings",
                isShare: true,
            },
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
                label: "My Unit",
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
                label: "Utility Bills",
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

/** Admin entries that exist only for a Company with an in-house Utility Provider. */
function withInHouseUtilityRoutes(sections: SectionType[]): SectionType[] {
    return sections.map((section) => ({
        ...section,
        routes: section.routes.map((route) =>
            route.id === 58
                ? { ...route, subItems: [...(route.subItems ?? []), { id: 583, label: "Bulk Utility Bills", href: "dashboard/admin/utilities/bulk-bills" }] }
                : route.id === 6
                  ? { ...route, subItems: [...(route.subItems ?? []), { id: 791, label: "Utility Profit", href: "dashboard/admin/reports/utility-profit" }] }
                  : route,
        ),
    }))
}

/**
 * The Association Management section (Brief 13 section 2). Hrefs are the routes the association screens use:
 * the screens that belong to one association take it as `?association=<id>`.
 */
const associationSection: SectionType = {
    title: "Association",
    dataModule: "assoc",
    routes: [
        { id: 810, icon: Building2, label: "Associations", href: "dashboard/admin/associations", isShare: false },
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

const moduleAccessSection: SectionType = {
    title: "Module Access",
    dataModule: "module-access",
    routes: [
        { id: 881, icon: Shield, label: "Module Access", href: "dashboard/admin/module-access", isShare: false },
    ],
}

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
 * Admin sections that exist only for a switched module the Company may use and the signed-in user may enter
 * (current use is not "none" and the user's own access row is granted). Appends whole sections before "System";
 * it never touches an existing section.
 */
function withAssociationSection(sections: SectionType[], access: ModuleAccessData | undefined, userId: string | undefined): SectionType[] {
    if (moduleUseFor(access, userId, "assoc") === "none") return sections
    const at = sections.findIndex((section) => section.title === "System")
    return at < 0 ? [...sections, associationSection] : [...sections.slice(0, at), associationSection, ...sections.slice(at)]
}

/** The Real Estate section, by the same rule (Brief 13 section 5). */
function withRealEstateSection(sections: SectionType[], access: ModuleAccessData | undefined, userId: string | undefined): SectionType[] {
    if (moduleUseFor(access, userId, "sales") === "none") return sections
    const at = sections.findIndex((section) => section.title === "System")
    return at < 0 ? [...sections, realEstateSection] : [...sections.slice(0, at), realEstateSection, ...sections.slice(at)]
}

/**
 * The company administrator's grant entry (Brief 13 section 9): present when any switched module is on for the Company.
 * Appends a whole section before "System"; it never touches an existing section.
 */
function withModuleAccessSection(sections: SectionType[], access: ModuleAccessData | undefined): SectionType[] {
    if (!anyModuleOn(access)) return sections
    const at = sections.findIndex((section) => section.title === "System")
    return at < 0 ? [...sections, moduleAccessSection] : [...sections.slice(0, at), moduleAccessSection, ...sections.slice(at)]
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
        sections = withAssociationSection(sections, moduleAccess.data, sessionUserId);
        sections = withRealEstateSection(sections, moduleAccess.data, sessionUserId);
        sections = withModuleAccessSection(sections, moduleAccess.data);
    } else if (role === "PROPERTY_OWNER") {
        sections = propertyOwnerRoutes;
    } else if (role === "MANAGER") {
        sections = managerRoutes;
    } else if (role === "TENANT") {
        sections = tenantRoutes;
    } else if (role === "UTILITY_ADMIN") {
        sections = utilityRoutes;
    }

    const renderRoute = (route: RouteType) => (
        route.isDropdown ? (
            <SidebarDropdown
                id={route.id}
                icon={route.icon}
                label={route.label}
                href={route.href}
                isShare={route.isShare}
                isCategory={route.isCategory}
                subItems={route.subItems || []}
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
                                    <div key={route.id}>{renderRoute(route)}</div>
                                ))}
                            </div>
                            {isDashboardSection && !showCollapsed && (
                                <div className="mx-4 my-3 border-b border-white/10" />
                            )}
                        </div>
                    );
                }

                return (
                    <div key={`section-${index}`} className="mb-2" data-module={section.dataModule}>
                        <SectionDivider title={section.title} />
                        <div className="space-y-0.5 px-2">
                            {section.routes.map((route) => (
                                <div key={route.id}>{renderRoute(route)}</div>
                            ))}
                        </div>
                    </div>
                );
            })}
        </nav>
    )
}

export default SidebarRoutes
