"use client"
import { cn } from '@/lib/utils';
import { ChevronRight, LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import React, { useState } from 'react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useSidebarContext } from './SidebarContextProvider';

interface SidebarDropdownProps {
  id: number;
  icon: LucideIcon;
  label: string;
  href: string;
  isShare: boolean;
  isCategory?: boolean;
  subItems: {
    id: number;
    label: string;
    href: string;
  }[];
}

const normalizePath = (path: string) => `/${path}`.replace('//', '/');

const matchesSubItem = (
  itemHref: string,
  pathName: string,
  searchParams: URLSearchParams,
  allowPrefix = false,
  allSubItems: { href: string }[] = [],
) => {
  const [pathPart, queryPart] = itemHref.split('?');
  const normalizedHref = normalizePath(pathPart);
  const normalizedPathName = normalizePath(pathName);

  if (queryPart) {
    if (normalizedPathName !== normalizedHref) return false;
    const expectedParams = new URLSearchParams(queryPart);
    for (const [key, value] of expectedParams.entries()) {
      if (searchParams.get(key) !== value) return false;
    }
    return true;
  }

  if (normalizedPathName === normalizedHref) {
    if (!allowPrefix) {
      const hasMatchingQuerySibling = allSubItems.some((sibling) => {
        if (sibling.href === itemHref) return false;
        const [siblingPath, siblingQuery] = sibling.href.split('?');
        if (normalizePath(siblingPath) !== normalizedHref || !siblingQuery) return false;
        const expectedParams = new URLSearchParams(siblingQuery);
        for (const [key, value] of expectedParams.entries()) {
          if (searchParams.get(key) !== value) return false;
        }
        return true;
      });
      if (hasMatchingQuerySibling) return false;
    }
    return true;
  }

  return allowPrefix && normalizedPathName.startsWith(`${normalizedHref}/`);
};

const SidebarDropdown = ({ icon: Icon, label, isCategory, subItems }: SidebarDropdownProps) => {
  const pathName = usePathname();
  const searchParams = useSearchParams();
  const { isCollapsed, isMobileOpen, closeMobileSidebar } = useSidebarContext();
  const showCollapsed = isCollapsed && !isMobileOpen;
  const [isOpen, setIsOpen] = useState(false);

  const isAnySubItemActive = subItems.some(item =>
    matchesSubItem(item.href, pathName, searchParams, true, subItems)
  );

  React.useEffect(() => {
    if (isAnySubItemActive && !showCollapsed) {
      setIsOpen(true);
    }
  }, [isAnySubItemActive, showCollapsed]);

  React.useEffect(() => {
    if (showCollapsed) {
      setIsOpen(false);
    }
  }, [showCollapsed]);

  const toggleDropdown = () => {
    if (!showCollapsed) {
      setIsOpen(!isOpen);
    }
  };

  const displayLabel = isCategory ? label.toUpperCase() : label;

  const buttonContent = (
    <button
      type="button"
      onClick={toggleDropdown}
      className={cn(
        "group w-full relative flex items-center font-medium rounded-lg transition-all duration-200",
        showCollapsed
          ? "justify-center h-10 w-10 my-0.5 mx-auto"
          : "justify-between px-4 py-2.5 my-0.5 mx-2",
        isAnySubItemActive
          ? "bg-white/10 text-white"
          : "text-white/75 hover:bg-white/10 hover:text-white"
      )}
    >
      <div className={cn(
        "flex items-center min-w-0",
        showCollapsed ? "justify-center" : "gap-3"
      )}>
        <Icon
          size={18}
          className={cn(
            "shrink-0 transition-colors",
            isAnySubItemActive ? "text-white" : "text-white/60 group-hover:text-white"
          )}
        />
        {!showCollapsed && (
          <span className={cn(
            "text-left truncate",
            isCategory ? "text-xs font-semibold tracking-wider" : "text-sm"
          )}>
            {displayLabel}
          </span>
        )}
      </div>
      {!showCollapsed && (
        <ChevronRight
          size={14}
          className={cn(
            "shrink-0 text-white/40 transition-transform duration-200 group-hover:text-white/70",
            isOpen && "rotate-90"
          )}
        />
      )}
    </button>
  );

  return (
    <div>
      {showCollapsed ? (
        <TooltipProvider>
          <Tooltip delayDuration={300}>
            <TooltipTrigger asChild>
              {buttonContent}
            </TooltipTrigger>
            <TooltipContent
              side="right"
              className="border border-white/10 bg-[#1a2234] text-white"
            >
              {displayLabel}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : (
        buttonContent
      )}

      {isOpen && !showCollapsed && (
        <div className="ml-4 mr-2 mt-0.5 mb-1 pl-3 border-l border-white/10">
          {subItems.map((item) => {
            const isActive = matchesSubItem(item.href, pathName, searchParams, false, subItems);

            return (
              <Link
                key={item.id}
                href={`/${item.href}`}
                onClick={closeMobileSidebar}
                className={cn(
                  "flex items-center px-3 py-2 my-0.5 rounded-md transition-all duration-200 text-sm",
                  isActive
                    ? "font-medium text-white bg-white/10"
                    : "text-white/55 hover:bg-white/[0.06] hover:text-white/90"
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SidebarDropdown;
