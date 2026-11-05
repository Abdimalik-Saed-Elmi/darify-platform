"use client"

import { Menu } from 'lucide-react'
import { useSidebarContext } from './SidebarContextProvider'

export function NavbarLeft() {
  const { toggleSidebar } = useSidebarContext()

  return (
    <div className="flex items-center gap-4">
      <button
        onClick={toggleSidebar}
        type="button"
        className="flex h-9 w-9 items-center justify-center rounded-md bg-white/10 text-white transition-colors hover:bg-white/15"
        aria-label="Toggle sidebar"
      >
        <Menu size={18} />
      </button>
      <span className="text-sm font-medium text-white">Home</span>
    </div>
  )
}
