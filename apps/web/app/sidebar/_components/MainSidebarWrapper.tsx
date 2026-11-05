"use client"

import React from 'react'
import MainSidebar from './MainSidebar'
import { useSession } from 'next-auth/react'

const MainSidebarWrapper = () => {
  const { data: session } = useSession()
  const userRole = session?.user?.role ? String(session.user.role) : ""

  return <MainSidebar userRole={userRole} />
}

export default MainSidebarWrapper
