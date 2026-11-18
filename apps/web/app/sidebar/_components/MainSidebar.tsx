"use client"

import React from 'react'
import SidebarRoutes from './SidebarRoutes'
import SidebarLogo from './SidebarLogo'
import SidebarWaves from './SidebarWaves'
import ClientUserAvatar from './ClientUserAvatar'
import { useSidebarContext } from './SidebarContextProvider'
import { cn } from '@/lib/utils'

interface MainSidebarProps {
  userRole: string
}

const MainSidebar = ({ userRole }: MainSidebarProps) => {
  const { isCollapsed, isMobileOpen } = useSidebarContext()
  const showCollapsed = isCollapsed && !isMobileOpen

  return (
    <div
      className={cn(
        'h-full flex flex-col transition-all duration-300 relative overflow-hidden',
        // --rail-image is `none` on our own rail and the client's gradient inside the client scope (globals.css).
        'bg-[var(--rail)] [background-image:var(--rail-image)]',
        showCollapsed ? 'w-[72px]' : 'w-full',
      )}
    >
      <SidebarWaves />
      <div className="relative z-[1]">
        <SidebarLogo userRole={userRole} />
      </div>
      <div className="relative z-[1] flex-1 overflow-y-auto overflow-x-hidden sidebar scroll-smooth">
        <SidebarRoutes role={userRole} />
      </div>

      <div className="relative z-[1] mt-auto shrink-0">
        <ClientUserAvatar />
      </div>
    </div>
  )
}

export default MainSidebar
