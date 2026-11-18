"use client"
import { cn } from '@/lib/utils';
import { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import React from 'react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useSidebarContext } from './SidebarContextProvider';

export interface SidebarItemProps {
    id: number;
    icon: LucideIcon,
    label: string,
    href: string,
    isShare: boolean;
    userRole?: string;
}

const SidebarItem: React.FC<SidebarItemProps> = ({ icon: Icon, label, href }) => {
    const pathName = usePathname();
    const { isCollapsed, isMobileOpen, closeMobileSidebar } = useSidebarContext();
    const showCollapsed = isCollapsed && !isMobileOpen;

    const normalizedPathName = `/${pathName}`.replace('//', '/');
    const normalizedHref = `/${href}`.replace('//', '/');
    const isActive = normalizedPathName === normalizedHref;

    const content = (
        <Link
            href={`/${href}`}
            onClick={closeMobileSidebar}
            className={cn(
                "group relative flex items-center font-medium transition-all duration-200 rounded-lg",
                showCollapsed
                    ? "justify-center h-10 w-10 mx-auto my-0.5"
                    : "gap-[9px] px-[9px] py-[6.5px] mx-1 my-0.5",
                isActive
                    ? "bg-[linear-gradient(90deg,var(--rail-pill-from),var(--rail-pill-to))] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] font-semibold"
                    : "text-[color:var(--ink-on-rail-strong)] hover:bg-white/10 hover:text-white"
            )}
        >
            <Icon
                size={15}
                className={cn(
                    "shrink-0 transition-colors",
                    isActive ? "text-white" : "text-white/60 group-hover:text-white"
                )}
            />
            {!showCollapsed && (
                <span className="text-[13px] leading-tight">{label}</span>
            )}
        </Link>
    );

    if (showCollapsed) {
        return (
            <TooltipProvider>
                <Tooltip delayDuration={300}>
                    <TooltipTrigger asChild>
                        {content}
                    </TooltipTrigger>
                    <TooltipContent
                        side="right"
                        className="border border-white/10 bg-[var(--rail-raised)] text-white"
                    >
                        {label}
                    </TooltipContent>
                </Tooltip>
            </TooltipProvider>
        );
    }

    return content;
}

export default SidebarItem
