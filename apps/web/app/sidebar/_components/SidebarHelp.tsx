// Follows: app/sidebar/_components/SidebarUserAvatar.tsx (the footer it replaces); docs/ui/dashboard-mockup.html (".me" block, "Help & shortcuts")
"use client";

import { cn } from "@/lib/utils";

/**
 * The sidebar footer. The profile lives in the top bar only (docs/ui/TOPBAR-AND-DARK.md);
 * the footer is "Help & shortcuts". No help route exists yet, so this is a label, not a button.
 */
const SidebarHelp = ({ isCollapsed = false }: { isCollapsed?: boolean }) => {
    const mark = (
        <div
            aria-hidden="true"
            className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-white/[0.12] text-[10px] font-extrabold text-[#CFE0EE]"
        >
            ?
        </div>
    );

    return (
        <div
            className={cn(
                "border-t border-white/[0.09]",
                isCollapsed ? "flex justify-center p-2" : "flex items-center gap-2.5 p-3"
            )}
            title={isCollapsed ? "Help & shortcuts" : undefined}
        >
            {mark}
            {!isCollapsed && (
                <span className="truncate text-[11.5px] font-semibold leading-tight text-white">
                    Help &amp; shortcuts
                </span>
            )}
        </div>
    );
};

export default SidebarHelp;
