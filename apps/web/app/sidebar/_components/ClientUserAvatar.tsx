"use client"

import { useSession } from 'next-auth/react';
import SidebarUserAvatar from './SidebarUserAvatar';
import { useSidebarContext } from './SidebarContextProvider';

const ClientUserAvatar = () => {
  const { data: session } = useSession();
  const { isCollapsed, isMobileOpen } = useSidebarContext();
  const showCollapsed = isCollapsed && !isMobileOpen;
  
  if (!session?.user) {
    return null;
  }
  
  return <SidebarUserAvatar user={session.user} isCollapsed={showCollapsed} />;
};

export default ClientUserAvatar;
