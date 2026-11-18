"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { Building2, Globe } from "lucide-react";
import { useSession } from "next-auth/react";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";
import { useSidebarContext } from "./SidebarContextProvider";
import { cn } from "@/lib/utils";

interface SidebarLogoProps {
    userRole: string;
}

export default function SidebarLogo({ userRole }: SidebarLogoProps) {
    const { isCollapsed, isMobileOpen } = useSidebarContext();
    const showCollapsed = isCollapsed && !isMobileOpen;
    const { data: session } = useSession();
    const { companyName, logoUrl } = useCompanyBranding();

    const isGlobal = userRole === "GLOBAL_ADMIN";
    const isUtility = userRole === "UTILITY_ADMIN";
    const href = isGlobal
        ? "/dashboard/global"
        : isUtility
          ? "/dashboard/utility"
          : "/dashboard/admin";

    const displayName = isGlobal && !session?.user?.company
        ? "Global Platform"
        : companyName;

    const initials = displayName
        .split(/\s+/)
        .filter(Boolean)
        .map((w: string) => w[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);

    const useProductBrand = !logoUrl && !isGlobal;

    return (
        <Link
            href={href}
            className={cn(
                "group flex items-center gap-3 border-b border-white/[0.08] transition-colors hover:bg-white/[0.04]",
                showCollapsed ? "justify-center px-2 py-4" : "px-4 py-4"
            )}
        >
            {useProductBrand && !showCollapsed ? (
                <div className="relative flex min-w-0 flex-1 items-center gap-2 py-0.5">
                    {/*
                      THE PRODUCT'S OWN MARK, SHOWN ONLY WHEN A CLIENT HAS NOT UPLOADED THEIRS
                      (`useProductBrand = !logoUrl && !isGlobal`). It was Sukaan's, which meant a
                      client with no logo saw ANOTHER CLIENT'S brand on their own sidebar - the exact
                      thing his section 9 is about. The client's own logo, where there is one, is
                      untouched: their sidebar and top bar carry theirs, never ours.
                    */}
                    <Image
                        src="/darify-horizontal.svg"
                        alt="Darify"
                        width={160}
                        height={40}
                        // next/image refuses an SVG unless images.dangerouslyAllowSVG is set, which it is
                        // not here; this mark is our own file in /public, so it skips the optimiser rather
                        // than the whole app relaxing a rule for one asset. Same reason as the <img> on the
                        // sign-in shell.
                        unoptimized
                        className="h-9 w-auto max-w-[calc(100%-1.25rem)] object-contain object-left"
                        priority
                    />
                </div>
            ) : (
                <>
                    <div className="relative shrink-0">
                        {logoUrl ? (
                            <div
                                className={cn(
                                    "relative overflow-hidden rounded-xl ring-2 ring-white/10 shadow-lg",
                                    showCollapsed ? "h-10 w-10" : "h-11 w-11"
                                )}
                            >
                                <Image
                                    key={logoUrl}
                                    src={logoUrl}
                                    alt={displayName}
                                    fill
                                    className="object-cover"
                                    sizes="44px"
                                    unoptimized
                                />
                            </div>
                        ) : useProductBrand ? (
                            <div
                                className={cn(
                                    "relative overflow-hidden rounded-xl bg-white ring-2 ring-white/10 shadow-lg",
                                    showCollapsed ? "h-10 w-10" : "h-11 w-11"
                                )}
                            >
                                <Image
                                    src="/darify-horizontal.svg"
                                    alt="Darify"
                                    fill
                                    unoptimized
                                    className="object-contain p-1"
                                    sizes="44px"
                                    priority
                                />
                            </div>
                        ) : (
                            <div
                                className={cn(
                                    "flex items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-purple-600 text-white shadow-lg shadow-indigo-900/40 ring-2 ring-white/10 transition-transform group-hover:scale-[1.03]",
                                    showCollapsed ? "h-10 w-10" : "h-11 w-11"
                                )}
                            >
                                {isGlobal ? (
                                    <Globe className="h-5 w-5" />
                                ) : initials.length >= 2 ? (
                                    <span className="text-xs font-bold tracking-tight">{initials}</span>
                                ) : (
                                    <Building2 className="h-5 w-5" />
                                )}
                            </div>
                        )}
                    </div>

                    {!showCollapsed && (
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold text-white leading-tight">
                                {displayName}
                            </p>
                            <p className="truncate text-[10px] font-medium uppercase tracking-[0.14em] text-white/45 mt-0.5">
                                {isGlobal ? "Platform Admin" : "Property Management"}
                            </p>
                        </div>
                    )}
                </>
            )}
        </Link>
    );
}
