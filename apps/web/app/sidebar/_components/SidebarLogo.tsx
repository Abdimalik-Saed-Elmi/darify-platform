"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";
import { useSidebarContext } from "./SidebarContextProvider";
import { cn } from "@/lib/utils";

interface SidebarLogoProps {
    userRole: string;
}

/**
 * WHOSE MARK SITS AT THE TOP OF THE RAIL (the owner, 18 November 2026, 21:10, section 4):
 *
 *   "In a company's own sidebar, show the company's logo when they have uploaded one, and the
 *    Darify lockup when they have not. Their product should carry their name where their name
 *    exists."  And of the lockup itself: "Where it goes: the sign-in page, the platform console,
 *    our documents and our marks."
 *
 * So there are two answers and no third:
 *   - a company that has uploaded a logo sees ITS logo and ITS name;
 *   - everybody else - a company with no logo, and the platform console - sees the Darify lockup.
 *
 * The third answer this file used to have for the platform console, a violet tile with a globe,
 * is gone: it was neither a company's mark nor ours.
 *
 * THE FILES. /darify-horizontal.svg is docs/ui/darify-horizontal-v2.svg byte for byte, and
 * /darify-symbol.svg is its first path - the mark alone. "Use the SVG wherever it will be scaled":
 * both are scaled here, so both are the vector. The PNG (docs/ui/darify-logo-horizontal.png) is for
 * where a vector cannot go, and a sidebar is not such a place.
 *
 * THE WHITE CHIP IS NOT DECORATION. The lockup is drawn in the brand green and #0B1420 ink, the
 * brand kit exactly, and it is not recoloured. On the rail - #0B1420 on the platform console, navy
 * on a company's - the "ify" would be ink on ink. The sign-in shell (AuthShell.tsx) gives the
 * lockup a white chip for the same reason; this is that chip.
 */
export default function SidebarLogo({ userRole }: SidebarLogoProps) {
    const { isCollapsed, isMobileOpen } = useSidebarContext();
    const showCollapsed = isCollapsed && !isMobileOpen;
    const { companyName, logoUrl } = useCompanyBranding();

    const isGlobal = userRole === "GLOBAL_ADMIN";
    const isUtility = userRole === "UTILITY_ADMIN";
    const href = isGlobal
        ? "/dashboard/global"
        : isUtility
          ? "/dashboard/utility"
          : "/dashboard/admin";

    // The platform console is ours whoever is signed in to it; a company's rail is the company's
    // once it has a logo to put there.
    const companyLogo = isGlobal ? null : logoUrl || null;

    return (
        <Link
            href={href}
            className={cn(
                "group flex items-center gap-3 border-b border-white/[0.08] transition-colors hover:bg-white/[0.04]",
                showCollapsed ? "justify-center px-2 py-4" : "px-4 py-4"
            )}
        >
            {companyLogo ? (
                <>
                    <div
                        className={cn(
                            "relative shrink-0 overflow-hidden rounded-xl ring-2 ring-white/10 shadow-lg",
                            showCollapsed ? "h-10 w-10" : "h-11 w-11"
                        )}
                    >
                        <Image
                            key={companyLogo}
                            src={companyLogo}
                            alt={companyName}
                            fill
                            className="object-cover"
                            sizes="44px"
                            unoptimized
                        />
                    </div>

                    {!showCollapsed && (
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold text-white leading-tight">
                                {companyName}
                            </p>
                            <p className="truncate text-[10px] font-medium uppercase tracking-[0.14em] text-white/45 mt-0.5">
                                Property Management
                            </p>
                        </div>
                    )}
                </>
            ) : showCollapsed ? (
                // Collapsed, the rail has 40px of room: the lockup's wordmark cannot be read at that
                // size, so the mark stands alone.
                <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-white ring-2 ring-white/10 shadow-lg">
                    <Image
                        src="/darify-symbol.svg"
                        alt="Darify"
                        fill
                        // next/image refuses an SVG unless images.dangerouslyAllowSVG is set, which it is
                        // not here; this mark is our own file in /public, so it skips the optimiser rather
                        // than the whole app relaxing a rule for one asset. Same reason as the <img> on the
                        // sign-in shell.
                        unoptimized
                        className="object-contain p-1.5"
                        sizes="40px"
                        priority
                    />
                </div>
            ) : (
                <div className="flex min-w-0 flex-1 items-center py-0.5">
                    <Image
                        src="/darify-horizontal.svg"
                        alt="Darify"
                        width={286}
                        height={92}
                        unoptimized
                        className="h-10 w-auto max-w-full rounded-[10px] bg-white px-3 py-2 shadow-lg"
                        priority
                    />
                </div>
            )}
        </Link>
    );
}
