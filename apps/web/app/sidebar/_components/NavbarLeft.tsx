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
        className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg)]"
        aria-label="Toggle sidebar"
      >
        <Menu size={18} />
      </button>
      <span className="text-sm font-bold text-[var(--ink)]">Home</span>
    </div>
  )
}
