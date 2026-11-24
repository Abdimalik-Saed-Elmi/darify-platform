"use client";

import { cn } from "@/lib/utils";
import { useSidebarContext } from "./SidebarContextProvider";
import MainSidebarWrapper from "./MainSidebarWrapper";

export function MobileSidebarDrawer() {
  const { isMobileOpen, closeMobileSidebar } = useSidebarContext();

  return (
    <div
      className={cn(
        "fixed inset-0 z-[60] md:hidden transition-opacity duration-300",
        isMobileOpen ? "visible opacity-100" : "invisible opacity-0 pointer-events-none",
      )}
      aria-hidden={!isMobileOpen}
    >
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px]"
        onClick={closeMobileSidebar}
        aria-label="Close menu"
      />
      <div
        className={cn(
          "absolute left-0 top-0 h-full w-[min(280px,88vw)] shadow-2xl transition-transform duration-300 ease-out",
          isMobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <MainSidebarWrapper />
      </div>
    </div>
  );
}
