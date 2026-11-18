// Follows: app/sidebar/_components/SidebarLayoutClient.tsx (the same job: a client wrapper inside the
// server Layout that carries one thing the server cannot know).
"use client"

import React from 'react'
import { useCompanyTheme } from '@/hooks/useCompanyTheme'

/**
 * The wrapper of a CLIENT dashboard: the company's, the building manager's, the owner's, the
 * tenant's and the utility provider's. Never the platform console.
 *
 * data-chrome="client" is the scope app/globals.css keys off (body:has([data-chrome="client"])):
 * inside it the chrome is the client's navy, not Darify's green. It is rendered on the server, so
 * the first paint is already navy.
 *
 * data-company-colours="custom" is added once the session says the company has chosen its own
 * colours and they can be read; globals.css then makes the family from them. Until the session
 * has loaded, and for a company that has chosen nothing, the attribute is absent and the navy
 * default shows.
 */
export default function ClientChrome({ children }: { children: React.ReactNode }) {
  const { isCustom } = useCompanyTheme()

  return (
    <div
      className='h-full overflow-x-hidden'
      data-chrome='client'
      data-company-colours={isCustom ? 'custom' : undefined}
    >
      {children}
    </div>
  )
}
