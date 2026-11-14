// Follows: app/sidebar/_components/SidebarLogo.tsx (same useCompanyBranding read); docs/ui/dashboard-mockup.html (".co")
"use client";

import { ChevronDown, Building2 } from "lucide-react";
import { useSession } from "next-auth/react";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";

/** Whose data this is. A safety element: nothing below the hero says it otherwise. */
export function NavbarCompanyChip({ userRole }: { userRole?: string }) {
  const { data: session } = useSession();
  const { companyName } = useCompanyBranding();

  // Same rule as the sidebar logo: a global administrator with no company is "Global Platform".
  const name =
    userRole === "GLOBAL_ADMIN" && !session?.user?.company
      ? "Global Platform"
      : companyName;

  return (
    <div
      className="flex min-w-0 items-center gap-[7px] rounded-lg border border-[var(--line)] py-[4.5px] pr-[9px] pl-[7px] text-xs font-[650] text-[var(--ink-2)]"
      title={name}
    >
      <span className="flex h-5 w-5 flex-none items-center justify-center rounded-[5px] bg-[#E9F1F8] text-[var(--navy)] dark:bg-[#15293A]">
        <Building2 size={12} strokeWidth={1.75} />
      </span>
      <span className="hidden max-w-[160px] truncate sm:inline">{name}</span>
      <ChevronDown size={11} className="ml-0.5 flex-none text-[var(--ink-3)]" />
    </div>
  );
}
