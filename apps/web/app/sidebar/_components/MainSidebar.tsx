"use client"

import React from 'react'
import SidebarRoutes from './SidebarRoutes'
import SidebarLogo from './SidebarLogo'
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
        'h-full flex flex-col transition-all duration-300 relative',
        'bg-[#1a2234]',
        showCollapsed ? 'w-[72px]' : 'w-full min-w-[250px]',
      )}
    >
      <SidebarLogo userRole={userRole} />
      <div className="flex-1 overflow-y-auto overflow-x-hidden sidebar scroll-smooth">
        <SidebarRoutes role={userRole} />
      </div>

      <div className="mt-auto shrink-0">
        <ClientUserAvatar />
      </div>
    </div>
  )
}

export default MainSidebar
