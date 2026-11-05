import { Role } from "@/app/types/global";

export type NavItem = {
  title: string;
  url: string;
  icon?: string;
  isActive?: boolean;
  items?: { title: string; url: string }[];
};

const propertyStaffNav: NavItem[] = [
  {
    title: "Dashboard",
    url: "/dashboard/admin",
    icon: "SquareTerminal",
    isActive: true,
  },
  {
    title: "Buildings",
    url: "/dashboard/admin/buildings",
    icon: "Frame",
  },
  {
    title: "Units (Apartments)",
    url: "/dashboard/admin/units",
    icon: "Frame",
  },
  {
    title: "Owners",
    url: "/dashboard/admin/owners",
    icon: "Bot",
  },
  {
    title: "Facilities",
    url: "/dashboard/admin/facilities",
    icon: "Frame",
  },
  {
    title: "Maintenance Requests",
    url: "/dashboard/admin/maintenance",
    icon: "Settings2",
  },
  {
    title: "SMS",
    url: "/dashboard/admin/notifications",
    icon: "Settings2",
  },
  {
    title: "Expenses",
    url: "/dashboard/admin/expense",
    icon: "PieChart",
  },
  {
    title: "Users",
    url: "/dashboard/admin/users",
    icon: "Bot",
  },
  {
    title: "Audit Logs",
    url: "/dashboard/admin/audit",
    icon: "Settings2",
  },
  {
    title: "Settings",
    url: "/dashboard/admin/settings",
    icon: "Frame",
  },
];

export function getNavForRole(role: Role): NavItem[] {
  switch (role) {
    case "GLOBAL_ADMIN":
      return [
        {
          title: "Dashboard",
          url: "/dashboard",
          icon: "SquareTerminal",
          isActive: true,
        },
        {
          title: "Companies",
          url: "/dashboard/global/companies",
          icon: "Frame",
          items: [
            { title: "All Companies", url: "/dashboard/global/companies" },
            { title: "Create Company", url: "/dashboard/global/companies/new" },
          ],
        },
        {
          title: "Users",
          url: "/global/users",
          icon: "Bot",
          items: [
            { title: "All Users", url: "/global/users" },
            { title: "Invite User", url: "/global/users/invite" },
          ],
        },
        {
          title: "System",
          url: "/global/system",
          icon: "Settings2",
          items: [
            { title: "Configuration", url: "/global/system" },
            { title: "Audit Logs", url: "/global/system/logs" },
            { title: "Integrations", url: "/global/system/integrations" },
          ],
        },
        {
          title: "Reports",
          url: "/global/reports",
          icon: "PieChart",
          items: [
            { title: "Overview", url: "/global/reports" },
            { title: "Downloads", url: "/global/reports/downloads" },
          ],
        },
      ];
    case "ADMIN":
    case "MANAGER":
    case "PROPERTY_OWNER":
      return propertyStaffNav;
    default:
      return [
        {
          title: "Dashboard",
          url: "/dashboard",
          icon: "SquareTerminal",
          isActive: true,
        },
      ];
  }
}
