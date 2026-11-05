"use client"

import React from 'react'
import { SidebarContextProvider, useSidebarContext } from './SidebarContextProvider'

function SidebarLayoutContent({ children }: { children: React.ReactNode }) {
  const { isCollapsed } = useSidebarContext()
  const sidebarWidth = isCollapsed ? '4.5rem' : '15.625rem'

  return (
    <div 
      style={{
        '--sidebar-width': sidebarWidth,
      } as React.CSSProperties}
    >
      {children}
    </div>
  )
}

export default function SidebarLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <SidebarContextProvider>
      <SidebarLayoutContent>
        {children}
      </SidebarLayoutContent>
    </SidebarContextProvider>
  )
}
