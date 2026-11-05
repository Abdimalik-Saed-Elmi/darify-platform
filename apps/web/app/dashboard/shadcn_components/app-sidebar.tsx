"use client";

import type { LucideIcon } from "lucide-react";
import {
  Bot,
  Building,
  DollarSign,
  Frame,
  PieChart,
  Settings2,
  SquareTerminal,
  UserCog,
  Wrench,
} from "lucide-react";

type NavigationItem = {
  title: string;
  url: string;
  icon?: LucideIcon;
  items?: { title: string; url: string }[];
};

const globalAdmin: NavigationItem[] = [
  {
    title: "Finance Dashboard",
    url: "/dashboard/finance",
    icon: DollarSign,
    items: [{ title: "Dashboard", url: "/dashboard/finance" }],
  },
  {
    title: "Companies",
    url: "/dashboard/global/companies",
    icon: Frame,
    items: [
      { title: "All Companies", url: "/dashboard/global/companies" },
      { title: "Create Company", url: "/dashboard/global/companies/new" },
    ],
  },
  {
    title: "Users",
    url: "/global/users",
    icon: Bot,
    items: [
      { title: "All Users", url: "/dashboard/global/user" },
      { title: "Create User", url: "/dashboard/global/user/new" },
    ],
  },
  {
    title: "System",
    url: "/dashboard/global/system",
    icon: Settings2,
    items: [
      { title: "Configuration", url: "/dashboard/global/system" },
      { title: "Audit Logs", url: "/dashboard/global/system/logs" },
      { title: "Integrations", url: "/dashboard/global/system/integrations" },
    ],
  },
  {
    title: "Reports",
    url: "/dashboard/global/reports",
    icon: PieChart,
    items: [
      { title: "Overview", url: "/dashboard/global/reports" },
      { title: "Downloads", url: "/dashboard/global/reports/downloads" },
    ],
  },
];

const propertyCompanyNav: NavigationItem[] = [
  {
    title: "Overview",
    url: "/dashboard/admin",
    icon: SquareTerminal,
    items: [{ title: "Dashboard", url: "/dashboard/admin" }],
  },
  {
    title: "Property management",
    url: "/dashboard/admin/buildings",
    icon: Building,
    items: [
      { title: "Buildings", url: "/dashboard/admin/buildings" },
      { title: "Units (Apartments)", url: "/dashboard/admin/units" },
      { title: "Owners", url: "/dashboard/admin/owners" },
      { title: "Facilities", url: "/dashboard/admin/facilities" },
    ],
  },
  {
    title: "Operations",
    url: "/dashboard/admin/maintenance",
    icon: Wrench,
    items: [
      { title: "Maintenance Requests", url: "/dashboard/admin/maintenance" },
      { title: "SMS", url: "/dashboard/admin/notifications" },
    ],
  },
  {
    title: "Finance",
    url: "/dashboard/admin/expenses",
    icon: DollarSign,
    items: [{ title: "Expenses", url: "/dashboard/admin/expenses" }],
  },
  {
    title: "Administration",
    url: "/dashboard/admin/users",
    icon: UserCog,
    items: [
      { title: "Users", url: "/dashboard/admin/users" },
      { title: "Audit Logs", url: "/dashboard/admin/audit" },
    ],
  },
  {
    title: "System",
    url: "/dashboard/admin/settings",
    icon: Settings2,
    items: [
      { title: "Settings", url: "/dashboard/admin/settings" },
      { title: "Email templates", url: "/dashboard/admin/settings/email-templates" },
      { title: "PDF Branding", url: "/dashboard/admin/settings/pdf" },
      // TEMP — remove later (job-demo)
    ],
  },
];

export function getNavigationItems(role: string): NavigationItem[] {
  switch (role) {
    case "GLOBAL_ADMIN":
      return globalAdmin;
    case "ADMIN":
    case "MANAGER":
    case "PROPERTY_OWNER":
      return propertyCompanyNav;
    case "TENANT":
      return [];
    default:
      return [];
  }
}

export function AppSidebar() {
  const brand = {
    logo: "🏢",
    title: "SkyProperty",
  };
  const style = {
    background: "bg-[#f9f7f2]",
    active: "bg-[#f2cc63] text-[#333333]",
    text: "text-[#333333]",
    hover: "hover:bg-[#e6e0d3]",
    radius: "rounded-xl",
    font: "font-sans",
  };

  const user = {
    name: "Ahmed",
    email: "ahmed@example.com",
    avatar: "A",
  };

  const menu = [
    { label: "Dashboard", icon: "📊", active: true, notification: null as number | null },
    { label: "Portfolio", icon: "🏗️", active: false, notification: null },
    { label: "Leases & rent", icon: "📋", active: false, notification: null },
    { label: "Maintenance", icon: "🔧", active: false, notification: null },
    { label: "Reports", icon: "📈", active: false, notification: null },
  ];

  return (
    <aside
      className={`min-h-screen w-[260px] flex flex-col shadow-lg ${style.background} ${style.radius} ${style.font}`}
    >
      <div className="flex items-center gap-3 px-8 pt-8 pb-6">
        <span className="text-3xl">{brand.logo}</span>
        <span className={`font-bold text-2xl tracking-tight ${style.text}`}>
          {brand.title}
        </span>
      </div>

      <nav className="flex-1">
        <ul className="space-y-1 px-2">
          {menu.map((item) => (
            <li key={item.label}>
              <a
                href="#"
                className={`flex items-center gap-4 px-6 py-3 ${style.radius} transition-all duration-150 font-medium text-base ${item.active ? style.active : style.text} ${style.hover}`}
                style={{ fontWeight: item.active ? 700 : 500 }}
              >
                <span className="text-xl">{item.icon}</span>
                <span>{item.label}</span>
                {item.notification ? (
                  <span className="ml-auto bg-[#f2cc63] text-white rounded-full px-2 py-0.5 text-xs font-semibold min-w-[24px] text-center">
                    {item.notification}
                  </span>
                ) : null}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-auto px-8 py-6 flex items-center gap-3 border-t border-[#e6e0d3]">
        <div className="w-10 h-10 rounded-full bg-[#e6e0d3] flex items-center justify-center font-bold text-lg text-[#333333]">
          {user.avatar}
        </div>
        <div className="flex-1">
          <div className="font-semibold text-[#333333]">{user.name}</div>
          <div className="text-sm text-[#888]">{user.email}</div>
        </div>
        <button
          type="button"
          className="bg-white border-none rounded-lg px-3 py-1 font-medium text-[#333333] shadow hover:bg-[#f2cc63] transition-all"
        >
          Logout
        </button>
      </div>
    </aside>
  );
}
