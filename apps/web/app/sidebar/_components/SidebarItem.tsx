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
                    : "gap-3 px-4 py-2.5 mx-2 my-0.5",
                isActive
                    ? "bg-white text-[#1a2234] shadow-sm font-semibold"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
            )}
        >
            <Icon
                size={18}
                className={cn(
                    "shrink-0 transition-colors",
                    isActive ? "text-[#1a2234]" : "text-white/60 group-hover:text-white"
                )}
            />
            {!showCollapsed && (
                <span className="text-sm">{label}</span>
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
                        className="border border-white/10 bg-[#1a2234] text-white"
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
