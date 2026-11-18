"use client"
import { cn } from '@/lib/utils';
import { ChevronDown, LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import React, { useLayoutEffect, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useSidebarContext } from './SidebarContextProvider';

interface SidebarDropdownProps {
  id: number;
  icon: LucideIcon;
  label: string;
  href: string;
  isShare: boolean;
  isCategory?: boolean;
  subItems: SidebarSubItem[];
  /**
   * Brief 14 nav2 (extended, not changed): when `open` is given the parent decides, so it can keep one section
   * open at a time. Without it the dropdown keeps its own state exactly as before.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Brief 14 nav2 (extended): starts open (a business line's sub-group); the user can still close it. */
  defaultOpen?: boolean;
}

export interface SidebarSubItem {
  id: number;
  label: string;
  href: string;
  /** Brief 14 nav2: a small grey sub-group label inside an open section; not a link and never active. */
  isLabel?: boolean;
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

/** True when the current page is one of the links in `subItems` (labels are skipped). */
export const hasActiveSubItem = (subItems: SidebarSubItem[], pathName: string, searchParams: URLSearchParams) => {
  const linkItems = subItems.filter(item => !item.isLabel);
  return linkItems.some(item => matchesSubItem(item.href, pathName, searchParams, true, linkItems));
};

const SidebarDropdown = ({ icon: Icon, label, isCategory, subItems, open, onOpenChange, defaultOpen }: SidebarDropdownProps) => {
  const pathName = usePathname();
  const searchParams = useSearchParams();
  const { isCollapsed, isMobileOpen, closeMobileSidebar } = useSidebarContext();
  const showCollapsed = isCollapsed && !isMobileOpen;
  const [ownOpen, setIsOpen] = useState(defaultOpen ?? false);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : ownOpen;
  const linkItems = subItems.filter(item => !item.isLabel);

  const isAnySubItemActive = hasActiveSubItem(subItems, pathName, searchParams);

  React.useEffect(() => {
    if (!isControlled && isAnySubItemActive && !showCollapsed) {
      setIsOpen(true);
    }
  }, [isControlled, isAnySubItemActive, showCollapsed]);

  React.useEffect(() => {
    if (showCollapsed) {
      setIsOpen(false);
    } else if (defaultOpen) {
      setIsOpen(true);
    }
  }, [showCollapsed, defaultOpen]);

  const toggleDropdown = () => {
    if (isControlled) onOpenChange?.(!isOpen);
    else if (!showCollapsed) setIsOpen(!isOpen);
  };

  // Collapsed rail: the open group is a flyout beside the rail (position: fixed, so the rail's overflow cannot clip it).
  const wrapRef = useRef<HTMLDivElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const [flyTop, setFlyTop] = useState<{ left: number; top: number } | null>(null);
  const flyoutOpen = showCollapsed && isControlled && isOpen;

  useLayoutEffect(() => {
    if (!flyoutOpen || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const height = flyoutRef.current?.offsetHeight ?? 0;
    const top = Math.max(8, Math.min(rect.top, window.innerHeight - height - 8));
    setFlyTop({ left: rect.right + 8, top });
  }, [flyoutOpen]);

  React.useEffect(() => {
    if (!flyoutOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) onOpenChange?.(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange?.(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [flyoutOpen, onOpenChange]);

  const displayLabel = isCategory ? label.toUpperCase() : label;

  const buttonContent = (
    <button
      type="button"
      onClick={toggleDropdown}
      aria-expanded={isOpen}
      aria-haspopup={showCollapsed ? "true" : undefined}
      className={cn(
        "group w-full relative flex items-center font-medium rounded-lg transition-all duration-200",
        showCollapsed
          ? "justify-center h-10 w-10 my-0.5 mx-auto"
          : "justify-between px-[9px] py-[6.5px] my-0.5 mx-1",
        isAnySubItemActive
          ? "bg-[linear-gradient(90deg,var(--rail-pill-from),var(--rail-pill-to))] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
          : "text-[color:var(--ink-on-rail-strong)] hover:bg-white/10 hover:text-white"
      )}
    >
      <div className={cn(
        "flex items-center min-w-0",
        showCollapsed ? "justify-center" : "gap-[9px]"
      )}>
        <Icon
          size={15}
          className={cn(
            "shrink-0 transition-colors",
            isAnySubItemActive ? "text-white" : "text-white/60 group-hover:text-white"
          )}
        />
        {!showCollapsed && (
          <span className={cn(
            "text-left truncate",
            isCategory ? "text-[11px] font-semibold tracking-wider" : "text-[13px] font-semibold"
          )}>
            {displayLabel}
          </span>
        )}
      </div>
      {!showCollapsed && (
        <ChevronDown
          size={14}
          className={cn(
            "shrink-0 text-white/40 transition-transform duration-200 group-hover:text-white/70",
            isOpen && "rotate-180"
          )}
        />
      )}
    </button>
  );

  const items = (
    <>
          {subItems.map((item) => {
            if (item.isLabel) {
              return (
                <p
                  key={`label-${item.id}`}
                  className="px-2 pt-2.5 pb-1 first:pt-1.5 text-[9px] font-bold tracking-[0.17em] uppercase text-[var(--ink-on-rail-faint)] select-none"
                >
                  {item.label}
                </p>
              );
            }
            const isActive = matchesSubItem(item.href, pathName, searchParams, false, linkItems);

            return (
              <Link
                key={item.id}
                href={`/${item.href}`}
                onClick={closeMobileSidebar}
                className={cn(
                  "flex items-center px-2 py-[4.5px] my-0.5 rounded-md transition-all duration-200 text-xs",
                  isActive
                    ? "font-semibold text-white bg-white/[0.07]"
                    : "text-[var(--ink-on-rail-muted)] hover:bg-white/[0.06] hover:text-white"
                )}
              >
                {item.label}
              </Link>
            );
          })}
    </>
  );

  return (
    <div ref={wrapRef}>
      {showCollapsed ? (
        <TooltipProvider>
          <Tooltip delayDuration={300} open={isOpen ? false : undefined}>
            <TooltipTrigger asChild>
              {buttonContent}
            </TooltipTrigger>
            <TooltipContent
              side="right"
              className="border border-white/10 bg-[var(--rail-raised)] text-white"
            >
              {displayLabel}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : (
        buttonContent
      )}

      {isOpen && !showCollapsed && (
        <div className="ml-4 mr-1 mt-0.5 mb-1 pl-2 border-l border-white/10">
          {items}
        </div>
      )}

      {flyoutOpen && (
        <div
          ref={flyoutRef}
          style={{ position: 'fixed', left: flyTop?.left ?? 80, top: flyTop?.top ?? 8, maxHeight: 'calc(100vh - 16px)' }}
          className="z-50 w-56 overflow-y-auto rounded-lg border border-white/10 bg-[var(--rail-raised)] p-1.5 shadow-xl"
        >
          <p className="px-2 pt-1 pb-1 text-[9px] font-bold tracking-[0.17em] uppercase text-[var(--ink-on-rail-faint)] select-none">{displayLabel}</p>
          {items}
        </div>
      )}
    </div>
  );
};

export default SidebarDropdown;
