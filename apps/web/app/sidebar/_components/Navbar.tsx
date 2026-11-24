import React from 'react'
import PWAReloadButton from './PWAReloadButton'
import { auth } from '@/auth'
import { NavbarActions } from './NavbarActions'
import { NavbarLeft } from './NavbarLeft'

const Navbar = async () => {
    const session = await auth();

    return (
        <div className="flex h-full items-center justify-between px-4 md:px-[18px] bg-[var(--card)] border-b border-[var(--line)]">
            <div className="flex items-center gap-4">
                <NavbarLeft />
                <div className="hidden sm:block">
                    <PWAReloadButton />
                </div>
            </div>

            {/* Between the breadcrumb and the company chip: empty space (docs/ui/TOPBAR-AND-DARK.md). */}
            <NavbarActions user={session?.user ?? {}} />
        </div>
    )
}

export default Navbar
